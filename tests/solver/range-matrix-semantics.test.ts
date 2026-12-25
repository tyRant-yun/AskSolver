import test from "node:test";
import assert from "node:assert/strict";
import type {StudyNode,StudyRow} from "../../contracts/solver/offline-study.ts";
import {harnessVersion,harnessNodeIdentity} from "../../contracts/research-harness.ts";
import {rangeAnalyzeQuery,rangeContrastQuery} from "../../contracts/research-matrix.ts";
import {analyzeRange,contrastRange,readRangeSnapshot,type RangeSnapshot} from "../../runtime/research/range-matrix.ts";
import {bindEvidence} from "../../runtime/research/evidence.ts";
import {comboHand} from "../../src/modules/analysis/workbench-data.ts";
const id="a".repeat(64),gameId="b".repeat(64),contextId="c".repeat(64);
const board=["Ah","Ks","8s","2h"],path=[0,0,"2h"];
const node:StudyNode={gameId,path,board,kind:"decision",actor:0,actions:["check","bet-to:250","bet-to:600"],potBb:10,absoluteReach:.02,frequencies:[.4,.4,.2],ev:[1,9],eq:[.5,.5],eqr:[1,1]};
const identity=harnessNodeIdentity.parse({version:harnessVersion,studyId:id,gameId,contextId,seat:0,path,rootBoard:board.slice(0,3),board,kind:node.kind,actor:node.actor,actions:node.actions,scope:"complete-tree",archiveKind:"legacy-valued",encoding:"raw-average-fp32",valueAvailability:"archived-ready",evaluatorSha256:null});
const row=(combo:string,w:number,frequencies:number[]|null,ev:number|null,actionEv:(number|null)[]|null,extra:Partial<StudyRow>={}):StudyRow=>({combo,handClass:comboHand(combo),blocked:false,reach:w/2,opponentMass:2,jointMass:w,ev,eq:w>0?.2:null,eqr:w>0?.5:null,strategy:frequencies,actionEv,bestEvBb:null,actionLossBb:null,strategyLossBb:null,...extra});
const rows=[
 row("QsJs",2,[.5,.5,0],3,[2,4,7]),
 row("TsJs",1,[0,.5,.5],6,[1,8,4]),
 row("QhJh",1,[.3,.3,.4],5,[1,3,9]),
 row("ThJh",1e-7,[.2,.4,.4],1,[0,5,-2]),
 row("4s3s",0,null,null,null),
 row("AhJh",0,null,null,null,{blocked:true}),
];
const jointMass=rows.reduce((s,r)=>s+r.jointMass,0);
const snapshot:RangeSnapshot={identity,report:{node,seat:0,rows,jointMass},rootRelativeReach:.02,sourceLineReach:null,sourceQuality:"unknown",reads:1,cache:"read"};
const target={studyId:id,path,seat:0 as const};
const front={id:"front",filter:{allOf:[{kind:"flush-draw" as const,street:"flop-origin" as const,draw:"direct" as const,suit:"s" as const},{kind:"flush-draw" as const,street:"current" as const,draw:"direct" as const,suit:"s" as const}]}};
const back={id:"back",filter:{allOf:[{kind:"flush-draw" as const,street:"flop-origin" as const,draw:"backdoor" as const,suit:"h" as const},{kind:"flush-draw" as const,street:"current" as const,draw:"direct" as const,suit:"h" as const}]}};
const number=(m:{state:string;value:number|null})=>{assert.equal(m.state,"ready");return m.value!;};

