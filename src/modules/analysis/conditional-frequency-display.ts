import { useSyncExternalStore } from "react";
import { formatStrategyProbability } from "./probability-display";

export const displayFrequencyTolerance=0.001; // 0.1 percentage points
const simplexTolerance=1e-5;
type Reading=number|null|undefined;
export type ConditionalDisplay={
  values:readonly Reading[];
  muted:ReadonlySet<number>;
  discardedMass:number;
  projected:boolean;
};
const probability=(x:Reading):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1;

/** Project a complete conditional action simplex for display only. Do not
 * feed values back to solver input, filters, NodeLock, AI evidence, group
 * membership, absolute reach or range-mass calculations. */
export function projectConditionalFrequency(input:readonly Reading[]|null|undefined,expectedLength:number,raw=false):ConditionalDisplay{
  const values=input??[];
  const unchanged={values,muted:new Set<number>(),discardedMass:0,projected:false};
  const material=Array.from(values);
  if(raw||expectedLength<1||material.length!==expectedLength||!material.every(probability))return unchanged;
  const total=material.reduce((sum,x)=>sum+x,0);
  if(Math.abs(total-1)>simplexTolerance)return unchanged;
  const muted=new Set(material.flatMap((x,i)=>x>0&&x<displayFrequencyTolerance?[i]:[]));
  if(!muted.size)return unchanged;
  const discardedMass=material.reduce((sum,x,i)=>sum+(muted.has(i)?x:0),0);
  if(discardedMass>displayFrequencyTolerance+Number.EPSILON||total<=discardedMass)return unchanged;
  return {values:material.map((x,i)=>muted.has(i)?0:Math.min(1,Math.max(0,x/(total-discardedMass)))),muted,discardedMass,projected:true};
}
/** Labels use balanced rounding only after projection; its displayed rounded
 * distribution sums to 100%, and muted positive actions remain distinguishable
 * from genuine mathematical zero. Unprojected/raw keeps adaptive precision. */
export function conditionalFrequencyLabel(display:ConditionalDisplay,index:number,digits=1){
  if(display.muted.has(index))return "≈0%";
  const value=display.values[index];
  if(!display.projected||!probability(value))return formatStrategyProbability(value,{digits});
  const scale=100*10**digits;
  const ranked=display.values.map((v,i)=>{
    const exact=(v??0)*scale,base=Math.floor(exact);
    return {i,base,fraction:exact-base};
  });
  let remaining=scale-ranked.reduce((sum,row)=>sum+row.base,0);
  for(const row of [...ranked].sort((a,b)=>b.fraction-a.fraction||a.i-b.i)){
    if(remaining<=0)break;row.base++;remaining--;
  }
  const rounded=ranked[index]?.base??0;
  return rounded===0?"0%":(rounded/10**digits).toFixed(digits)+"%";
}

let rawDisplay=false;
const listeners=new Set<()=>void>();
export const getRawConditionalFrequencies=()=>rawDisplay;
export function setRawConditionalFrequencies(value:boolean){
  if(rawDisplay===value)return;rawDisplay=value;listeners.forEach(fn=>fn());
}
function subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
export function useRawConditionalFrequencies(){return useSyncExternalStore(subscribe,getRawConditionalFrequencies,()=>false);}
