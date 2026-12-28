import { useArchiveWork, type ArchiveWork } from "./archive-work";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type {
  ArchivedStudyView,
  OfflineShowdownEquity,
  OfflineTurnRow,
  OfflineTurnView,
} from "../../../contracts/solver/offline-turn-source";
import {
  buildOfflineRangeDetails,
  offlineDetailsPositionKey,
} from "./offline-range-details";
import { comboHand, comboKey } from "./workbench-data";
import { postflopActionLineReachDetail } from "./postflop-line-reach";
import { mayReadSelectedPolicyValues, useRootPolicyEvaluation, type CurrentPolicyMetrics, type PolicyMetricStatus } from "./policy-evaluation-client";
import { policyMetricIssue, PolicyMetricFailure } from "./policy-metric-issue";
export { rememberLazyMetrics } from "./archive-work";

type Seat = 0 | 1;
type Position = { study: string; profile: string | null; path: string | null };

function endpoint(
  { study, profile, path }: Position,
  seat?: Seat,
  equity = false,
) {
  const q = new URLSearchParams({ board: study });
  if (profile !== null) q.set("profile", profile);
  if (path !== null) q.set("path", path);
  if (seat !== undefined) q.set("player", String(seat));
  return "/api/analysis/offline-turn" + (equity ? "/equity?" : "?") + q;
}

export async function readArchive(
  position: Position,
  signal: AbortSignal,
  first?: OfflineTurnView,
) {
  const seat = first ? (first.player === 0 ? 1 : 0) : undefined;
  const path = first ? first.path.join(".") : position.path;
  const r = await fetch(endpoint({ ...position, path }, seat), {
    signal,
    cache: "no-store",
  });
  if (!r.ok) {
    const error = await r.json();
    throw Error(error.message ?? "本机离线档不可用。");
  }
  const view: OfflineTurnView = await r.json();
  if (
    !view ||
    view.sourceKind !== "offline-turn-policy/1" ||
    view.key !== position.study ||
    !view.identity ||
    !["ARCHIVED", "NOT_MATERIALIZED"].includes(view.nonterminalEv) ||
    !Array.isArray(view.steps) ||
    !Array.isArray(view.publicBoard) ||
    !Array.isArray(view.path) ||
    (path !== null && view.path.join(".") !== path) ||
    (view.kind === "decision" &&
      (!Array.isArray(view.rows) ||
        (view.player !== 0 && view.player !== 1))) ||
    (view.nonterminalEv === "ARCHIVED" &&
      (!view.study ||
        !Array.isArray(view.blockedRows) ||
        view.key !== "study-" + view.identity)) ||
    (first &&
      (view.kind !== first.kind ||
        view.player !== seat ||
        view.actor !== first.actor ||
        view.nonterminalEv !== first.nonterminalEv ||
        (first.nonterminalEv === "ARCHIVED" && view.nonterminalEv === "ARCHIVED" &&
          (archiveRevision(view) !== archiveRevision(first) ||
            view.study.profile !== first.study.profile ||
            view.study.policyEvaluationProtocol !== first.study.policyEvaluationProtocol ||
            view.study.gameId !== first.study.gameId || view.study.contextId !== first.study.contextId ||
            view.potBb !== first.potBb || view.study.absoluteReach !== first.study.absoluteReach ||
            JSON.stringify(view.study.path) !== JSON.stringify(first.study.path))) ||
        offlineDetailsPositionKey(view) !== offlineDetailsPositionKey(first)))
  ) {
    throw Error("档案或节点身份不匹配，请重读。");
  }
  return view;
}

