import { postflopLineReachFromInputs } from "./postflop-line-reach";
import { useProductLocale } from "../../i18n/product-locale";
import { studyText } from "../../i18n/study-copy";
import { useLocation } from "react-router-dom";
import { ArchivePosition, useArchivePosition } from "./ArchivePosition";
import { readVisit } from "./archive-visit";
import { CompactChanceReport, type SavedDealReport } from "./CompactReports";
import { CompactEvReport } from "./CompactEvReport";
import { requestRiverLeaf, useRiverCardBatch } from "./useRiverCardBatch";
import type { BatchItem } from "./river-card-batch";
import {
  useContext, useEffect,useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import type {
  OfflineRiverAction,
  OfflineRiverResult,
  OfflineTurnView,
} from "../../../contracts/solver/offline-turn-source";
import { ArchiveSource } from "./archive-source";
import { ArchiveRangeTransfer } from "./ArchiveRangeTransfer";
import s from "./RealAnalysisPage.module.css";
import { ArchiveReadiness } from "./ArchiveReadiness";
import { lazyMetricCacheKey, useArchiveQuery, verifiedPreviousValues } from "./archive-query";
import {
  VisibleArchive, matchesPresentation, loadedHarnessIdentity,
  usePresentationResult,
  type Presentation,
} from "./presentation";
import { availableDeals, cardName } from "./archive-display";
import { ArchiveDeals } from "./archive-deals";
import { actionLabel } from "./action-label";
import { HuResearchWorkbench } from "./HuResearchWorkbench";
import type { Focus } from "./research-focus";
import { comboHand } from "./workbench-data";
import { restoreRiverEntryWeight } from "./entry-weighted-line-reach";

type Props = ComponentProps<typeof HuResearchWorkbench>;
const riverAction = (a: OfflineRiverAction, stack?: number) =>
  a.toCbb === null
    ? a.action
    : (a.toCbb === stack ? "AllIn" : a.action) + "(" + a.toCbb + ")";
const riverBoardId = (view: OfflineTurnView | undefined) =>
  view?.kind === "river"
    ? [view.identity, view.path.join("."), view.publicBoard.join("")].join(":")
    : undefined;
function useLocalRiver(
  view: OfflineTurnView | undefined,
  study: string,
  profile: string | null,
) {
  const id = riverBoardId(view);
  const [state, set] = useState<{
    id?: string;
    status: "loading" | "ready" | "error" | "cancelled";
    value?: OfflineRiverResult;
    error?: string;
  }>();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    set((previous) => (previous?.id === id ? previous : undefined));
    return () => {
      active.current?.abort();
      active.current = undefined;
    };
  }, [id]);
  const cancel = () => {
    active.current?.abort();
    active.current = undefined;
    set({ id, status: "cancelled" });
  };
  const start = async () => {
    if (!id || !view?.canResolveRiver || active.current) return;
    const a = new AbortController();
    active.current = a;
    set({ id, status: "loading" });
    try {
      const value = await requestRiverLeaf(view, study, profile, a.signal);
      if (!a.signal.aborted && active.current === a)
        set({ id, status: "ready", value });
    } catch (e) {
      if (!a.signal.aborted && active.current === a)
        set({
          id,
          status: "error",
          error: e instanceof Error ? e.message : "RIVER_PROVIDER_FAILED",
        });
    } finally {
      if (active.current === a) active.current = undefined;
    }
  };
  return { current: state?.id === id ? state : undefined, start, cancel };
}

