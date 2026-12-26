/** Cross-runtime parity: exercise the actual TypeScript fitted profile entry
 * on every outer holdout observation, compared to the independent Python fit.
 */
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {handClasses,type RangeWeights} from "../src/modules/study/domain.ts";
import {fittedCurves,allocateScoreMass,type CalibrationProfile,type RangeModelContext} from "../src/modules/analysis/range-studio-calibration.ts";
const [obs,fit,out]=process.argv.slice(2);assert(obs&&fit&&out);
const data=JSON.parse(readFileSync(obs,"utf8")),report=JSON.parse(readFileSync(fit,"utf8"));assert.equal(data.sourceHash,report.sourceHash);
let maxAbs=0, scenarios=0;const errors:unknown[]=[];
for(const row of data.samples as {path:string;actor:string;opener:string;stage:string;objective:CalibrationProfile["objective"];context:RangeModelContext;source:number[];target:number}[]){
 const family=report.families[row.stage+":"+row.objective];
 const fold=family.folds[row.opener],ref=family.heldOut.find((r:{path:string;actor:string})=>r.path===row.path&&r.actor===row.actor);
 assert(fold&&ref);const cap:RangeWeights=Object.fromEntries(handClasses.flatMap((h,i)=>row.source[i]>0?h.combos.map(c=>[c,row.source[i]*10000]):[]));
 for(const [key,expected] of [["profile","fitPrediction"],["pooledClassProfile","poolPrediction"]]){
  const curves=fittedCurves(fold[key],row.context,row.objective);
  const {weights,achieved}=allocateScoreMass(cap,curves,row.target);assert(Math.abs(achieved-row.target)<1e-8);
  for(const [i,h] of handClasses.entries()){
   const actual=h.combos.reduce((a,c)=>a+(weights[c]??0),0)/h.combos.length/10000;
   const e=Math.abs(actual-ref[expected][i]);maxAbs=Math.max(maxAbs,e);
   if(e>1e-10)errors.push({path:row.path,mode:key,hand:h.label,error:e});
  }
  scenarios++;
 }
}
assert.deepEqual(errors,[]);
const result={status:"PASS",samples:data.samples.length,scenarios,comparedClassRows:scenarios*169,maxAbs,sourceHash:data.sourceHash};
writeFileSync(out,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
