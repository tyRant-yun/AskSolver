import { studyText } from "../../i18n/study-copy";
import { useEffect, useRef, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";
import { covered, emptyDealCache, readPolicyDeal, type Deal, type DealCache, type DealLane } from "./policy-deal-metrics";
import { fixedPolicyLimit, policyIssueText, policyLimitText, PolicyMetricFailure } from "./policy-metric-issue";
import type { TurnPath } from "../../../contracts/solver/turn";
import { ChanceReport } from "./ChanceReport";
import { usePresentationResult, type Presentation } from "./presentation";
import { usePublishFocus, type Focus } from "./research-focus";
import type { ChanceReportRow, ChanceReportView } from "./chance-report";

export type SavedDealReport = DealCache & {view?:ChanceReportView; limits?:Map<string,string>};

function useChanceReport(id: string, path: string, attempt:number) {
  const [response, setResponse] = useState<{
    id: string;
    path: string;
    value?: { cards: Deal[] };
    error?: string;
  }>();
  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({
      profile: "solutions",
      board: id,
      path,
      report: "chance",
    });
    void fetch("/api/analysis/offline-turn?" + query, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw Error(studyText("cannotLoadTheDealReportForThisNode"));
        const value = await response.json();
        if (
          value.key !== id ||
          value.path !== path ||
          value.seat !== null ||
          value.combo !== null ||
          !Array.isArray(value.cards)
        )
          throw Error(studyText("theReportDoesNotMatchThisNodeReload"));
        if (!abort.signal.aborted) setResponse({ id, path, value });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setResponse({
            id,
            path,
            error: error instanceof Error ? error.message : studyText("couldNotLoadReport"),
          });
      });
    return () => abort.abort();
  }, [id, path, attempt]);
  return response?.id === id && response.path === path ? response : undefined;
}

function chartAction(action: string) {
  const [verb, amount] = action.split(":");
  const known = {
    check: "Check",
    fold: "Fold",
    call: "Call",
    "bet-to": "Bet",
    "raise-to": "Raise",
  }[verb];
  return known ? (amount ? known + "(" + amount + ")" : known) : action;
}

