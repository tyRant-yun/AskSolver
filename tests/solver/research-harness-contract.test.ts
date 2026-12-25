import test from "node:test";
import assert from "node:assert/strict";
import {harnessNodeIdentity,harnessVersion,metricNumber,evidenceProjectionKey,presentationAck,turnAttempt,turnCheckpoint,harnessEvaluation,answerCoverage} from "../../contracts/research-harness.ts";
import {groupCoverage,rangeAnalyzeQuery,rangeContrastQuery,groupEvidence} from "../../contracts/research-matrix.ts";
const a="a".repeat(64),b="b".repeat(64),c="c".repeat(64);
const u="123e4567-e89b-42d3-a456-426614174000";
const identity=harnessNodeIdentity.parse({version:harnessVersion,studyId:a,path:[0,0,"2h"],seat:0,gameId:b,contextId:c,archiveKind:"policy-lossless-1",rootBoard:["Ah","Ks","8s"],board:["Ah","Ks","8s","2h"],kind:"decision",actor:0,actions:["check","bet-to:500"],scope:"complete-tree",encoding:"raw-average-fp32",valueAvailability:"deferred",evaluatorSha256:null});
const fail=(schema:any,x:any)=>assert.equal(schema.safeParse(x).success,false);
test("physical path, board, actor, menu and explicit value capability belong to the same immutable identity",()=>{
 fail(harnessNodeIdentity,{...identity,path:[0,0,"3h"]});fail(harnessNodeIdentity,{...identity,actions:["check","check"]});
 fail(harnessNodeIdentity,{...identity,actor:null});fail(harnessNodeIdentity,{...identity,archiveKind:"legacy-valued"});
 fail(harnessNodeIdentity,{...identity,valueAvailability:"fixed-policy-ready"});
 assert(harnessNodeIdentity.safeParse({...identity,valueAvailability:"fixed-policy-ready",evaluatorSha256:a}).success);
 fail(harnessNodeIdentity,{...identity,valueAvailability:"archived-ready"});
 assert(metricNumber.safeParse({state:"ready",value:0}).success);fail(metricNumber,{state:"deferred",value:0});fail(metricNumber,{state:"ready",value:null});
 const key={authorizationScopeSha256:a,identity,querySha256:b,classificationVersion:"classify-combo/1",projection:"exact"};
 assert(evidenceProjectionKey.safeParse(key).success);
 fail(evidenceProjectionKey,{...key,viewRevision:u});
});
test("bounded typed group queries distinguish flop-origin and current draws and never admit arbitrary predicates",()=>{
 const target={studyId:a,path:identity.path,seat:0};
 const left={id:"left",filter:{allOf:[{kind:"flush-draw",street:"flop-origin",draw:"backdoor",suit:"h"}]}};
 const right={id:"right",filter:{allOf:[{kind:"flush-draw",street:"current",draw:"direct",suit:"s"}]}};
 assert(rangeAnalyzeQuery.safeParse({...target,groups:[left,right]}).success);
 fail(rangeAnalyzeQuery,{...target,groups:[left,left]});fail(rangeAnalyzeQuery,{...target,groups:[{...left,filter:{allOf:[{kind:"script",source:"return true"}]}}]});
 assert(rangeContrastQuery.safeParse({...target,left,right,match:"same-ranks",matchedWeight:"common-min"}).success);
 fail(rangeContrastQuery,{...target,left,right,match:"none",matchedWeight:"common-min"});
 fail(rangeContrastQuery,{...target,left,right,otherPath:identity.path,match:"same-ranks",matchedWeight:"own-reach"});
});
test("coverage requires exact counting and does not turn absent or zero denominators into true zero means",()=>{
 const cov={physical:6,boardBlocked:1,legal:5,archivedLegal:4,absentLegal:1,positive:2,zeroReach:2,completeness:"incomplete",jointMass:0.5,observedRangeJointMass:2};
 assert(groupCoverage.safeParse(cov).success);fail(groupCoverage,{...cov,completeness:"exact"});fail(groupCoverage,{...cov,zeroReach:3});
 const unavailable={state:"absent",value:null},deferred={state:"deferred",value:null},zero={state:"ready",value:0};
 const g={id:"group",filter:{allOf:[]},coverage:{...cov,jointMass:0,positive:0,zeroReach:4},share:zero,evBb:unavailable,equity:unavailable,actions:[],samples:[]};
 assert(groupEvidence.safeParse(g).success);fail(groupEvidence,{...g,evBb:zero});
 assert(groupEvidence.safeParse({...g,evBb:deferred}).success);
});
test("actual ACK must match the full target, not merely board or hand",()=>{
 const target={identity,panel:"strategy",combo:"QsJs"};
 const ack={version:harnessVersion,turn:u,requestId:u,viewRevision:u,target,status:"rendered",actual:target};
 assert(presentationAck.safeParse(ack).success);fail(presentationAck,{...ack,actual:{...target,identity:{...identity,path:[1,0,"2h"]}}});
 fail(presentationAck,{...ack,actual:null});fail(presentationAck,{...ack,status:"stale"});
 fail(presentationAck,{...ack,target:{...target,combo:"AhQs"}});
});
test("recoverable terminal is bounded; cancel, revoke, stale, auth and unbudgeted synthesis cannot resume",()=>{
 const attempt={version:harnessVersion,conversation:u,turn:u,attempt:u,parentAttempt:null,state:"partial",failure:"provider-network-unknown-spend",authorizationScopeSha256:a,frozenIdentity:identity,viewRevision:u,coverage:{state:"partial",verified:[b],missing:["PROVIDER_INCOMPLETE"]},budget:null,evidence:[{receiptSha256:b,operation:"node.inspect",identity,querySha256:a,read:"authenticated"}],sideEffectIds:[],recovery:"explicit-continue"};
 assert(turnAttempt.safeParse(attempt).success);
 fail(turnAttempt,{...attempt,failure:"cancelled"});fail(turnAttempt,{...attempt,failure:"revoked"});fail(turnAttempt,{...attempt,failure:"provider-auth"});fail(turnAttempt,{...attempt,failure:"stale-context"});
 fail(turnAttempt,{...attempt,failure:"provider-empty",recovery:"one-shot-synthesis"});
 fail(turnAttempt,{...attempt,state:"complete"});fail(turnAttempt,{...attempt,sideEffectIds:[u,u]});
 fail(answerCoverage,{state:"complete",verified:[],missing:["MISSING_EV"]});
 const checkpoint={version:harnessVersion,attempt,question:"Why?",createdAtMs:1,expiresAtMs:10,publicAnswer:null,integritySha256:b};
 assert(turnCheckpoint.safeParse(checkpoint).success);fail(turnCheckpoint,{...checkpoint,rawProviderBody:{key:"secret"}});
 fail(turnCheckpoint,{...checkpoint,expiresAtMs:0});
 const evaluation={version:harnessVersion,productCommit:"a".repeat(40),coreCommit:"b".repeat(40),binarySha256:null,fixtureSha256:a,attempt:u,scenario:"test",provider:"scripted",evidenceSha256:[],acks:[],hardFailures:["incorrect board"],status:"passed",elapsedMs:0,budget:null};
 fail(harnessEvaluation,evaluation);
});