/** A value reply may enrich the current rows, never replace their strategy or reach. */
export function equalArchiveStrategy(a:ArchivedStudyView,b:ArchivedStudyView) {
  const rows=[...(a.rows??[]),...(a.blockedRows??[])], next=[...(b.rows??[]),...(b.blockedRows??[])];
  if(rows.length!==next.length||a.rows?.length!==b.rows?.length)return false;
  const lookup=new Map(next.map(row=>[comboKey(row.combo),row]));
  if(lookup.size!==next.length)return false;
  const near=(x:number|null|undefined,y:number|null|undefined)=>x==null||y==null?x===y:Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=1e-12;
  for(const row of rows){
    const other=lookup.get(comboKey(row.combo));
    lookup.delete(comboKey(row.combo));
    if(!other||row.hand!==other.hand||row.availability!==other.availability||!near(row.ownReachWeight,other.ownReachWeight)||
      !near(row.compatibleMass,other.compatibleMass)||!near(row.conditionalProbability,other.conditionalProbability)||
      (row.allocation===null)!==(other.allocation===null)||
      row.allocation&&other.allocation&&(row.allocation.length!==other.allocation.length||row.allocation.some((p,i)=>!near(p,other.allocation![i]))))return false;
  }
  return lookup.size===0;
}
export async function readArchiveMetrics(view:ArchivedStudyView,profile:string|null,signal:AbortSignal,mode:"values"|"equity"="values"){
  const q=new URLSearchParams({board:view.key,path:view.path.join("."),player:String(view.player??0),[mode]:"1"});
  if(profile!==null)q.set("profile",profile);
  const response=await fetch("/api/analysis/offline-turn?"+q,{signal,cache:"no-store"});
  if (!response.ok) {
    throw new PolicyMetricFailure(await response.json().catch(() => null));
  }
  const next:ArchivedStudyView=await response.json();
  const stored=view.study.profile==="stored-values/1";
  const status=String(next.study?.valueStatus), method=String(next.study?.evaluation?.method);
  const expected=mode==="equity"?"equity-ready":"ready";
  const windowed=view.study.policyLayout==="policy-explicit-river-window/1";
  const expectedMethod=mode==="equity"?"fixed-reached-equity-native/1":
    windowed?"explicit-river-window-fixed-policy/1":"fixed-subtree-native/1";
  if(next.nonterminalEv!=="ARCHIVED"||next.study?.profile!==view.study.profile||
     lazyMetricCacheKey(next)!==lazyMetricCacheKey(view)||
     next.study.policyLayout!==view.study.policyLayout||next.study.scope!==view.study.scope||
     next.study.policyEvaluationProtocol!==view.study.policyEvaluationProtocol||
     (windowed&&(stored||mode==="equity"||view.study.policyEvaluationProtocol!==undefined))||
     (stored?(next.study.valueStatus!=="stored-ready"||next.study.evaluation!==undefined):
      (status!==expected||method!==expectedMethod||next.study.evaluation?.archiveSha256!==view.identity||
       !/^[a-f0-9]{64}$/.test(next.study.evaluation.evaluatorSha256)))||
     (mode==="equity"&&(stored||next.study.evBb.some(v=>v!==null)||next.study.eqr.some(v=>v!==null)||
       (next.rows??[]).some(row=>row.evBb!==null||row.actionEvBb!==null)))||
     !equalArchiveStrategy(view,next)||
     offlineDetailsPositionKey(next)!==offlineDetailsPositionKey(view)||
     next.player!==view.player||next.actor!==view.actor||next.kind!==view.kind||next.potBb!==view.potBb||
     next.study.gameId!==view.study.gameId||next.study.contextId!==view.study.contextId||
     next.study.absoluteReach!==view.study.absoluteReach||
     JSON.stringify(next.study.actions)!==JSON.stringify(view.study.actions)||
     JSON.stringify(next.study.path)!==JSON.stringify(view.study.path))
    throw Error("Archived value identity mismatch");
  if (!stored && mode==="values" && hasPolicyMass(view) && !completePolicyValues(next))
    throw Error("POLICY_EV_INCOMPLETE");
  return next;
}

const positiveMass=(row:OfflineTurnRow)=>row.compatibleMass>0||(row.conditionalProbability??0)>0;
export function hasPolicyMass(view:ArchivedStudyView) {
  return view.kind!=="chance" && !!view.rows?.some(positiveMass);
}