test("joint weighted group frequency, whole-range contribution and two action EV denominators are independent",()=>{
 const q=rangeAnalyzeQuery.parse({...target,groups:[front,back],sampleLimit:4});
 const result=analyzeRange(q,snapshot);
 const g=result.groups[0];assert.equal(g.coverage.jointMass,3);assert.equal(g.coverage.positive,2);assert.equal(g.coverage.zeroReach,1);assert.equal(g.coverage.completeness,"incomplete");
 assert.equal(number(g.actions[1].conditionalFrequency),.5);
 assert.equal(number(g.actions[1].observedRangeContribution),1.5/jointMass);
 assert.equal(number(g.actions[1].fixedActionEvBb),16/3);
 assert.equal(number(g.actions[1].selectionConditionedEvBb),16/3);
 // A pure zero probability of action for one hand is not zero action EV.
 assert.equal(number(g.actions[2].fixedActionEvBb),6);
 assert.equal(number(g.actions[2].selectionConditionedEvBb),4);
 assert.equal(result.groups[1].coverage.positive,2);
 assert.equal(result.groups[1].coverage.jointMass,1+1e-7);
 assert.equal(result.proof.projection,"incomplete");
 assert.ok(result.groups[0].samples.some(s=>s.availability==="absent"&&s.jointMass===null));
 assert.deepEqual(bindEvidence("range.analyze",q,result),[{studyId:id,path,seat:0,combo:undefined}]);
 assert.throws(()=>bindEvidence("range.analyze",q,{...result,proof:{...result.proof,querySha256:"f".repeat(64)}}),/mismatch/i);
});
test("partial EV values never form a ready group-wide mean; matched contrast uses stated common mass",()=>{
 const r={...snapshot,report:{...snapshot.report,rows:rows.map(x=>x.combo==="TsJs"?{...x,actionEv:[1,null,4]}:x)}};
 const g=analyzeRange(rangeAnalyzeQuery.parse({...target,groups:[front]}),r).groups[0];
 assert.equal(g.actions[1].fixedActionEvBb.state,"absent");assert.equal(g.actions[1].selectionConditionedEvBb.state,"absent");
 assert.equal(number(g.actions[1].conditionalFrequency),.5);
 const q=rangeContrastQuery.parse({...target,left:front,right:back,match:"same-ranks-and-current-made",matchedWeight:"common-min"});
 const result=contrastRange(q,snapshot);
 assert.equal(result.matchedPairs,2);assert.equal(result.matchedLeftJointMass,1+1e-7);assert.equal(result.matchedRightJointMass,result.matchedLeftJointMass);
 assert.equal(result.relation,"same-node-descriptive-not-causal");
 assert.ok(number(result.matchedActions[2].delta)>0);
 assert.throws(()=>bindEvidence("range.contrast",q,{...result,matchedActions:[...result.matchedActions].reverse()}),/schema/i);
});
test("explicit physical selection distinguishes absent, zero, blocked and tiny positive; invalid row or stale snapshot rejected",()=>{
 const q=rangeAnalyzeQuery.parse({...target,groups:[{id:"physical",filter:{allOf:[{kind:"combos",combos:["AhJh","4s3s","ThJh","9d7d"]}]}}],sampleLimit:12});
 const g=analyzeRange(q,snapshot).groups[0];
 assert.deepEqual([g.coverage.boardBlocked,g.coverage.absentLegal,g.coverage.zeroReach,g.coverage.positive],[1,1,1,1]);
 assert.equal(g.coverage.jointMass,1e-7);
 assert.equal(g.samples.find(m=>m.availability==="blocked")?.jointMass,0);
 assert.equal(g.samples.find(m=>m.availability==="absent")?.jointMass,null);
 assert.throws(()=>analyzeRange({...q,path:[1,1,"2h"]},snapshot),/position/);
 assert.throws(()=>analyzeRange(q,{...snapshot,report:{...snapshot.report,rows:[...rows,rows[0]]}}),/consistent/);
 assert.throws(()=>analyzeRange(q,{...snapshot,report:{...snapshot.report,rows:rows.map((r,i)=>i? r:{...r,opponentMass:1})}}),/consistent/);
});
test("read uses one physical seat request, no implicit values; policy deferred preserves original strategy",async()=>{
 const q=rangeAnalyzeQuery.parse({...target,groups:[front]});
 const i=harnessNodeIdentity.parse({...identity,archiveKind:"policy-lossless-1",valueAvailability:"deferred"});
 const deferredRows=rows.map(x=>({...x,ev:null,eq:null,eqr:null,actionEv:null,bestEvBb:null,actionLossBb:null,strategyLossBb:null}));
 const requested:any[]=[];
 const read=async(...args:any[])=>{requested.push(args);return {observation:{...node,studyId:id,harnessIdentity:i,sourceLineReach:null},report:{...snapshot.report,rows:deferredRows}}};
 const s=await readRangeSnapshot(q,read);
 assert.equal(requested.length,1);assert.equal(requested[0][4],false);
 const g=analyzeRange(q,s).groups[0];assert.equal(g.evBb.state,"deferred");assert.equal(g.actions[1].fixedActionEvBb.state,"deferred");assert.equal(number(g.actions[1].conditionalFrequency),.5);
 await assert.rejects(()=>readRangeSnapshot({...q,includeValues:true},read),/position/);
 const abort=new AbortController();abort.abort();
 await assert.rejects(()=>readRangeSnapshot(q,read,undefined,abort.signal),/cancelled/);
});
