import test from "node:test";
import assert from "node:assert/strict";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source.ts";
import { automaticallyReadValues,equalArchiveStrategy } from "../../src/modules/analysis/archive-query.ts";
import { loadedHarnessIdentity } from "../../src/modules/analysis/presentation.ts";
import { readFileSync } from "node:fs";
import { shouldAutoStartRoot,validateRootPolicyEvaluation } from "../../src/modules/analysis/policy-evaluation-client.ts";
import { inspectRecoveryCatalog,canRestoreCpu,canRestoreGpu,canRestorePublication } from "../../src/modules/analysis/study-recovery-contract.ts";
const identity="a".repeat(64),jobId="b".repeat(32),evaluatorSha256="c".repeat(64),uuid="71d602b9-12bb-4ee3-a028-4f17b1466a01";
const idle={status:"idle",archiveSha256:identity,physicalPath:[],jobId:null,evaluatorSha256:null,bankProgress:{completed:0,total:0},readiness:{equity:"deferred",ev:"deferred","action-ev":"deferred"},error:null};
test("root status is exact archive-bound, root-only, monotone-counted; cancelled/evicted not automatically restarted",()=>{
 assert.equal(validateRootPolicyEvaluation(idle,identity).status,"idle");
 assert.equal(shouldAutoStartRoot("idle",true,false),true);
 for(const stage of ["queued","running","paused","cancelled","complete","evicted","resource-limit","error"] as const)assert.equal(shouldAutoStartRoot(stage,true,false),false);
 assert.equal(shouldAutoStartRoot("idle",false,false),false);assert.equal(shouldAutoStartRoot("idle",true,true),false);
 const progress={...idle,status:"running",jobId,evaluatorSha256,bankProgress:{completed:3,total:12}};
 assert.equal(validateRootPolicyEvaluation(progress,identity).bankProgress.completed,3);
 for(const bad of [{...progress,physicalPath:[0]},{...progress,archiveSha256:"z".repeat(64)},{...progress,bankProgress:{completed:4,total:3}},{...progress,status:"complete"}])
  assert.throws(()=>validateRootPolicyEvaluation(bad,identity));
});
test("metric response only enriches frozen physical strategy; wrong combo/reach/allocation rejected, independent zero allowed",()=>{
 const row={combo:"AsAh",hand:"AA",ownReachWeight:.8,compatibleMass:.7,conditionalProbability:.3,availability:"available",allocation:[.3,.7],equity:null,evBb:null,actionEvBb:null};
 const view={rows:[row],blockedRows:[]} as unknown as ArchivedStudyView;
 const extra={...view,rows:[{...row,equity:0,evBb:0,actionEvBb:[0,0]}]} as unknown as ArchivedStudyView;
 assert.equal(equalArchiveStrategy(view,extra),true);
 for(const bad of [{...row,combo:"AdAc"},{...row,allocation:[.4,.6]},{...row,compatibleMass:.6},{...row,availability:"unreachable"}]){
  assert.equal(equalArchiveStrategy(view,{...view,rows:[bad]} as unknown as ArchivedStudyView),false);
 }
 assert.equal(equalArchiveStrategy(view,{...view,rows:[]} as unknown as ArchivedStudyView),false);
});
test("recovery shelf only authorizes recoverable verified current storage contracts; cleanupPending retained; exact managed identity",()=>{
 const base={id:uuid,name:"Fixture",mode:"compact",frozenSourceSha256:identity,cleanupPending:false};
 const intent={profile:"policy-lossless-1",audit:"writer-and-index",qualityAudit:false};
 const m={id:uuid,manifestSha256:identity,board:["2c","7d","9h"],source:"Node Lock",profile:"fixed-policy-lazy/1",blocked:false};
 const c=inspectRecoveryCatalog([{...base,targetIntent:intent},{...base,cleanupPending:true,targetIntent:intent},{...base,targetIntent:undefined}],[{id:uuid,nodes:10,profile:"s3-valued-full/1",kind:"native-source"},{id:uuid,nodes:10,profile:"policy-lossless-1",kind:"written-candidate"}],m);
 assert.deepEqual(c.failures,[]);
 assert.deepEqual(c.cpu.map(canRestoreCpu),[true,false,false]);assert.deepEqual(c.gpu.map(canRestoreGpu),[false,true]);assert.equal(canRestorePublication(c.publication),true);
 assert.equal(canRestorePublication({...m,blocked:true}),false);
 assert.equal(canRestorePublication({...m,profile:"s3-valued-full/1"}),false);
 assert.deepEqual(inspectRecoveryCatalog({},null,{blocked:true,reason:"untrusted-publication-journal"}).failures,["CPU","GPU"]);
});

test("EQ-only response cannot claim full EV identity; strategy-only AI presentation need not trigger expensive automatic values",()=>{
 const f=JSON.parse(readFileSync(new URL("../fixtures/policy-ui/public-root-and-river.json",import.meta.url),"utf8")) as {rootStrategy:ArchivedStudyView;rootEquity:ArchivedStudyView;rootValues:ArchivedStudyView};
 assert.equal(automaticallyReadValues(f.rootStrategy,true,false),false);
 assert.equal(automaticallyReadValues(f.rootStrategy,true,true),true);
 const basic=loadedHarnessIdentity(f.rootStrategy),equity=loadedHarnessIdentity(f.rootEquity),full=loadedHarnessIdentity(f.rootValues);
 assert.equal(basic?.valueAvailability,"deferred");assert.deepEqual(equity,basic);
 assert.equal(full?.valueAvailability,"fixed-policy-ready");assert.equal(full?.evaluatorSha256,f.rootValues.study.evaluation?.evaluatorSha256);
});
