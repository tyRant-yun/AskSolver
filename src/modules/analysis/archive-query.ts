import { useCallback, useEffect, useMemo, useState } from "react";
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
import { comboHand } from "./workbench-data";
import { postflopActionLineReachDetail } from "./postflop-line-reach";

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
        offlineDetailsPositionKey(view) !== offlineDetailsPositionKey(first)))
  ) {
    throw Error("档案或节点身份不匹配，请重读。");
  }
  return view;
}

async function readArchiveMetrics(view:ArchivedStudyView,profile:string|null,signal:AbortSignal){
  const q=new URLSearchParams({board:view.key,path:view.path.join("."),player:String(view.player??0),values:"1"});
  if(profile!==null)q.set("profile",profile);
  const response=await fetch("/api/analysis/offline-turn?"+q,{signal,cache:"no-store"});
  if(!response.ok){const code=(await response.json().catch(()=>({}))).code;throw Error(code==="POLICY_VALUE_RESOURCE_LIMIT"||code==="POLICY_VALUE_TIMEOUT"?code:"ARCHIVE_VALUE_UNAVAILABLE");}
  const next:ArchivedStudyView=await response.json();
  const stored=view.study.profile==="stored-values/1";
  if(next.nonterminalEv!=="ARCHIVED"||next.study?.profile!==view.study.profile||
     (stored?(next.study.valueStatus!=="stored-ready"||next.study.evaluation!==undefined):
      (next.study.valueStatus!=="ready"||next.study.evaluation?.archiveSha256!==view.identity||
       !/^[a-f0-9]{64}$/.test(next.study.evaluation.evaluatorSha256)))||
     offlineDetailsPositionKey(next)!==offlineDetailsPositionKey(view)||
     next.player!==view.player||next.actor!==view.actor||next.kind!==view.kind||next.potBb!==view.potBb||
     next.study.gameId!==view.study.gameId||next.study.contextId!==view.study.contextId||
     next.study.absoluteReach!==view.study.absoluteReach||
     JSON.stringify(next.study.actions)!==JSON.stringify(view.study.actions)||
     JSON.stringify(next.study.path)!==JSON.stringify(view.study.path))
    throw Error("Archived value identity mismatch");
  return next;
}
export function automaticallyReadValues(view:ArchivedStudyView|undefined,autoStoredValues=true){
  return view?.kind!=="chance"&&(view?.study.profile==="fixed-policy-lazy/1"||autoStoredValues&&view?.study.profile==="stored-values/1");
}
const metricCacheLimit=12;
export function lazyMetricCacheKey(view:ArchivedStudyView) {
  return JSON.stringify([view.identity,offlineDetailsPositionKey(view),view.player,view.actor,view.kind,view.study?.profile]);
}
export function rememberLazyMetrics(cache:Map<string,ArchivedStudyView>, key:string, view:ArchivedStudyView) {
  cache.delete(key);
  cache.set(key,view);
  if(cache.size>metricCacheLimit)cache.delete(cache.keys().next().value!);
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
  equityRequested: boolean, valueRequested=false, autoStoredValues=true,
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
  const [rangePosition, request] = useState<Position>();
  const wantsRanges = rangePosition === position && first?.kind === "decision";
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
      [position, first, canSwitch],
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
  // Stored metrics are read only after strategy is usable, for the visible
  // seat/terminal summary or explicit value view. Full strategy archives
  // automatically compute the selected position after strategy arrives.
  // Both are identity-bound and independently abortable.
  const metricCache=useMemo(()=>new Map<string,ArchivedStudyView>(),[study,profile,refresh]);
  const metricKey=metricSource?lazyMetricCacheKey(metricSource):undefined;
  const cachedMetrics=metricKey===undefined?undefined:metricCache.get(metricKey);
  const wantsMetrics=!!metricSource&&(automaticallyReadValues(metricSource,autoStoredValues)||valueRequested||manual===position||wantsRanges&&metricSource.study.profile==="stored-values/1");
  const loadMetrics=useMemo(()=>metricSource&&metricKey!==undefined?(signal:AbortSignal)=>readArchiveMetrics(metricSource,profile,signal).then(next=>{
    if(!signal.aborted)rememberLazyMetrics(metricCache,metricKey,next);
    return next;
  }):undefined,[metricSource,profile,metricEpoch,metricKey,metricCache]);
  const metrics=useRequest(loadMetrics,wantsMetrics&&!cachedMetrics);
  const view=(wantsMetrics||metricSource?.study.profile==="fixed-policy-lazy/1"?(metrics?.value??cachedMetrics):undefined)??base;
  const requestValues=useCallback(()=>{requestMetric(position);setMetricEpoch(n=>n+1);},[position]);

  // Explicit bilateral range detail needs the second seat's stored values.
  // It never launches from normal strategy navigation.
  const alternate=otherSeat?first:second;
  const alternateStored=alternate?.nonterminalEv==="ARCHIVED"&&alternate.study.profile==="stored-values/1"?alternate:undefined;
  const alternateKey=alternateStored?lazyMetricCacheKey(alternateStored):undefined;
  const alternateCached=alternateKey===undefined?undefined:metricCache.get(alternateKey);
  const loadAlternate=useMemo(()=>alternateStored&&alternateKey!==undefined?(signal:AbortSignal)=>readArchiveMetrics(alternateStored,profile,signal).then(next=>{
    if(!signal.aborted)rememberLazyMetrics(metricCache,alternateKey,next);
    return next;
  }):undefined,[alternateStored,alternateKey,profile,metricCache,metricEpoch]);
  const alternateMetric=useRequest(loadAlternate,wantsRanges&&!alternateCached);
  const firstDetails=otherSeat?(alternateMetric?.value??alternateCached??first):view??first;
  const secondDetails=otherSeat?view??second:(alternateMetric?.value??alternateCached??second);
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
  const requestRanges = useCallback(() => request(position), [position]);
  const rows = useMemo(() => archiveRows(view, eq?.value), [view, eq?.value]);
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
    loading: !active,
    error: active?.error,
    rows,
    equityError: eqFirst?.error ?? eqSecond?.error,
    equityLoading:
      !!view && needsSeparateEquity(view) && equityRequested && !eq,
    ranges: bilateral?.ranges,
    rangeError: other?.error ?? alternateMetric?.error ?? bilateral?.error,
    requestRanges,
    metricLoading:wantsMetrics&&!metrics&&!cachedMetrics,
    metricError:metrics?.error,
    requestValues,
    loadLineReach,
  };
}
