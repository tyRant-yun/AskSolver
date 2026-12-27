import { policyMetricIssue, policyIssueText, policyLimitText, fixedPolicyLimit } from "../../src/modules/analysis/policy-metric-issue.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source.ts";
import { automaticallyReadValues,completePolicyEquity,completePolicyValues,equalArchiveStrategy } from "../../src/modules/analysis/archive-query.ts";
import { loadedHarnessIdentity } from "../../src/modules/analysis/presentation.ts";
import { readFileSync } from "node:fs";
import { mayReadSelectedPolicyValues,shouldAutoStartRoot,validateRootPolicyEvaluation } from "../../src/modules/analysis/policy-evaluation-client.ts";
import { inspectRecoveryCatalog,canRestoreCpu,canRestoreGpu,canRestorePublication,published } from "../../src/modules/analysis/study-recovery-contract.ts";
const identity="a".repeat(64),jobId="b".repeat(32),evaluatorSha256="c".repeat(64),uuid="71d602b9-12bb-4ee3-a028-4f17b1466a01";
const idle={status:"idle",archiveSha256:identity,physicalPath:[],jobId:null,evaluatorSha256:null,bankProgress:{completed:0,total:0},readiness:{equity:"deferred",ev:"deferred","action-ev":"deferred"},error:null};
test("automatic current-root EV waits for the shared job and never overrides pause or cancel",()=>{
  for(const status of [undefined,"idle","queued","running","paused","cancelled","evicted","resource-limit","error"] as const){
    assert.equal(mayReadSelectedPolicyValues(true,true,status),false);
    assert.equal(mayReadSelectedPolicyValues(false,true,status),true);
    assert.equal(mayReadSelectedPolicyValues(true,false,status),true);
  }
  assert.equal(mayReadSelectedPolicyValues(true,true,"complete"),true);
});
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

test("one invalid recovery record cannot hide another or turn a retained source into a clean open",()=>{
 const unavailable={id:uuid,kind:"unavailable",reason:"source-version"};
 const gpu={id:uuid,nodes:10,profile:"policy-lossless-1",kind:"written-candidate"};
 const c=inspectRecoveryCatalog([unavailable,{}],[{},gpu,unavailable],null);
 assert.deepEqual(c.failures,["CPU","GPU"]);
 assert.deepEqual(c.cpu.map(canRestoreCpu),[false]);
 assert.deepEqual(c.gpu.map(canRestoreGpu),[true,false]);
 const reply={study:identity,cleanupPending:true,status:"registered-open-failed"};
 assert.deepEqual(published.parse(reply),reply);
});

test("EQ-only response cannot claim full EV identity; strategy-only AI presentation need not trigger expensive automatic values",()=>{
 const f=JSON.parse(readFileSync(new URL("../fixtures/policy-ui/public-root-and-river.json",import.meta.url),"utf8")) as {rootStrategy:ArchivedStudyView;rootEquity:ArchivedStudyView;rootValues:ArchivedStudyView};
 assert.equal(automaticallyReadValues(f.rootStrategy,true,false),false);
 assert.equal(automaticallyReadValues(f.rootStrategy,true,true),true);
 const basic=loadedHarnessIdentity(f.rootStrategy),equity=loadedHarnessIdentity(f.rootEquity),full=loadedHarnessIdentity(f.rootValues);
 assert.equal(basic?.valueAvailability,"deferred");assert.deepEqual(equity,basic);
 assert.equal(full?.valueAvailability,"fixed-policy-ready");assert.equal(full?.evaluatorSha256,f.rootValues.study.evaluation?.evaluatorSha256);
});

test("policy EQ needs finite values on all positive joint rows including tiny weights",()=>{
  const row={combo:"AsAh",hand:"AA",ownReachWeight:.8,compatibleMass:.7,conditionalProbability:1,availability:"available" as const,
    allocation:[.3,.7],equity:0,evBb:null,actionEvBb:null};
  const blocked={...row,combo:"AdKh",equity:null,compatibleMass:0,conditionalProbability:0};
  assert.equal(completePolicyEquity({rows:[row,blocked]}),true);
  for(const equity of [null,NaN,Infinity,-1e-6,1.01]) {
    const tiny={...row,combo:"KcJd",equity,conditionalProbability:1e-12,compatibleMass:7e-13};
    assert.equal(completePolicyEquity({rows:[row,tiny,blocked]}),false);
  }
});