export function completePolicyValues(view:ArchivedStudyView) {
  if (!hasPolicyMass(view)||view.study.evBb.length!==2||!view.study.evBb.every(Number.isFinite)) return false;
  const actor=view.actor!=null && view.player===view.actor;
  return !!view.rows?.every(row=>!positiveMass(row)||Number.isFinite(row.evBb)&&(!actor||
    row.actionEvBb?.length===view.study.actions.length&&row.actionEvBb.every(Number.isFinite)));
}

export function automaticallyReadValues(view:ArchivedStudyView|undefined,autoStoredValues=true,autoPolicyValues=true){
  return view?.kind!=="chance"&&(autoPolicyValues&&view?.study.profile==="fixed-policy-lazy/1"&&hasPolicyMass(view)||autoStoredValues&&view?.study.profile==="stored-values/1");
}
/** Zero joint mass includes blocked combinations even when own reach is positive. */
export function completePolicyEquity(view: Pick<ArchivedStudyView, "rows">) {
  return !!view.rows?.some(positiveMass) && view.rows.every(row =>
    !(row.compatibleMass > 0 || (row.conditionalProbability ?? 0) > 0) ||
    (row.equity !== null && Number.isFinite(row.equity) && row.equity >= 0 && row.equity <= 1)
  );
}

export function archiveRevision(view: ArchivedStudyView) {
  const s = view.study;
  return JSON.stringify([view.identity, view.key, s?.readerRevision, s?.profile, s?.policyLayout,
    s?.policyEvaluationProtocol, s?.gameId, s?.contextId, s?.mode, s?.scope, s?.analysis, s?.units,
    s?.provenance, s?.nodeLock, s?.lockReference?.encoding, s?.reportCapabilities, s?.rootPotBb]);
}
export function metricRequestKey(view: ArchivedStudyView, profile: string | null, mode: string) {
  return JSON.stringify([profile, mode, lazyMetricCacheKey(view)]);
}
export async function readNodeMetric(work: ArchiveWork, base: ArchivedStudyView, profile: string | null,
  signal: AbortSignal, mode: "equity" | "values", urgent = true) {
  const key = metricRequestKey(base, profile, mode);
  const result = await work.read(key, signal, async shared => {
    const value = await readArchiveMetrics(base, profile, shared, mode);
    if (mode === "equity" && !completePolicyEquity(value)) throw Error("POLICY_EQUITY_INCOMPLETE");
    return value;
  }, urgent, true, mode);
  signal.throwIfAborted();
  if (!equalArchiveStrategy(base,result)) {
    work.forget(key,result);
    throw Error("Archived strategy mismatch");
  }
  return result;
}

function cachedNode(work: ArchiveWork, source: OfflineTurnView | undefined, profile: string | null, mode: string) {
  if (source?.nonterminalEv !== "ARCHIVED") return;
  return verifiedPreviousValues(source,work.peek(metricRequestKey(source, profile, mode)));
}