export function CompactChanceReport({
  presentation,
  position,
  id,
  path,
  steps,
  policy,
  cache,
  deal,
  onClose,
}: {
  id: string;
  path: string;
  steps: TurnPath;
  policy?: ArchivedStudyView;
  cache?:Map<string,SavedDealReport>;
  deal: (card: string) => void;
  onClose: () => void;
  presentation?: Presentation;
  position?: Pick<Focus, "studyId" | "path" | "seat">;
}) {
  const en=useProductLocale().locale==="en";
  const [attempt,retry]=useState(0);
  const response = useChanceReport(id, path,attempt);
  const key=JSON.stringify([id,path,policy?.study.gameId,policy?.study.contextId,policy?.study.path]);
  const [saved] = useState<SavedDealReport>(()=>cache?.get(key)??emptyDealCache());
  const [running,setRunning]=useState<string>();
  const [error,setError]=useState<{message:string;card:string}>();
  const [cancelled,setCancelled]=useState(false);
  const controller=useRef<AbortController|undefined>(undefined);
  useEffect(()=>{
    if(cache){
      cache.delete(key);
      if(cache.size>=4) cache.delete(cache.keys().next().value!);
      cache.set(key,saved);
    }
    return ()=>{controller.current?.abort();controller.current=undefined;};
  },[key,cache,saved]);
  usePublishFocus(
    position && response?.value?.cards.length
      ? { ...position, panel: "report" }
      : null,
  );
  usePresentationResult(
    presentation,
    response ? !!response.value?.cards.length : undefined,
  );
  const [view, setView] = useState<ChanceReportView>(saved.view ?? {
    path: steps,
    labels: [],
    sort: "card",
    descending: false,
  });
  if (!response?.value?.cards)
    return (
      <div className="hu-empty" role={response?.error ? "alert" : "status"}>
        {response?.error || studyText("readingRunoutReport")}
        {response?.error && <button type="button" onClick={()=>retry(n=>n+1)}>{studyText("retryLoading")}</button>}
      </div>
    );
  const cards=response.value.cards.map(deal=>({...deal,...saved.summaries.get(deal.card)}));
  const legal=cards.filter(c=>(c.probability??0)>0);
  const open=(lane:DealLane)=>legal.filter(c=>!covered(c,lane));
  const canRead=(lane:DealLane)=>open(lane).filter(c=>!saved.limits?.has(lane+c.card));
  const eq=open("equity"), ev=open("values");
  const stop=()=>{
    controller.current?.abort();controller.current=undefined;
    setRunning(undefined);setCancelled(true);
  };
  async function run(lane:DealLane,only?:string){
    if(!policy||controller.current)return;
    const abort=new AbortController();
    controller.current=abort;
    setError(undefined);setCancelled(false);
    let card="";
    try{
      // One subscription at a time. Preserve complete child summaries on
      // cancellation and never re-request a completed physical card.
      for(const deal of canRead(lane)){
        if(only&&only!==deal.card)continue;
        card=deal.card;
        setRunning((lane==="values"?"EV":"EQ")+" · "+card);
        await readPolicyDeal(policy,deal,lane,saved,abort.signal);
      }
    }catch(reason){
      if(abort.signal.aborted)return;
      const code=reason instanceof PolicyMetricFailure?reason.message:undefined;
      const detail=reason instanceof PolicyMetricFailure?policyLimitText(reason.limitDetail,en):"";
      const message=[policyIssueText(code,en),detail].filter(Boolean).join(" ");
      if(fixedPolicyLimit(code))(saved.limits??=new Map()).set(lane+card,message);
      setError({card,message});
    }finally{
      if(controller.current===abort){controller.current=undefined;setRunning(undefined);}
    }
  }
  const progress=(count:number)=>(legal.length-count)+"/"+legal.length;
  const controls=policy&&<div className="hu-report-options" data-deal-progress>
    <span role="status">{en?"Reachable":"可达牌"} · EQ {progress(eq.length)} · EV {progress(ev.length)}
      {running?" · "+running:cancelled?(en?" · Cancelled":" · 已取消"):""}</span>
    {running?<button type="button" onClick={stop}>{en?"Cancel":"取消计算"}</button>:<>
      {!!canRead("equity").length&&policy.study.policyEvaluationProtocol==="fixed-policy-hybrid/1"&&
        <button type="button" data-compute-deals="equity" onClick={()=>void run("equity")}>{en?"Compute EQ":"计算权益"}</button>}
      {!!canRead("values").length&&<button type="button" data-compute-deals="values" onClick={()=>void run("values")}>
        {ev.length===legal.length?(en?"Compute EV + EQ":"计算 EV 和权益"):(en?"Continue EV":"继续计算 EV")}</button>}
    </>}
    {!running&&error&&<span role="alert">{error.card} · {error.message}</span>}
    {!!saved.limits?.size&&<small>{en?"Skipped on resume because the same limit applies":"以下牌仍受限，继续时保留缺值"} · {[...saved.limits.keys()].map(k=>k.startsWith("values")?"EV "+k.slice(6):"EQ "+k.slice(6)).join(", ")}</small>}
    {!!(eq.length||ev.length)&&<small>{en?"Each mean appears once every possible deal with positive probability has a value.":"所有正概率牌都算出这一项后，才会显示对应均值。"}</small>}
  </div>;
  const rows: ChanceReportRow[] = cards.map((card) => ({
    card: card.card,
    probability: card.probability,
    status:
      card.probability === null
        ? "发牌概率未知"
        : card.probability === 0
          ? "零发牌概率"
          : "已查询",
    ev0: card.ev[0] ?? null,
    ev1: card.ev[1] ?? null,
    eq0: card.eq[0] ?? null,
    eq1: card.eq[1] ?? null,
    actions: card.actions.map((action, index) => ({
      action: chartAction(action),
      frequency: card.frequencies?.[index] ?? null,
    })),
  }));
  return (
    <ChanceReport
      fixed={{ identity: key, rows, controls, coverage: policy ? (row)=>{
        if(row.status!=="已查询")return;
        const pending=ev.some(c=>c.card===row.card);
        if(!pending)return en?"EV ready":"EV 已就绪";
        const reason=saved.limits?.get("values"+row.card);
        if(reason)return <span title={reason}>{en?"Limit reached":"估值受限"}</span>;
        return <button type="button" disabled={!!running} onClick={()=>void run("values",row.card)}
          aria-label={row.card+" EV"}>{en?"Compute EV":"计算 EV"}</button>;
      }:undefined }}
      view={view}
      initialMode="chart"
      showOrigin={false}
      onView={(next) => {if(next){saved.view=next;setView(next);}else onClose();}}
      onNavigate={(next) => {
        const last = next.at(-1);
        if (last?.kind === "deal") deal(last.card);
      }}
    />
  );
}
