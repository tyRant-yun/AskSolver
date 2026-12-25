/** Export observed instructions from a pinned licensed research reference.
 * Own cumulative reach is propagated along the exact published line, no solve.
 * Run: node --import tsx scripts/range-studio-calibration-export.ts <preflop_6max.json> <output>
 */
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {handClasses,type RangeWeights} from "../src/modules/study/domain.ts";
import {weightedCombos} from "../src/modules/analysis/range-builder-model.ts";
import {profileAllocation,reactionAllocation,type ProfileContext} from "../src/modules/analysis/range-studio-profile.ts";
import {handFeatures,featureNames,heuristicCurves,allocateScoreMass,splitScoredMass,type RangeModelContext} from "../src/modules/analysis/range-studio-calibration.ts";
type N={path:string;position:string;actions:string[];trained:boolean;rare:boolean;strategy:number[][]};
const file=process.argv[2],out=process.argv[3];assert(file&&out);
const bytes=readFileSync(file),sha=createHash("sha256").update(bytes).digest("hex");
const raw=JSON.parse(bytes.toString("utf8")) as {config:{stack:number;positions:string[];blinds:[string,number][]};classes:string[];iterations:number;nash_conv_bb:number;nodes:N[]};
assert.equal(sha,"80dfae138fb85fbd046edcac0603a0526b6dbb1cb86280ab48ac0a66ac88cb7c","review new source identity explicitly");
assert.equal(raw.config.stack,100);assert.deepEqual(raw.config.positions,["UTG","HJ","CO","BTN","SB","BB"]);assert.equal(raw.classes.length,169);assert.equal(new Set(raw.classes).size,169);
const order=handClasses.map(h=>raw.classes.indexOf(h.label));assert(order.every(i=>i>=0));
assert.equal(new Set(raw.nodes.map(n=>n.path)).size,raw.nodes.length);
const nodes=new Map(raw.nodes.map(n=>[n.path,n]));
let maxRawRowError=0;
function normalized(n:N){
 assert(n.strategy.length===n.actions.length&&n.strategy.every(r=>r.length===169));
 return order.map(i=>{
  const row=n.strategy.map(r=>r[i]);assert(row.every(x=>Number.isFinite(x)&&x>=0&&x<=1));
  const sum=row.reduce((a,b)=>a+b,0);maxRawRowError=Math.max(maxRawRowError,Math.abs(sum-1));
  assert(Math.abs(sum-1)<=0.00003,"only rounding-size residuals accepted");
  return row.map(x=>x/sum);
 });
}
const normalizedByPath=new Map(raw.nodes.map(n=>[n.path,normalized(n)]));
const weighted=(p:number[])=>handClasses.reduce((n,h,i)=>n+h.combos.length*p[i],0);
const expand=(p:number[]):RangeWeights=>Object.fromEntries(handClasses.flatMap((h,i)=>p[i]>0?h.combos.map(c=>[c,p[i]*10000]):[]));
const classMean=(w:RangeWeights)=>handClasses.map(h=>h.combos.reduce((a,c)=>a+(w[c]??0),0)/h.combos.length/10000);
const samples:unknown[]=[];
const skipped:Record<string,number>={};
const skip=(k:string)=>skipped[k]=(skipped[k]??0)+1;
for(const n of raw.nodes){
 if(n.rare||!n.trained){skip("rare/untrained");continue;}
 const steps=n.path?n.path.split(" ").map(p=>p.split(":") as [string,string]):[];
 const raises=steps.filter(([,a])=>a.startsWith("r"));
 if(steps.some(([,a])=>!["f"].includes(a)&&!a.startsWith("r"))||raises.length>2){skip("different path / unsupported 5-bet");continue}
 const stage=raises.length===0?"open":raises.length===1?"facing-open":"facing-three-bet";
 const opener=raises[0]?.[0]??n.position, responder=raises.length===1?n.position:raises[1]?.[0];
 if(stage==="facing-three-bet"&&n.position!==opener){skip("cold 4-bet");continue;}
 const raiseIndex=n.actions.findIndex(a=>a.startsWith("r"));const ci=n.actions.indexOf("c");
 if(raiseIndex<0||(stage!=="open"&&ci<0)||n.actions.some(a=>a!=="f"&&a!=="c"&&!a.startsWith("r"))){skip("unsupported action menu");continue;}
 if(n.actions.filter(a=>a.startsWith("r")).length!==1){skip("multiple sizes");continue;}
 const ctx:RangeModelContext={table:"6max",opener:opener as RangeModelContext["opener"],responder:responder as RangeModelContext["responder"],stage,
  stackBb:100,openToBb:Number((raises[0]?.[1]??n.actions[raiseIndex]).slice(1)),offeredRaiseToBb:Number(n.actions[raiseIndex].slice(1)),
  ...(raises.length===2?{threeBetToBb:Number(raises[1][1].slice(1))}:{}),rakeModel:"no rake modeled",anteBb:0};
 const own=Array(169).fill(1) as number[];
 for(let i=0;i<steps.length;i++){
  const ancestorPath=steps.slice(0,i).map(p=>p.join(":")).join(" "),ancestor=nodes.get(ancestorPath);assert(ancestor);
  if(steps[i][0]===n.position){
   assert.equal(ancestor.position,n.position);
   const ai=ancestor.actions.indexOf(steps[i][1]);assert(ai>=0);
   const rows=normalizedByPath.get(ancestorPath)!;
   for(let h=0;h<169;h++)own[h]*=rows[h][ai];
  }
 }
 const rows=normalizedByPath.get(n.path)!,
 r=rows.map((x,i)=>x[raiseIndex]*own[i]),
 k=rows.map((x,i)=>ci>=0?x[ci]*own[i]:0),
 t=r.map((v,i)=>v+k[i]);
 const oldContext:ProfileContext={pair:[opener,responder??"BB"] as ProfileContext["pair"],
  slot:stage==="open"?"open":stage==="facing-open"?"call":"defend",
  sizes:{stack:"100",open:String(ctx.openToBb),three:String(ctx.threeBetToBb??10),four:"23"}};
 const features=handClasses.map(h=>handFeatures(h.label,ctx));
 for(const objective of stage==="open"?["attack"] as const:["continue","reaction"] as const){
  const source=objective==="reaction"?t:own,actual=objective==="continue"?t:r;
  const m=weighted(source),target=weighted(actual);if(m<=1e-8||target<=1e-8||target>=m-1e-8){skip("degenerate mass");continue;}
  const capacity=expand(source);let old:Record<string,number[]>={},next:Record<string,number[]>={};
  for(const shape of objective==="reaction"?["linear","polar"] as const:objective==="continue"?["linear","condensed"] as const:["linear"] as const){
   let oldW:RangeWeights;
   if(objective==="reaction")oldW=reactionAllocation({source:capacity,context:oldContext,basis:"source",percent:target/m*100,shape:shape==="polar"?"polar":"linear",premiumSlowplayPct:0}).raise;
   else oldW=profileAllocation({shape,context:oldContext,capacity,parentMass:m,basis:"parent",percent:target/m*100}).weights;
   old[shape]=classMean(oldW);
   const curves=heuristicCurves(ctx,shape,objective);
   const newW=objective==="reaction"?splitScoredMass({source:capacity,curves,basis:"source",percent:target/m*100,slowplayPct:0}).raise:
     allocateScoreMass(capacity,curves,target).weights;
   next[shape]=classMean(newW);
  }
  samples.push({path:n.path,actor:n.position,opener,stage,objective,context:ctx,source,actual,features,target,mass:m,old,next});
 }
}
const result={source:"GTO Lab 6max 100bb approximation",sourceHash:sha,featureNames,labels:handClasses.map(h=>h.label),comboCounts:handClasses.map(h=>h.combos.length),iterations:raw.iterations,abstractNashConv:raw.nash_conv_bb,skipped,maxRawRowError,samples};
writeFileSync(out,JSON.stringify(result));
console.log(JSON.stringify({samples:samples.length,skipped,maxRawRowError}));
