import test from "node:test";
import assert from "node:assert/strict";
import {allCombos,handClasses} from "../../src/modules/study/domain.ts";
import {weightedCombos} from "../../src/modules/analysis/range-builder-model.ts";
import {emptyLine,commitReactionSplit,continuingRange} from "../../src/modules/analysis/range-studio-profile.ts";
import {heuristicCurves,allocateScoreMass,splitScoredMass,fittedCurves,handFeatures,featureNames,rangeModelVersion,replayExactReaction,validateModelContext,type RangeModelContext,type HandCurve,type CalibrationProfile} from "../../src/modules/analysis/range-studio-calibration.ts";
const deck=Object.fromEntries(allCombos.map(c=>[c,10000]));
const cases:RangeModelContext[]=[
 {table:"hu",opener:"SB",responder:"BB",stage:"facing-open",stackBb:100,openToBb:2.5,rakeModel:"no rake modeled",anteBb:0},
 {table:"6max",opener:"UTG",responder:"BB",stage:"facing-open",stackBb:100,openToBb:2.5,rakeModel:"no rake modeled",anteBb:0},
 {table:"6max",opener:"BTN",responder:"BB",stage:"facing-open",stackBb:100,openToBb:2.5,rakeModel:"no rake modeled",anteBb:0},
 {table:"6max",opener:"CO",responder:"BTN",stage:"facing-three-bet",stackBb:100,openToBb:2.5,threeBetToBb:8,rakeModel:"no rake modeled",anteBb:0},
];
const near=(a:number,b:number,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b}`);
function mean(w:Record<string,number>,label:string){const h=handClasses.find(h=>h.label===label)!;return h.combos.reduce((a,c)=>a+(w[c]??0),0)/h.combos.length/10000;}
test("continuous activation maintains exact weighted physical mass, monotonic endpoints and hand control",()=>{
 for(const c of cases)for(const shape of ["linear","polar","condensed"] as const){
  const prior=heuristicCurves(c,shape,"attack");let prev:Record<string,number>={};
  for(const p of [0,.01,.1,1,2,6,11,12,25,60,99.99,100]){
   const r=allocateScoreMass(deck,prior,1326*p/100);
   near(r.achieved,1326*p/100);
   for(const h of allCombos)assert((r.weights[h]??0)+1e-7>=(prev[h]??0));
   prev=r.weights;
  }
  const a=allocateScoreMass(deck,prior,150).weights,b=allocateScoreMass(deck,prior,160).weights;
  assert(handClasses.filter(h=>mean(a,h.label)>0&&mean(a,h.label)<1&&mean(b,h.label)>mean(a,h.label)).length>=5);
 }
 const c=cases[2],curves=heuristicCurves(c,"linear","attack"),r=allocateScoreMass(deck,curves,13.26);
 assert(mean(r.weights,"AA")>.85); assert(mean(r.weights,"AA")>mean(r.weights,"KK"));
 assert(mean(r.weights,"JJ")>mean(r.weights,"TT"));
 assert(mean(r.weights,"KQs")>mean(r.weights,"KJs"));
 const changed=allocateScoreMass(deck,curves,13.26,{AKs:{score:18,width:.7}});
 assert(mean(changed.weights,"AKs")>mean(r.weights,"AKs"));near(changed.achieved,r.achieved);
});
test("distinct attack and reaction shapes: premium value / suited blocker / middle call",()=>{
 for(const c of cases){
 const polar=heuristicCurves(c,"polar","reaction"),linear=heuristicCurves(c,"linear","reaction"),a=splitScoredMass({source:deck,curves:polar,percent:12,basis:"source",slowplayPct:5}),b=splitScoredMass({source:deck,curves:linear,percent:12,basis:"source",slowplayPct:5});
 assert(mean(a.raise,"AA")>mean(a.raise,"JJ"));
 assert(mean(a.raise,"KK")>mean(a.raise,"TT"));
 assert(mean(a.raise,"A5s")>mean(b.raise,"A5s"));
 assert(mean(a.raise,"A5s")>mean(a.raise,"AJo"));
 assert(mean(a.raise,"A5s")>mean(a.raise,"KJo"));
 assert(mean(a.call,"AA")>=.05-1e-12);
 assert(a.sourceMass===b.sourceMass);
 }
 assert.notDeepEqual(heuristicCurves(cases[1],"polar","reaction"),heuristicCurves(cases[3],"polar","reaction"));
});
test("split conserves weighted range with overrides and unknown actions never manufactured",()=>{
 const c=cases[2],source=Object.fromEntries(allCombos.map((h,i)=>[h,(i*7919)%10001])),curves=heuristicCurves(c,"polar","reaction");
 let old:Record<string,number>={};
 for(const p of [0,.1,1,11,12,25,50,75]){
  const r=splitScoredMass({source,curves,percent:p,basis:"source",slowplayPct:20,individualSlowplay:{AA:33}});
  near(r.raiseMass,weightedCombos(source)*p/100);
  for(const h of allCombos){
   const a=r.raise[h]??0,b=r.call[h]??0, cap=source[h];
   assert(a>=0&&b>=0&&a<=cap&&b<=cap);near(a+b,cap);assert(a+1e-8>=(old[h]??0));
   if(handClasses.find(hc=>hc.label==="AA")!.combos.includes(h))assert(b>=.33*cap-1e-8);
  }
  old=r.raise;
 }
 assert.throws(()=>splitScoredMass({source,curves,percent:100,basis:"source",slowplayPct:20}),/capacity/);
 const r=emptyLine();r.call={AsAh:3000};r.three={AsAh:2000};r.last={AsAh:1000};
 const split=splitScoredMass({source:continuingRange(r,"call")!,curves,percent:20,basis:"source",slowplayPct:5});
 const next=commitReactionSplit(r,"call",split,true);
 near(next.call.AsAh,4000);near(next.three.AsAh,1000);near(next.last.AsAh,500);
 near(next.call.AsAh+next.three.AsAh,5000);
 const exact=replayExactReaction({source:{AsAh:600,AdAc:4200},call:{AsAh:600},raise:{AdAc:4200}});
 assert.deepEqual(exact.call,{AsAh:600});assert.deepEqual(exact.raise,{AdAc:4200});
 assert.throws(()=>replayExactReaction({source:{AsAh:500},call:{AsAh:500},raise:{AsAh:100}}),/exact-mass/);
});
test("explicit calibrated profile context, source hash, objective and hand schema fail closed",()=>{
 const context={...cases[2],offeredRaiseToBb:10},p:CalibrationProfile={version:rangeModelVersion,quality:"weak-reference-fit",sourceId:"synthetic-test",sourceHash:"a".repeat(64),context:{table:"6max",stackBb:100,rakeModel:"no rake modeled",anteBb:0,openSizes:[2.5,3],sbOpen:3,otherOpen:2.5,threeBetIP:3,threeBetOOP:4,fourBetMultiplier:2.3},stage:"facing-open",objective:"reaction",features:featureNames,coefficients:Array(featureNames.length).fill(1)};
 assert.equal(handFeatures("AA",context).length,featureNames.length);
 assert.equal(Object.keys(fittedCurves(p,context,"reaction")).length,169);
 assert.throws(()=>fittedCurves(p,cases[0],"reaction"),/context/);
 assert.throws(()=>fittedCurves(p,{...context,anteBb:1},"reaction"),/context/);
 assert.throws(()=>fittedCurves(p,{...context,openToBb:4},"reaction"),/context/);
 assert.throws(()=>fittedCurves(p,{...context,offeredRaiseToBb:11},"reaction"),/context/);
 assert.throws(()=>fittedCurves(p,context,"attack"),/context/);
 assert.throws(()=>fittedCurves({...p,sourceHash:"xyz"},context,"reaction"),/context/);
 assert.throws(()=>validateModelContext({...context,stage:"facing-three-bet",threeBetToBb:3}),/context/);
 assert.throws(()=>allocateScoreMass({AsAh:10000},{} as Record<string,HandCurve>,1),/curve/);
 assert.throws(()=>allocateScoreMass(deck,heuristicCurves(context,"linear","attack"),1327),/capacity/);
});
