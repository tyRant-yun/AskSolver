import type { ProductLocale } from "../../../contracts/product-locale";
import type { ResultRow } from "./ResultViews";
import { comboKey } from "./workbench-data";
import { formatProbability, rawProbability, type ProbabilityUnit } from "./probability-display";

// Presentation policy only. Never apply to solver inputs, persisted policy,
// weighted aggregates, current evidence, action decisions or Node Lock.
export const effectiveZeroShare = 1e-5; // 0.001% node share
export const effectiveZeroMassCap = 1e-4;
export const lowEvidenceShare = 1e-3;
export const rareStudyNodeReach = 1e-6;
export const localResidualNoticeBb = .01;

type Status = "blocked" | "outside" | "zero" | "unknown" | "effective-zero" | "low-reach" | "normal";
export type ReachPresentationRow = { status: Status; residualBb: number | null };
export type ReachPresentation = {
  verified: boolean;
  rows: ReadonlyMap<string, ReachPresentationRow>;
  hiddenCount: number;
  hiddenMass: number;
  lowCount: number;
  nodeReach: number | null;
  rareNode: boolean;
};
const finiteShare = (p: unknown): p is number => typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 1;
const mass = (p: unknown): p is number => typeof p === "number" && Number.isFinite(p) && p >= 0;
const active = (r: ResultRow) => ["available","not-actor","not_actor"].includes(r.availability);

/** One-step fixed-policy action residual in bb. Missing or inconsistent values are not zero. */
export function localStrategyResidual(row: ResultRow): number | null {
  if (row.availability !== "available" || !row.allocation?.length ||
      row.actionEvBb?.length !== row.allocation.length ||
      !row.allocation.every(finiteShare) || !row.actionEvBb.every(Number.isFinite)) return null;
  if (Math.abs(row.allocation.reduce((a,b)=>a+b,0)-1)>1e-6) return null;
  const expected = row.allocation.reduce((a,p,i)=>a+p*row.actionEvBb![i],0);
  const residual = Math.max(...row.actionEvBb) - expected;
  return Number.isFinite(residual) ? Math.max(0,residual) : null;
}

/** Must receive the complete unfiltered node rows, not a hand class or a filtered subset. */
export function classifyEffectiveReach(rows: readonly ResultRow[], studyRootRelativeReach?: number | null): ReachPresentation {
  const nodeReach = finiteShare(studyRootRelativeReach) ? studyRootRelativeReach : null;
  const result = new Map<string,ReachPresentationRow>();
  const seen = new Set<string>();
  const candidates: {key:string,p:number,joint:number}[] = [];
  let consistent = rows.length>0;
  for(const row of rows){
    const key=comboKey(row.combo),p=row.conditionalProbability;
    if(!/^(?:[2-9TJQKA][cdhs]){2}$/.test(key)||key.slice(0,2)===key.slice(2)||seen.has(key)) consistent=false;
    seen.add(key);
    // Physical and input exclusions are independent of visual reach categories.
    let status:Status="unknown";
    if(row.availability==="dead"||row.availability==="outside-input-range"){
      status = row.availability==="dead"?"blocked":"outside";
      if(p!==null&&p!==0) consistent=false;
      if(row.compatibleMass!==undefined&&row.compatibleMass!==0)consistent=false;
    }else if(finiteShare(p)&&p===0&&row.compatibleMass===0&&(active(row)||row.availability==="unreachable")){
      status="zero";
    }else if(active(row)&&finiteShare(p)&&p>0&&mass(row.compatibleMass)&&row.compatibleMass>0){
      candidates.push({key,p,joint:row.compatibleMass});
    }else consistent=false;
    result.set(key,{status,residualBb:localStrategyResidual(row)});
  }
  const sumP=candidates.reduce((s,x)=>s+x.p,0),totalJoint=candidates.reduce((s,x)=>s+x.joint,0);
  const verified=consistent&&totalJoint>0&&Number.isFinite(totalJoint)&&Math.abs(sumP-1)<=1e-6&&
    candidates.every(x=>Math.abs(x.joint/totalJoint-x.p)<=Math.max(1e-12,x.p*1e-6));
  let hiddenCount=0,hiddenMass=0,lowCount=0;
  if(verified){
    // Stable tie-break independent of locale, selection and current hand filters.
    for(const {key,p} of candidates.sort((a,b)=>a.p-b.p||(a.key<b.key?-1:a.key>b.key?1:0))){
      let status:Status=p<lowEvidenceShare?"low-reach":"normal";
      if(p<effectiveZeroShare&&hiddenMass+p<=effectiveZeroMassCap){
        status="effective-zero";hiddenMass+=p;hiddenCount++;
      }
      if(status==="low-reach")lowCount++;
      result.set(key,{...result.get(key)!,status});
    }
  }
  return {verified,rows:result,hiddenCount,hiddenMass,lowCount,nodeReach,rareNode:nodeReach!==null&&nodeReach>0&&nodeReach<rareStudyNodeReach};
}
/** Conditional joint combo share, not own input weight or action frequency. */
export const formatJointShare=(p:number|null|undefined,locale:ProductLocale,unit?:ProbabilityUnit)=>formatProbability(p,{locale,unit});
/** Joint probability relative to this study root, including physical chance. */
export const formatAbsoluteJointReach=(p:number|null|undefined,locale:ProductLocale,unit?:ProbabilityUnit)=>formatProbability(p,{locale,unit});
export const rawJointShare=rawProbability;


// Strategy paint attenuation does not change frequency, selection, hand
// availability, or reach/EV. Unknown evidence is never attenuated as low reach.
export type ReachEmphasis="normal"|"low"|"muted";
export function strategyReachEmphasis(status:Status|undefined,showRaw=false):ReachEmphasis{
  if(showRaw)return "normal";
  return status==="effective-zero"?"muted":status==="low-reach"?"low":"normal";
}
export function strategyShareEmphasis(share:number|null|undefined,verified:boolean,showRaw=false):ReachEmphasis{
  return !showRaw&&verified&&finiteShare(share)&&share>0&&share<lowEvidenceShare?"low":"normal";
}
export function strategyReachPaint(color:string,emphasis:ReachEmphasis){
  return emphasis==="low"?`color-mix(in srgb, ${color} 32%, var(--study-panel, #fff))`:color;
}
