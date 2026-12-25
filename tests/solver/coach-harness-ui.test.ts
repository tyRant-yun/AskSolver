import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {harnessDenominatorValues,harnessNodeIdentity,turnAttempt} from "../../contracts/research-harness.ts";
import {coachEvidenceEvent,confirmedCoachEvidence} from "../../contracts/research-coach.ts";
import {canRecover,acceptAttempt,recoverableTurn,isGroupSource} from "../../src/modules/analysis/agent-recovery.ts";
import {coachInstructions,coachEvidenceGuidance} from "../../runtime/research/coach-instructions.ts";
import {knowledgeContext} from "../../runtime/research/knowledge-context.ts";
const sha=(s:string)=>s.repeat(64), turn=randomUUID(), conversation=randomUUID(), attemptId=randomUUID();
const identity=harnessNodeIdentity.parse({
 version:"asksolver-harness/1",studyId:sha("a"),gameId:sha("b"),contextId:sha("c"),
 path:[0,0,"9s"],seat:0,rootBoard:["2c","7d","Jh"],board:["2c","7d","Jh","9s"],
 archiveKind:"legacy-valued",kind:"decision",actor:0,actions:["check","bet-to:250"],
 scope:"complete-tree",encoding:"fixture",valueAvailability:"archived-ready",evaluatorSha256:null,
});
const ref={receiptSha256:sha("d"),operation:"range.analyze",identity,querySha256:sha("e"),read:"authenticated"};
const proof={identity,querySha256:ref.querySha256,projection:"exact",classificationVersion:"fixture/1",denominators:harnessDenominatorValues,sourceQuality:"unmet",reads:1,cache:"read"};
const metric={state:"ready",value:0.5}, missing={state:"absent",value:null};
const group={id:"pair",filter:{allOf:[]},coverage:{physical:3,boardBlocked:1,legal:2,archivedLegal:2,absentLegal:0,positive:1,zeroReach:1,completeness:"exact",jointMass:1,observedRangeJointMass:2},share:metric,evBb:metric,equity:metric,
 actions:identity.actions.map(action=>({action,conditionalFrequency:metric,observedRangeContribution:{state:"ready",value:0.25},fixedActionEvBb:metric,selectionConditionedEvBb:metric,selectedJointMass:0.5})),samples:[]};
const raw={type:"coach-evidence",turn,ref,data:{version:"asksolver-harness/1",proof,rootRelativeReach:0.2,sourceLineReach:null,groups:[group]}};
const event=coachEvidenceEvent.parse(raw);
const running=turnAttempt.parse({version:"asksolver-harness/1",conversation,turn,attempt:attemptId,parentAttempt:null,
 state:"running",failure:"none",authorizationScopeSha256:sha("f"),frozenIdentity:identity,viewRevision:null,
 coverage:{state:"unanswered",verified:[],missing:["ANSWER"]},budget:null,evidence:[],sideEffectIds:[],recovery:"none"});
