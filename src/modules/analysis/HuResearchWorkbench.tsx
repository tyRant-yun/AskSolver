import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies,setRawConditionalFrequencies} from "./conditional-frequency-display";
import { studyText } from "../../i18n/study-copy";
import { RailRange, SpotLine, type BranchControl } from "./SpotLine";
import "./study-workspace.css";
import * as k from "react";
import { useProductLocale } from "../../i18n/product-locale";
import type { ReactNode } from "react";
import { Board, ComboCards, Icon } from "../../shared/ui";
import type { TurnPath } from "../../../contracts/solver/turn";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { actionColor, ResultMatrix, type ResultRow } from "./ResultViews";
import { actionDisplayOrder } from "./action-colors";
import { ComboSlotMatrix } from "./ComboSlotMatrix";
import { StrategyHeightMenu } from "./StrategyHeightMenu";
import {
  preferredStrategyHeight,
  strategyHeightPreferenceKey,
  strategyHeightView,
  type StrategyHeightMode,
  type StrategyHeightView,
} from "./strategy-range-height";
import type { ActionLineReach, ActionLineReachDetail } from "./action-line-reach";
import { postflopActionLineReachDetail } from "./postflop-line-reach";
import { ActiveNodeFilters, NodeFilterControls } from "./NodeFilterControls";
import { HuComboSummary } from "./HuComboSummary";
import { HuComboCards } from "./HuComboCards";
import { classifyEffectiveReach, strategyReachEmphasis,strategyReachPaint, formatJointShare, rawJointShare, localResidualNoticeBb } from "./effective-reach";
import { formatEquityRealization, formatProbability, formatStrategyProbability, setProbabilityUnit, useProbabilityUnit } from "./probability-display";
import { formatNodeEv as ws, formatNodePercent as Cs } from "./combo-strategy";
import { HuEquityBuckets, type HuEquitySelection } from "./HuEquityBuckets";
import {
  emptyNodeFilters,
  filterNodeRows,
  type NodeFilters,
} from "./hand-classification";
import {
  actionComposition,
  handComboDetails,
  comboKey,
  comboHand,
  rangeClasses,
  rangeResultRows,
} from "./workbench-data";
import { HuStrengthCompare } from "./HuStrengthCompare";
import { fixedPolicyLimit, policyIssueText } from "./policy-metric-issue";
import { RangeDistributionChart } from "./RangeDistributionChart";
import {
  summarizeRange,
  type RangeDistributionSeries,
} from "./range-distribution";
import { readRangeComparison } from "./range-comparison-client";
import type { RealSolution } from "./real-domain";
import { HuBlockerComparison } from "./HuBlockerComparison";
import { ArchiveGroupReadings } from "./ArchiveGroupReadings";
import { HuStrategyGroups } from "./HuStrategyGroups";
import { HuAttributionView, type HuAttribution } from "./HuAttributionView";
import {
  HuPublicCardPicker,
  publicDealTitle,
  type PublicDeal,
} from "./HuPublicCardPicker";
import { StudyPath } from "./StudyPath";
import { StrategyActions } from "./StrategyActions";
import { useStudyPreference } from "./use-study-preference";
import { usePresentationResult, type Presentation } from "./presentation";
import { usePublishFocus, type Focus } from "./research-focus";
import { PresentationComparison } from "./PresentationComparison";
import "./HuResearchWorkbench.css";
import "./hu-strategy-scope.css";
import "./effective-reach.css";
import type { CurrentPolicyMetrics } from "./policy-evaluation-client";
type Metric = "strategy" | "weight" | "equity" | "ev";
type Tab = "strategy" | "ranges" | "composition" | "report" | "ev";
type Inspect = "prior" | "combos" | "summary" | "filter" | "block";
export type HuPriorAction = {
  actor: 0 | 1;
  action: string;
  comboContributions: { combo: string; reach: number; frequency: number }[];
};
type Props = {
  presentation?: Presentation;
  archive?: {
    focus?: Omit<Focus, "panel" | "combo">;
    onHand?: (hand: string) => void;
    clearSelection?: () => void;
    resident?: boolean;
    hasValues?: boolean;
    policyMetrics?: CurrentPolicyMetrics;
    absoluteReach?: number;
    canSwitch: boolean;
    terminalEv?: [number | null, number | null];
    identity: string;
    notice: string;
    trialEv?: (
      combo: string | undefined,
      inspect: (combo: string) => void,
      selectHand: (hand: string) => void,
    ) => ReactNode;
    ranges?: [RangeDistributionSeries, RangeDistributionSeries];
    rangeError?: string;
    rangeValueError?: string;
    requestRangeValues?: () => void;
    requestRanges: (mode: "details" | "blockers" | null) => void;
    lineReach?: ActionLineReachDetail;
    loadLineReach?: () => Promise<ActionLineReachDetail>;
  };
  priorActionKey?: string;
  loadPriorAction?: () => Promise<HuPriorAction | undefined>;
  solution?: RealSolution;
  preflop?: {
    identity: string;
    rootLabel: string;
    sourceControl: ReactNode;
    unavailable?: ReactNode;
    sourceNote: string;
    nodeTitle?: string;
    labelFor: (p: 0 | 1) => string;
    series?: [RangeDistributionSeries, RangeDistributionSeries];
    rangeError?: string;
    requestRanges: () => void;
    loadActionLine?: () => Promise<ActionLineReach | undefined>;
  };
  rows: ResultRow[];
  path: number[];
  turnPath?: TurnPath;
  pathLabels: string[];
  player: 0 | 1;
  actor: 0 | 1 | null;
  kind: "decision" | "chance" | "terminal" | "unavailable";
  board: string[];
  pot: number | null;
  actions: string[];
  availableActions?: readonly boolean[];
  sizeContext?: ActionSizeContext;
  evScale: number;
  loading: boolean;
  loadingLabel?: string;
  retainNodeWhileLoading?: boolean;
  equityStatus?: string;
  error?: string;
  hero: string;
  metric: Metric;
  filters?: NodeFilters;
  onFilters: (next: NodeFilters) => void;
  onMetric: (next: Metric) => void;
  onStrategyOverlay?: (next: "ev" | "equity" | null) => void;
  onPlayer: (next: 0 | 1) => void;
  onInspect: (combo: string) => void;
  onContinue: (index: number) => void;
  onDepth: (depth: number) => void;
  branch?: BranchControl;
  onReport?: () => void;
  report?: ReactNode;
  crossFlopReport?: ReactNode;
  reportOpen: boolean;
  onAttribution?: (
    limit: number,
    actionIndex?: number,
    riverCards?: string[],
  ) => Promise<HuAttribution>;
  publicDeal?: PublicDeal[];
  remainingStacksBb?: [number, number] | null;
  chance?: ReactNode;
  onRefresh: () => void;
};
var Ss = (e: 0 | 1) => (e === 0 ? `OOP` : `IP`),
  Ts: [Tab, string][] = [
    [`strategy`, `策略`],
    ["ranges", "详情"],
    [`composition`, `策略分组`],
    [`report`, `公共牌报告`],
    [`ev`, `EV 构成`],
  ],
  Es: [Inspect, string][] = [
    [`combos`, `组合`],
    [`summary`, `汇总`],
    [`filter`, `筛选`],
    [`block`, `阻挡效应`],
    ["prior", "上步范围"],
  ];