export function OfflineTurnWorkbenchSource({
  study,
  profile,
  initialPath,
  initialSeat,
  presentation,
  navigation,
  openLibrary,
}: {
  navigation?: React.ReactNode;
  openLibrary?: () => void;
  study: string;
  profile: string | null;
  initialPath: string | null;
  initialSeat?: 0 | 1;
  presentation?: Presentation;
}) {
  const { locale, t } = useProductLocale();
  const locationState = useLocation().state;
  const [initialVisit] = useState(() => !presentation && profile === "solutions"
    ? readVisit(locationState?.archiveVisit, study, initialPath, initialSeat) : undefined);
  const [pathKey, setPathKey] = useState(initialPath);
  const [player, setPlayer] = useState<0 | 1 | null>(presentation?.seat ?? initialSeat ?? initialVisit?.seat ?? null);
  const [metric, setMetric] = useState<Props["metric"]>("strategy");
  const [strategyOverlay, setStrategyOverlay]=useState<"ev"|"equity"|null>(null);
  const [filter, setFilter] = useState<{
    id: string;
    value: NonNullable<Props["filters"]>;
  }>();
  const [picked, setSelection] = useState<Pick<Focus, "hand" | "combo"> | undefined>(
    () =>
      presentation?.combo
        ? { hand: comboHand(presentation.combo), combo: presentation.combo }
        : presentation?.hand ? {hand:presentation.hand} : undefined,
  );
  const [reportPosition, setReportPosition] = useState<string | null | undefined>(
    presentation?.panel === "report" ? null : undefined,
  );
  const [refresh, setRefresh] = useState(0);
  const reportCache = useMemo(()=>new Map<string,SavedDealReport>(),[study,refresh]);
  const [origin,setOrigin]=useState<{id:string; path:number[]; child:number; seat:0|1; filter:string}>();
  const visibleArchive = useContext(VisibleArchive);
  const atTarget = !!presentation && initialPath === pathKey && player === presentation.seat;
  const availability = atTarget ? presentation.proofTarget?.identity.valueAvailability : undefined;
  const deferred = availability === "deferred" || availability === "stored-deferred";
  // Preserve ordinary reader/job defaults. A repeated location with prior
  // metrics must not start a new evaluation if validation fails.
  // A proof applies only to its requested frame. A later manual action
  // belongs to normal archive navigation. Never replay the proof or use
  // the former seat's values to stand in for the new decision.
  const [userPath, setUserPath] = useState<string>();
  const exploring = userPath === pathKey && pathKey !== initialPath && !presentation?.finish;
  const automatic = exploring || (!presentation?.proofTarget && !presentation?.previousValues);
  const state = useArchiveQuery(
    study,
    profile,
    pathKey,
    player,
    refresh,
    metric === "equity" || (metric==="strategy"&&strategyOverlay==="equity"),
    (atTarget && presentation.panel==="ev")||metric==="ev"||(metric==="strategy"&&strategyOverlay==="ev"),
    automatic || availability === "archived-ready",
    automatic || availability === "fixed-policy-ready",
    !presentation,
    exploring ? undefined : presentation?.previousValues,
    // The acknowledgement is for strategy only. After that commit, keep
    // validated local values visible without sending or recomputing them.
    deferred && !!presentation?.finish,
  );
  const { view, rows, ranges, rangeError, requestRanges, loadLineReach } = state;
  const {rootEvaluation}=state;
  const reload = () => { state.work.clear(); setRefresh(n => n + 1); };
  useLayoutEffect(() => {
    if (!visibleArchive || profile !== "solutions" || view?.nonterminalEv !== "ARCHIVED") return;
    visibleArchive.current = presentation?.finish ? view : state.restorableValues ?? view;
    return () => { visibleArchive.current = undefined; };
  }, [visibleArchive, profile, view, state.restorableValues, presentation?.finish]);
  // Restoring local numbers after the strategy-only ACK does not upgrade
  // that receipt. Its identity remains the independently read strategy.
  // The two range series can reuse a fully evaluated policy from the
  // workbench cache. Authenticate that upgrade against this fresh strategy
  // before binding its deferred source. The plot still requires both series.
  const sameRangeSource = useMemo(() => availability === "deferred" &&
    presentation?.panel === "ranges" && view?.nonterminalEv === "ARCHIVED" &&
    state.base?.nonterminalEv === "ARCHIVED" && view.study.valueStatus === "ready" &&
    !!verifiedPreviousValues(state.base,view), [availability,presentation?.panel,state.base,view]);
  const proofView = deferred && (!presentation?.finish || sameRangeSource) ? state.base : view;
  const target =
    presentation && matchesPresentation(proofView, presentation)
      ? {...presentation, ...(presentation.proofTarget?{loadedIdentity:loadedHarnessIdentity(proofView)}:{})}
      : undefined;
  const awaitingRequestedValues = availability === "fixed-policy-ready" ||
    availability === "archived-ready" || presentation?.panel === "ev";
  const presentationPending = state.loading || awaitingRequestedValues &&
    (state.metricLoading || state.currentPolicyMetrics?.equity === "loading");
  useLayoutEffect(()=>{
    if(presentation?.proofTarget&&(presentationPending||!target))presentation.invalidateProof?.();
  },[presentation?.invalidateProof,presentation?.proofTarget,presentationPending,!!target]);
  usePresentationResult(presentation,presentationPending||target?undefined:false);
  const riverSolve = useLocalRiver(view, study, profile);
  const batch = useRiverCardBatch(view, state.loading, study, profile);
  const singleResult = riverSolve.current?.value;
  const localResult = singleResult ?? batch.get(view);
  useEffect(() => {
    if (!view || !singleResult) return;
    try {
      batch.remember(view, singleResult);
    } catch {
      /* Still available for this single open. */
    }
  }, [view, singleResult]);
  const [localTrail, setLocalTrail] = useState<{
    requestId: string;
    indices: number[];
  }>();
  const trail =
    localTrail && localTrail.requestId === localResult?.requestId
      ? localTrail.indices
      : [];
  const localNodes = useMemo(
    () => new Map((localResult?.nodes ?? []).map((n) => [n.id, n])),
    [localResult],
  );
  let localNode = localResult
    ? localNodes.get(localResult.rootNodeId)
    : undefined;
  const localLabels: string[] = [],
    localPaid = [0, 0];
  for (const i of trail) {
    const edge = localNode?.actions[i];
    if (!localNode || !edge) break;
    if (edge.toCbb !== null) localPaid[localNode.actor] = edge.toCbb;
    else if (edge.action === "Call")
      localPaid[localNode.actor] = localPaid[1 - localNode.actor];
    localLabels.push(actionLabel(riverAction(edge, localResult?.stackCbb), undefined, locale));
    localNode = localNodes.get(edge.child);
  }
  const localIdentity = localResult
    ? localResult.riverFrameSha256 + ":" + localResult.requestId
    : undefined;
  const localEntryMass =
    localResult?.schema === "river-local-result/2" &&
    view?.inputWeightOrigin === "fo10-preflop-input/1" &&
    view.kind === "river" &&
    localNode
      ? view.riverEntryMass?.[localNode.actor]
      : undefined;
  const localRows = useMemo(() => {
    if (!localNode) return [];
    const mass = localNode.rows.reduce(
      (sum, r) => sum + r.reach * r.compatibleMass,
      0,
    );
    return localNode.rows.map((r) => {
      const joint = r.reach * r.compatibleMass;
      return {
        combo: r.hand,
        hand: comboHand(r.hand),
        conditionalProbability: mass > 0 ? joint / mass : null,
        ownReachWeight:
          restoreRiverEntryWeight(r.reach, localEntryMass) ?? r.reach,
        compatibleMass: joint,
        allocation: r.frequencies,
        equity: null,
        evBb: r.evCbb === null ? null : r.evCbb / 100,
        actionEvBb: r.actionEvCbb.every((v): v is number => v !== null)
          ? r.actionEvCbb.map((v) => v / 100)
          : null,
        availability: joint > 0 ? "available" : "unreachable",
      };
    });
  }, [localNode, localEntryMass]);
  const provenance = view?.provenance;
  const conditionalStudy = view?.conditionalStudy;
  const labels = (view?.steps ?? []).map((step) => {
    if (step.card) return (locale === "en" ? "Deal " : "发牌 ") + cardName(step.card);
    const a = step.action;
    const seat =
      step.actor == null ? "" : step.actor === 0 ? "OOP · " : "IP · ";
    return (
      seat +
      actionLabel(
        a === "Bet" || a === "Raise"
          ? (step.allIn ? "AllIn" : a) + "(" + step.sizeCbb + ")"
          : a,
        step.decision, locale,
      )
    );
  });
  const turnPath: Props["turnPath"] = view?.steps.map((s, i) =>
    s.card
      ? { kind: "deal", card: s.card }
      : { kind: "action", index: view.path[i] },
  );
  const kind: Props["kind"] = localResult
    ? localNode
      ? "decision"
      : "terminal"
    : view?.kind === "decision" || view?.kind === "chance"
      ? view.kind
      : view?.kind === "fold" || view?.kind === "terminal"
        ? "terminal"
        : "unavailable";
  const actor = localResult
      ? (localNode?.actor ?? null)
      : (view?.actor ?? null),
    selected = localResult
      ? (actor ?? 0)
      : (view?.player ?? player ?? actor ?? 0);
  const identity = localIdentity ?? view?.identity ?? study;
  const filterAt = (path:string|null,seat:number) =>
    identity + ":" + path + ":" + trail.join(".") + ":" + seat;
  const currentFilter = filterAt(pathKey,selected);
  const managed = !presentation && !localResult && profile === "solutions" &&
    state.base?.nonterminalEv === "ARCHIVED" && state.base.study.compactPosition
      ? state.base : undefined;
  const visits = useArchivePosition(managed, rows, picked, initialVisit, labels.join(" → "));
  const selection = visits.selection;
  function revisit(path: string, seat: 0 | 1 | null = null) {
    if (!presentation?.finish) setUserPath(path);
    setPathKey(path);
    setPlayer(seat);
    setSelection(undefined);
    setMetric("strategy");
  }
  const last = visits.entries[0];
  const route = (index: number) => {
    if (localResult && localNode?.actions[index]) {
      setLocalTrail({
        requestId: localResult.requestId,
        indices: [...trail, index],
      });
      setSelection({});
      setMetric("strategy");
      return;
    }
    if (view && !localResult && view.menu?.some((m) => m.index === index)) {
      revisit([...view.path, index].join("."));
    }
  };
  // view.path uses menu offsets for deals. Study paths carry the physical cards.
  const position =
    view?.nonterminalEv === "ARCHIVED" &&
    !localResult &&
    !state.error &&
    view.key === study && (pathKey == null || view.path.join(".") === pathKey) &&
    !state.loading &&
    view.player === selected &&
    !(presentation?.finish && !target)
      ? { studyId: view.identity, path: view.study.path, seat: selected }
      : undefined;
  const reportProps =
    view?.nonterminalEv === "ARCHIVED" && view.study.reports && !localResult
      ? {
          id: view.key,
          seat: selected,
          path: view.path.join("."),
        }
      : null;
  const reportCaps = view?.nonterminalEv==="ARCHIVED" ? view.study.reportCapabilities : undefined;
  const canReportChance = !!reportProps && (reportCaps?.chance ?? true) && view?.kind === "chance";
  const river = view?.kind === "river";
  const terminal = view?.terminalEvBb;
  const prior = view?.actionHistory?.priorAction;
  const lineReach = useMemo(() => view?.lineReachInputs
    ? postflopLineReachFromInputs(view.lineReachInputs)
    : undefined, [view]);
  const details = localResult
    ? "EV 从河牌开始计算，单位 bb。仅适用于这个分支的到达范围与原树菜单。"
    : river && Array.isArray(view.reachCombos)
      ? "底池 " +
        view.potBb +
        " bb；OOP/IP 剩余 " +
        view.stacksBb.join(" / ") +
        " bb；双方有效到达 " +
        view.reachCombos.join(" / ") +
        " 个组合。"
      : terminal
        ? "中心化终局收益 OOP / IP：" + terminal.join(" / ") + " bb。"
        : undefined;
  const deals =
    view?.kind === "chance"
      ? availableDeals(view.menu ?? [], view.publicBoard)
      : undefined;
  const chance =
    view && deals ? (
      <ArchiveDeals view={view} deals={deals} route={route} />
    ) : undefined;
  const batchCounts = { ready: 0, failed: 0, cancelled: 0 } as Record<
    string,
    number
  >;
  for (const item of batch.current?.items ?? [])
    if (item.stage in batchCounts) batchCounts[item.stage]++;
  function status(item: BatchItem) {
    if (item.stage === "ready") return "已校验完成";
    if (item.stage === "failed") return "失败";
    if (item.stage === "cancelled") return "已取消";
    if (item.stage === "running") return "正在计算";
    return "未运行";
  }
  const count = view?.riverBatch?.length ?? 0;
  const batchActions =
    view?.kind === "chance" &&
    view.nonterminalEv !== "ARCHIVED" &&
    !conditionalStudy &&
    view.publicBoard.length === 4 &&
    count > 0 ? (
      <section className="hu-river-batch-options" aria-label="河牌计算方式">
        <p>可选择单张查看河牌交接，也可批量启动本机局部重算。</p>
        {!batch.current?.active && (
          <button type="button" onClick={() => void batch.start()}>
            {(batch.current ? "继续未完成河牌" : "全部合法河牌") +
              " (" +
              count +
              " 张)"}
          </button>
        )}
        {batch.current?.active && (
          <button type="button" onClick={batch.cancel}>
            {"取消全部河牌"}
          </button>
        )}
        <p>
          {count +
            "张按序计算，新算粗估 " +
            Math.ceil(count * 0.5) +
            "–" +
            Math.ceil(count * 3) +
            " 秒（单张样例参考，不是承诺）。"}
        </p>
        {batch.current && (
          <>
            <p role="status">
              {"已校验 " +
                batchCounts.ready +
                " / " +
                count +
                " · 失败 " +
                batchCounts.failed +
                " · 已取消 " +
                batchCounts.cancelled}
            </p>
            {batch.current.reason === "RIVER_BATCH_CACHE_LIMIT" && (
              <p role="alert">
                {"本页会话缓存达到上限，已停止剩余求解，已校验的结果仍可查看。"}
              </p>
            )}
            <details>
              <summary>{"各河牌进度"}</summary>
              <ul className="hu-river-batch-state">
                {batch.current.items.map((item) => (
                  <li
                    key={item.card}
                    data-river-card={item.card}
                    data-batch-stage={item.stage}
                    title={item.error}
                  >
                    {cardName(item.card)} {status(item)}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </section>
    ) : undefined;
  const riverControls = river && !localResult && (
    <div aria-label="河牌局部重算">
      <p>
        {provenance
          ? "这份动态树只保存到转牌；可以查已选河牌的到达范围。"
          : "保留此前行动、双方到达范围、底池和原河牌下注菜单。OOP 首动仍按原树固定过牌。"}
      </p>
      {view.riverProtocol === "river-local-request/2" && (
        <p>
          {
            "按原动态树规则求解，首动不锁过牌；此处 EV 仅对当前河牌局部博弈有效。"
          }
        </p>
      )}
      {!view.canResolveRiver ? (
        <p>
          {provenance
            ? "本机尚未配置与该动态档案匹配的河牌求解器。"
            : "本机未配置已验证的 CUDA 河牌求解器。"}
        </p>
      ) : batch.current?.active ? (
        <>
          <p role="status">
            {"同一行动线的河牌正在按序计算；已校验的牌可直接查看。"}
          </p>
          <button type="button" onClick={batch.cancel}>
            {"取消全部河牌"}
          </button>
        </>
      ) : riverSolve.current?.status === "loading" ? (
        <>
          <p role="status">正在进行本机河牌局部重算…</p>
          <button type="button" onClick={riverSolve.cancel}>
            取消
          </button>
        </>
      ) : (
        <>
          {riverSolve.current?.status === "error" && (
            <p role="alert">
              河牌局部重算未完成。 ({riverSolve.current.error})
            </p>
          )}
          {riverSolve.current?.status === "cancelled" && (
            <p role="status">已取消河牌局部重算。</p>
          )}
          <button type="button" onClick={() => void riverSolve.start()}>
            河牌局部重算
          </button>
        </>
      )}
    </div>
  );
  useEffect(() => {
    if (presentation || !view || state.loading || managed) return;
    const next = new URL(location.href);
    const recordSeat = initialSeat !== undefined && view.player !== undefined;
    if (next.searchParams.get("offlinePath") === view.path.join(".") && (!recordSeat || next.searchParams.get("offlineSeat") === String(view.player))) return;
    if (recordSeat) next.searchParams.set("offlineSeat",String(view.player));
    next.searchParams.set("offlinePath", view.path.join("."));
    history.replaceState(history.state, "", next);
  }, [presentation, view, state.loading, initialSeat, managed]);
  return (
    <>
      <div className="study-command-row">
        {navigation}
        {view && origin?.id===view.identity && !localResult && view.path[origin.path.length]===origin.child &&
          origin.path.every((step,i)=>view.path[i]===step) && <button type="button" data-return-to-report onClick={()=>{
            setPathKey(origin.path.join(".")); setPlayer(origin.seat); setSelection({}); setMetric("strategy");
            setReportPosition(origin.filter); setOrigin(undefined);
          }}>{locale==="en"?"Back to report":"返回公共牌报告"}</button>}
        <ArchiveSource
          position={managed && <ArchivePosition visits={visits} go={item => revisit(item.path, item.seat)} />}
          issue={state.error ? "read-error" : state.loading || !view ? "loading" : view.nonterminalEv !== "ARCHIVED" || localResult ? "unsupported" : "panel"}
          presenting={!!presentation}
          preparation={!presentation?.finish && profile==="solutions" && !localResult && !state.loading && !state.error &&
            state.base?.nonterminalEv==="ARCHIVED" && state.base.kind==="decision" &&
            <ArchiveReadiness key={lazyMetricCacheKey(state.base)} view={state.base} work={state.work} line={labels} selection={selection.combo}/>}

          openLibrary={openLibrary}
          view={view}
          error={state.error}
          controls={riverControls}
          local={!!localResult}
          equityLoading={state.equityLoading}
          equityError={state.equityError}
          restoreValues={state.restorableValues && !presentation?.finish ? () => {
            presentation?.invalidateProof?.();
            state.restoreValues();
          } : undefined}
          metricLoading={state.metricLoading} metricError={state.metricError} requestValues={state.requestValues}
          currentPolicyMetrics={state.currentPolicyMetrics} requestPolicyEquity={state.requestPolicyEquity} rootEvaluation={rootEvaluation}
          retry={reload}
          reset={() => {
            setPathKey("");
            setPlayer(null);
            setSelection({});
            setMetric("strategy");
            reload();
          }}
        >
          {!presentation && !localResult && !state.loading && !state.error &&
            view?.nonterminalEv === "ARCHIVED" && view.kind === "decision" && (
              <ArchiveRangeTransfer view={view} profile={profile} />
            )}
          {details && <p>{details}</p>}
          {localNode &&
            localEntryMass !== undefined &&
            localNode.rows.every(
              (row) =>
                restoreRiverEntryWeight(row.reach, localEntryMass) !==
                undefined,
            ) && (
              <p>{`当前座位从原输入尺度保留的组合权重：${localRows.reduce((sum, r) => sum + r.ownReachWeight, 0).toFixed(4)}（权重和，不是全局概率）。`}</p>
            )}
        </ArchiveSource>
      </div>
      <div className="study-postflop">
        <div className={s.layout + " " + s.wide}>
          <section className={s.content + " study-content"}>
            {state.error ? (
              <section className="rl-node-error" role="alert">
                <h2>{t("nodeError")}</h2>
                <p>{state.error}</p>
                {last && (last.path !== pathKey || last.seat !== player) && (
                  <button type="button" data-return-position onClick={() => revisit(last.path, last.seat)}>
                    {locale === "en" ? "Back to last position" : "返回上一个位置"}
                  </button>
                )}
                <p>
                  {t("nodeHint")}
                </p>
              </section>
            ) : (
              <HuResearchWorkbench
                presentation={state.loading ? presentation : target}
                branch={
                  view?.nonterminalEv === "ARCHIVED" && !localResult
                    ? {
                        read: async (depth) => {
                          const parent = view.steps[depth]?.decision;
                          if (!parent) return;
                          const { actor, actions, potBb, investedBb } = parent;
                          return {
                            actor,
                            actions,
                            context: {
                              actor,
                              potBb,
                              investedBb,
                              raiseMenu: parent.raiseMenu,
                              bigBlind: 100,
                            },
                          };
                        },
                        replace: (depth, index) => {
                          if (
                            state.loading ||
                            !view.steps[depth]?.decision?.actions[index]
                          )
                            return;
                          revisit([...view.path.slice(0, depth), index].join("."));
                        },
                      }
                    : undefined
                }
                archive={{
                  focus: position && { ...position, hand: selection.hand },
                  clearSelection: position ? () => setSelection({}) : undefined,
                  onHand: position
                    ? (hand) => setSelection({ hand })
                    : undefined,
                  trialEv:
                    reportProps && (reportCaps?.evBreakdown ?? true) &&
                    view?.nonterminalEv === "ARCHIVED" &&
                    view.study.scope === "complete-tree"
                      ? (focused, inspect, selectHand) =>
                          presentation?.finish && presentation.panel === "ev" && !target
                            ? <div role="status">{studyText("readingOutcomesForAllReachableCombos")}</div>
                            : view?.kind === "decision" &&
                          view.publicBoard.length >= 4 &&
                          actor === selected ? (
                            <CompactEvReport
                              key={currentFilter}
                              work={state.work}
                              view={view}
                              position={position && { ...position, ...selection }}
                              presentation={
                                target?.panel === "ev" ? target : undefined
                              }
                              rows={rows}
                              focused={focused}
                              inspect={inspect}
                              clearSelection={() => setSelection({})}
                              selectHand={selectHand}
                            />
                          ) : (
                            <div className="hu-empty">
                              在转牌或河牌决策节点选择行动方查看 EV 构成。
                            </div>
                          )
                      : undefined,
                  absoluteReach: !localResult && view?.nonterminalEv === "ARCHIVED"
                    ? view.study.absoluteReach : undefined,
                  canSwitch:
                    !localResult &&
                    (view?.kind === "decision" ||
                      view?.nonterminalEv === "ARCHIVED"),
                  terminalEv:
                    view?.nonterminalEv === "ARCHIVED" &&
                    view.kind === "terminal"
                      ? view.study.evBb
                      : undefined,
                  identity,
                  policyMetrics: localResult ? undefined : state.currentPolicyMetrics,
                  notice:
                    view?.nonterminalEv === "ARCHIVED"
                      ? view.study.scope === "complete-tree"
                        ? "整树只读，按已存策略评估。"
                        : "本档仅覆盖入口以下的分支。"
                      : view?.conditionalStudy
                        ? "条件转牌与河牌；统计从本档入口算起。整棵翻牌绝对到达率未归档。"
                        : "离线档案；未归档的 EV、权益不显示为零。",
                  ranges,
                  rangeError,
                  requestRanges,
                  requestRangeValues: state.requestRangeValues,
                  rangeValueError: state.rangeValueError,
                  lineReach: localResult ? undefined : lineReach,
                  loadLineReach: localResult ? undefined : loadLineReach,
                }}
                priorActionKey={prior ? identity + ":" + pathKey : undefined}
                loadPriorAction={
                  prior
                    ? async () => ({
                        ...prior,
                        action: actionLabel(prior.action),
                      })
                    : undefined
                }
                rows={localResult ? localRows : rows}
                path={[...(view?.path ?? []), ...trail]}
                turnPath={
                  turnPath && [
                    ...turnPath,
                    ...trail.map((index) => ({
                      kind: "action" as const,
                      index,
                    })),
                  ]
                }
                pathLabels={[...labels, ...localLabels]}
                board={view?.publicBoard ?? []}
                pot={
                  localResult
                    ? (localResult.potCbb + localPaid[0] + localPaid[1]) / 100
                    : (view?.potBb ?? null)
                }
                remainingStacksBb={
                  localResult
                    ? [
                        (localResult.stackCbb - localPaid[0]) / 100,
                        (localResult.stackCbb - localPaid[1]) / 100,
                      ]
                    : view?.stacksBb?.length === 2
                      ? [view.stacksBb[0], view.stacksBb[1]]
                      : null
                }
                publicDeal={deals?.map(({ card, allowed, index }) => ({
                  card,
                  allowed,
                  onPick: () => route(index),
                }))}
                player={selected}
                actor={actor}
                kind={kind}
                actions={
                  localResult
                    ? (localNode?.actions.map((a) =>
                        riverAction(a, localResult.stackCbb),
                      ) ?? [])
                    : view?.kind === "decision"
                      ? (view.menu ?? []).map((m) => m.action)
                      : []
                }
                sizeContext={
                  localResult
                    ? {
                        actor,
                        potBb:
                          (localResult.potCbb + localPaid[0] + localPaid[1]) /
                          100,
                        investedBb: localPaid.map((c) => c / 100),
                        bigBlind: 100,
                      }
                    : view?.kind === "decision"
                      ? {
                          actor,
                          potBb: view.potBb,
                          investedBb: view.investedBb ?? [0, 0],
                          raiseMenu: view.raiseMenu,
                          bigBlind: 100,
                        }
                      : undefined
                }
                evScale={1}
                loading={state.loading}
                error={state.error}
                hero={selection.combo ?? ""}
                metric={target?.panel === "strategy" && view?.player !== view?.actor && metric === "strategy" ? "weight" : metric}
                filters={
                  filter?.id === currentFilter ? filter.value : undefined
                }
                onFilters={(value) => setFilter({ id: currentFilter, value })}
                onMetric={setMetric}
                onStrategyOverlay={setStrategyOverlay}
                onPlayer={(p) => {
                  if (
                    !localResult &&
                    view &&
                    (view.kind === "decision" ||
                      view.nonterminalEv === "ARCHIVED") &&
                    p !== view.player
                  ) {
                    setSelection(undefined);
                    setPlayer(p);
                  }
                }}
                onInspect={(combo) =>
                  setSelection({ hand: comboHand(combo), combo })
                }
                onContinue={route}
                onDepth={(depth) => {
                  if (
                    view &&
                    depth < view.path.length - (view.kind === "river" ? 1 : 0)
                  )
                    batch.cancel();
                  if (localResult && view && depth >= view.path.length) {
                    setLocalTrail({
                      requestId: localResult.requestId,
                      indices: trail.slice(0, depth - view.path.length),
                    });
                    setSelection({});
                    setMetric("strategy");
                  } else if (view) {
                    const path = view.path.slice(0, depth).join(".");
                    revisit(path, visits.entries.find(item => item.path === path)?.seat);
                  }
                }}
                onRefresh={reload}
                chance={
                  <>
                    {chance}
                    {batchActions}
                  </>
                }
                report={
                  reportProps && canReportChance ? (
                    <CompactChanceReport
                      key={currentFilter}
                      position={position}
                      presentation={
                        target?.panel === "report" ? target : undefined
                      }
                      id={reportProps.id}
                      path={reportProps.path}
                      steps={turnPath ?? []}
                      cache={reportCache}
                      policy={view.nonterminalEv==="ARCHIVED"&&view.study.profile==="fixed-policy-lazy/1"?view:undefined}
                      onClose={() => setReportPosition(undefined)}
                      deal={(card) => {
                        const m = view.menu?.find((item) => item.card === card);
                        if (m) {
                          setOrigin({id:view.identity,path:view.path,child:m.index,seat:selected,
                            filter:filterAt(view.path.join("."),selected)});
                          route(m.index);
                        }
                      }}
                    />
                  ) : reportProps && (reportCaps?.chance ?? true) ? (
                    <div className="hu-empty">
                      沿行动线进入发牌节点查看报告。
                    </div>
                  ) : undefined
                }
                onReport={
                  canReportChance ? () => setReportPosition(currentFilter) : undefined
                }
                reportOpen={
                  canReportChance &&
                  (reportPosition === currentFilter ||
                    (reportPosition === null && target?.panel === "report"))
                }
              />
            )}
          </section>
        </div>
      </div>
    </>
  );
}
