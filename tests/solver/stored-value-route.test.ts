import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {startRuntime} from "../../runtime/server.ts";
import type {ArchivedStudyView,OfflineTurnMenu} from "../../contracts/solver/offline-turn-source.ts";
import {StudyReader} from "../../runtime/engines/offline-study-reader.ts";
import {studyRange} from "../../contracts/solver/offline-study.ts";
import {researchService} from "../../runtime/research/service.ts";

const root=process.env.VALUED_QA_PROFILES, core=process.env.VALUED_QA_CORE,
  previous=process.env.VALUED_QA_OLD_CORE, python=process.env.VALUED_QA_PYTHON;
const enabled=!!(root&&core&&previous&&python);
type View=ArchivedStudyView&{menu:OfflineTurnMenu[]};
type Path=(string|number)[];
function input(mode:string){
 const info=JSON.parse(readFileSync(join(root!,"new",mode+".json"),"utf8"));
 return {archive:join(root!,"new",mode+".rls"),manifestSha256:info.manifestSha256,label:mode};
}
function physical(view:View){return view.study.path;}
function assertRanges(view:View,source:typeof studyRange._output,deferred:boolean){
 assert.deepEqual(physical(view),source.node.path);
 assert.equal(view.player,source.seat);
 assert.deepEqual(view.study.actions,source.node.actions);
 assert.deepEqual(view.study.evBb,deferred?[null,null]:source.node.ev);
 assert.deepEqual(view.study.equity,deferred?[null,null]:source.node.eq);
 const rows=[...(view.rows??[]),...view.blockedRows];
 assert.equal(rows.length,source.rows.length);
 for(const row of rows){
  const original=source.rows.find(r=>r.combo===row.combo)!;
  assert.ok(original);assert.equal(row.ownReachWeight,original.reach);
  assert.equal(row.compatibleMass,original.jointMass);
  assert.deepEqual(row.allocation,original.jointMass>0?original.strategy:null);
  assert.equal(row.evBb,deferred?null:original.ev);
  assert.equal(row.equity,deferred?null:original.eq);
  assert.deepEqual(row.actionEvBb,deferred?null:original.jointMass>0&&original.actionEv?.every(x=>x!==null)?original.actionEv:null);
 }
}
test("actual stored strategy HTTP route, true archived value parity, separate cancellation and legacy fallback",{skip:!enabled},async(t)=>{
 const directory=mkdtempSync(join(tmpdir(),"asksolver-stored-value-"));
 const rt=startRuntime({directory,workspaceId:"stored-value-fixture",port:0});
 t.after(async()=>{await rt.close();rmSync(directory,{recursive:true,force:true});});
 await once(rt.server,"listening");const address=rt.server.address();assert.ok(address&&typeof address==="object");
 const studies=rt.service.real.offlineStudies;
 const host={python:python!,evaluationRoot:core!,compact:true as const};
 const oldHost={...host,evaluationRoot:previous!};
 const wire:{reader:StudyReader,op:string}[]=[];
 const original=StudyReader.prototype.request;
 let trap:undefined|{ready:()=>void,wait:Promise<void>,worker?:StudyReader};
 t.mock.method(StudyReader.prototype,"request",function(this:StudyReader,...args:Parameters<StudyReader["request"]>){
  wire.push({reader:this,op:args[1].op});
  if(trap&&args[1].op==="range"){const a=trap;trap=undefined;a.worker=this;a.ready();return a.wait.then(()=>original.apply(this,args));}
  return original.apply(this,args);
 });
 const mount=async(mode:string,h=host)=>{const f=input(mode);return studies.trial({archive:f.archive,digest:f.manifestSha256,label:mode,
   ...(mode==="policy"?{analysisProfile:"fixed-policy-lazy/1" as const}:{})},{...h,policyHost:h});};
 const req=(key:string,path:string,seat?:0|1,values=false,signal?:AbortSignal)=>fetch(
  `http://127.0.0.1:${address.port}/api/analysis/offline-turn?`+
   new URLSearchParams({profile:"solutions",board:key,path,...(seat===undefined?{}:{player:String(seat)}),...(values?{values:"1"}:{})}),{signal});
 const get=async(key:string,path:string,seat?:0|1,values=false)=>{const r=await req(key,path,seat,values);const v=await r.json() as View;assert.equal(r.status,200,JSON.stringify(v).slice(0,700));return v;};
 for(const mode of ["full","standard","compact"]){
  const key=await mount(mode),entry=input(mode);
  const old=new StudyReader(oldHost,entry);await old.start();t.after(()=>old.close());
  const turn=await get(key,"0.0"),i=turn.menu.findIndex(c=>c.card==="2c");assert.ok(i>=0);
  const parent=`0.0.${i}.0.0`,river=await get(key,parent),j=river.menu.findIndex(c=>c.card==="2h");assert.ok(j>=0);
  const index=`${parent}.${j}`;
  const path:Path=[0,0,"2c",0,0,"2h"];
  for(const seat of [0,1] as const){
   wire.length=0;
   const strategy=await get(key,index,seat);
   assert.equal(strategy.study.profile,"stored-values/1");assert.equal(strategy.study.valueStatus,"stored-deferred");
   assert.ok(wire.some(r=>r.op==="strategy-range"));assert.ok(wire.every(r=>r.op!=="range"&&r.op!=="node"));
   const oracle=await old.request(studyRange,{op:"range",path,seat});
   assertRanges(strategy,oracle,true);
   wire.length=0;const values=await get(key,index,seat,true);
   assert.equal(values.study.profile,"stored-values/1");assert.equal(values.study.valueStatus,"stored-ready");
   assert.equal(values.study.evaluation,undefined);assertRanges(values,oracle,false);
   assert.ok(wire.some(r=>r.op==="range"));
  }
  await old.close();
 }
 const key="study-"+input("compact").manifestSha256;
 const turn=await get(key,"0.0"),i=turn.menu.findIndex(c=>c.card==="2c");
 const parent=`0.0.${i}.0.0`,river=await get(key,parent),j=river.menu.findIndex(c=>c.card==="2h");
 const index=`${parent}.${j}`,path:Path=[0,0,"2c",0,0,"2h"];
 // A real HTTP value call is held at its actual reader boundary, then cancelled.
 // New strategy request must finish before that delayed value promise is released.
 let enter!:()=>void,release!:()=>void;
 const started=new Promise<void>(r=>enter=r),wait=new Promise<void>(r=>release=r);
 const held={ready:enter,wait,worker:undefined as StudyReader|undefined};trap=held;
 const abort=new AbortController();const pending=req(key,index,0,true,abort.signal);
 await started;abort.abort();
 try{
  await assert.rejects(pending,/abort/i);
  const fresh=await get(key,parent,0);
  assert.equal(fresh.kind,"chance");assert.equal(fresh.study.valueStatus,"stored-deferred");
  assert.equal(held.worker?.available(),false);
 }finally{release();}
 // Actual research service on mounted isolated trial. Mark fixture as available
 // for service authorization only; reads still use the authentic archive.
 t.mock.method(studies,"hasArchive",async(k:string)=>k===key);
 const service=researchService(studies,()=>true);t.after(()=>service.close());
 const studyId=input("compact").manifestSha256;
 const initial=await service.call("view.current",{},false,{focus:{studyId,path,seat:0,panel:"strategy"}} as never);
 assert.ok(initial.ok,JSON.stringify(initial));
 if(initial.ok){
  const node=(initial.data as {node:{harnessIdentity:{archiveKind:string,valueAvailability:string},ev:unknown}}).node;
  assert.equal(node.harnessIdentity.archiveKind,"legacy-valued");
  assert.equal(node.harnessIdentity.valueAvailability,"stored-deferred");assert.deepEqual(node.ev,[null,null]);
 }
 const detailed=await service.call("node.inspect",{studyId,path,includeValues:true},false);
 assert.ok(detailed.ok,JSON.stringify(detailed));
 if(detailed.ok){
  const node=detailed.data as {harnessIdentity:{archiveKind:string,valueAvailability:string},ev:(number|null)[]};
  assert.equal(node.harnessIdentity.archiveKind,"legacy-valued");
  assert.equal(node.harnessIdentity.valueAvailability,"archived-ready");
  assert.ok(node.ev.some(v=>v!==null));
 }
});
test("actual lazy-policy host retains distinct deferred and ready contracts",{skip:!enabled},async(t)=>{
 // Separate processes from the three valued profiles above: fixed-policy's real
 // bounded host-memory admission must not depend on unrelated open test archives.
 const directory=mkdtempSync(join(tmpdir(),"asksolver-lazy-value-"));
 const rt=startRuntime({directory,workspaceId:"lazy-value-fixture",port:0});
 t.after(async()=>{await rt.close();rmSync(directory,{recursive:true,force:true});});
 await once(rt.server,"listening");const address=rt.server.address();assert.ok(address&&typeof address==="object");
 const host={python:python!,evaluationRoot:core!,compact:true as const};
 const f=input("policy"),policyKey=await rt.service.real.offlineStudies.trial({
  archive:f.archive,digest:f.manifestSha256,label:f.label,analysisProfile:"fixed-policy-lazy/1",
 },{...host,policyHost:host});
 const get=async(path:string,values=false)=>{
  const res=await fetch("http://127.0.0.1:"+address.port+"/api/analysis/offline-turn?"+new URLSearchParams({profile:"solutions",board:policyKey,path,...(values?{values:"1"}:{})}));
  const view=await res.json() as View;assert.equal(res.status,200,JSON.stringify(view).slice(0,700));return view;
 };
 const policy=await get("");
 assert.equal(policy.study.profile,"fixed-policy-lazy/1");assert.equal(policy.study.valueStatus,"deferred");
 const turn=await get("0.0"),i=turn.menu.findIndex(c=>c.card==="2c");assert.ok(i>=0);
 const parent=`0.0.${i}.0.0`,river=await get(parent),j=river.menu.findIndex(c=>c.card==="2h");assert.ok(j>=0);
 const ready=await get(`${parent}.${j}`,true);
 assert.equal(ready.study.profile,"fixed-policy-lazy/1");assert.equal(ready.study.valueStatus,"ready");assert.ok(ready.study.evaluation);
});
test("old valued Core host retains complete original metrics on ordinary HTTP",{skip:!enabled},async(t)=>{
 const directory=mkdtempSync(join(tmpdir(),"asksolver-old-value-"));
 const rt=startRuntime({directory,workspaceId:"old-value",port:0});
 t.after(async()=>{await rt.close();rmSync(directory,{recursive:true,force:true});});
 await once(rt.server,"listening");const address=rt.server.address();assert.ok(address&&typeof address==="object");
 const f=input("compact"),host={python:python!,evaluationRoot:previous!,compact:true as const};
 const key=await rt.service.real.offlineStudies.trial({archive:f.archive,digest:f.manifestSha256,label:f.label},host);
 const res=await fetch(`http://127.0.0.1:${address.port}/api/analysis/offline-turn?profile=solutions&board=${key}`);
 assert.equal(res.status,200);const root=await res.json() as View;
 assert.equal(root.study.profile,undefined);assert.equal(root.study.valueStatus,undefined);
 assert.ok(root.study.evBb.some(v=>v!==null));
});