function PriorActionRange({
  load,
}: {
  load: () => Promise<HuPriorAction | undefined>;
}) {
  const [state, setState] = k.useState<
    | { status: "idle" | "loading" | "missing" | "error" }
    | { status: "ready"; value: HuPriorAction }
  >({ status: "idle" });
  const [count, setCount] = k.useState(12);
  const loadingRef = k.useRef(false);
  async function read() {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setState({ status: "loading" });
    try {
      const value = await load();
      setState(value ? { status: "ready", value } : { status: "missing" });
    } catch {
      setState({ status: "error" });
    } finally {
      loadingRef.current = false;
    }
  }
  k.useEffect(() => {
    void read();
  }, []);
  const rows =
    state.status === "ready"
      ? state.value.comboContributions
          .map((row) => ({ ...row, mass: row.reach * row.frequency }))
          .filter((row) => Number.isFinite(row.mass) && row.mass > 0)
          .sort((a, b) => b.mass - a.mass || a.combo.localeCompare(b.combo))
      : [];
  const total = rows.reduce((sum, row) => sum + row.mass, 0);
  return (
    <div className="hu-prior-action">
      <section aria-label={studyText("previousActionRange")}>
        {state.status === "ready" ? (
          <>
            <div className="hu-prior-action-title">
              <strong>
                {Ss(state.value.actor)} · {state.value.action}
              </strong>
              <span>{rows.length}{studyText("combos")}</span>
            </div>
            {total > 0 ? (
              <>
                <table aria-label={studyText("comboCompositionOfThePreviousAction")}>
                  <thead>
                    <tr>
                      <th>{studyText("combos2")}</th>
                      <th>{studyText("actionFrequency2")}</th>
                      <th title={studyText("reachActionFrequencyNormalizedWithinThisBranch")}>{studyText("branchShare")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, count).map((row) => (
                      <tr key={row.combo}>
                        <td>
                          <ComboCards combo={row.combo} />
                        </td>
                        <td>{Cs(row.frequency)}</td>
                        <td>{formatProbability(row.mass / total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > count && (
                  <button type="button" onClick={() => setCount(count + 24)}>{studyText("showMoreCombos")}</button>
                )}
              </>
            ) : (
              <small>{studyText("noReachableCombosTakeThisAction")}</small>
            )}
          </>
        ) : state.status === "loading" ? (
          <small role="status">{studyText("loadingPreviousAction")}</small>
        ) : state.status === "missing" ? (
          <small>{studyText("noPreviousActionRangeIsAvailableOnThis")}</small>
        ) : state.status === "error" ? (
          <button type="button" onClick={() => void read()}>{studyText("reloadPreviousAction")}</button>
        ) : null}
      </section>
    </div>
  );
}
// EV and chance reports publish only once their own data is ready.
function WorkbenchFocus({ value }: { value: Focus }) {
  usePublishFocus(value);
  return null;
}

export function HuResearchWorkbench(e: Props) {
  const { locale, t: tr } = useProductLocale();
  const probabilityUnit=useProbabilityUnit();
  const strategyOnly = e.archive?.resident && !e.archive.hasValues;
  const policyMetrics=e.archive?.policyMetrics;
  let t = k.useRef<HTMLDivElement>(null);
  const dealTrigger = k.useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = k.useState<string>();
  const pendingDeal = k.useRef<{
    study: string;
    from: string;
    to: string;
    board: string;
  } | null>(null);
  const walk = JSON.stringify(e.turnPath);
  const [pendingAction, setPendingAction] = k.useState<number>();
  const boardKey = e.board.join(",");
  const study = e.archive?.identity ?? e.solution?.ref.contentHash ?? "";
  const dealKey = JSON.stringify([study, walk, boardKey]);
  const canDeal =
    e.kind === "chance" &&
    !e.loading &&
    !e.error &&
    (e.board.length === 3 || e.board.length === 4) &&
    !!e.publicDeal;
  function followDecision(index: number) {
    if (e.loading || e.availableActions?.[index] === false) return;
    if (e.retainNodeWhileLoading) setPendingAction(index);
    setPicker(undefined);
    pendingDeal.current =
      study && e.turnPath && (e.board.length === 3 || e.board.length === 4)
        ? {
            study,
            from: walk,
            to: JSON.stringify([...e.turnPath, { kind: "action", index }]),
            board: boardKey,
          }
        : null;
    e.onContinue(index);
  }
  function cancelDeal() {
    setPendingAction(undefined);
    pendingDeal.current = null;
    setPicker(undefined);
  }
  function followHistory(depth: number) {
    if (e.loading) return;
    cancelDeal();
    e.onDepth(depth);
  }
  k.useEffect(() => {
    if (!e.loading) setPendingAction(undefined);
  }, [e.loading]);
  k.useEffect(() => {
    const pending = pendingDeal.current;
    if (!pending || e.loading) return;
    if (pending.study !== study || e.error) {
      pendingDeal.current = null;
      return;
    }
    if (pending.from === walk && pending.board === boardKey) return;
    // Removing the stale node while the next page loads must not discard intent.
    if (e.kind === "unavailable") return;
    pendingDeal.current = null;
    if (canDeal && pending.to === walk && pending.board === boardKey)
      setPicker(dealKey);
  }, [study, walk, boardKey, e.error, e.kind, e.loading, canDeal, dealKey]);
  const studyViews = Ts.filter(([name]) =>
    e.archive?.resident
      ? (name !== "ev" || !!e.onAttribution) &&
        (name !== "report" || !!e.report)
      : !e.preflop || name === "strategy" || name === "ranges",
  );
  const viewButtons = k.useRef<Partial<Record<Tab, HTMLButtonElement>>>({});
  const [comparisonFocus, setComparisonFocus] = k.useState(false);
  const [detailChart, setDetailChart] = k.useState<
    "distribution" | "buckets" | "strength"
  >("distribution");
  const [detailSelection, setDetailSelection] = k.useState<
    HuEquitySelection & { identity: string }
  >();
  k.useLayoutEffect(() => {
    let e = t.current;
    if (!e) return;
    let n = () => {
      let t = `${Math.round(e.getBoundingClientRect().top + window.scrollY)}px`;
      e.style.getPropertyValue(`--hu-y`) !== t &&
        e.style.setProperty(`--hu-y`, t);
    };
    (n(), window.addEventListener(`resize`, n));
    let r = new ResizeObserver(n);
    return (
      e.parentElement && r.observe(e.parentElement),
      () => {
        (r.disconnect(), window.removeEventListener(`resize`, n));
      }
    );
  }, []);
  let [n, r] = k.useState<Tab>(e.presentation?.panel === "lineage" ? "strategy" : e.presentation?.panel ?? "strategy"),
    [i, a] = k.useState<Inspect>(`combos`),
    [inspectedHand, s] = k.useState(() =>
      e.presentation?.combo ? comboHand(e.presentation.combo) : e.presentation?.hand ?? "AA",
    ),
    o = e.archive?.focus?.hand ?? inspectedHand,
    [orientation, setOrientation] = useStudyPreference(
      "riverline.path.v1",
      ["left", "top"],
      "top",
    ),
    [strategyOverlay, setStrategyOverlay] = k.useState<"ev" | "equity" | null>(null),
    [comboSlots, setComboSlots] = k.useState(false),
    [showActionLine, setShowActionLine] = k.useState(e.presentation?.panel === "lineage"),
    [heightMode, setHeightMode] = k.useState<StrategyHeightMode>(() => {
      try {
        return preferredStrategyHeight(
          window.localStorage.getItem(strategyHeightPreferenceKey),
        );
      } catch {
        return preferredStrategyHeight(null);
      }
    }),
    [f, p] = k.useState<{ identity: string; action: string } | null>(null),
    m =
      n === `ranges` ||
      (i === `block` && e.kind === `decision` && e.actor !== e.player),
    [h, g] = k.useState<
      ["weight" | "equity" | "ev", "weight" | "equity" | "ev"]
    >(e.presentation?.panel === "ranges" ? ["equity","equity"] : ["weight", "weight"]),
    [y, b] = k.useState<{
      identity: string;
      error?: string;
      data?: Awaited<ReturnType<typeof readRangeComparison>>;
    }>(),
    [x, S] = k.useState(0),
    C = JSON.stringify([
      e.preflop?.identity ?? e.archive?.identity ?? e.solution?.ref.contentHash,
      e.path,
      e.turnPath,
      e.evScale,
      e.board,
    ]),
    w = k.useRef(!1);
  (k.useEffect(() => {
    (e.reportOpen ? r(`report`) : w.current && r(`strategy`),
      (w.current = e.reportOpen));
  }, [e.reportOpen]),
    k.useEffect(() => {
      if (
        !e.solution ||
        e.preflop ||
        !m ||
        e.loading ||
        e.error ||
        e.kind === `unavailable` ||
        (y?.identity === C && !y.error)
      )
        return;
      let t = !1;
      return (
        y?.identity === C && y.error && b(void 0),
        readRangeComparison({
          solutionId: e.solution.ref.id,
          fixedSolution: e.solution,
          path: e.path,
          turnPath: e.turnPath,
          evScale: e.evScale,
          labels: [`OOP`, `IP`],
          cancelled: () => t,
        })
          .then((e) => {
            t || b({ identity: C, data: e });
          })
          .catch((e) => {
            t || b({ identity: C, error: String(e) });
          }),
        () => {
          t = !0;
        }
      );
    }, [m, C, e.loading, e.error, e.kind, x]));
  const inspectionKey = C + ":" + e.player;
  const reachPresentation=k.useMemo(()=>!e.preflop && !e.loading && !e.error && e.kind==="decision" && e.actor===e.player
    ? classifyEffectiveReach(e.rows,e.archive?.absoluteReach) : undefined,
    [e.preflop,e.loading,e.error,e.kind,e.actor,e.player,e.rows,e.archive?.absoluteReach]);
  const showRawReach=useRawConditionalFrequencies();
  const tinyActions=k.useMemo(()=>e.actor===e.player&&e.kind==="decision"?e.rows.reduce((sum,row)=>
    sum+projectConditionalFrequency(row.allocation,e.actions.length).muted.size,0):0,[e.actor,e.player,e.kind,e.rows,e.actions]);
  const mutedReach=reachPresentation?.hiddenCount??0;
  const lowReach=reachPresentation?.lowCount??0;
  const decisions =
    !e.preflop && !!(e.solution || e.archive?.resident || e.branch);
  const horizontal = orientation === "top";
  const rightSummary = horizontal || decisions;
  const moveLine = () => setOrientation(horizontal ? "left" : "top");
  const [table, setTable] = useStudyPreference(
    "riverline.table.v1",
    ["compact", "wide", "closed"],
    "compact",
  );
  const [detailsNumbers, setDetailsNumbers] = useStudyPreference(
    "riverline.detailsNumbers.v1",
    ["show", "hide"],
    "hide",
  );
  const [numbers, setNumbers] = useStudyPreference(
    "riverline.entryNumbers.v1",
    ["show", "hide"],
    "hide",
  );
  const [preview, setPreview] = k.useState<{ key: string; hand: string }>();
  const activeHand =
    preview?.key === inspectionKey && n === "strategy" && i === "combos"
      ? preview.hand
      : o;
  k.useEffect(() => {
    setPreview(undefined);
  }, [inspectionKey, n, i, e.metric, comboSlots]);
  const needArchiveRanges =
    m && !!e.archive && e.kind === "decision" && !e.loading;
  const requestRanges = e.archive?.requestRanges;
  k.useEffect(() => {
    requestRanges?.(!needArchiveRanges ? null : n === "ranges" ? "details" : "blockers");
  }, [needArchiveRanges, requestRanges, n]);

  const postflopRoot = k.useRef<
    | {
        hash: string;
        task: ReturnType<typeof readRangeComparison>;
      }
    | undefined
  >(undefined);
  const postflopSolution = e.solution;
  const postflopSupported =
    postflopSolution?.queryModel === "native-general-postflop-paged/8" ||
    postflopSolution?.queryModel === "native-compressed-postflop-paged/9";
  const loadPostflopLine = k.useCallback(async () => {
    if (!postflopSolution) return undefined;
    const hash = postflopSolution.ref.contentHash;
    if (postflopRoot.current?.hash !== hash) {
      const task = readRangeComparison({
        solutionId: postflopSolution.ref.id,
        fixedSolution: postflopSolution,
        path: [],
        turnPath: [],
      });
      postflopRoot.current = { hash, task };
      void task.catch(() => {
        if (postflopRoot.current?.task === task)
          postflopRoot.current = undefined;
      });
    }
    const root = await postflopRoot.current.task;
    return postflopActionLineReachDetail(
      [root.series[0].rows, root.series[1].rows],
      root.board,
      e.rows,
      e.board,
      e.player,
    );
  }, [postflopSolution, e.rows, e.board, e.player]);
  const archivedLine = e.archive?.lineReach;
  const loadArchivedLine = k.useCallback(
    async () => archivedLine,
    [archivedLine],
  );
  const loadPreflopLine = e.preflop?.loadActionLine;
  const loadPreflopLineDetail = k.useCallback(async () => {
    const classes = await loadPreflopLine?.();
    return classes && { classes, combos: {} };
  }, [loadPreflopLine]);
  const loadActionLine =
    (loadPreflopLine ? loadPreflopLineDetail : undefined) ??
    (archivedLine ? loadArchivedLine : e.archive?.loadLineReach) ??
    (postflopSupported ? loadPostflopLine : undefined);
  const strategyHeight = k.useMemo<StrategyHeightView | undefined>(() => {
    if (e.preflop || e.loading || e.error || e.kind !== "decision") return;
    return strategyHeightView(heightMode, e.rows, e.board);
  }, [heightMode, e.rows, e.board, e.loading, e.error, e.kind, e.preflop]);
  const [lineReach, setLineReach] = k.useState<{
    key: string;
    data?: ActionLineReachDetail;
    error?: string;
  }>();
  k.useEffect(() => {
    if (
      n !== "strategy" ||
      !showActionLine ||
      e.loading ||
      e.error ||
      !loadActionLine ||
      e.kind !== "decision"
    )
      return;
    let current = true;
    setLineReach(undefined);
    void loadActionLine().then(
      (data) => {
        if (current) setLineReach({ key: inspectionKey, data });
      },
      (error) => {
        if (current) setLineReach({ key: inspectionKey, error: String(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [
    showActionLine,
    n,
    e.loading,
    e.error,
    e.kind,
    loadActionLine,
    inspectionKey,
  ]);
  const initializedInspection = k.useRef<string | undefined>(undefined);
  const [defaultCombo, setDefaultCombo] = k.useState<{
    key: string;
    combo: string;
  }>();
  let ee = !!e.retainNodeWhileLoading || (!e.loading && !e.error),
    T = e.filters ?? emptyNodeFilters,
    E = k.useMemo(
      () => (ee ? filterNodeRows(e.rows, e.board, e.actions, T) : []),
      [ee, e.rows, e.board, e.actions, T],
    ),
    D = e.kind === `decision` && e.actor === e.player,
    O = E,
    matrixClasses = k.useMemo(() => rangeClasses(O), [O]),
    te = f?.identity === inspectionKey ? f.action : void 0,
    ne = k.useMemo(
      () =>
        D && ee
          ? e.actions.map((e, t) => {
              let n = actionComposition(O, [t]);
              return {
                action: e,
                index: t,
                frequency:
                  n.totalMass !== null &&
                  n.totalMass > 0 &&
                  n.selectedMass !== null
                    ? n.selectedMass / n.totalMass
                    : null,
              };
            })
          : [],
      [D, ee, O, e.actions],
    ),
    re = ne.length
      ? actionDisplayOrder(e.actions).map(({ index: e }) => ne[e])
      : [],
    ie = k.useMemo(() => {
      if (!ee) return [];
      const visible = new Set(O);
      return handComboDetails(activeHand, e.rows, e.board).filter(
        (item) => !item.row || !item.reachable || visible.has(item.row),
      );
    }, [ee, activeHand, O, e.rows, e.board]),
    A = (hand: string) => {
      initializedInspection.current = inspectionKey;
      setPreview(undefined);
      s(hand);
      e.archive?.onHand?.(hand);
      a("combos");
    },
    oe = y?.identity === C ? y : void 0,
    se = e.preflop?.series ?? e.archive?.ranges ?? oe?.data?.series,
    le = e.preflop?.labelFor ?? Ss,
    ue = se?.map((e) =>
      e.rows.every(
        (e) =>
          e.conditionalProbability !== null &&
          Number.isFinite(e.conditionalProbability),
      )
        ? summarizeRange(e.rows)
        : null,
    ),
    de =
      e.kind === `decision` && e.actor !== null
        ? (locale === "en" ? `${le(e.actor)} to act` : `${le(e.actor)} 行动`)
        : e.kind === `chance`
          ? tr("awaitDeal")
          : e.kind === `terminal`
            ? tr("terminal")
            : tr("reading"),
    fe = (e: string, t?: string) => (
      <div className={`hu-empty`}>
        {<strong>{e}</strong>}
        {t && <p>{t}</p>}
      </div>
    );
  const tinyDisplayActions=tinyActions+projectConditionalFrequency(re.map(choice=>choice.frequency),e.actions.length).muted.size;
  const reachToggle=e.actor===e.player&&e.kind==="decision"&&(mutedReach||lowReach||tinyDisplayActions||e.rows.some(row=>row.allocation?.length===e.actions.length)) ? (
    <button type="button" className="hu-effective-toggle" data-effective-toggle aria-pressed={showRawReach}
      title={[mutedReach?studyText("effectiveZeroScope",mutedReach,rawJointShare(reachPresentation!.hiddenMass)):undefined,
        lowReach?(locale==="en"?lowReach+" low-reach combos, colors subdued; no values removed.":"低到达组合 "+lowReach+" 个，仅淡化颜色，不删数值。"):undefined,
        tinyDisplayActions?(locale==="en"?tinyDisplayActions+" tiny conditional actions; at most 0.1 percentage points omitted per complete distribution. Display only.":"近零条件行动 "+tinyDisplayActions+" 项；每个完整分布最多省略 0.1 个百分点，仅影响显示。"):undefined].filter(Boolean).join(" · ")}
      onClick={()=>setRawConditionalFrequencies(!showRawReach)}>
      <Icon name="info" size={13}/>{mutedReach+lowReach+tinyDisplayActions>0?studyText(showRawReach?"hideRawEffectiveZero":"showRawEffectiveZero",mutedReach+lowReach+tinyDisplayActions):locale==="en"?(showRawReach?"Mute tiny":"Show raw"):(showRawReach?"淡化近零":"显示近零原值")}
    </button>
  ):null;
  k.useEffect(() => {
    if (
      !ee ||
      e.preflop ||
      e.kind !== "decision" ||
      initializedInspection.current === inspectionKey
    )
      return;
    const weight = (row: ResultRow) => row.conditionalProbability ?? 0;
    const valid = e.rows.filter(
      (row) => Number.isFinite(weight(row)) && weight(row) > 0,
    );
    if (!valid.length) return;
    initializedInspection.current = inspectionKey;
    const saved = valid.find((row) => comboKey(row.combo) === comboKey(e.hero));
    const masses = new Map<string, number>();
    for (const row of valid)
      masses.set(row.hand, (masses.get(row.hand) ?? 0) + weight(row));
    const hand =
      e.archive?.resident && saved && !defaultCombo
        ? saved.hand
        : masses.has(o)
          ? o
          : (saved?.hand ??
            [...masses].sort(
              (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
            )[0][0]);
    const exemplar =
      saved?.hand === hand
        ? saved
        : valid.reduce<ResultRow | undefined>(
            (best, row) =>
              row.hand === hand && (!best || weight(row) > weight(best))
                ? row
                : best,
            undefined,
          );
    if (hand !== o) s(hand);
    if (exemplar)
      setDefaultCombo({ key: inspectionKey, combo: exemplar.combo });
  }, [
    ee,
    e.preflop,
    e.kind,
    e.rows,
    e.hero,
    inspectionKey,
    o,
    e.archive?.resident,
    defaultCombo,
  ]);
  const detailScope =
    n === "ranges" &&
    detailChart !== "distribution" &&
    detailSelection?.identity === C
      ? detailSelection
      : undefined;
  const rangeRealization = (player: 0 | 1) => {
    const result = ue?.[player];
    return e.pot &&
      e.pot > 0 &&
      result?.meanEquity &&
      result.meanEquity > 0 &&
      result.meanEvBb !== null
      ? formatEquityRealization(result.meanEvBb / (e.pot * result.meanEquity),{digits:1})
      : "—";
  };
  const comboReach = (player: 0 | 1) => {
    const weights = se?.[player].rows.map((row) => row.ownReachWeight);
    return weights?.length &&
      weights.every((weight) => weight != null && Number.isFinite(weight))
      ? weights.reduce((sum, weight) => sum! + weight!, 0)?.toFixed(1)
      : "—";
  };
  const seat = le(e.player);
  const hasPrior = !!(e.loadPriorAction && e.priorActionKey);
  k.useEffect(() => {
    if (!hasPrior && i === "prior") a("combos");
  }, [hasPrior, i]);
  const combined =
    !e.preflop &&
    rightSummary &&
    n === "strategy" &&
    i === "combos" &&
    D &&
    ee &&
    re.length > 0;
  const items = ie;

  const usable = items.filter((item) => item.reachable);
  const unknown = items.filter((item) => item.reachable === null).length;
  const actual = usable.find(
    (item) => comboKey(item.combo) === comboKey(e.hero),
  );
  // Hover previews and automatic exemplars never replace a confirmed selection.
  const focus = e.archive?.focus;
  const focusReady =
    n === "strategy" ||
    (n === "ranges" && !!se) ||
    (n === "composition" && D);
  const selectedHand = focus ? focus.hand ?? "" : o;
  const groupOverview = n === "composition" && D && !!focus && !selectedHand && !e.hero;
  const confirmed =
    focus?.hand === o && e.hero
      ? activeHand === o
        ? actual
        : handComboDetails(o, O, e.board).find(
            (item) => item.reachable && comboKey(item.combo) === comboKey(e.hero),
          )
      : undefined;
  const fallback =
    defaultCombo?.key === inspectionKey
      ? usable.find(
          (item) => comboKey(item.combo) === comboKey(defaultCombo.combo),
        )
      : undefined;
  const selected = actual ?? fallback ?? usable[0];
  const picked = selected?.row;
  const pickedReach=picked?reachPresentation?.rows.get(comboKey(picked.combo)):undefined;
  const hidePicked=pickedReach?.status==="effective-zero"&&!showRawReach;
  const pickedEmphasis=strategyReachEmphasis(pickedReach?.status,showRawReach);
  const pickedDisplay=projectConditionalFrequency(picked?.allocation,e.actions.length,showRawReach);
  const displayedCombo = selected?.combo;
  const requested = e.presentation?.combo;
  const strategyReady =
    (D ? re.length > 0 && e.metric === "strategy"
       : ee && e.kind === "decision" && e.actor != null && e.metric === "weight" &&
         O.some(row => row.availability === "not-actor" && (row.conditionalProbability ?? 0) > 0)) &&
    (!e.presentation?.hand || (o===e.presentation.hand && activeHand===o && !e.hero && usable.length>0)) &&
    (!requested || (i === "combos" && !!actual?.row &&
      comboKey(actual.combo) === comboKey(requested)));
  const visiblePanel = n === "strategy" && showActionLine && loadActionLine ? "lineage" : n;
  const line = lineReach?.key === inspectionKey ? lineReach : undefined;
  const rangeReady = e.archive?.rangeError ? false :
    se?.every(series => series.rows.some(row => (row.conditionalProbability ?? 0) > 0) &&
      series.rows.every(row => !(Number(row.conditionalProbability) > 0) || row.equity != null)) || undefined;
  usePresentationResult(
    e.presentation,
    e.loading || !e.presentation
      ? undefined
      : visiblePanel !== e.presentation.panel
        ? false
        : visiblePanel === "lineage" ? line && !!line.data && strategyReady
        : visiblePanel === "composition" ? D && ee && e.actor === e.player
        : visiblePanel === "ranges" ? rangeReady
        : visiblePanel === "strategy" ? strategyReady : undefined,
    {panel:visiblePanel,hand:selectedHand || undefined,combo:confirmed?.row?.combo},
  );
  const showActions = D && !selected?.reason;
  const showHands = () => (
    <>
      <div className="hu-inspector-label">
        <b>
          {seat} · {activeHand}
        </b>
        {n === "strategy" &&
          preview?.key === inspectionKey &&
          activeHand !== o && <span className="rl-preview-hint">{studyText("preview")}</span>}
        <small className="rl-hand-count">
          {unknown
            ? studyText("value0Reachable1Unknown", usable.length, unknown)
            : studyText("value01Reachable", usable.length, items.length)}
        </small>
        {pickedReach?.status === "unknown" && <small className="rl-reach-note" title={studyText("unverifiedReachExplanation")}>{studyText("unverifiedJointReach")}</small>}
        {pickedReach?.status === "effective-zero" && !showRawReach && <small className="rl-reach-note" title={studyText("effectiveZeroExplanation")}>{studyText("effectiveZeroReach")} · {formatJointShare(picked?.conditionalProbability,locale)}</small>}
        {pickedReach?.status === "low-reach" && <small className="rl-reach-note" title={studyText("lowReachExplanation")}>{studyText("lowReachEvidence")}</small>}
        {!hidePicked && pickedReach?.residualBb != null && pickedReach.residualBb > localResidualNoticeBb && <small className="rl-reach-note" title={studyText("localPolicyResidualExplanation")} data-local-residual={pickedReach.residualBb}>{studyText("localPolicyResidual",ws(pickedReach.residualBb))}</small>}
        {picked && displayedCombo && !e.preflop ? (
          <div className="hu-combo-values">
            <span>
              <small title={studyText("selectAComboToShareWithTheAi")}>{!focus || confirmed?.combo===displayedCombo ? studyText("currentCombo") : studyText("previewCombo")}</small>
              <strong title={displayedCombo}>
                <ComboCards combo={displayedCombo} />
              </strong>
            </span>
            <span>
              <small>
                <span>{studyText("equity2")}</span> EQ
              </small>
              <strong>{hidePicked?"—":formatStrategyProbability(picked.equity,{digits:2})}</strong>
            </span>
            <span>
              <small>
                {strategyOnly ? (
                  studyText("ownReach2")
                ) : (
                  <>
                    <span>{studyText("expectedValue")}</span> EV
                  </>
                )}
              </small>
              <strong>
                {hidePicked?"—":strategyOnly ? formatJointShare(picked.ownReachWeight,locale) : ws(picked.evBb)}
              </strong>
            </span>
          </div>
        ) : (
          <small className="rl-hand-note">
            {picked
              ? seat + studyText("hand3") + displayedCombo
              : unknown
                ? studyText("reachabilityNotYetKnownForThisHandClass")
                : studyText("noReachableCombosInThisClass")}
          </small>
        )}
        {picked && e.kind === "decision" && !showActions && (
          <small className="rl-hand-note">
            {seat}{studyText("notTheActingPlayerNoActionFrequencyAt")}</small>
        )}
      </div>
      {showActions && picked && !hidePicked && (
        <details className="hu-focused-actions">
          <summary>{studyText("focusedComboActionDetails")}</summary>
          <table
            data-surface="combo-actions" aria-label={
              e.preflop || strategyOnly
                ? studyText("actionFrequenciesForFocusedCombo")
                : studyText("actionFrequenciesAndEvForFocusedCombo")
            }
          >
            <thead>
              <tr>
                <th>{studyText("action")}</th>
                <th>{studyText("handFrequency")}</th>
                {!e.preflop && !strategyOnly && <th>{studyText("actionEv")}</th>}
              </tr>
            </thead>
            <tbody>
              {actionDisplayOrder(e.actions).map(({ action, index }) => (
                <tr key={action}>
                  <td>
                    <span>
                      <i className="rl-outcome-swatch" aria-hidden="true" style={{background: actionColor(action, e.actions)}}/>
                      {actionLabel(action, e.sizeContext, locale)}
                    </span>
                  </td>
                  <td className="rl-frequency">
                    {pickedDisplay.values[index] != null &&
                      Number.isFinite(pickedDisplay.values[index]) && (
                        <i
                          aria-hidden="true"
                          style={{
                            background: strategyReachPaint(actionColor(action,e.actions),pickedEmphasis),
                            width: (pickedDisplay.values[index]??0) * 100 + "%",
                          }}
                        />
                      )}
                    {conditionalFrequencyLabel(pickedDisplay,index)}
                  </td>
                  {!e.preflop && !strategyOnly && (
                    <td>{ws(picked.actionEvBb?.[index])}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <HuComboCards
        items={items}
        selectedCombo={focus ? confirmed?.combo : displayedCombo}
        actions={D ? e.actions : []}
        sizeContext={e.sizeContext}
        preflop={Boolean(e.preflop)}
        strategyOnly={Boolean(strategyOnly)}
        reachPresentation={reachPresentation} showRawReach={showRawReach}
        onInspect={(combo) => {
          A(comboHand(combo));
          e.onInspect(combo);
        }}
      />
    </>
  );

  const actionPanel =
    n === "strategy" && e.kind === "decision" && ee && re.length > 0 ? (
      <StrategyActions
        seatLabel={seat}
        choices={re}
        comparison={
          combined
            ? {
                combo: displayedCombo,
                frequency: (index) => hidePicked?"—":conditionalFrequencyLabel(pickedDisplay,index),
                ev: strategyOnly
                  ? undefined
                  : (index) => hidePicked?"—":ws(picked?.actionEvBb?.[index]),
              }
            : undefined
        }
        actions={e.actions}
        sizeContext={e.sizeContext}
        filtered={O.length !== e.rows.length}
        locked={e.loading}
        availableActions={e.availableActions}
        highlighted={te}
        onHighlight={(action) =>
          p(action ? { action, identity: inspectionKey } : null)
        }
        onContinue={followDecision}
      />
    ) : null;

  const workbench = (
    <div
      ref={t}
      className={
        "hu-research-workbench" + (rightSummary ? " hu-horizontal" : "")
      }
      data-policy-eq={policyMetrics?.equity}
      data-policy-ev={policyMetrics?.ev}
      data-line={horizontal ? "top" : "left"}
      data-table={table}
      data-tab={n}
      aria-label={studyText("headsUpResearchWorkbench")}
    >
      {canDeal && picker === dealKey && e.publicDeal && (
        <HuPublicCardPicker
          board={e.board}
          deals={e.publicDeal}
          onReport={
            e.onReport && (!e.archive?.resident || e.report)
              ? () => {
                  cancelDeal();
                  e.onReport?.();
                  r("report");
                  requestAnimationFrame(() => viewButtons.current.report?.focus());
                }
              : undefined
          }
          onClose={() => {
            cancelDeal();
            requestAnimationFrame(() => dealTrigger.current?.focus());
          }}
          onChosen={(choice) => {
            cancelDeal();
            choice.onPick();
          }}
        />
      )}
      {decisions ? (
        <SpotLine
          horizontal={horizontal}
          overview={
            !horizontal &&
            e.kind === "decision" &&
            ee &&
            !e.loading &&
            !e.error && (
              <RailRange
                rows={e.rows}
                player={seat}
                open={
                  n !== "ranges"
                    ? () => {
                        setDetailChart("distribution");
                        r("ranges");
                      }
                    : undefined
                }
              />
            )
          }
          labels={e.pathLabels}
          path={e.turnPath ?? e.path}
          board={e.board}
          pot={e.pot}
          identity={study}
          title={de}
          locked={e.loading || (!!e.error && !e.retainNodeWhileLoading)}
          pendingAction={e.loading && !e.loadingLabel ? pendingAction : undefined}
          live={
            e.kind === "decision" && e.actor !== null
              ? { actor: e.actor, actions: e.actions, context: e.sizeContext, availableActions: e.availableActions }
              : undefined
          }
          move={moveLine}
          back={followHistory}
          choose={followDecision}
          redeal={(depth) => {
            if (!e.turnPath || e.loading) return;
            cancelDeal();
            const prefix = e.turnPath.slice(0, depth);
            const count = e.turnPath
              .slice(depth)
              .filter((step) => step.kind === "deal").length;
            pendingDeal.current = {
              study,
              from: walk,
              to: JSON.stringify(prefix),
              board: e.board.slice(0, e.board.length - count).join(","),
            };
            e.onDepth(depth);
          }}
          branch={
            e.branch && {
              read: e.branch.read,
              replace: (depth, index, label) => {
                cancelDeal();
                if (e.turnPath) {
                  const prefix = e.turnPath.slice(0, depth);
                  const pastDeals = e.turnPath
                    .slice(depth)
                    .filter((step) => step.kind === "deal").length;
                  pendingDeal.current = {
                    study,
                    from: walk,
                    to: JSON.stringify([...prefix, { kind: "action", index }]),
                    board: e.board
                      .slice(0, e.board.length - pastDeals)
                      .join(","),
                  };
                }
                e.branch!.replace(depth, index, label);
              },
            }
          }
        >
          {e.kind === "chance" &&
            (canDeal ? (
              <button
                type="button"
                className="spot-action"
                ref={dealTrigger}
                onClick={() => setPicker(dealKey)}
              >
                {locale === "en" ? tr("dealChoice") : publicDealTitle(e.board)}
              </button>
            ) : (
              <small>{studyText("selectAnAvailableBoardCard")}</small>
            ))}
        </SpotLine>
      ) : (
        <StudyPath
          labels={e.pathLabels}
          steps={e.turnPath}
          board={e.board}
          pot={e.pot}
          root={e.preflop?.rootLabel}
          horizontal={horizontal}
          move={() => setOrientation(horizontal ? "left" : "top")}
          navigate={followHistory}
        >
          {e.preflop?.sourceControl}
          <section className="hu-active-node" aria-label={studyText("currentNodeActions")}>
            {
              <header>
                {<b>{e.preflop?.nodeTitle ?? de}</b>}
                {<span>{e.preflop ? studyText("reference") : studyText("fixedSolution")}</span>}
              </header>
            }
            {e.kind === `decision` &&
              e.actions.map((t, n) => (
                <button
                  type={`button`}
                  disabled={e.loading || !!e.error || e.availableActions?.[n] === false}
                  onClick={() => followDecision(n)}
                  key={t}
                >
                  {<i style={{ background: actionColor(t, e.actions) }} />}
                  <span className="rl-path-move">
                    {actionLabel(t, e.sizeContext, locale)}
                  </span>
                </button>
              ))}
            {e.kind === `chance` &&
              (canDeal ? (
                <button
                  type="button"
                  ref={dealTrigger}
                  onClick={() => setPicker(dealKey)}
                >
                  {locale === "en" ? tr("dealChoice") : publicDealTitle(e.board)}
                </button>
              ) : (
                <p>{studyText("selectAnAvailableBoardCard")}</p>
              ))}
            {e.preflop && (
              <p className={`hu-preflop-note`}>{e.preflop.sourceNote}</p>
            )}
          </section>
        </StudyPath>
      )}
      {
        <section className={`hu-center`}>
          {
            <div className="hu-tabs hu-view-toolbar" aria-label={studyText("studyView")}>
              {n === `strategy` && (
                <select
                  aria-label={studyText("matrixMetric")}
                  className="hu-matrix-metric"
                  title={studyText("matrixDisplay")}
                  value={
                    showActionLine && loadActionLine
                      ? "line-reach"
                      : !e.preflop && e.metric === `strategy`
                        ? comboSlots
                          ? `strategy-slots`
                          : strategyOverlay === "ev"
                            ? "strategy-ev"
                            : strategyOverlay === "equity" ? "strategy-eq" : "strategy"
                        : e.metric
                  }
                  onChange={(t) => {
                    let n = t.target.value;
                    setShowActionLine(n === "line-reach");
                    const overlay = n === "strategy-ev" ? "ev" : n === "strategy-eq" ? "equity" : null;
                    setStrategyOverlay(overlay);
                    e.onStrategyOverlay?.(overlay);
                    if (n === "line-reach") return;
                    setComboSlots(n === `strategy-slots`);
                    e.onMetric(
                      overlay || n === "strategy-slots"
                        ? `strategy`
                        : (n as Metric),
                    );
                  }}
                >
                  {<option value={`strategy`}>{tr("strategy")}</option>}
                  {!e.preflop && (
                    <>
                      <option value="strategy-slots">{tr("slots")}</option>
                      <option value="strategy-eq">{tr("strategyEq")}</option>
                      {!strategyOnly && (
                        <option value={`strategy-ev`}>{tr("strategyEv")}</option>
                      )}
                    </>
                  )}
                  {<option value={`weight`}>{tr("rangeWeight")}</option>}
                  {loadActionLine && (
                    <option value="line-reach">{tr("reach")}</option>
                  )}
                  {!e.preflop && (
                    <>
                      {<option value="equity">{locale === "en" ? "EQ (Equity)" : "EQ（权益）"}</option>}
                      {!strategyOnly && <option value="ev">{locale === "en" ? "EV (Expected value)" : "EV（期望值）"}</option>}
                    </>
                  )}
                </select>
              )}
              {strategyHeight &&
                (n === "composition" ||
                  (n === "strategy" &&
                    !showActionLine &&
                    e.metric === "strategy")) && (
                  <StrategyHeightMenu
                    mode={strategyHeight.mode}
                    setMode={(next) => {
                      setHeightMode(next);
                      try {
                        window.localStorage.setItem(
                          strategyHeightPreferenceKey,
                          next,
                        );
                      } catch {
                        // The selection remains usable without storage.
                      }
                    }}
                    available={!!strategyHeight.entry}
                    maximum={
                      n === "strategy" && comboSlots
                        ? strategyHeight.comboMaximum
                        : strategyHeight.classMaximum
                    }
                  />
                )}
              {strategyHeight &&
                n === "strategy" &&
                !strategyOverlay &&
                !comboSlots &&
                !showActionLine &&
                e.metric === "strategy" && (
                  <button
                    className="rl-numbers"
                    title={studyText("showOrHideReachWeights")}
                    aria-label={studyText("showReachWeights")}
                    aria-pressed={numbers === "show"}
                    onClick={() =>
                      setNumbers(numbers === "show" ? "hide" : "show")
                    }
                  >{studyText("weight").replace("%",probabilityUnit)}</button>
                )}
              <select data-probability-unit={probabilityUnit} className="hu-probability-unit" value={probabilityUnit}
                aria-label={studyText("probabilityUnit")} title={studyText("probabilityUnitExplanation")}
                onChange={event=>setProbabilityUnit(event.target.value==="‰"?"‰":"%") }>
                <option value="%">%</option><option value="‰">‰</option>
              </select>
              {reachToggle}
              {f?.identity === inspectionKey && (
                <button
                  type={`button`}
                  onClick={() => p(null)}
                  title={studyText("clearActionHighlight")}
                >{studyText("action2")}</button>
              )}
              {n === "ranges" && (
                <button
                  type="button"
                  aria-label={studyText("showBothPlayersMatrixValues")}
                  aria-pressed={detailsNumbers === "show"}
                  onClick={() =>
                    setDetailsNumbers(
                      detailsNumbers === "show" ? "hide" : "show",
                    )
                  }
                >{studyText("cellValues")}</button>
              )}
              {studyViews.map(([view], index) => (
                <button
                  type="button"
                  data-hu-view={view}
                  ref={(node) => {
                    if (node) viewButtons.current[view] = node;
                  }}
                  aria-pressed={n === view}
                  onClick={() => {
                    if (view === "ranges") e.preflop?.requestRanges();
                    if (view === "report") e.onReport?.();
                    r(view);
                  }}
                  onKeyDown={(event) => {
                    const count = studyViews.length;
                    const next =
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? count - 1
                          : event.key === "ArrowRight"
                            ? (index + 1) % count
                            : event.key === "ArrowLeft"
                              ? (index + count - 1) % count
                              : -1;
                    if (
                      next < 0 ||
                      event.ctrlKey ||
                      event.altKey ||
                      event.metaKey
                    )
                      return;
                    event.preventDefault();
                    // Like the other view buttons, arrows move focus only;
                    // Enter/Space activates. Crossing report doesn't load data.
                    viewButtons.current[studyViews[next][0]]?.focus();
                  }}
                  key={view}
                >
                  {tr(view)}
                </button>
              ))}
              {
                <button
                  type={`button`}
                  className={`hu-refresh`}
                  title={tr("retryNode")}
                  disabled={e.loading}
                  onClick={() => {
                    cancelDeal();
                    e.onRefresh();
                  }}
                >{studyText("reload")}</button>
              }
            </div>
          }
          {e.error ? (
            <div className="hu-alert hu-node-status" role="alert">
              {studyText(e.error.includes("ENGINE_UNAVAILABLE") ? "nativeEngineRequired" : "nodeUnavailable")}
              <details><summary>{studyText("nodeDiagnostics")}</summary><code>{e.error}</code></details>
            </div>
          ) : e.loading ? (
            <p className="hu-alert hu-node-status" role="status">
              {e.loadingLabel ?? (e.retainNodeWhileLoading
                ? studyText("loadingTheRequestedNodeShowingTheLoadedNode")
                : e.preflop ? studyText("loadingPreflopNode") : studyText("loadingNodeFromFixedSolution"))}
            </p>
          ) : e.equityStatus ? (
            <p className="hu-alert hu-node-status" role="status">
              {e.equityStatus}
            </p>
          ) : null}
          {/* A missing preflop source has no distribution. Rendering the
              empty matrix would advertise every hand as 0%. */}
          {e.preflop && e.kind === "unavailable" && e.preflop.unavailable}
          {n === `strategy` && !(e.preflop && e.kind === "unavailable") && (
            <>
              {e.kind === `chance` ? (
                <div className={`hu-scroll`}>
                  {e.chance ?? fe(studyText("noDealOptionsAtThisNode"))}
                </div>
              ) : e.kind === `terminal` ? (
                <div className="hu-empty rl-end">
                  <strong>{studyText("thisLineIsTerminal")}</strong>
                  {e.archive?.terminalEv && (
                    <div aria-label={studyText("terminalEvBySeat")}>
                      {e.archive.terminalEv.map((ev, index) => (
                        <span key={index}>
                          {index ? "IP" : "OOP"}{studyText("terminalEv")}<b>{ws(ev)}</b>
                        </span>
                      ))}
                    </div>
                  )}
                  {(e.turnPath ?? e.path).length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        followHistory((e.turnPath ?? e.path).length - 1)
                      }
                    >{studyText("reviewPreviousDecision")}</button>
                  )}
                </div>
              ) : (
                <>
                  {
                    <div className={`hu-main-matrix`}>
                      {!e.preflop &&
                      ((showActionLine && loadActionLine) ||
                      (comboSlots && e.metric === "strategy")) ? (
                        <ComboSlotMatrix
                          strategyHeight={strategyHeight} reachPresentation={reachPresentation} showRawReach={showRawReach}
                          metric={showActionLine ? "line-reach" : "strategy"}
                          lineReach={lineReach?.key === inspectionKey ? lineReach.data : undefined}
                          lineReachError={lineReach?.key === inspectionKey ? lineReach.error : undefined}
                          rows={e.rows}
                          visibleRows={O}
                          board={e.board}
                          actions={e.actions}
                          sizeContext={e.sizeContext}
                          ready={ee && e.kind === "decision"}
                          selected={selectedHand}
                          highlightAction={te}
                          onSelect={(hand, combo) => {
                            A(hand);
                            if (combo) e.onInspect(combo);
                          }}
                        />
                      ) : (
                        <ResultMatrix
                          seatLabel={seat}
                          strategyHeight={strategyHeight} reachPresentation={reachPresentation} showRawReach={showRawReach}
                          rows={O}
                          classes={matrixClasses}
                          actions={e.actions}
                          metric={
                            showActionLine && loadActionLine
                              ? "line-reach"
                              : e.metric
                          }
                          lineReachScope={e.preflop ? "preflop" : "postflop"}
                          lineReach={
                            lineReach?.key === inspectionKey
                              ? lineReach?.data?.classes
                              : undefined
                          }
                          onLineReachError={
                            showActionLine && lineReach?.key === inspectionKey
                              ? lineReach?.error
                              : undefined
                          }
                          selected={selectedHand}
                          onSelect={A}
                          showNumbers={numbers === "show"}
                          previewHand={i === "combos" ? activeHand : undefined}
                          onPreview={
                            i === "combos" && !e.presentation?.finish
                              ? (hand) =>
                                  setPreview(
                                    hand
                                      ? { key: inspectionKey, hand }
                                      : undefined,
                                  )
                              : undefined
                          }
                          strategyOverlay={strategyOverlay}
                          highlightAction={te}
                        />
                      )}
                    </div>
                  }
                  {!rightSummary && actionPanel}
                </>
              )}
            </>
          )}
          {n === `ranges` && !(e.preflop && e.kind === "unavailable") && (
            <div className={`hu-scroll`}>
              {ee ? (
                e.kind === `terminal` && !e.preflop ? (
                  fe(studyText("noActionRangesAtATerminalNode"))
                ) : (e.preflop?.rangeError ?? e.archive?.rangeError) ? (
                  <div className={`hu-empty`} role={`alert`}>
                    {e.preflop?.rangeError ?? e.archive?.rangeError}
                    {<button onClick={e.onRefresh}>{studyText("retryLoading")}</button>}
                  </div>
                ) : oe?.error ? (
                  <div className={`hu-empty`} role={`alert`}>
                    {oe.error}
                    {
                      <button
                        onClick={() => S((e) => e + 1)}
                      >{studyText("retryLoading")}</button>
                    }
                  </div>
                ) : se ? (
                  <>
                    {e.archive?.rangeValueError && <div role="status">
                      {locale==="en"?"Other seat EV · ":"另一席 EV · "}{policyIssueText(e.archive.rangeValueError,locale==="en")}
                      {!fixedPolicyLimit(e.archive.rangeValueError)&&
                        <button type="button" onClick={e.archive.requestRangeValues}>{studyText("retryLoading")}</button>}
                    </div>}
                    {
                      <div className="hu-range-top">
                        {se.map((t, n) => (
                          <section className={`hu-range-grid`} key={t.label}>
                            {
                              <header>
                                {<strong>{t.label}</strong>}
                                {e.preflop ? (
                                  <span>{studyText("knownRange")}</span>
                                ) : (
                                  <select
                                    aria-label={t.label + studyText("rangeMetrics")}
                                    value={h[n]}
                                    onChange={(event) => {
                                      const metric = event.target.value as
                                        | "weight"
                                        | "equity"
                                        | "ev";
                                      if(metric==="ev") e.archive?.requestRangeValues?.();
                                      g((last) =>
                                        n === 0
                                          ? [metric, last[1]]
                                          : [last[0], metric],
                                      );
                                    }}
                                  >
                                    <option value="weight">{studyText("rangeShare")}</option>
                                    <option value="equity">{studyText("equity2")}</option>
                                    {!strategyOnly && (
                                      <option value="ev">EV</option>
                                    )}
                                  </select>
                                )}
                              </header>
                            }
                            {
                              <ResultMatrix
                                matrixRole="range" label={t.label + studyText("rangeMatrix")}
                                rows={rangeResultRows(t.rows)}
                                showMetricValues={detailsNumbers === "show"}
                                classes={rangeClasses(t.rows)}
                                actions={e.actions}
                                metric={e.preflop ? "weight" : h[n]}
                                selected={n === e.player ? selectedHand : ""}
                                onSelect={(t) => {
                                  e.onPlayer(n === 0 ? 0 : 1);
                                  A(t);
                                }}
                              />
                            }
                          </section>
                        ))}
                        {!e.preflop && (
                          <section
                            className={`hu-range-summary`}
                            aria-label={studyText("seatSummary")}
                          >
                            {<b>{`OOP`}</b>}
                            {<b>{studyText("currentRange")}</b>}
                            {<b>{`IP`}</b>}
                            {<span>{formatStrategyProbability(ue?.[0]?.meanEquity,{digits:2})}</span>}
                            {<span>{`EQ`}</span>}
                            {<span>{formatStrategyProbability(ue?.[1]?.meanEquity,{digits:2})}</span>}
                            {<span>{ws(ue?.[0]?.meanEvBb)}</span>}
                            {<span>{`EV`}</span>}
                            {<span>{ws(ue?.[1]?.meanEvBb)}</span>}
                            <span>{rangeRealization(0)}</span>
                            <span title={studyText("nodeRangeEvCurrentPotRangeEquity")}>
                              EQR
                            </span>
                            <span>{rangeRealization(1)}</span>
                            <span>{comboReach(0)}</span>
                            <span title={studyText("sumOfOwnComboReachWeightsNotNormalized")}>{studyText("comboWeight")}</span>
                            <span>{comboReach(1)}</span>
                          </section>
                        )}
                      </div>
                    }
                    {e.preflop ? (
                      <p
                        className={`hu-preflop-note`}
                      >{studyText("conditionalRangesAccountForCompatibleHoleCardsThis")}</p>
                    ) : (
                      <>
                        <div
                          className="hu-detail-chart-switch"
                          role="group"
                          aria-label={studyText("detailCharts")}
                        >
                          <button
                            type="button"
                            aria-pressed={detailChart === "distribution"}
                            onClick={() => {
                              setDetailChart("distribution");
                              setDetailSelection(undefined);
                            }}
                          >{studyText("equityDistribution")}</button>
                          <button
                            type="button"
                            aria-pressed={detailChart === "buckets"}
                            onClick={() => {
                              setDetailChart("buckets");
                              setDetailSelection(undefined);
                            }}
                          >{studyText("equityBucketStrategy")}</button>
                          <button
                            type="button"
                            aria-pressed={detailChart === "strength"}
                            onClick={() => {
                              setDetailChart("strength");
                              setDetailSelection(undefined);
                            }}
                          >{studyText("handStrengthComparison")}</button>
                          {detailChart !== "distribution" && (
                            <button
                              className="rl-compare-focus"
                              aria-pressed={comparisonFocus}
                              type="button"
                              onClick={() => setComparisonFocus((v) => !v)}
                            >
                              {comparisonFocus ? studyText("showBothMatrices") : studyText("collapseBothMatrices")}
                            </button>
                          )}
                        </div>
                        {detailChart === "buckets" ? (
                          <HuEquityBuckets
                            key={C}
                            series={se}
                            actor={e.actor}
                            actions={e.actions}
                            sizeContext={e.sizeContext}
                            selection={detailScope}
                            onSelection={(selection) => {
                              setDetailSelection(
                                selection
                                  ? { ...selection, identity: C }
                                  : undefined,
                              );
                              if (selection) a("summary");
                            }}
                          />
                        ) : detailChart === "strength" ? (
                          <HuStrengthCompare
                            series={se}
                            board={e.board}
                            selection={detailScope}
                            onSelection={(selection) => {
                              setDetailSelection(
                                selection
                                  ? { ...selection, identity: C }
                                  : undefined,
                              );
                              if (selection) a("summary");
                            }}
                          />
                        ) : (
                          <RangeDistributionChart
                            equityNotice={policyMetrics?.equityBySeat?.map(status =>
                              status === "loading" ? (locale === "en" ? "Reading hand equities…" : "正在读取逐手权益…") :
                              status === "error" ? (locale === "en" ? "Hand equities unavailable. Retry EQ above." : "逐手权益暂不可用，请在上方重试 EQ。") : undefined
                            )}
                            equityOnly={strategyOnly}
                            requestValues={e.archive?.requestRangeValues}
                            evNotice={policyMetrics?.ev==="loading" ? (locale==="en"?"Reading node EV…":"正在读取节点 EV…") :
                              policyMetrics?.evError || e.archive?.rangeValueError ?
                                policyIssueText(policyMetrics?.evError??e.archive?.rangeValueError,locale==="en") : undefined}
                            compact
                            series={se}
                            quality={oe?.data?.quality}
                            board={e.board}
                            hero={{ player: e.player, combo: e.hero }}
                            onSelectCombo={(t, n) => {
                              e.onPlayer(t);
                              e.onInspect(n);
                              const row = se?.[t]?.rows.find(
                                (item) => comboKey(item.combo) === comboKey(n),
                              );
                              if (row) {
                                s(row.hand ?? comboHand(n));
                                a("combos");
                              }
                            }}
                            key={C}
                          />
                        )}
                      </>
                    )}
                  </>
                ) : (
                  fe(
                    e.preflop
                      ? studyText("readingPreflopRangesForBothSeats")
                      : studyText("readingBothRangesFromTheSameFixedSolution"),
                  )
                )
              ) : null}
            </div>
          )}
          {n === `composition` &&
            ee &&
            (e.kind === "decision" &&
            e.actor !== null &&
            e.actor !== e.player ? (
              <div className="hu-empty">
                <button
                  onClick={() => {
                    e.onPlayer(e.actor!);
                    a("combos");
                  }}
                >{studyText("view2")}{le(e.actor)}{studyText("strategyGroups")}</button>
              </div>
            ) : (
              <HuStrategyGroups
                strategyHeight={strategyHeight}
                reachPresentation={reachPresentation}
                rows={E}
                board={e.board}
                actions={e.actions}
                sizeContext={e.sizeContext}
                hand={selectedHand}
                available={D}
                onHand={A}
                onCombo={(t) => {
                  A(t.hand);
                  e.onInspect(t.combo);
                }}
                onFilter={() => a(`filter`)}
                filterCount={
                  T.made.length +
                  (T.madeDetail?.length ?? 0) +
                  T.draws.length +
                  T.suits.length +
                  T.actions.length +
                  (T.equity === `all` ? 0 : 1)
                }
                key={JSON.stringify([C, e.player, T])}
              />
            ))}
          {n === `report` && (
            <div className={`hu-scroll`}>
              {e.report ??
                e.crossFlopReport ??
                (e.onReport ? (
                  <div className={`hu-empty`}>
                    {<b>{studyText("nextBoardCard")}</b>}
                    <button onClick={e.onReport}>{studyText("openReport")}</button>
                  </div>
                ) : (
                  fe(
                    studyText("noAggregateReportForThisNode"),
                    e.archive
                      ? studyText("noPerCardAggregateDataInThisArchive")
                      : studyText("reachADealNodeToViewTheRunout"),
                  )
                ))}
            </div>
          )}
          {n === `ev` &&
            (e.archive?.trialEv?.(
              focus ? confirmed?.combo : picked?.combo ?? displayedCombo,
              (combo) => {
                A(comboHand(combo));
                e.onInspect(combo);
              },
              A,
            ) ??
              (e.board.length < 4 ||
              e.kind === `terminal` ||
              !e.onAttribution ? (
                fe(
                  studyText("evBreakdownNotAvailableHere"),
                  e.archive && !e.onAttribution
                    ? studyText("noTerminalAttributionDataInThisArchive")
                    : studyText("chooseATurnOrRiverDecisionNodeWith"),
                )
              ) : (
                <div className={`hu-scroll`}>
                  {
                    <HuAttributionView
                      extendedBudget={e.archive?.resident}
                      identity={C + `:` + e.player}
                      fetchAttribution={e.onAttribution}
                      rows={ee ? e.rows : []}
                      scale={e.evScale}
                      actions={D && ee ? e.actions : []}
                      board={e.board}
                      sizeContext={e.sizeContext}
                      onInspect={(t) => {
                        A(comboHand(t));
                        e.onInspect(t);
                      }}
                      key={C + `:` + e.player}
                    />
                  }
                </div>
              )))}
        </section>
      }
      {
        <aside className={`hu-right`} aria-label={studyText("headsUpTableAndComboInspector")}>
          {
            <section className={`hu-table`}>
              <div className="rl-table-tools">
                <b>{e.preflop ? studyText("preflop") : studyText("table2")}</b>
                {(["compact", "wide", "closed"] as const).map((mode, idx) => (
                  <button
                    type="button"
                    key={mode}
                    aria-pressed={table === mode}
                    onClick={() => setTable(mode)}
                  >
                    {[studyText("compact"), studyText("expand2"), studyText("collapse")][idx]}
                  </button>
                ))}
              </div>
              {
                <div className={`hu-felt`}>
                  {
                    <span className={`hu-seat`} data-active={e.actor === 0}>
                      {le(0)}
                    </span>
                  }
                  {
                    <div className={`hu-community`}>
                      {e.preflop ? (
                        <strong>{studyText("preflopNoBoard")}</strong>
                      ) : (
                        <Board cards={e.board} />
                      )}
                      {(!e.preflop || e.pot !== null) && (
                        <small>
                          {studyText("pot")}
                          {ws(e.pot)}
                        </small>
                      )}
                    </div>
                  }
                  {
                    <span className={`hu-seat`} data-active={e.actor === 1}>
                      {le(1)}
                    </span>
                  }
                </div>
              }
              {
                <div className={`hu-players`}>
                  {([0, 1] as const).map((t) => (
                    <button
                      type={`button`}
                      disabled={e.loading || e.archive?.canSwitch === false}
                      aria-pressed={e.player === t}
                      onClick={() => {
                        if ((n === "ev" || n === "composition") && e.archive && e.player !== t) r("strategy");
                        e.onPlayer(t);
                      }}
                      key={t}
                    >
                      {le(t)}
                      {e.actor === t ? studyText("actor") : ``}
                      {!e.preflop &&
                        e.kind !== "terminal" &&
                        (!e.loading || e.retainNodeWhileLoading) &&
                        e.remainingStacksBb?.[t] != null && (
                          <small className="hu-player-stack">{studyText("remaining")}{e.remainingStacksBb[t].toFixed(2)} bb
                          </small>
                        )}
                    </button>
                  ))}
                </div>
              }
            </section>
          }
          {
            <>
              {rightSummary && actionPanel}
              <section className={`hu-inspector`}>
                {n === "composition" && (
                  <p className="hu-inspector-scope" role="note">{studyText("currentNodeIndependentFilters")}</p>
                )}
                {
                  <div className={`hu-tabs`} aria-label={studyText("comboInspector")}>
                    {Es.filter(([t]) =>
                      t === "prior"
                        ? hasPrior
                        : !e.preflop || t === `combos` || t === `summary`,
                    ).map(([e]) => (
                      <button
                        type={`button`}
                        aria-pressed={i === e}
                        onClick={() => a(e)}
                        key={e}
                      >
                        {tr(e)}
                      </button>
                    ))}
                  </div>
                }
                {
                  <div className={`hu-scroll`}>
                    {i === "prior" && e.loadPriorAction && e.priorActionKey && (
                      <PriorActionRange
                        key={e.priorActionKey}
                        load={e.loadPriorAction}
                      />
                    )}
                    {i === `filter` && (
                      <>
                        <ActiveNodeFilters value={T} onChange={e.onFilters} />
                        <NodeFilterControls
                          value={T}
                          onChange={e.onFilters}
                          actions={e.actions}
                          variant="fisher"
                          board={e.board}
                          rows={e.rows}
                          reachPresentation={reachPresentation}
                          showDraws={e.board.length < 5}
                        />
                      </>
                    )}
                    {i === `block` &&
                      (e.kind !== `decision` || e.actor === null ? (
                        fe(studyText("noOpponentActionIsAvailableAtThisNode"))
                      ) : e.actor === e.player ? (
                        <div className={`hu-empty`}>
                          {<strong>{studyText("viewBlockersForANonActingHand")}</strong>}
                          {
                            <button
                              onClick={() => e.onPlayer(e.player === 0 ? 1 : 0)}
                            >{studyText("viewNonActingPlayer")}</button>
                          }
                        </div>
                      ) : e.archive?.rangeError ? (
                        <div className="hu-empty" role="alert">
                          {e.archive.rangeError}
                          <button onClick={e.onRefresh}>{studyText("reloadBothRanges")}</button>
                        </div>
                      ) : oe?.error ? (
                        <div className={`hu-empty`} role={`alert`}>
                          {oe.error}
                          {
                            <button
                              onClick={() => S((e) => e + 1)}
                            >{studyText("reloadBothRanges")}</button>
                          }
                        </div>
                      ) : se ? (
                        <HuBlockerComparison
                          key={inspectionKey}
                          hands={se[e.player].rows}
                          opponents={se[e.actor].rows}
                          board={e.board}
                          actions={e.actions}
                          hero={e.hero}
                          sizeContext={e.sizeContext}
                          inspect={(combo) => {
                            const row = e.rows.find(
                              (r) => comboKey(r.combo) === comboKey(combo),
                            );
                            if (row) s(row.hand);
                            e.onInspect(combo);
                          }}
                        />
                      ) : (
                        fe(studyText("readingFullOpponentRange"))
                      ))}
                    {i === "combos" && groupOverview && ee &&
                      <ArchiveGroupReadings rows={O} board={e.board} actions={e.actions} sizeContext={e.sizeContext}
                        filtered={!!(T.actions.length || T.suits.length || T.draws.length || T.made.length || T.madeDetail?.length || T.equity!=="all")}/>}
                    {i === "combos" && n === "composition" && selectedHand && e.archive?.clearSelection &&
                      <button type="button" onClick={e.archive.clearSelection}>
                        {locale==="en"?"Clear hand and view groups":"清除手牌选择，查看分组"}
                      </button>}
                    {i === "combos" && !groupOverview &&
                      (ee && ie.length
                        ? showHands()
                        : fe(
                            e.error ? studyText("comboUnavailable") : ee ? studyText("noCombosMatchTheCurrentFilters") : studyText("loadingCombos"),
                          ))}
                    {i === "summary" && ee && (
                      <>
                        {detailScope && (
                          <div className="hu-inspector-label">
                            <b>{detailScope.label}</b>
                            <small className="rl-scope-caption">{studyText("currentSubset")}{detailScope.rows.length}{studyText("hands2")}</small>
                          </div>
                        )}
                        <HuComboSummary
                          rows={detailScope?.rows ?? O}
                          reachPresentation={!detailScope?reachPresentation:undefined} showRawReach={showRawReach}
                          actions={
                            (detailScope ? detailScope.player === e.actor : D)
                              ? e.actions
                              : []
                          }
                          sizeContext={e.sizeContext}
                          preflop={Boolean(e.preflop)}
                          onInspect={(combo) => {
                            if (detailScope && detailScope.player !== e.player)
                              e.onPlayer(detailScope.player);
                            A(comboHand(combo));
                            e.onInspect(combo);
                          }}
                        />
                      </>
                    )}
                  </div>
                }
              </section>
            </>
          }
        </aside>
      }
    </div>
  );
  return (
    <>
      {focus && focusReady && (
        <WorkbenchFocus
          value={{
            ...focus,
            panel: visiblePanel,
            hand: focus.hand === o ? o : undefined,
            combo: confirmed?.combo,
          }}
        />
      )}
      {n === "strategy" && !e.loading && e.presentation?.comparison && (
        <PresentationComparison comparison={e.presentation.comparison} />
      )}
      {workbench}
    </>
  );
}