test("joint reach and finite positive-row EV, including every legal action, gate readiness",()=>{
  const f=JSON.parse(readFileSync(new URL("../fixtures/policy-ui/public-root-and-river.json",import.meta.url),"utf8")) as {rootStrategy:ArchivedStudyView;rootValues:ArchivedStudyView};
  const source=f.rootStrategy;
  assert.equal(automaticallyReadValues({...source,kind:"chance"}),false);
  const empty={...source,rows:source.rows!.map(row=>({...row,compatibleMass:0,conditionalProbability:null}))};
  assert.equal(automaticallyReadValues(empty),false);
  assert.equal(completePolicyValues(empty),false);
  assert.equal(completePolicyValues(f.rootValues),true);
  const row=f.rootValues.rows!.find(r=>r.compatibleMass>0)!;
  for(const patch of [{evBb:null},{actionEvBb:null},{actionEvBb:[NaN]},{actionEvBb:[]}]){
    assert.equal(completePolicyValues({...f.rootValues,rows:[{...row,...patch}]}),false);
  }
  assert.equal(completePolicyValues({...f.rootValues,player:1,rows:[{...row,evBb:0,allocation:null,actionEvBb:null}]}),true);
  assert.equal(completePolicyValues({...f.rootValues,rows:[{...row,compatibleMass:1e-20,evBb:0}]}),true);
});

test("irreducible work suggests a deeper physical node and never presents a fictitious memory failure",()=>{
  const detail={unit:"cells",stage:"river",group:2,widths:[3,5],required:139,limit:138,
    actionSlots:43,nodes:12,visits:1,partial:true} as const;
  for(const en of [true,false]){
    const msg=policyLimitText({...detail,widths:[3,5]},en);
    assert.match(msg,/139/);assert.match(msg,/138/);assert.match(msg,/至少|at least/i);
    assert.match(msg,/river|河牌/i);assert.doesNotMatch(msg,/memory|内存/);
    assert.match(policyIssueText("VALUE_LIMIT_GROUP_CELLS",en),/下游|later|deeper/i);
  }
  for(const code of ["VALUE_LIMIT_GROUP_CELLS","VALUE_LIMIT_TOTAL_CELLS","VALUE_LIMIT_RESULT"])assert.ok(fixedPolicyLimit(code));
  for(const code of ["VALUE_RESOURCE_LIMIT","VALUE_LIMIT_HOST","VALUE_ALLOCATION_FAILED","BUSY"])assert.ok(!fixedPolicyLimit(code));
});

test("generic budget, explicit resource gates, host errors and recoverable failures stay distinct",()=>{
  const code="POLICY_VALUE_RESOURCE_LIMIT";
  const reasonList=["VALUE_RESOURCE_LIMIT","VALUE_LIMIT_WORKSPACE","VALUE_LIMIT_GROUP_CELLS",
    "VALUE_LIMIT_TOTAL_CELLS","VALUE_LIMIT_FRONTIER","VALUE_LIMIT_HOST","VALUE_LIMIT_RESULT","VALUE_ALLOCATION_FAILED"];
  const reasons=reasonList.map(reason=>policyMetricIssue({code,reason}));
  assert.deepEqual(reasons,reasonList);
  for (const en of [false,true]) {
    const descriptions=reasons.map(reason=>policyIssueText(reason,en));
    assert.equal(new Set(descriptions).size,reasons.length);
    assert.doesNotMatch(descriptions[0],/内存|memory/i);
    assert.match(descriptions.at(-1)!,/内存分配|allocation/i);
  }
  for (const reason of [undefined,"constructor","unknown details","VALUE_READ_FAILED"])
    assert.equal(policyMetricIssue({code,reason}),"VALUE_RESOURCE_LIMIT");
  for (const code of ["BUSY","POLICY_VALUE_EVICTED","POLICY_VALUE_TIMEOUT","POLICY_VALUE_CANCELLED"])
    assert.equal(policyMetricIssue({code,reason:"VALUE_LIMIT_HOST"}),code);
  for (const reason of ["VALUE_HOST_SAMPLE_FAILED","VALUE_READ_FAILED"])
    assert.equal(policyMetricIssue({code:"POLICY_VALUE_UNAVAILABLE",reason}),reason);
  assert.equal(policyMetricIssue({code:"POLICY_EQUITY_UNAVAILABLE",reason:"VALUE_LIMIT_HOST"}),"ARCHIVE_VALUE_UNAVAILABLE");
  assert.equal(policyMetricIssue({code:"unexpected",reason:"VALUE_ALLOCATION_FAILED"}),"ARCHIVE_VALUE_UNAVAILABLE");
});
