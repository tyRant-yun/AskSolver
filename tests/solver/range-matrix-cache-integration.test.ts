import test from "node:test";
import assert from "node:assert/strict";
import type {StudyNode,StudyRow} from "../../contracts/solver/offline-study.ts";
import type {OfflineStudies} from "../../runtime/analysis/offline-study.ts";
import {researchService} from "../../runtime/research/service.ts";
import {rangeAnalyzeResult} from "../../contracts/research-matrix.ts";
import {comboHand} from "../../src/modules/analysis/workbench-data.ts";
const id="a".repeat(64),gameId="b".repeat(64),contextId="c".repeat(64);
const board=["Ah","Ks","8s","2h","4d"],root=board.slice(0,3),path=[0,0,"2h",0,0,"4d"];
function create(partial=false){
 const node:StudyNode={gameId,path,board,kind:"decision",actor:0,actions:["check","bet-to:250"],potBb:10,absoluteReach:.01,frequencies:[.5,.5],ev:[0,10],eq:[.5,.5],eqr:[1,1]};
 const deck=[..."AKQJT98765432"].flatMap(r=>[..."cdhs"].map(s=>r+s)).filter(c=>!board.includes(c));
 const rows=deck.flatMap((a,i)=>deck.slice(i+1).map(b=>a+b)).map((combo):StudyRow=>({combo,handClass:comboHand(combo),reach:1,opponentMass:1,jointMass:1,blocked:false,eq:.5,ev:0,eqr:1,strategy:[.5,.5],actionEv:[0,0],bestEvBb:0,actionLossBb:[0,0],strategyLossBb:0}));
 if(partial)rows.pop();
 let rangeReads=0,nodeReads=0,access=true,mutated=false,badRows=false;
 const studies={
  hasArchive:async()=>access,
  research:async(_id:unknown,_path:unknown,seat?:number,_ledger?:boolean,includeValues?:boolean)=>{
   assert.ok(!includeValues);if(seat===undefined)nodeReads++;else rangeReads++;
   const n=mutated?{...node,gameId:"d".repeat(64)}:node;
   return {node:n,meta:{gameId:n.gameId,contextId,scope:"complete-tree",mode:"equilibrium",game:{board:root,paidBb:[0,0]},units:{},strategyEncoding:"raw-average-fp32",provenance:{}},report:seat===undefined?undefined:{node:n,seat,rows:badRows?[...rows,rows[0]]:rows,jointMass:rows.length,classes:{}}};
  },
 } as unknown as OfflineStudies;
 const service=researchService(studies,()=>access),abort=new AbortController();
 let extra=0,live=true;
 const local={focus:null,signal:abort.signal,authorizationScopeSha256:"e".repeat(64),guardRead:()=>{if(!live)throw Object.assign(Error("revoked"),{code:"INFORMATION_RESTRICTED"});},admitRead:()=>{extra++;return true;},show:async()=>({status:"shown",panel:"strategy"})};
 const q=(combo:string)=>({studyId:id,path,seat:0,groups:[{id:"group",filter:{allOf:[{kind:"combos",combos:[combo]}]}}]});
 const get=async(combo:string,context:any=local)=>service.call("range.analyze",q(combo),false,context);
 const stats=()=>({rangeReads,nodeReads,extra});
 return {service,local,get,stats,abort,revoke:()=>{access=false;},stale:()=>{mutated=true;},stop:()=>{live=false;},malformed:(bad:boolean)=>{badRows=bad;}};
}

test("complete live raw domain: two group projections one range read, each cache reuse checks physical node, scope and immutable data",async()=>{
 const f=create();
 try{
  const first=await f.get("QsJs");assert.ok(first.ok,JSON.stringify(first));const a=rangeAnalyzeResult.parse(first.data);
  assert.equal(a.proof.cache,"read");assert.equal(a.proof.reads,1);
  assert.deepEqual(f.stats(),{rangeReads:1,nodeReads:1,extra:1});
  const second=await f.get("QhJh");assert.ok(second.ok,JSON.stringify(second));const b=rangeAnalyzeResult.parse(second.data);
  assert.equal(b.proof.cache,"verified-reuse");assert.equal(b.proof.reads,0);
  assert.notEqual(a.proof.querySha256,b.proof.querySha256);assert.deepEqual(a.proof.identity,b.proof.identity);
  assert.deepEqual(f.stats(),{rangeReads:1,nodeReads:2,extra:1});
  f.local.authorizationScopeSha256="f".repeat(64);
  const third=await f.get("QdJd");assert.ok(third.ok);assert.equal(rangeAnalyzeResult.parse(third.data).proof.cache,"read");assert.equal(f.stats().rangeReads,2);
  f.stale();
  const denied=await f.get("QcJc");assert.equal(denied.ok,false);if(!denied.ok)assert.equal(denied.code,"EVIDENCE_MISMATCH");assert.equal(f.stats().rangeReads,2);
 }finally{await f.service.close();}
});
test("sparse coverage, missing scope, revocation and abort never imply a cached range",async()=>{
 const f=create(true);
 try{
  for(const combo of ["QsJs","QhJh"]){const r=await f.get(combo);assert.ok(r.ok);assert.equal(rangeAnalyzeResult.parse(r.data).proof.cache,"read");}
  assert.deepEqual(f.stats(),{rangeReads:2,nodeReads:0,extra:0});
  f.abort.abort();
  const blocked=await f.get("QdJd");assert.equal(blocked.ok,false);assert.equal(f.stats().rangeReads,2);
 }finally{await f.service.close();}
 const g=create();
 try{
  const noScope={...g.local,authorizationScopeSha256:undefined};
  await g.get("QsJs",noScope);await g.get("QhJh",noScope);assert.deepEqual(g.stats(),{rangeReads:2,nodeReads:0,extra:0});
  const r=await g.get("QdJd");assert.ok(r.ok);g.revoke();assert.equal((await g.get("QcJc")).ok,false);assert.equal(g.stats().rangeReads,3);
 }finally{await g.service.close();}
});

test("malformed full domain does not enter the cache; repaired data are re-read and cancellation stops hit",async()=>{
 const f=create();
 try{
  f.malformed(true);const bad=await f.get("QsJs");assert.equal(bad.ok,false);if(!bad.ok)assert.equal(bad.code,"OFFLINE_ARCHIVE_INVALID");
  assert.deepEqual(f.stats(),{rangeReads:1,nodeReads:0,extra:0});
  f.malformed(false);const repaired=await f.get("QsJs");assert.ok(repaired.ok);assert.equal(rangeAnalyzeResult.parse(repaired.data).proof.cache,"read");
  f.abort.abort();assert.equal((await f.get("QhJh")).ok,false);assert.deepEqual(f.stats(),{rangeReads:2,nodeReads:1,extra:1});
 }finally{await f.service.close();}
});
