import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {startRuntime} from "../../runtime/server.ts";
import {StudyReader} from "../../runtime/engines/offline-study-reader.ts";
import {studyRange} from "../../contracts/solver/offline-study.ts";
import type {ArchivedStudyView,OfflineTurnMenu} from "../../contracts/solver/offline-turn-source.ts";

const fixtures=process.env.HYBRID_QA_FIXTURES,core=process.env.HYBRID_QA_CORE,python=process.env.HYBRID_QA_PYTHON;
const enabled=!!(fixtures&&core&&python);
type View=ArchivedStudyView&{menu:OfflineTurnMenu[]};
const input=(mode:string)=>({archive:join(fixtures!,mode+".rls"),label:mode,
  manifestSha256:JSON.parse(readFileSync(join(fixtures!,mode+".json"),"utf8")).manifestSha256 as string});

test("real hybrid Product routes share one evaluator and preserve independent EQ, root scope and frozen strategy",{skip:!enabled},async t=>{
  const directory=mkdtempSync(join(tmpdir(),"asksolver-hybrid-route-"));
  const rt=startRuntime({directory,workspaceId:"synthetic-policy-hybrid",port:0});
  t.after(async()=>{await rt.close();rmSync(directory,{recursive:true,force:true});});
  await once(rt.server,"listening");
  const address=rt.server.address();assert.ok(address&&typeof address==="object");
  const base="http://127.0.0.1:"+address.port;
  const token=(await (await fetch(base+"/api/analysis/session")).json()).token as string;
  const studies=rt.service.real.offlineStudies;
  const host={python:python!,evaluationRoot:core!,compact:true as const,evaluationProtocol:"fixed-policy-hybrid/1" as const};
  const policy=input("policy"),key=await studies.trial({archive:policy.archive,digest:policy.manifestSha256,label:policy.label,analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
  const original=StudyReader.prototype.request;
  let holdState:undefined|{entered:()=>void;gate:Promise<void>;subscription?:string};
  const requests:{reader:StudyReader,op:string}[]=[];
  t.mock.method(StudyReader.prototype,"request",function(this:StudyReader,...args:Parameters<StudyReader["request"]>){
    requests.push({reader:this,op:args[1].op});
    const req=args[1];
    if(holdState&&req.op==="subscribe"&&req.priority==="foreground"&&req.seat===1){
      const hold=holdState;return original.apply(this,args).then(value=>{hold.subscription=(value as {subscription:string}).subscription;return value;});
    }
    if(holdState&&req.op==="state"&&req.subscription===holdState.subscription){
      const hold=holdState;holdState=undefined;return original.apply(this,args).then(value=>{hold.entered();return hold.gate.then(()=>value);});
    }
    return original.apply(this,args);
  });
  const call=(path="",seat=0,metric?:"equity"|"values",signal?:AbortSignal)=>fetch(base+"/api/analysis/offline-turn?"+
    new URLSearchParams({profile:"solutions",board:key,path,player:String(seat),...(metric?{[metric]:"1"}:{})}),{signal});
  const get=async(path="",seat=0,metric?:"equity"|"values")=>{
    const res=await call(path,seat,metric);const v=await res.json() as View;
    assert.equal(res.status,200,JSON.stringify(v).slice(0,700));return v;
  };
  const root=async(action:string,authorized=true)=>{
    const res=await fetch(base+"/api/analysis/policy-evaluation",{method:"POST",headers:{"Content-Type":"application/json",...(authorized?{"x-riverline-session":token}:{})},body:JSON.stringify({action,studyId:policy.manifestSha256})});
    if(!authorized){assert.equal(res.status,403);return;}
    const value=await res.json();assert.equal(res.status,200,JSON.stringify(value));assert.equal(value.archiveSha256,policy.manifestSha256);
    assert.deepEqual(value.physicalPath,[]);return value;
  };
  const rootView=await get();
  assert.equal(rootView.study.valueStatus,"deferred");assert.deepEqual(rootView.study.evBb,[null,null]);
  assert.equal(requests.filter(r=>["subscribe","metric-range"].includes(r.op)).length,0);
  assert.equal((await root("status")).status,"idle");await root("start-root",false);
  const started=await root("start-root");assert.ok(["queued","running","complete"].includes(started.status),JSON.stringify(started));
  const rootAgain=await root("start-root");assert.equal(rootAgain.jobId,started.jobId);
  const turn=await get("0.0"),i=turn.menu.findIndex(c=>c.card==="2c");assert.ok(i>=0);
  const parent="0.0."+i+".0.0",river=await get(parent),j=river.menu.findIndex(c=>c.card==="2h");assert.ok(j>=0);
  const index=parent+"."+j,path=[0,0,"2c",0,0,"2h"];
  const plain=await get(index);
  assert.equal(plain.study.valueStatus,"deferred");
  const oracle=new StudyReader(host,input("full"));await oracle.start();t.after(()=>oracle.close());
  const old=await oracle.request(studyRange,{op:"range",path,seat:0});
  const [eq,ai]=await Promise.all([get(index,0,"equity"),studies.researchEquity(policy.manifestSha256,path,0)]);
  assert.equal(eq.study.valueStatus,"equity-ready");assert.deepEqual(eq.study.evBb,[null,null]);assert.deepEqual(eq.study.eqr,[null,null]);
  assert.equal(eq.study.evaluation?.method,"fixed-reached-equity-native/1");
  assert.deepEqual(eq.study.equity,ai.node.eq);
  assert.ok(eq.study.equity.every((v,i)=>v===null?old.node.eq[i]===null:Math.abs(v-old.node.eq[i]!)<1e-6));
  for(const row of [...(eq.rows??[]),...eq.blockedRows]){
    const src=old.rows.find(r=>r.combo===row.combo)!;assert.ok(src);
    assert.equal(row.evBb,null);assert.equal(row.actionEvBb,null);
    if(src.eq!==null)assert.ok(Math.abs(src.eq-row.equity!)<1e-6);
  }
  const value=await get(index,0,"values");
  assert.equal(value.study.valueStatus,"ready");assert.equal(value.study.evaluation?.method,"fixed-subtree-native/1");
  assert.notEqual(value.study.evaluation?.evaluatorSha256,eq.study.evaluation?.evaluatorSha256);
  // Full and native subtree reductions can differ in the last binary digit.
  // Missing seats stay exact. Repeated reads from the same worker stay exact below.
  assert.equal(value.study.evBb.length,old.node.ev.length);
  value.study.evBb.forEach((ev,i)=>{
    const oracle=old.node.ev[i];
    if(ev===null || oracle===null)assert.equal(ev,oracle);
    else assert.ok(Number.isFinite(ev)&&Number.isFinite(oracle)&&
      Math.abs(ev-oracle)<=2*Number.EPSILON*Math.abs(oracle),`seat ${i}: ${ev} vs ${oracle}`);
  });
  const repeat=await get(index,0,"values");assert.deepEqual(repeat.study.evBb,value.study.evBb);
  assert.equal(new Set(requests.filter(r=>r.op==="subscribe").map(r=>r.reader)).size,1);
  // Abort only after the real native worker has accepted the first foreground
  // subscription. A second seat and AI reader on the same lane must survive.
  let entered!:()=>void,release!:()=>void;
  const reached=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
  holdState={entered,gate};
  const pending=new AbortController();
  const canceled=call("0",1,"values",pending.signal);
  await reached;
  try {
    const other=get("0",0,"values");
    pending.abort();await assert.rejects(canceled,/abort/i);
    assert.equal((await other).study.valueStatus,"ready");
    const latest=await get(index,1,"equity");assert.deepEqual(latest.study.path,path);
  }finally{release();}

  let rootState=await root("status");
  for(let i=0;i<200 && ["queued","running"].includes(rootState.status);i++){
    await new Promise(r=>setTimeout(r,30));rootState=await root("status");
  }
  assert.equal(rootState.status,"complete",JSON.stringify(rootState));
  assert.equal(rootState.jobId,started.jobId);
  assert.equal(rootState.readiness.ev,"ready");
  const bad=await fetch(base+"/api/analysis/offline-turn?"+new URLSearchParams({profile:"solutions",board:key,path:index,equity:"1",values:"1"}));
  assert.equal(bad.status,400);
  if(process.env.HYBRID_QA_OUTPUT){
    const rootEq=await get("",0,"equity"),rootEv=await get("",0,"values");
    writeFileSync(process.env.HYBRID_QA_OUTPUT,JSON.stringify({rootStrategy:rootView,rootEquity:rootEq,rootValues:rootEv,childStrategy:plain,childEquity:eq,childValues:value,rootState},null,2));
  }
  console.log(JSON.stringify({rootBankProgress:rootState.bankProgress,rootStatus:rootState.status,singleHybridWorker:true,queryPath:"synthetic river",method:eq.study.evaluation?.method}));
});

test("legacy solutions equity stays on the reached-equity lane even when a root EV cannot fit", {skip:!enabled}, async t=>{
  const directory=mkdtempSync(join(tmpdir(),"asksolver-reached-equity-"));
  const runtime=startRuntime({directory,workspaceId:"public-equity-only",port:0});
  t.after(async()=>{await runtime.close();rmSync(directory,{recursive:true,force:true});});
  await once(runtime.server,"listening");
  const address=runtime.server.address();
  assert.ok(address&&typeof address==="object");
  const studies=runtime.service.real.offlineStudies;
  const policy=input("policy");
  const host={python:python!,evaluationRoot:core!,compact:true as const,evaluationProtocol:"fixed-policy-hybrid/1" as const,
    metricBudgetBytes:20*1024**2+4*8*8+17_382_000};
  const key=await studies.trial({archive:policy.archive,digest:policy.manifestSha256,label:policy.label,
    analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
  const original=StudyReader.prototype.request;
  const lanes:unknown[]=[];
  t.mock.method(StudyReader.prototype,"request",function(this:StudyReader,...args:Parameters<StudyReader["request"]>){
    const request=args[1];
    if(request.op==="subscribe")lanes.push(request.metric);
    return original.apply(this,args);
  });
  const call=(player:0|1,path="")=>fetch("http://127.0.0.1:"+address.port+"/api/analysis/offline-turn/equity?"+
    new URLSearchParams({profile:"solutions",board:key,path,player:String(player)}));
  for(const seat of [0,1] as const) {
    const res=await call(seat);
    const report=await res.json();
    assert.equal(res.status,200,JSON.stringify({code:report.code,lanes}));
    assert.equal(report.identity,policy.manifestSha256);
    assert.equal(report.player,seat);
    assert.deepEqual(lanes,Array(seat*2+1).fill("equity"));
    const expected=await studies.researchEquity(policy.manifestSha256,[],seat);
    assert.deepEqual(report.results,expected.rows.filter(row=>row.reach>0).map(row=>({combo:row.combo,equity:row.eq})));
  }
  const chance=await call(0,"0.0");
  assert.equal(chance.status,422);
  assert.equal((await chance.json()).code,"EQUITY_UNSUPPORTED_POSITION");
  assert.deepEqual(lanes,Array(4).fill("equity"));
  assert.equal((await studies.policyEvaluation(policy.manifestSha256,"status")).status,"idle");
});

test("capability absent and native resource rejection leave true frozen strategy usable",{skip:!enabled},async t=>{
  const {PolicyArchiveReader}=await import("../../runtime/engines/policy-archive-reader.ts");
  const entry=input("policy");
  const host={python:python!,evaluationRoot:core!,compact:true as const};
  const legacy=await PolicyArchiveReader.open(host,entry);t.after(()=>legacy.close());
  await assert.rejects(legacy.equityRange([],0),{code:"POLICY_VALUE_UNAVAILABLE"});
  assert.equal((await legacy.node([])).valueStatus,"deferred");
  await legacy.close();
  const bounded=await PolicyArchiveReader.open({...host,evaluationProtocol:"fixed-policy-hybrid/1",metricBudgetBytes:32*1024**2},entry);
  t.after(()=>bounded.close());
  await assert.rejects(bounded.equityRange([],0),{code:"POLICY_VALUE_RESOURCE_LIMIT"});
  const result=await bounded.range([],0);
  assert.equal(result.node.valueStatus,"deferred");
  assert.ok(result.rows.every(r=>r.ev===null&&r.eq===null));
});

test("hybrid startup denial and foreground saturation preserve the archive with distinct causes", {skip:!enabled}, async t=>{
  const {PolicyArchiveReader}=await import("../../runtime/engines/policy-archive-reader.ts");
  const entry=input("policy");
  const host={python:python!,evaluationRoot:core!,compact:true as const,evaluationProtocol:"fixed-policy-hybrid/1" as const};
  const limited=await PolicyArchiveReader.open({...host,metricBudgetBytes:20*1024**2},entry);
  t.after(()=>limited.close());
  await assert.rejects(limited.rootEvaluation("start-root"),{code:"POLICY_VALUE_RESOURCE_LIMIT",
    reason:"VALUE_LIMIT_WORKSPACE",limitDetail:{unit:"bytes",stage:"workspace",required:20*1024**2+1,limit:20*1024**2}});
  assert.equal((await limited.node([])).valueStatus,"deferred");
  await limited.close();

  const reader=await PolicyArchiveReader.open(host,entry);
  t.after(()=>reader.close());
  // All four slots are reserved synchronously, before the first worker acquisition.
  const active=Promise.all([0,1,0,1].map(seat=>reader.equityRange([],seat===1?1:0)));
  try {
    await assert.rejects(reader.equityRange([],1),{code:"BUSY"});
  } finally {
    const completed=await active;
    assert.deepEqual(completed.map(v=>v.seat),[0,1,0,1]);
    assert.deepEqual((await reader.equityRange([],1)).rows,completed[1].rows);
  }
});

test("a denied flop EV preserves both equity ranges, a legal turn, and explicit root retry", {skip:!enabled}, async t=>{
  const {PolicyArchiveReader}=await import("../../runtime/engines/policy-archive-reader.ts");
  // Frozen public 3/5 pair. The actual prefix is 4 frontiers × 8 hands × 8 bytes.
  // After this and the other 20 MiB of reservations, this admits reached EQ
  // (17,380,352 bytes) but not even the root workspace (17,384,540 bytes).
  const reader=await PolicyArchiveReader.open({
    python:python!,evaluationRoot:core!,compact:true,evaluationProtocol:"fixed-policy-hybrid/1",
    metricBudgetBytes:20*1024**2+4*8*8+17_382_000,
  },input("policy"));
  t.after(()=>reader.close());
  const strategy=await reader.range([],0);
  const limited=async()=>{
    let state=await reader.rootEvaluation("start-root");
    const deadline=performance.now()+5000;
    while (["running","queued"].includes(state.status)&&performance.now()<deadline) {
      await new Promise(resolve=>setTimeout(resolve,20));
      state=await reader.rootEvaluation("status");
    }
    assert.equal(state.status,"resource-limit");
    assert.deepEqual(state.bankProgress,{completed:0,total:49});
    assert.ok(state.error==="VALUE_RESOURCE_LIMIT"||state.error==="VALUE_LIMIT_WORKSPACE");
    assert.ok(Object.values(state.readiness).every(value=>value==="deferred"));
    return state;
  };
  const denied=await limited();
  const pairs=await Promise.all([reader.equityRange([],0),reader.equityRange([],1)]);
  for (const [seat,report] of pairs.entries()) {
    assert.equal(report.seat,seat);
    assert.deepEqual(report.node.ev,[null,null]);
    const live=report.rows.filter(row=>row.jointMass>0);
    assert.ok(live.length);
    assert.ok(live.every(row=>row.eq!==null&&row.ev===null&&row.actionEv===null));
  }
  assert.deepEqual(pairs[0].node.eq,pairs[1].node.eq);
  await assert.rejects(reader.metricRange([],0),{code:"POLICY_VALUE_RESOURCE_LIMIT",reason:denied.error});
  const turn=await reader.metricRange([0,0,"2c"],0);
  assert.equal(turn.node.valueStatus,"ready");
  assert.ok(turn.node.ev.every(Number.isFinite));
  const retry=await limited();
  assert.notEqual(retry.jobId,denied.jobId);
  assert.deepEqual((await reader.equityRange([],1)).rows,pairs[1].rows);
  assert.deepEqual(await reader.range([],0),strategy);
});
