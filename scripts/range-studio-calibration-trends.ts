/** Synthetic trends for the research prototype. Uses the recovered generator
 * for the common continuation source; no solve, no reference truth asserted. */
import {writeFileSync} from "node:fs";
import {allCombos,handClasses,type RangeWeights} from "../src/modules/study/domain.ts";
import {profileAllocation,reactionAllocation,type ProfileContext} from "../src/modules/analysis/range-studio-profile.ts";
import {heuristicCurves,allocateScoreMass,splitScoredMass,type RangeModelContext} from "../src/modules/analysis/range-studio-calibration.ts";
const deck=Object.fromEntries(allCombos.map(c=>[c,10000])),labels=["AA","KK","AKs","QQ","JJ","TT","KQs","KJs","A5s","AJo","76s","54s"];
const mean=(w:RangeWeights)=>Object.fromEntries(labels.map(label=>{const h=handClasses.find(c=>c.label===label)!;return [label,h.combos.reduce((n,c)=>n+(w[c]??0),0)/h.combos.length/100]}));
const common={stackBb:100,rakeModel:"no rake modeled",anteBb:0};
const scenes:{name:string;cover:number;context:RangeModelContext;old:ProfileContext}[]=[
 {name:"HU SB vs BB",cover:60,context:{...common,table:"hu",opener:"SB",responder:"BB",stage:"facing-open",openToBb:2.5,offeredRaiseToBb:10},old:{slot:"call",sizes:{stack:"100",open:"2.5",three:"10",four:"24"}}},
 {name:"6max UTG vs BB",cover:24,context:{...common,table:"6max",opener:"UTG",responder:"BB",stage:"facing-open",openToBb:2.5,offeredRaiseToBb:10},old:{pair:["UTG","BB"],slot:"call",sizes:{stack:"100",open:"2.5",three:"10",four:"23"}}},
 {name:"6max BTN vs BB",cover:48,context:{...common,table:"6max",opener:"BTN",responder:"BB",stage:"facing-open",openToBb:2.5,offeredRaiseToBb:11},old:{pair:["BTN","BB"],slot:"call",sizes:{stack:"100",open:"2.5",three:"11",four:"25"}}},
 {name:"6max CO vs BTN, facing 3bet",cover:12,context:{...common,table:"6max",opener:"CO",responder:"BTN",stage:"facing-three-bet",openToBb:2.5,threeBetToBb:8,offeredRaiseToBb:19},old:{pair:["CO","BTN"],slot:"defend",sizes:{stack:"100",open:"2.5",three:"8",four:"19"}}},
];
const results=[];
for(const scene of scenes){
 // For facing a 3bet, generate a parent opening range first and only then
 // a narrower continuing range within it, to preserve upstream reach.
 const parent=scene.context.stage==="facing-three-bet"?
 profileAllocation({shape:"linear",context:{...scene.old,slot:"open"},capacity:deck,parentMass:1326,basis:"deck",percent:28}):{weights:deck,achieved:1326};
 const source=profileAllocation({shape:"linear",context:scene.old,capacity:parent.weights,parentMass:parent.achieved,basis:"deck",percent:scene.cover}).weights;
 const rows=[];
 for(const target of [.1,1,2,6,11,12,50]){
  const old=profileAllocation({shape:"linear",context:scene.old,capacity:deck,parentMass:1326,basis:"deck",percent:target});
  const model=allocateScoreMass(deck,heuristicCurves(scene.context,"linear","attack"),1326*target/100);
  rows.push({target,old:mean(old.weights),proposed:mean(model.weights)});
 }
 const splits=[];
 for(const p of [0,5,10,20,30,50,70]){
  for(const slow of [5,15,20]){
   const prior=reactionAllocation({source,context:scene.old,shape:"polar",basis:"source",percent:p,premiumSlowplayPct:slow}),
     next=splitScoredMass({source,curves:heuristicCurves(scene.context,"polar","reaction"),basis:"source",percent:p,slowplayPct:slow});
   splits.push({target:p,slowplay:slow,oldCall:mean(prior.call),newCall:mean(next.call),oldRaise:mean(prior.raise),newRaise:mean(next.raise),sourceMass:next.sourceMass,raiseMass:next.raiseMass,callMass:next.callMass});
  }
 }
 results.push({...scene,source:mean(source),attack:rows,splits});
}
writeFileSync(process.argv[2],JSON.stringify({quality:"heuristic synthetic trends only",results},null,2));