const partial=turnAttempt.parse({...running,state:"partial",failure:"provider-empty",coverage:{state:"partial",verified:[ref.receiptSha256],missing:["ANSWER"]},evidence:[ref],recovery:"explicit-continue"});
const focus={studyId:identity.studyId,path:identity.path,seat:0 as const,panel:"strategy" as const,combo:"AcAd"};
test("only a terminal same-turn authenticated receipt may be shown; duplicate and stale proofs rejected",()=>{
 assert.deepEqual(confirmedCoachEvidence([event],running),[]);
 assert.deepEqual(confirmedCoachEvidence([event,event],partial),[event]);
 assert.deepEqual(confirmedCoachEvidence([event],{...partial,turn:randomUUID()}),[]);
 assert.deepEqual(confirmedCoachEvidence([event],{...partial,coverage:{...partial.coverage,verified:[]}}),[]);
 assert.deepEqual(confirmedCoachEvidence([event],{...partial,evidence:[]}),[]);
 assert.deepEqual(confirmedCoachEvidence([event],{...partial,state:"cancelled",failure:"cancelled",recovery:"none"}),[]);
 for(const mutation of [{ref:{...ref,querySha256:sha("f")}},{ref:{...ref,operation:"combo.inspect"}},{ref:{...ref,identity:{...identity,studyId:sha("f")}}},{ref:{...ref,read:"verified-reuse"}}])
  assert.equal(coachEvidenceEvent.safeParse({...raw,...mutation}).success,false);
});
test("missing metric is not zero, group empty denominator rejects ready mean",()=>{
 const zero={...group,coverage:{...group.coverage,jointMass:0,positive:0,zeroReach:2},evBb:missing,equity:missing,actions:group.actions.map(a=>({...a,conditionalFrequency:missing,fixedActionEvBb:missing,selectionConditionedEvBb:missing}))};
 assert.equal(coachEvidenceEvent.safeParse({...raw,data:{...raw.data,groups:[zero]}}).success,true);
 assert.equal(coachEvidenceEvent.safeParse({...raw,data:{...raw.data,groups:[{...zero,evBb:{state:"ready",value:0}}]}}).success,false);
});
test("source and original recovery focus must exactly match",()=>{
 const row=recoverableTurn.parse({attempt:partial,question:"Why does this pair bet?",createdAtMs:10,expiresAtMs:1000,focus,selection:{combo:"AhAd",seat:0}});
 assert.equal(canRecover(row,focus,conversation,100),true);
 assert.equal(isGroupSource(focus,identity),true);
 assert.equal(isGroupSource({...focus,panel:"ev"},identity),false);
 assert.equal(isGroupSource({...focus,path:[0,0,"8s"]},identity),false);
 assert.equal(canRecover(row,{...focus,combo:"2d2h"},conversation,100),false);
 assert.equal(canRecover(row,null,conversation,100),false);
 assert.equal(canRecover(row,focus,conversation,1000),false);
 assert.equal(canRecover(row,focus,randomUUID(),100),false);
});
test("attempt event cannot mix same conversation's different turn or parent",()=>{
 assert.equal(acceptAttempt(undefined,running,turn,{conversation}),running);
 assert.equal(acceptAttempt(running,partial,turn,{conversation}),partial);
 assert.throws(()=>acceptAttempt(undefined,partial,turn,{conversation}));
 assert.throws(()=>acceptAttempt(running,{...partial,attempt:randomUUID()},turn,{conversation}));
 assert.throws(()=>acceptAttempt(partial,partial,turn,{conversation}));
 assert.throws(()=>acceptAttempt(undefined,running,turn,{conversation,parentAttempt:randomUUID()}));
});
test("missing local theory does not erase verified facts, but explicit knowledge remains unavailable",async()=>{
 const unavailable=async()=>({ok:false as const,code:"KNOWLEDGE_UNAVAILABLE" as const,message:"fixture"});
 const k=knowledgeContext("Why does my range bet more here?",{focus:{...focus},verifiedSolver:true});
 await k.prefetch(unavailable);assert.equal(k.blocked(),false);
 assert.match(k.disclose("Verified strategy"),/Verified strategy/);
 const strict=knowledgeContext("Why does my range bet more here?",{focus:{panel:"strategy"}});
 await strict.prefetch(unavailable);assert.equal(strict.blocked(),true);
 const words=coachInstructions();for(const term of ["range.analyze","range.contrast","compatible joint mass","causal","global solver target","view acknowledgment","model cost"])assert(words.includes(term));
});

test("coach contribution, conditional probability, EV and size keep different denominators and stale scope",()=>{
  const hint=(kind:Parameters<typeof coachEvidenceGuidance>[0]["kind"],source:Parameters<typeof coachEvidenceGuidance>[0]["source"]="current")=>coachEvidenceGuidance({kind,source});
  assert.match(hint("group-frequency-contribution"),/observedRangeContribution.*conditionalFrequency.*never bb/);
  assert.match(hint("group-frequency-contribution"),/nonoverlapping groups.*observed-only/);
  assert.match(hint("group-frequency-contribution","changed"),/Do not transfer prior numbers/);
  assert.match(hint("group-comparison"),/common-min weights.*not causal/);
  assert.match(hint("chip-amount"),/explicit chip.*bet size/);
  assert.match(hint("action-ev"),/EV in bb.*Missing\/deferred/);
  assert.match(hint("theory"),/without requiring new solver calculations/);
  assert.match(hint("ambiguous","unconfirmed"),/one concise clarification/);
});
test("a frequency-contribution numeric follow-up does not initiate unnecessary theory retrieval",async()=>{
  const history=[{question:"这面 A♥ K♠ 8♠ 转 2♥，为什么有些翻牌就听花的牌反而下注没那么多？先按两类范围看。",context:""}];
  const q=knowledgeContext("那两类牌总共贡献了多少大注？不是只看每类下注比例。",{history,focus,verifiedSolver:true});
  await q.prefetch(async()=>{throw Error("direct contribution question does not need theory prefetch");});
  assert.equal(q.requested,false);
});
