import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {harnessNodeIdentity,presentationAck,presentationTarget} from "../../contracts/research-harness.ts";
import type {OfflineTurnView} from "../../contracts/solver/offline-turn-source.ts";
import {loadedHarnessIdentity,actualPresentation,matchesPresentation,matchesProofFocus,target} from "../../src/modules/analysis/presentation.ts";
import {acceptPresentationAck} from "../../src/modules/analysis/agent-recovery.ts";
const sha=(c:string)=>c.repeat(64);
const view={
 nonterminalEv:"ARCHIVED",identity:sha("a"),key:"study-"+sha("a"),path:[0,0,11],
 player:0,actor:0,kind:"decision",publicBoard:["2c","7d","Jh","9s"],menu:[{}],
 study:{gameId:sha("b"),contextId:sha("c"),scope:"complete-tree",path:[0,0,"9s"],
  actions:["check"],lockReference:{encoding:"raw-average-fp32"},profile:"fixed-policy-lazy/1",valueStatus:"deferred"},
 rows:[{combo:"AcAd",availability:"available",conditionalProbability:0.5}],
} as unknown as OfflineTurnView;
const identity=harnessNodeIdentity.parse({
 version:"asksolver-harness/1",studyId:sha("a"),gameId:sha("b"),contextId:sha("c"),archiveKind:"policy-lossless-1",
 rootBoard:["2c","7d","Jh"],board:["2c","7d","Jh","9s"],path:[0,0,"9s"],seat:0,kind:"decision",
 actor:0,actions:["check"],scope:"complete-tree",encoding:"raw-average-fp32",valueAvailability:"deferred",evaluatorSha256:null,
});
const expected=presentationTarget.parse({identity,panel:"strategy",combo:"AcAd"});
const command=target.parse({id:randomUUID(),study:"study-"+sha("a"),initialPath:"0.0.11",seat:0,panel:"strategy",combo:"AcAd",proofTarget:expected});
const f={studyId:identity.studyId,path:identity.path,seat:0 as const,panel:"strategy" as const,combo:"AcAd"};
test("policy chance support cannot authorize EV attribution or the reverse",()=>{
 const v=view as Extract<OfflineTurnView,{nonterminalEv:"ARCHIVED"}>;
 const target={id:randomUUID(),study:v.key,initialPath:"0.0.11"};
 const study={...v.study,reports:true,valueStatus:"ready" as const,reportCapabilities:{chance:true,contributions:false,evBreakdown:false}};
 assert.equal(matchesPresentation({...v,study},{...target,panel:"ev"}),false);
 const chance={...v,kind:"chance" as const,actor:null,study};
 assert.equal(matchesPresentation(chance,{...target,panel:"report"}),true);
 const legacy={...study,reportCapabilities:{chance:false,evBreakdown:true,contributions:true}};
 assert.equal(matchesPresentation({...chance,study:legacy},{...target,panel:"report"}),false);
 assert.equal(matchesPresentation({...v,study:legacy},{...target,panel:"ev"}),true);
});
test("derive exact identity independently from loaded archive, not renderer command",()=>{
 const observed=loadedHarnessIdentity(view);
 assert.deepEqual(observed,identity);
 assert.notEqual(observed,expected.identity);
 const rendered=actualPresentation(expected,observed,{panel:"strategy",combo:"AcAd"});
 assert.deepEqual(rendered,expected);assert.notEqual(rendered,expected);
 assert.equal(matchesPresentation(view,command),true);
 assert.equal(matchesProofFocus(f,rendered!),true);
 assert.equal(matchesProofFocus({...f,path:[0,0,"8s"]},rendered!),false);
 assert.equal(matchesProofFocus({...f,panel:"ev"},rendered!),false);
});
test("decline proof when loaded archive/path/board/encoding/value status differs",()=>{
 const v=view as Extract<OfflineTurnView,{nonterminalEv:"ARCHIVED"}>;
 for(const changed of [
  {...v,identity:sha("d")},
  {...v,study:{...v.study,gameId:sha("d")}},
  {...v,study:{...v.study,contextId:sha("d")}},
  {...v,study:{...v.study,path:[0,0,"8s"]}},
  {...v,publicBoard:["2c","7d","Jh","8s"]},
  {...v,study:{...v.study,lockReference:{...v.study.lockReference!,encoding:"unknown"}}},
  {...v,study:{...v.study,actions:["bet-to:200"]}},
  {...v,study:{...v.study,valueStatus:"ready" as const}},
  {...v,player:1 as const},
 ])assert.equal(matchesPresentation(changed,command),false);
 assert.equal(actualPresentation(expected,loadedHarnessIdentity(view),{panel:"strategy",combo:"AsAh"}),undefined);
 assert.equal(actualPresentation(expected,loadedHarnessIdentity(view),{panel:"strategy"}),undefined);
 assert.equal(actualPresentation({...expected,querySha256:sha("d")},loadedHarnessIdentity(view),{panel:"strategy",combo:"AcAd"}),undefined);
 assert.equal(target.safeParse({...command,combo:"AsAh"}).success,false);
});
test("typed ACK cannot assert rendered without actual matched positive render, or reuse a revision",()=>{
 const turn=randomUUID(),requestId=command.id,viewRevision=randomUUID();
 const receipt=presentationAck.parse({version:"asksolver-harness/1",turn,requestId,viewRevision,target:expected,actual:expected,status:"rendered"});
 const pending={target:expected,actual:expected};
 assert.equal(acceptPresentationAck(receipt,turn,pending,new Set()),receipt);
 assert.throws(()=>acceptPresentationAck(receipt,turn,undefined,new Set()));
 assert.throws(()=>acceptPresentationAck(receipt,turn,{...pending,actual:null},new Set()));
 assert.throws(()=>acceptPresentationAck(receipt,turn,pending,new Set([viewRevision])));
 assert.throws(()=>acceptPresentationAck(receipt,randomUUID(),pending,new Set()));
 const negative=presentationAck.parse({...receipt,status:"stale",actual:null});
 assert.equal(acceptPresentationAck(negative,turn,{...pending,actual:null},new Set()),negative);
});
