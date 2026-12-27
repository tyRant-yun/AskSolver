/** Experimental range model v2. Not a preflop solver or an equilibrium claim.
 * Pure data layer: physical weights remain authoritative (0..10000).
 * @license AGPL-3.0-or-later
 */
import { curveExp } from "./studio-curve-math.ts";
import { handClasses, handByCombo, type RangeWeights } from "../study/domain.ts";
import { sameMass, weightedCombos } from "./range-builder-model.ts";
import { tableSeats } from "./preflop-table-context.ts";
import type { ReactionSplit } from "./range-studio-profile.ts";

export type ModelStage = "open" | "facing-open" | "facing-three-bet";
export type RingSeat = (typeof tableSeats)["9max"][number];
type Seat = RingSeat;
export type RangeModelContext = {
  table: "hu"|"6max"|"9max";
  opener: Seat; responder?: Seat; stage: ModelStage;
  stackBb:number; openToBb:number; threeBetToBb?:number; offeredRaiseToBb?:number;
  rakeModel:string; anteBb:number;
};
export type HandCurve = { score:number; width:number; minShare?:number; maxShare?:number };
export type Shape = "linear"|"polar"|"condensed";
export const rangeModelVersion = "range-profile/2-research";
export const featureNames = [
 "high","low","suited","pair","pairRank","suitedConnection","ace","wheelAce",
 "suitedLowKing","value","valuePeak","midCall","gap","earlyValue","wideBlocker",
 "pressureValue","oopPlayable"
] as const;
const seatOrder=(c:RangeModelContext):readonly Seat[]=>c.table==="9max"?tableSeats["9max"]:tableSeats["6max"];
function earlyPosition(c:RangeModelContext){
 const order=seatOrder(c);
 return c.table==="hu"?0:1-order.indexOf(c.opener)/(order.length-2);
}
const handByLabel = Object.fromEntries(handClasses.map(h=>[h.label,h]));
const premiums = new Set(["AA","KK","QQ","AKs","AKo"]);
const ranks = "23456789TJQKA";
function bounded(x:number,min:number,max:number){return Math.max(min,Math.min(max,x));}
function unit(x:number){return bounded(x,0,1);}
// Compare posted raise-to values in integer cbb, including exact minimum raises.
function cbb(value:number) {
 const units=Math.round(value*100);
 if(!Number.isSafeInteger(units)||units/100!==value) throw Error("range-model-context");
 return units;
}
export function validateModelContext(c:RangeModelContext){
 const seats=seatOrder(c);
 if(!["hu","6max","9max"].includes(c.table)||!["open","facing-open","facing-three-bet"].includes(c.stage)||
 !seats.includes(c.opener)||c.opener==="BB"||!Number.isFinite(c.stackBb)||!Number.isFinite(c.openToBb)||
 c.stackBb<=0||c.openToBb<2||c.openToBb>=c.stackBb||
 !Number.isFinite(c.anteBb)||c.anteBb<0||typeof c.rakeModel!=="string"||!c.rakeModel.trim())
  throw Error("range-model-context");
 if(c.table==="hu"&&c.opener!=="SB")throw Error("range-model-context");
 if(c.stage!=="open"&&(!c.responder||!seats.includes(c.responder)||seats.indexOf(c.responder)<=seats.indexOf(c.opener)||
   (c.table==="hu"&&c.responder!=="BB")))throw Error("range-model-context");
 if(c.stage==="facing-three-bet"&&(!Number.isFinite(c.threeBetToBb)||
   cbb(c.threeBetToBb!)<2*cbb(c.openToBb)-100||c.threeBetToBb!>=c.stackBb))throw Error("range-model-context");
 if(c.offeredRaiseToBb!==undefined){
  const open=cbb(c.openToBb);
  const min=c.stage==="open"?open:c.stage==="facing-open"?2*open-100:2*cbb(c.threeBetToBb!)-open;
  if(!Number.isFinite(c.offeredRaiseToBb)||cbb(c.offeredRaiseToBb)<min||c.offeredRaiseToBb>=c.stackBb)throw Error("range-model-context");
 }
 return c;
}
export function handMorphology(label:string, legacyCurves=false){
 const exp=legacyCurves?Math.exp:curveExp;
 if(!Object.hasOwn(handByLabel,label))throw Error("range-model-hand");
 const p=label.length===2, s=label.endsWith("s"), high=ranks.indexOf(label[0])/12,
 low=ranks.indexOf(label[1])/12, gap=(high-low), adjacency=unit(1-gap*3);
 // Heuristic features (not equities). Separate pair power, suited connectivity,
 // strongest value and the blockers/playability which can support bluff raises.
 const value=p?0.38+0.62*high:0.47*high+0.32*low+(s?0.1:0)+0.11*adjacency;
 const valuePeak=unit((value-0.80)/0.20)**2;
 const ace=label[0]==="A"&&!p?1:0;
 const wheelAce=s&&ace&&low<=0.25?1:0;
 const suitedLowKing=s&&label[0]==="K"&&low<=0.333?1:0;
 const suitedConnection=s?adjacency*(1-0.65*high):0;
 // Midrange candidate regret of raising: no universal categorization of a
 // specific hand as a call or bluff; this is a soft role prior.
 const midPair=p?exp(-(((high-0.59)/0.25)**2)):0;
 const midBroadway=s&&!p?exp(-(((value-0.79)/0.12)**2))*low:0;
 const midCall=Math.max(midPair,midBroadway)*(1-valuePeak);
 return {high,low,suited:+s,pair:+p,pairRank:p?high:0,suitedConnection,ace,wheelAce,suitedLowKing,value,valuePeak,midCall,gap};
}
export function handFeatures(label:string,c:RangeModelContext):number[]{
 validateModelContext(c);
 const m=handMorphology(label);
 const early=earlyPosition(c);
 const wide=1-unit(early);
 const pressure=c.stage==="facing-three-bet"?unit((c.threeBetToBb!/c.openToBb-2.5)/2):
 c.stage==="facing-open"?unit((c.openToBb-2)/2):0;
 const order=c.table==="hu"?["BB","SB"]:["SB","BB",...seatOrder(c).slice(0,-2)];
 const actor=c.stage==="facing-open"?c.responder:c.opener, rival=c.stage==="facing-open"?c.opener:c.responder;
 const oop=c.stage!=="open"&&order.indexOf(actor!)<order.indexOf(rival!);
 return [m.high,m.low,m.suited,m.pair,m.pairRank,m.suitedConnection,m.ace,m.wheelAce,m.suitedLowKing,
 m.value,m.valuePeak,m.midCall,m.gap,early*m.value,wide*(m.wheelAce+0.5*m.suitedLowKing),pressure*m.value,+oop*m.suitedConnection];
}
export function heuristicCurves(c:RangeModelContext,shape:Shape,objective:"attack"|"continue"|"reaction",legacyCurves=false){
 validateModelContext(c);
 if(!["linear","polar","condensed"].includes(shape)||!["attack","continue","reaction"].includes(objective))throw Error("range-model-shape");
 const tight=c.stage==="facing-three-bet"?1.2:0.4*earlyPosition(c);
 return Object.fromEntries(handClasses.map(h=>{
  const m=handMorphology(h.label,legacyCurves);
  const bluff=m.wheelAce*0.95 + m.suitedLowKing*0.4 + m.suitedConnection*0.35;
  let score=10*m.value+0.5*m.suited-0.65*m.gap;
  // Very tight linear attack retains the highest value while the named
  // hand width permits mixed-frequency transitions across nearby ranks.
  if(shape==="linear")score+=5*m.valuePeak + tight*m.value;
  if(shape==="polar"){
   score=-4 + (10+tight)*m.valuePeak+4.4*bluff-2.6*m.midCall+1.8*m.value;
  }
  if(shape==="condensed"){
   score=9*m.value+2.6*m.midCall+1.5*m.suitedConnection-5.6*m.valuePeak;
  }
  if(objective==="continue"&&shape!=="condensed")score+=1.45*m.midCall+0.9*m.suitedConnection;
  // Curve width is latent, never mislabeled as a percent of full deck.
  const width=shape==="linear"&&objective==="attack"?0.22+1.20*(1-m.valuePeak):shape==="polar"?0.80+0.7*m.midCall:1.05+0.7*(1-m.value);
  return [h.label,{score,width} satisfies HandCurve];
 })) as Record<string,HandCurve>;
}
export function validateWeights(weights:RangeWeights){
 if(!weights||typeof weights!=="object"||Array.isArray(weights))throw Error("range-model-weights");
 for(const [c,w] of Object.entries(weights)) if(!Object.hasOwn(handByCombo,c)||!Number.isFinite(w)||w<0||w>10000)throw Error("range-model-weights");
}
const EPS=0.0001;
function shapeFraction(x:number,exp:(x:number)=>number){
 // The existing EPS clip already saturates the sigmoid outside ±10.
 if(x>=10)return 1;
 if(x<=-10)return 0;
 const e=exp(-Math.abs(x));
 const s=x>=0?1/(1+e):e/(1+e);
 return unit((s-EPS)/(1-2*EPS));
}
function checkedCurve(curve:HandCurve){
 const lo=curve?.minShare??0, hi=curve?.maxShare??1;
 if(!curve||!Number.isFinite(curve.score)||Math.abs(curve.score)>200||!Number.isFinite(curve.width)||curve.width<0.05||curve.width>20||
 !Number.isFinite(lo)||!Number.isFinite(hi)||lo<0||hi>1||lo>hi)throw Error("range-model-curve");
 return {score:curve.score,width:curve.width,lo,hi};
}
export type MassResult={weights:RangeWeights,target:number,achieved:number,minimum:number,maximum:number,pressure:number|null};
/** One monotone mass coordinate shared by independently adjustable hand
 * curves. Each physical combo retains its source capacity. Finite support
 * via saturated logistic (zero/full allowed), no approximated suit expansion. */
