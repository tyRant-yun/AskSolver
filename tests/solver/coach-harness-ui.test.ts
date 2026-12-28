import {history,restore,savedTurns,type Turn} from "../../src/modules/analysis/agent-history.ts";
import {savedTurn} from "../../contracts/research-notebook.ts";
import {coachStepEvent} from "../../src/modules/analysis/coach-steps.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {harnessDenominatorValues,harnessNodeIdentity,turnAttempt} from "../../contracts/research-harness.ts";
import {coachEvidenceEvent,confirmedCoachEvidence} from "../../contracts/research-coach.ts";
import {canRecover,acceptAttempt,recoverableTurn,isGroupSource} from "../../src/modules/analysis/agent-recovery.ts";
import {coachInstructions,coachEvidenceGuidance} from "../../runtime/research/coach-instructions.ts";
import {groupRequirements,needsGroupStrategy} from "../../runtime/research/coach-group-requirements.ts";
import {knowledgeContext} from "../../runtime/research/knowledge-context.ts";
import {requestedValueLine,valuePolicy} from "../../runtime/research/coach-value-policy.ts";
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
test("explicit runout EV must stay on an inspected descendant with matching card and physical hand",()=>{
 const root={...identity,path:[],board:identity.rootBoard,valueAvailability:"stored-deferred" as const};
 const ask=(t:typeof identity|undefined,question="转牌9♠，这手7♠7♥过牌的EV构成",combo="7h7s")=>
   requestedValueLine(question,root,t,combo,"7s7h",0);
 assert.ok(ask(identity));
 const policy={archiveKind:"policy-lossless-1" as const,valueAvailability:"deferred" as const};
 assert.ok(requestedValueLine("转牌9s",{...root,...policy},{...identity,...policy},"7s7h","7h7s",0));
 assert.ok(ask(identity,"turn 9s, EV of 7s7h"));
 assert.ok(!ask(undefined));
 assert.ok(!ask({...identity,studyId:sha("f")}));
 assert.ok(!ask({...identity,actor:1}));
 assert.ok(!ask({...identity,archiveKind:"policy-lossless-1",valueAvailability:"deferred"}));
 assert.ok(!ask(identity,"这手EV"));
 assert.ok(!ask(identity,"转牌9♥，这手7♠7♥的EV"));
 assert.ok(!ask(identity,undefined,"4h4d"));
 assert.ok(!requestedValueLine("转牌9s",{...root,path:[1]},identity,"7h7s","7s7h",0));
});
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
 assert.equal(isGroupSource(focus,identity,"composition"),false);
 assert.equal(isGroupSource({...focus,panel:"composition"},identity,"composition"),true);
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

test("an absent optional filter supplies no rate without invalidating a different observed group", () => {
  const seen = {...group, filter:{allOf:[{kind:"hand-class",hands:["99"]}]}};
  const absent = {
    ...group, id:"absent", filter:{allOf:[{kind:"hand-class",hands:["88"]}]},
    coverage:{...group.coverage, archivedLegal:0, absentLegal:2, positive:0, zeroReach:0, completeness:"incomplete", jointMass:0},
    share:missing, evBb:missing, equity:missing,
    actions:group.actions.map(a=>({...a, selectedJointMass:0, conditionalFrequency:missing,
      observedRangeContribution:missing, fixedActionEvBb:missing, selectionConditionedEvBb:missing})),
  };
  function gaps(question:string, groups:unknown[]) {
    const req = groupRequirements(question, valuePolicy(question));
    req.observe(coachEvidenceEvent.parse({...raw,data:{...raw.data,proof:{...proof,projection:"incomplete"},groups}}));
    return req.missing();
  }
  const ask="哪些牌适合诈唬？打开策略分组。";
  assert.deepEqual(gaps(ask,[seen,absent]),[]);
  assert.deepEqual(gaps(ask,[absent]),["GROUP_EVIDENCE_UNAVAILABLE"]);
  assert.deepEqual(gaps(ask,[group,absent]),["GROUP_EVIDENCE_UNAVAILABLE"]);
  assert.deepEqual(gaps("对比两组下注频率",[seen,absent]),["GROUP_EVIDENCE_UNAVAILABLE"]);
  assert.deepEqual(gaps("对比两组下注频率和各组EV",[seen,absent]),["GROUP_EVIDENCE_UNAVAILABLE","GROUP_VALUES_UNAVAILABLE"]);
});

test("a filtered group needs its own values, including ready zero, and comparisons need both groups",()=>{
  function gaps(question:string, groups:unknown[]){
    const requirements=groupRequirements(question,valuePolicy(question));
    requirements.observe(coachEvidenceEvent.parse({...raw,data:{...raw.data,groups}}));
    return requirements.missing();
  }
  const first={...group,filter:{allOf:[{kind:"hand-class",hands:["99"]}]},evBb:{state:"ready",value:0}};
  const second={...first,id:"other",filter:{allOf:[{kind:"hand-class",hands:["88"]}]}};
  const ask="对比分组下注频率和各组EV";
  assert.deepEqual(gaps(ask,[first,second]),[]);
  assert.deepEqual(gaps(ask,[first,{...second,evBb:missing}]),["GROUP_VALUES_UNAVAILABLE"]);
  const separate=groupRequirements(ask,valuePolicy(ask));
  separate.observe(coachEvidenceEvent.parse({...raw,data:{...raw.data,groups:[first]}}));
  separate.observe(coachEvidenceEvent.parse({...raw,data:{...raw.data,rootRelativeReach:.1,groups:[second]}}));
  assert.deepEqual(separate.missing(),["GROUP_EVIDENCE_UNAVAILABLE","GROUP_VALUES_UNAVAILABLE"]);
  separate.observe(coachEvidenceEvent.parse({...raw,data:{...raw.data,groups:[second]}}));
  assert.deepEqual(separate.missing(),[]);
  for(const groups of [[first],[first,{...first,id:"same"}],[first,{...second,filter:{allOf:[{kind:"combos",combos:["8c8s"]}]}}]]){
    assert.deepEqual(gaps(ask,groups),["GROUP_EVIDENCE_UNAVAILABLE","GROUP_VALUES_UNAVAILABLE"]);
  }
});

