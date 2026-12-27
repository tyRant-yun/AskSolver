import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";
import { PolicyMetricFailure } from "./policy-metric-issue";

export type Deal = {
  card:string;
  probability:number|null;
  ev:(number|null)[];
  eq:(number|null)[];
  actions:string[];
  frequencies:(number|null)[]|null;
};
export type DealLane = "equity" | "values";
export type DealMetrics = Pick<Deal,"eq"|"ev">;
export type DealCache = {
  summaries: Map<string,DealMetrics>;
  evaluators: Partial<Record<DealLane,string>>;
};
export const emptyDealCache=():DealCache=>({summaries:new Map(),evaluators:{}});
export const covered=(row:DealMetrics, lane:DealLane)=>{
  const values=lane==="equity"?row.eq:row.ev;
  return values.length===2 && values.every(Number.isFinite);
};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function invalid():never { throw Error("OFFLINE_ARCHIVE_INVALID"); }

// A card ordinal belongs to the authenticated navigation menu. Sorting a
// report must never change the physical path, pot, seat, or chance weight.
export async function readPolicyDeal(
  parent:ArchivedStudyView, deal:Deal, lane:DealLane, cache:DealCache, signal:AbortSignal,
) {
  signal.throwIfAborted();
  const {study}=parent;
  const item=parent.menu?.find(m=>m.card===deal.card);
  const eq=lane==="equity";
  if(parent.kind!=="chance"||!item||study.profile!=="fixed-policy-lazy/1"||
     parent.key!=="study-"+parent.identity||study.policyLayout!=="policy-lossless-1"||
     (eq&&study.policyEvaluationProtocol!=="fixed-policy-hybrid/1")||
     deal.probability==null||deal.probability<=0||item.frequency==null||
     Math.abs(deal.probability-item.frequency)>1e-10) invalid();
  const path=[...parent.path,item.index];
  const q=new URLSearchParams({profile:"solutions",board:parent.key,path:path.join("."),player:"0",[lane]:"1"});
  const response=await fetch("/api/analysis/offline-turn?"+q,{signal,cache:"no-store"});
  if(!response.ok)throw new PolicyMetricFailure(await response.json().catch(()=>null));
  const next:ArchivedStudyView=await response.json();
  signal.throwIfAborted();
  const n=next.study, stamp=n?.evaluation;
  const expected=eq?"fixed-reached-equity-native/1":"fixed-subtree-native/1";
  if(next.nonterminalEv!=="ARCHIVED"||next.identity!==parent.identity||next.key!==parent.key||
    !same(next.path,path)||next.player!==0||!same(next.publicBoard,[...parent.publicBoard,deal.card])||
    n?.gameId!==study.gameId||n.contextId!==study.contextId||n.scope!==study.scope||
    n.profile!==study.profile||n.policyLayout!==study.policyLayout||
    n.policyEvaluationProtocol!==study.policyEvaluationProtocol||
    !same(n.path,[...study.path,deal.card])||!same(n.actions,deal.actions)||
    !Number.isFinite(n.absoluteReach)||Math.abs(n.absoluteReach-study.absoluteReach*deal.probability)>1e-10||
    n.valueStatus!==(eq?"equity-ready":"ready")||stamp?.archiveSha256!==parent.identity||
    stamp.method!==expected||!/^[a-f0-9]{64}$/.test(stamp.evaluatorSha256)||
    (cache.evaluators[lane] && cache.evaluators[lane]!==stamp.evaluatorSha256)||
    (stamp.route && stamp.route!=="local" && stamp.route!=="river-frontiers")||
    n.evBb.length!==2||n.equity.length!==2||
    (eq?n.evBb.some(v=>v!==null):!n.evBb.every(Number.isFinite))||
    n.equity.some(p=>p!==null&&(!Number.isFinite(p)||p<0||p>1))||
    (eq&&n.equity.some(p=>p===null))) invalid();
  const prev=cache.summaries.get(deal.card)??deal;
  const value:DealMetrics={
    eq:n.equity.map((p,i)=>p??prev.eq[i]),
    ev:eq?prev.ev:n.evBb,
  };
  cache.evaluators[lane]=stamp.evaluatorSha256;
  cache.summaries.set(deal.card,value);
  return value;
}