export function allocateScoreMass(source:RangeWeights,curves:Record<string,HandCurve>,targetCombos:number,
 individual:Partial<Record<string,HandCurve>>={},legacyCurves=false):MassResult{
 const exp=legacyCurves?Math.exp:curveExp;
 validateWeights(source);
 if(!Number.isFinite(targetCombos)||targetCombos<0)throw Error("range-model-target");
 for(const k of [...Object.keys(curves),...Object.keys(individual)])if(!Object.hasOwn(handByLabel,k))throw Error("range-model-curve");
 const groups=handClasses.map(h=>({...h,...checkedCurve(individual[h.label]??curves[h.label]!),
 mass:h.combos.reduce((a,c)=>a+(source[c]??0),0)/10000}));
 const minimum=groups.reduce((a,g)=>a+g.mass*g.lo,0),maximum=groups.reduce((a,g)=>a+g.mass*g.hi,0);
 if((targetCombos<minimum&&!sameMass(targetCombos,minimum))||(targetCombos>maximum&&!sameMass(targetCombos,maximum)))throw Error("range-model-capacity");
 const lower=targetCombos<=minimum, upper=targetCombos>=maximum;
 const at=(g:(typeof groups)[number],pressure:number)=>g.lo+(g.hi-g.lo)*shapeFraction((g.score+pressure)/g.width,exp);
 let l=-700,h=700;
 if(!lower&&!upper){
  for(let i=0;i<64;i++){const m=(l+h)/2; if(groups.reduce((a,g)=>a+g.mass*at(g,m),0)<targetCombos)l=m;else h=m;}
 }
 const weights:RangeWeights={};
 for(const g of groups){
  const q=lower?g.lo:upper?g.hi:at(g,h);
  for(const c of g.combos){const w=(source[c]??0)*q;if(w>0)weights[c]=w;}
 }
 const achieved=weightedCombos(weights);
 if(!sameMass(achieved,targetCombos,maximum))throw Error("range-model-mass");
 return {weights,target:targetCombos,achieved,minimum,maximum,pressure:lower||upper?null:h};
}
/** Calibrated profiles must be explicitly supplied, versioned and traceable.
 * No automatic use of a weak dataset as product's default GTO. */