// Keep requests attached to their physical seat even when the selected player
// changes. A bilateral request never selects the opponent or asks for EV.
function useSeatEquity(
  source: OfflineTurnView | undefined, profile: string | null, requested: boolean,
  work: ArchiveWork, epoch: number, previous?: ArchivedStudyView, hideCache = false,
) {
  const view = source?.nonterminalEv === "ARCHIVED" && source.kind === "decision" &&
    source.study.profile === "fixed-policy-lazy/1" &&
    source.study.policyEvaluationProtocol === "fixed-policy-hybrid/1" ? source : undefined;
  const key = view && lazyMetricCacheKey(view);
  const generation = work.snapshot();
  const full = useMemo(() => !hideCache && view ? cachedNode(work,view,profile,"values") ??
    (previous?.study.valueStatus === "ready" ? previous : undefined) : undefined,
    [work,view,profile,previous,hideCache,generation]);
  const positive = view && hasPolicyMass(view);
  const cached = useMemo(() => !hideCache && view ? cachedNode(work,view,profile,"equity") ??
    (previous?.study.valueStatus === "equity-ready" ? previous : undefined) : undefined,
    [work,view,profile,previous,hideCache,generation]);
  const combined = useMemo(() => full && completePolicyEquity(full) ? full : undefined, [full]);
  const load = useMemo(() => view && key !== undefined ? async (signal: AbortSignal) => {
    return readNodeMetric(work, view, profile, signal, "equity");
  } : undefined, [view, key, profile, epoch, work]);
  const reply = useRequest(load, requested && !!positive && !combined && !cached);
  const exact = cached ?? reply?.value;
  // A later EV reply can omit EQ. Keep a verified EQ reply for this same
  // cache key, matching by physical combo (row order is not a contract).
  const value = useMemo(() => {
    if (combined || !full || !exact) return combined ?? exact;
    const byCombo = new Map(exact.rows?.map(row => [comboKey(row.combo), row.equity]));
    return {
      ...full,
      study: { ...full.study, equity: exact.study.equity },
      rows: full.rows?.map(row => ({...row, equity: byCombo.get(comboKey(row.combo)) ?? null})),
    };
  }, [combined, full, exact]);
  const error = value ? undefined : reply?.error;
  const status: PolicyMetricStatus = source && !positive ? "not-applicable" :
    value ? "ready" : error ? "error" : requested ? "loading" : "deferred";
  return { value, status, error, limit: error ? reply?.limit : undefined };
}

export function lazyMetricCacheKey(view:ArchivedStudyView) {
  return JSON.stringify([offlineDetailsPositionKey(view), view.player, view.actor, view.kind, view.potBb,
    archiveRevision(view), view.stacksBb, view.investedBb, view.study?.actions, view.study?.lockReference, view.study?.path, view.study?.absoluteReach]);
}
// A fresh strategy read must independently authorize this node. Keep its
// metadata and controls even when the previous metrics are still applicable.
export function verifiedPreviousValues(base?: ArchivedStudyView, previous?: ArchivedStudyView): ArchivedStudyView | undefined {
  if (!base || !previous || base.kind !== "decision" ||
      lazyMetricCacheKey(base) !== lazyMetricCacheKey(previous) ||
      base.study.lockReference?.encoding !== previous.study.lockReference?.encoding ||
      JSON.stringify(base.study.actions) !== JSON.stringify(previous.study.actions) ||
      !equalArchiveStrategy(base, previous)) return;
  const {valueStatus, evaluation, evBb, equity, eqr} = previous.study;
  if (base.study.profile === "stored-values/1") {
    if (base.study.valueStatus !== "stored-deferred" || valueStatus !== "stored-ready" || evaluation) return;
  } else if (base.study.profile !== "fixed-policy-lazy/1" || base.study.valueStatus !== "deferred" ||
      evaluation?.archiveSha256 !== base.identity || !/^[a-f0-9]{64}$/.test(evaluation.evaluatorSha256) ||
      !(valueStatus === "ready" && completePolicyValues(previous) ||
        valueStatus === "equity-ready" && completePolicyEquity(previous))) return;
  return {...base, rows: previous.rows, study: {...base.study, valueStatus, evaluation, evBb, equity, eqr}};
}

type ArchiveRootRanges = {
  board: string[];
  rows: [OfflineTurnRow[], OfflineTurnRow[]];
};

function archiveRootReader(position: Position) {
  let pending:
    | { abort: AbortController; task: Promise<ArchiveRootRanges> }
    | undefined;
  return {
    read(view: ArchivedStudyView) {
      if (pending) return pending.task;
      const abort = new AbortController();
      const task = (async (): Promise<ArchiveRootRanges> => {
        const first = view.path.length
          ? await readArchive(position, abort.signal)
          : view;
        if (
          first.nonterminalEv !== "ARCHIVED" ||
          first.identity !== view.identity ||
          first.kind !== "decision" ||
          !first.rows
        )
          throw Error("行动线起点与当前存档不匹配。");
        const other = await readArchive(position, abort.signal, first);
        if (!other.rows) throw Error("行动线起点缺少一方范围。");
        return {
          board: first.publicBoard,
          rows:
            first.player === 0
              ? [first.rows, other.rows]
              : [other.rows, first.rows],
        };
      })();
      pending = { abort, task };
      void task.catch(() => {
        if (pending?.task === task) pending = undefined;
      });
      return task;
    },
    close() {
      pending?.abort.abort();
      pending = undefined;
    },
  };
}