test("grouped play needs strategy evidence while navigation and theory alone do not",()=>{
  for(const q of ["这里哪些牌适合诈唬？打开策略分组。","过牌后按分组查跟注频率","Which groups bet here?"])
    assert.ok(needsGroupStrategy(q),q);
  for(const q of ["打开策略分组","只讲理论，如何按分组选择诈唬？","为什么这里过牌？不要看分组。","Just open the betting groups"])
    assert.ok(!needsGroupStrategy(q),q);
  const words=coachInstructions();
  for(const term of ["positive/legal","conditionalFrequency","weighted outcome contributions",
    "showdown win rate","no-further-investment","earlier bets","Different hands","response node",
    "never infer call frequencies","upstream play","without confirmation"])
    assert.ok(words.includes(term),term);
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

test("a notebook reopens exact bounded readings, not turn permissions or pending approvals",()=>{
 const fact=coachStepEvent.parse({type:"coach-step",turn,attempt:attemptId,ref:{...ref,operation:"range.report",receiptSha256:sha("3")},
   potBb:7.25,absoluteReach:0.00321,frequencies:[0.75,0.25],quality:"unmet",range:{positiveClasses:3,jointMass:1.7567}});
 const end=turnAttempt.parse({...partial,coverage:{...partial.coverage,verified:[ref.receiptSha256,fact.ref.receiptSha256]},evidence:[event.ref,fact.ref]});
 const record: Turn={
  id:9,question:"为什么下注？转牌少诈唬一半只是我的假设。",snapshot:"9s",steps:[],source:"test",location:"",attempt:end,
  verifiedSteps:[fact,{...fact,attempt:randomUUID(),potBb:12}],coachEvidence:[event],
  outcome:{answer:"No conclusion yet",context:"提问时 "+JSON.stringify(focus)+"\n最后定位 "+JSON.stringify(focus)}
 };
 const first=savedTurn.parse(savedTurns([record])[0]);
 const stored=JSON.stringify(first);
 assert.ok(!stored.includes(attemptId)&&!stored.includes(end.authorizationScopeSha256)&&!stored.includes(conversation));
 const copy=restore(first,1);
 assert.equal(copy.attempt,undefined);
 assert.equal(copy.archive?.facts.length,1);
 assert.equal(copy.archive?.facts[0].range?.jointMass,1.7567);
 assert.deepEqual(copy.archive?.facts[0].frequencies,[0.75,0.25]);
 assert.equal(copy.archive?.groups[0].data.proof.denominators.ev,"display-bb");
 assert.equal(copy.archive?.groups[0].data.proof.sourceQuality,"unmet");
 assert.deepEqual(copy.archive?.missing,["ANSWER"]);
 assert.deepEqual(savedTurn.parse(savedTurns([copy])[0]),first);
 const turns=Array.from({length:99},(_,i)=>({...record,id:i+2,question:"追问"+i,attempt:undefined,verifiedSteps:[],coachEvidence:[]}));
 const compact=history([copy,...turns]);
 assert.equal(compact.history.length,8);
 assert.ok(compact.digest&&compact.digest.length<=5500);
 assert.match(compact.digest,/少诈唬一半/);
 assert.match(compact.digest,/ANSWER/);
 assert.ok(compact.digest.includes(fact.ref.receiptSha256));
 assert.doesNotMatch(compact.digest,/1\.7567|7\.25|No conclusion/);
 for(const attempt of [running,{...end,failure:"revoked" as const},{...end,coverage:{...end.coverage,verified:[]}}]){
   const invalid=savedTurns([{...record,attempt}])[0];
   assert(!invalid.archive?.facts.length&&!invalid.archive?.groups.length);
 }
});
test("library research cannot become current-study history when both endpoints stayed on the same node",()=>{
 const current:Turn={id:1,question:"safe",snapshot:"9s",steps:[],source:"test",location:"",originAccess:"current",
  outcome:{answer:"safe",context:"提问时 "+JSON.stringify(focus)+"\n最后定位 "+JSON.stringify(focus)}};
 const other:Turn={...current,id:2,originAccess:"library",question:"CROSS_STUDY",outcome:{...current.outcome!,answer:"OTHER_PRIVATE"}};
 const full=savedTurns([current,other,current]).map((t,i)=>restore(savedTurn.parse(t),i));
 assert.doesNotMatch(JSON.stringify(history(full,{read:"current",plans:false})),/CROSS_STUDY|OTHER_PRIVATE/);
 assert.equal(history(full,{read:"current",plans:false}).history.length,1);
 assert.match(JSON.stringify(history(full,{read:"library",plans:false})),/CROSS_STUDY/);
});