export type CalibrationProfile = {
 version:typeof rangeModelVersion;
 quality:"weak-reference-fit";
 sourceId:string; sourceHash:string; context:{table:"6max",stackBb:number,rakeModel:string,anteBb:number,openSizes:readonly number[],sbOpen:number,otherOpen:number,threeBetIP:number,threeBetOOP:number,fourBetMultiplier:number};
 stage:ModelStage; objective:"attack"|"continue"|"reaction";
 features:readonly string[]; coefficients:readonly number[];
 /** Optional pooled class log-odds and observed cumulative support. */
 classScores?:Readonly<Record<string,number>>; classSupport?:Readonly<Record<string,number>>;
};
function verifyProfile(p:CalibrationProfile,c:RangeModelContext,objective:CalibrationProfile["objective"]){
 validateModelContext(c);
 if(p.version!==rangeModelVersion||p.quality!=="weak-reference-fit"||!p.sourceId.trim()||!/^([a-f0-9]{64})$/.test(p.sourceHash)||
 p.stage!==c.stage||p.objective!==objective||p.context.table!==c.table||p.context.stackBb!==c.stackBb||p.context.rakeModel!==c.rakeModel||
 p.context.anteBb!==c.anteBb||!p.context.openSizes.includes(c.openToBb)||
 !Number.isFinite(c.offeredRaiseToBb)||
 p.features.join("|")!==featureNames.join("|")||p.coefficients.length!==featureNames.length||
 p.coefficients.some(n=>!Number.isFinite(n)||Math.abs(n)>100))throw Error("range-model-profile-context");
 const ctx=p.context,order=["SB","BB","UTG","HJ","CO","BTN"];
 const wantOpen=c.opener==="SB"?ctx.sbOpen:ctx.otherOpen;
 const wantThree= c.stage==="open"?0:wantOpen*(order.indexOf(c.responder!)>order.indexOf(c.opener)?ctx.threeBetIP:ctx.threeBetOOP);
 const wantRaise=c.stage==="open"?wantOpen:c.stage==="facing-open"?wantThree:wantThree*ctx.fourBetMultiplier;
 if(!Number.isFinite(wantOpen)||!Number.isFinite(wantRaise)||Math.abs(c.openToBb-wantOpen)>1e-8||
 Math.abs(c.offeredRaiseToBb!-wantRaise)>0.006||
 (c.stage==="facing-three-bet"&&Math.abs(c.threeBetToBb!-wantThree)>0.006))throw Error("range-model-profile-context");
 if((p.classScores===undefined)!==(p.classSupport===undefined))throw Error("range-model-profile-context");
 if(p.classScores&&p.classSupport){
  if(Object.keys(p.classScores).length!==169||Object.keys(p.classSupport).length!==169)throw Error("range-model-profile-context");
  for(const {label} of handClasses){
   if(!Object.hasOwn(p.classScores,label)||!Object.hasOwn(p.classSupport,label)||!Number.isFinite(p.classScores[label])||Math.abs(p.classScores[label])>30||
   !Number.isFinite(p.classSupport[label])||p.classSupport[label]<0)throw Error("range-model-profile-context");
  }
 }
}
export function fittedCurves(p:CalibrationProfile,c:RangeModelContext,objective:CalibrationProfile["objective"]){
 verifyProfile(p,c,objective);
 return Object.fromEntries(handClasses.map(h=>[h.label,{score:p.classScores?.[h.label]??bounded(handFeatures(h.label,c).reduce((a,x,i)=>a+x*p.coefficients[i],0),-200,200),width:1}])) as Record<string,HandCurve>;
}
export function splitScoredMass(input:{
 legacyCurves?:boolean;
 source:RangeWeights;curves:Record<string,HandCurve>;percent:number;basis:"source"|"deck";
 slowplayPct:number;individualSlowplay?:Record<string,number>;overrides?:Partial<Record<string,HandCurve>>;
}):ReactionSplit{
 validateWeights(input.source);
 if(!["source","deck"].includes(input.basis)||!Number.isFinite(input.percent)||input.percent<0||input.percent>100||
 !Number.isFinite(input.slowplayPct)||input.slowplayPct<0||input.slowplayPct>100)throw Error("range-model-target");
 for(const [h,n] of Object.entries(input.individualSlowplay??{}))if(!Object.hasOwn(handByLabel,h)||!Number.isFinite(n)||n<0||n>100)throw Error("range-model-curve");
 for(const h of Object.keys(input.overrides??{}))if(!Object.hasOwn(handByLabel,h))throw Error("range-model-curve");
 const source=Object.fromEntries(Object.entries(input.source).filter(([,w])=>w>0)),sourceMass=weightedCombos(source);
 if(sourceMass<=0)throw Error("range-model-source-empty");
 const curves=Object.fromEntries(handClasses.map(({label})=>{
  const c=input.overrides?.[label]??input.curves[label];
  const checked=checkedCurve(c);
  const floor=(input.individualSlowplay?.[label]??(premiums.has(label)?input.slowplayPct:0))/100;
  return [label,{score:checked.score,width:checked.width,minShare:checked.lo,maxShare:Math.min(checked.hi,1-floor)}];
 }));
 const target=input.percent*(input.basis==="source"?sourceMass:1326)/100;
 const r=allocateScoreMass(source,curves,target,{},input.legacyCurves),call:RangeWeights={};
 for(const [c,w] of Object.entries(source)){const raised=r.weights[c]??0;let k=w-raised;if(raised+k>w)k*=1-Number.EPSILON;if(k>0)call[c]=k;}
 const callMass=weightedCombos(call);
 if(!sameMass(callMass+r.achieved,sourceMass))throw Error("range-model-mass");
 return {source,call,raise:r.weights,sourceMass,callMass,raiseMass:r.achieved,maximumRaise:r.maximum,target};
}
/** An authorized exact action reference is not a fit. Replaying it never
 * invents nonzero mass, overrides pure acts or applies ancestor reach twice.
 * Caller's context/source digest matching is still required at product handoff. */
export function replayExactReaction(input:{source:RangeWeights;call:RangeWeights;raise:RangeWeights}):ReactionSplit{
 for(const weights of [input.source,input.call,input.raise])validateWeights(weights);
 const keys=new Set([...Object.keys(input.source),...Object.keys(input.call),...Object.keys(input.raise)]);
 for(const k of keys){const b=input.source[k]??0,c=input.call[k]??0,r=input.raise[k]??0;
  if(!sameMass(c+r,b)||c>b||r>b)throw Error("range-model-exact-mass");}
 const source=Object.fromEntries(Object.entries(input.source).filter(([,v])=>v>0)),call=Object.fromEntries(Object.entries(input.call).filter(([,v])=>v>0)),raise=Object.fromEntries(Object.entries(input.raise).filter(([,v])=>v>0));
 const sourceMass=weightedCombos(source),callMass=weightedCombos(call),raiseMass=weightedCombos(raise);
 return {source,call,raise,sourceMass,callMass,raiseMass,maximumRaise:raiseMass,target:raiseMass};
}