async function readEquity(
  view: OfflineTurnView,
  profile: string | null,
  signal: AbortSignal,
) {
  const position = { study: view.key, profile, path: view.path.join(".") };
  const response = await fetch(endpoint(position, view.player, true), {
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw Error("摊牌权益暂不可用。");
  const eq: OfflineShowdownEquity = await response.json();
  if (
    eq.method !== "exact-showdown-reached-range/1" ||
    eq.identity !== view.identity ||
    eq.key !== view.key ||
    eq.path.join(".") !== position.path ||
    eq.board.join(",") !== view.publicBoard.join(",") ||
    eq.player !== view.player
  ) {
    throw Error("权益与当前节点不匹配。");
  }
  return eq;
}

// Keying by the request object hides the previous response on the render before effect cleanup.
function useRequest<T>(
  request: ((signal: AbortSignal) => Promise<T>) | undefined,
  enabled = true,
) {
  const [state, setState] = useState<{
    request: typeof request;
    value?: T;
    error?: string;
    limit?: PolicyMetricFailure["limitDetail"];
  }>();
  const result = request && state?.request === request ? state : undefined;
  useEffect(() => {
    if (!request || result || !enabled) return;
    const abort = new AbortController();
    void request(abort.signal)
      .then((value) => {
        if (!abort.signal.aborted) setState({ request, value });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setState({
            request,
            error: error instanceof Error ? error.message : "读取失败。",
            limit: error instanceof PolicyMetricFailure ? error.limitDetail : undefined,
          });
      });
    return () => abort.abort();
  }, [request, result, enabled]);
  return result;
}

export function archiveRows(
  view?: OfflineTurnView,
  equity?: OfflineShowdownEquity,
) {
  const values = new Map(equity?.results.map((row) => [row.combo, row.equity]));
  return (view?.rows ?? []).map((row) => ({
    ...row,
    hand: comboHand(row.combo),
    equity:
      view?.nonterminalEv === "ARCHIVED"
        ? row.equity
        : (values.get(row.combo) ?? null),
  }));
}

export function needsSeparateEquity(view: OfflineTurnView) {
  return (
    view.kind === "decision" &&
    !view.conditionalStudy &&
    view.nonterminalEv !== "ARCHIVED"
  );
}

function useLegacyEquity(
  view: OfflineTurnView | undefined,
  profile: string | null,
  enabled: boolean,
) {
  return useRequest(
    useMemo(
      () =>
        view && needsSeparateEquity(view)
          ? (signal: AbortSignal) => readEquity(view, profile, signal)
          : undefined,
      [view, profile],
    ),
    enabled,
  );
}

export function useArchiveQuery(
  study: string,
  profile: string | null,
  path: string | null,
  player: Seat | null,
  refresh: number,
  equityRequested: boolean, valueRequested=false, autoStoredValues=true, autoPolicyValues=true, autoRoot=true,
  previousValues?: ArchivedStudyView, deferPrevious=false,
) {
  const position = useMemo(
    () => ({ study, profile, path }),
    [study, profile, path, refresh],
  );
  const root = useRequest(
    useMemo(
      () => (signal: AbortSignal) => readArchive(position, signal),
      [position],
    ),
  );
  const first = root?.value;
  const [rangeRequest, request] = useState<{ position: Position; mode: "details" | "blockers" }>();
  const [otherEpoch, retryOther] = useState(0);
  const wantsRanges = rangeRequest?.position === position && first?.kind === "decision";
  const canSwitch =
    first?.kind === "decision" || first?.nonterminalEv === "ARCHIVED";
  const otherSeat =
    canSwitch && first && player !== null && player !== first.player;
  // Keep exactly the two seat responses for this node. Changing tabs or themes does not reread it.
  const other = useRequest(
    useMemo(
      () =>
        first && canSwitch
          ? (signal: AbortSignal) => readArchive(position, signal, first)
          : undefined,
      [position, first, canSwitch, otherEpoch],
    ),
    wantsRanges || otherSeat,
  );
  const second = other?.value;
  const active = otherSeat ? other : root;
  const base = active?.value;
  const metricSource=base?.nonterminalEv==="ARCHIVED"&&
    (base.study.profile==="fixed-policy-lazy/1"||base.study.profile==="stored-values/1")?base:undefined;
  const [manual,requestMetric]=useState<Position>();
  const [metricEpoch,setMetricEpoch]=useState(0);
  const [equityEpoch,setEquityEpoch]=useState(0);
  const [manualEquity,setManualEquity]=useState<Position>();
  // Stored metrics are read only after strategy is usable, for the visible
  // seat/terminal summary or explicit value view. Full strategy archives
  // automatically compute the selected position after strategy arrives.
  // Both are identity-bound and independently abortable.
  const work = useArchiveWork();
  const generation = useSyncExternalStore(work.subscribe, work.snapshot);
  const prior = useMemo(() =>
    cachedNode(work,metricSource,profile,"values") ??
    (refresh === 0 ? verifiedPreviousValues(metricSource, previousValues) : undefined) ??
    cachedNode(work,metricSource,profile,"equity"),
    [metricSource, previousValues, refresh, profile, work, generation]);
  // A frequency-only presentation must first render its exact deferred
  // identity. After the ACK, the renderer may restore verified local values.
  const [restored, restore] = useState<Position>();
  const restorableValues = deferPrevious && restored !== position && manual !== position && !valueRequested &&
    !equityRequested && !wantsRanges ? prior : undefined;
  const previous = restorableValues ? undefined : prior;
  const priorFull = previous?.study.valueStatus === "equity-ready" ? undefined : previous;
  const cachedMetrics=priorFull;
  const policySource=metricSource?.study.profile==="fixed-policy-lazy/1"?metricSource:undefined;
  const independentEquity=policySource?.study.policyEvaluationProtocol==="fixed-policy-hybrid/1";
  const wantsDetails = wantsRanges && rangeRequest.mode === "details";
  const wantsActiveEquity = autoPolicyValues || equityRequested || valueRequested ||
    manual === position || manualEquity === position;
  const firstEq = useSeatEquity(first, profile, wantsDetails || (!otherSeat && wantsActiveEquity),
    work, equityEpoch, otherSeat ? undefined : previous, !!restorableValues);
  const secondEq = useSeatEquity(second, profile, wantsDetails || (otherSeat && wantsActiveEquity),
    work, equityEpoch, otherSeat ? previous : undefined, !!restorableValues);
  const selectedEq = otherSeat ? secondEq : firstEq;
  // Only the selected seat gates the automatic EV request. Opening, closing
  // or retrying the other seat must not restart a selected-node evaluation.
  const equitySettled = !independentEquity || selectedEq.status !== "loading";
  const applicable=!!metricSource&&metricSource.kind!=="chance"&&(!policySource||hasPolicyMass(policySource));
  const rootEvaluation=useRootPolicyEvaluation(study,base,autoRoot);
  const selectedRoot=policySource?.study.path.length===0;
  const managed=autoRoot&&independentEquity&&policySource?.study.scope==="complete-tree";
  const rootStatus=rootEvaluation.value?.status;
  const waiting=!mayReadSelectedPolicyValues(selectedRoot,managed,rootStatus);
  const readingRoot=waiting && (!!rootEvaluation.pending || rootEvaluation.running);
  const rootError=waiting && (rootStatus==="error" || rootStatus==="resource-limit") ?
    policyMetricIssue({code:rootStatus==="error"?"POLICY_VALUE_UNAVAILABLE":"POLICY_VALUE_RESOURCE_LIMIT",
      reason:rootEvaluation.value?.error}):undefined;
  const wantsMetrics=applicable&&equitySettled&&!waiting&&(automaticallyReadValues(metricSource,autoStoredValues,autoPolicyValues)||valueRequested||manual===position||!independentEquity&&manualEquity===position||(wantsRanges||equityRequested)&&(metricSource.study.profile==="stored-values/1"||!!policySource&&!independentEquity));
  const loadMetrics=useMemo(()=>metricSource?(signal:AbortSignal)=>
    readNodeMetric(work,metricSource,profile,signal,"values"):undefined,[metricSource,profile,metricEpoch,work]);
  const metrics=useRequest(loadMetrics,wantsMetrics&&!cachedMetrics);
  const full = wantsMetrics || policySource || priorFull ? cachedMetrics ?? metrics?.value : undefined;
  const view = selectedEq.value ?? full ?? base;
  const requestValues=useCallback(()=>{
    if(waiting){
      if(!readingRoot)void rootEvaluation.command(rootStatus==="paused"?"resume":"start-root");
      return;
    }
    requestMetric(position);setMetricEpoch(n=>n+1);
  },[position,waiting,readingRoot,rootEvaluation.command,rootStatus]);
  const requestPolicyEquity=useCallback(()=>{
    setManualEquity(position);
    setEquityEpoch(n=>n+1);
    if (other?.error) retryOther(n=>n+1);
  },[position,other?.error]);
  const ready=!!full&&(!policySource||completePolicyValues(full));
  const selectedStatus: PolicyMetricStatus = policySource?.kind !== "decision" || !applicable ? "not-applicable" :
    independentEquity ? selectedEq.status : ready ? completePolicyEquity(full) ? "ready" : "not-applicable" : metrics?.error ? "error" :
    wantsMetrics ? "loading" : "deferred";
  const secondStatus = other?.error ? "error" : secondEq.status;
  const equityBySeat: [PolicyMetricStatus, PolicyMetricStatus] | undefined =
    wantsDetails && independentEquity && first
      ? first.player === 0 ? [firstEq.status, secondStatus] : [secondStatus, firstEq.status]
      : undefined;
  const currentPolicyMetrics:CurrentPolicyMetrics|undefined=policySource?{
    equity: !equityBySeat ? selectedStatus : equityBySeat.includes("loading") ? "loading" :
      equityBySeat.includes("error") ? "error" : equityBySeat.every(s=>s==="ready") ? "ready" : "not-applicable",
    equityBySeat, selectedPlayer: policySource.player,
    ev:!applicable?"not-applicable":ready?"ready":metrics?.error||rootError?"error":wantsMetrics||readingRoot?"loading":"deferred",
    equityError: equityBySeat ? firstEq.error ?? secondEq.error ?? other?.error :
      independentEquity ? selectedEq.error : metrics?.error,
    evError:ready?undefined:metrics?.error??rootError, evLimit:ready?undefined:metrics?.limit??(rootError?rootEvaluation.value?.limitDetail:undefined),
    equityLimit:equityBySeat?firstEq.limit??secondEq.limit:independentEquity?selectedEq.limit:metrics?.limit,
  }:undefined;

  // Only project the other seat after a successful selected-node evaluation.
  // A denied EV, an equity-only request or a blocker panel must not start it.
  const alternate=otherSeat?first:second;
  const alternateStored=alternate?.nonterminalEv==="ARCHIVED"&&
    (alternate.study.profile==="stored-values/1" ||
     (wantsDetails&&ready&&alternate.study.profile==="fixed-policy-lazy/1"&&hasPolicyMass(alternate)))
    ?alternate:undefined;
  const alternateCached=useMemo(()=>cachedNode(work,alternateStored,profile,"values"),[work,alternateStored,profile,generation]);
  const loadAlternate=useMemo(()=>alternateStored?(signal:AbortSignal)=>
    readNodeMetric(work,alternateStored,profile,signal,"values"):undefined,[alternateStored,profile,work,metricEpoch]);
  const alternateMetric=useRequest(loadAlternate,wantsRanges&&!alternateCached);
  const alternateEq=otherSeat?firstEq.value:secondEq.value;
  const otherValues=alternateEq?.study.valueStatus==="ready"?alternateEq:alternateMetric?.value??alternateCached??alternateEq;
  const firstDetails=otherSeat?(otherValues??first):view??first;
  const secondDetails=otherSeat?view??second:(otherValues??second);
  // Legacy showdown requests share a single worker. Preserve ranges when that worker fails.
  const eqFirst = useLegacyEquity(
    first,
    profile,
    wantsRanges || (equityRequested && !otherSeat),
  );
  const eqSecond = useLegacyEquity(
    second,
    profile,
    wantsRanges ? !!eqFirst : equityRequested && otherSeat,
  );
  const eq = otherSeat ? eqSecond : eqFirst;
  const bilateral = useMemo(() => {
    if (!wantsRanges || !firstDetails || !secondDetails) return;
    try {
      const result =
        firstDetails.player === 0
          ? buildOfflineRangeDetails(
              [firstDetails, secondDetails],
              [eqFirst?.value, eqSecond?.value],
            )
          : buildOfflineRangeDetails(
              [secondDetails, firstDetails],
              [eqSecond?.value, eqFirst?.value],
            );
      return { ranges: result.series };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : "双方范围校验失败。",
      };
    }
  }, [firstDetails, secondDetails, eqFirst, eqSecond, wantsRanges]);
  const requestRanges = useCallback((mode: "details" | "blockers" | null = "details") => {
    request(mode ? {position, mode} : undefined);
  }, [position]);
  const eqStatus=policySource ? selectedStatus : undefined,evStatus=currentPolicyMetrics?.ev;
  const rows = useMemo(() => {
    const data=archiveRows(view,eq?.value);
    if(!eqStatus||!evStatus)return data;
    return data.map(row=>({...row,equity:eqStatus==="ready"?row.equity:null,
      evBb:evStatus==="ready"?row.evBb:null,actionEvBb:evStatus==="ready"?row.actionEvBb:null}));
  }, [view, eq?.value,eqStatus,evStatus]);
  const rootReader = useMemo(
    () => archiveRootReader({ study, profile, path: "" }),
    [study, profile, refresh],
  );
  useEffect(() => () => rootReader.close(), [rootReader]);
  const loadLineReach = useMemo(() => {
    if (
      view?.kind !== "decision" ||
      view.nonterminalEv !== "ARCHIVED" ||
      view.study.scope !== "complete-tree" ||
      view.player === undefined
    )
      return;
    const player = view.player;
    return async () => {
      const root = await rootReader.read(view);
      return postflopActionLineReachDetail(
        root.rows,
        root.board,
        rows,
        view.publicBoard,
        player,
      );
    };
  }, [rootReader, rows, view]);
  return {
    view,
    work, base,
    loading: !active,
    error: active?.error,
    rows,
    equityError: eqFirst?.error ?? eqSecond?.error,
    equityLoading:
      !!view && needsSeparateEquity(view) && equityRequested && !eq,
    ranges: bilateral?.ranges,
    rangeError: other?.error ?? (!policySource ? alternateMetric?.error : undefined) ?? bilateral?.error,
    rangeValueError: policySource ? alternateMetric?.error : undefined,
    requestRangeValues: applicable && policySource && !metrics?.error && !rootError && !readingRoot && ((!ready && !wantsMetrics) || alternateMetric?.error) ? requestValues : undefined,
    requestRanges,
    metricLoading:wantsMetrics&&!metrics&&!cachedMetrics,
    metricError:ready?undefined:metrics?.error,
    rootEvaluation,currentPolicyMetrics,requestPolicyEquity,restorableValues,
    restoreValues: () => restore(position),
    requestValues,
    loadLineReach,
  };
}
