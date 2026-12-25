import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies,setRawConditionalFrequencies} from "./conditional-frequency-display";
import { formatStrategyProbability } from "./probability-display";
import { formatProbability } from "./probability-display";
import { setupCatalogLabel, setupLabel } from "../../i18n/study-setup";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { validateStudySpot } from "./study-input-validation";
import { useProductLocale } from "../../i18n/product-locale";
import { UpdateActions } from "../../app/DesktopUpdates";
import { useBeforeWorkspaceLeave } from "../../app/ProductShell";
import { ResearchFrame } from "./ResearchFrame";
import { trial } from "./compact-api";
import { ArchiveWorkspace } from "./ArchiveWorkspace";
import { ResearchPresentation } from "./ResearchPresentation";
import { readAttributionPages } from "./attribution-pages";
import { StudyEditor } from "./StudyEditor";
import { ResidentStudy, type ResidentKey } from "./ResidentStudy";
import { readPreflopTableContext } from "./preflop-table-context";
import { StudyLibraryTabs } from "./StudyLibraryTabs";
import { studyTemplates, type StudyTemplate } from "./study-templates";
import type { StudioRangeSetup } from "./RangeStudio";
import { PreflopStudy } from "./PreflopStudy";
import {
  preflopStudySource,
  preflopSourceNames,
  type PreflopStudySource,
} from "./preflop-study";
import { useHandStudy } from "./use-hand-study";
import { HandStudyContext } from "./HandStudyContext";
import { HandRecordsDrawer } from "./HandRecordsDrawer";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { StudyDrawer } from "./StudyDrawer";
import { initialStudyPhase } from "./study-routing";
import { StudyToolbar } from "./StudyToolbar";
import { HuMaterialPicker } from "./HuMaterialPicker";
import "./study-theme.css";
import "./study-experience.css";
import "./hu-visual-motion.css";
import "./hu-semantic-themes.css";
import "./hu-skins.css";
import { nodeActionSizeContext } from "./action-label";
import {
  initialStudyDraft as initial,
  newStudyDraft,
  studyDraftSchema,
  restoreStudyDraft,
  sameFixedStudyInputs,
  solverStreetMenus,
  sameStudyDraft,
} from "./study-draft";
import { ChanceReport } from "./ChanceReport";
import type { ChanceReportView } from "./chance-report";
import type { NodeFilters } from "./hand-classification";
import { rangeText, studyBoard } from "./range-text";
import { StudyLibraryPanel } from "./StudyLibraryPanel";
import {
  studyRecordSchema,
  type StudyRecord,
  type PracticeOrigin,
} from "./study-library";
import { practiceReplayUrl, practiceSeed } from "./practice-origin";
import { PracticeOriginStrip } from "./PracticeOriginStrip";
import {
  usesNativeFile,
  usesPagedPath,
  hasStreetMenus,
} from "../../../contracts/solver/model-capabilities.ts";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import { returnKey, draftKey } from "../play/research-navigation";
import type { ResearchSession, ResearchHypothesis } from "./research-context";
import { streetNames } from "../play/domain";
import {
  connectAnalysis,
  isMountedReference,
  readFixedReferenceCatalog,
  type FixedReferenceEntry,
} from "./client";
import { Board, ComboCards } from "../../shared/ui";
import { CardSlots } from "../../shared/CardSlots";
import { ResearchWorkbench } from "./ResearchWorkbench";
import type { HuAttribution } from "./HuAttributionView";
import { attributeFixedAction } from "./hu-action-attribution";
import { HuResearchWorkbench } from "./HuResearchWorkbench";

import { centibb, parseRiverTree } from "./river-tree-draft";
import { scaleEvRow } from "../../shared/poker-display";
import { NodePath, actionLabel as label } from "./ResultViews";
import type { TurnPath } from "../../../contracts/solver/turn";
import { researchExamples } from "./research-examples";

import type { Reply, Ref } from "./domain";
import { usesTurnPath } from "./real-domain";
import type {
  CaseTree,
  RealCase,
  RealSpec,
  RealJob,
  RealSolution,
  RealTool,
  ResearchView,
} from "./real-domain";
import s from "./RealAnalysisPage.module.css";
import { useProductAppearance } from "../../app/product-appearance";
import { gameCall } from "../play/client";
import type { GameAction, HandView, ResearchSource } from "../play/domain";
import { referenceRanges, rangeNotice } from "../play/review";
import {
  generalPostflopProfileSchema,
  compressedPostflopProfileSchema,
} from "../../../contracts/solver/general-postflop.ts";

const HuCrossFlopReport = lazy(() =>
  import("./HuCrossFlopReport").then((module) => ({
    default: module.HuCrossFlopReport,
  })),
);

type Workspace = {
  browse?: ResearchView;
  completedCaseResult?: { solution: Ref; spec: Ref };
  revision: number;
  restricted: boolean;
  cases: RealCase[];
  selectedCase?: RealCase;
  selectedSolution?: Ref;
  specs: RealSpec[];
  jobs: RealJob[];
  solutions: Pick<RealSolution, "ref" | "spec" | "quality" | "iterations">[];
};
type Row = {
  combo: string;
  hand: string;
  inputWeight: number;
  ownReachWeight: number;
  conditionalProbability: number | null;
  availability: string;
  allocation: number[] | null;
  equity: number | null;
  evBb: number | null;
  actionEvBb: number[] | null;
};
type NodeView = {
  path: number[] | TurnPath;
  kind?: "decision" | "chance" | "terminal";
  chanceCards?: { card: string; probability: number | null }[];
  terminal: boolean;
  actor: 0 | 1 | null;
  actions: string[];
  board: string[];
  potBb: number;
  investedBb: number[];
  remainingStacksBb?: [number, number] | null;
  streetInvestedBb?: number[];
  returnedBb: number[];
};
type Query = {
  solution: Ref;
  player: 0 | 1;
  node: NodeView;
  aggregate?: Aggregate;
  items: Row[];
  total: number;
  nextOffset: number | null;
};
type Aggregate = {
  frequencies: { action: string; frequency: number | null }[];
  classes: { hand: string; probability: number | null }[];
  denominator: number;
};
const statuses: Record<RealJob["status"], string> = {
  queued: "排队中",
  running: "真实计算中",
  postprocessing: "校验并保存",
  cancel_requested: "等待取消确认",
  cancelled: "已取消",
  completed: "执行完成",
  failed: "失败",
  interrupted: "已中断",
};
const pct = (n: number | null) => formatProbability(n,{digits:2});
const bb = (n: number | null) => (n === null ? "—" : `${n.toFixed(4)} bb`);
function formatTree(tree: CaseTree) {
  return tree.lines
    .map((line) =>
      line
        .map((a) =>
          a.kind === "check"
            ? "过牌"
            : a.kind === "fold"
              ? "弃牌"
              : a.kind === "call"
                ? "跟注"
                : `${a.kind === "bet" ? "下注至" : a.kind === "raise" ? "加注至" : "全下至"} ${"amount" in a ? a.amount / 100 : ""}`,
        )
        .join(" > "),
    )
    .join("\n");
}
function templateInput(template: StudyTemplate | undefined) {
  if (!template) return undefined;
  return { ...template.input, name: setupCatalogLabel(template.input.name ?? template.name) };
}
function templateFromUrl() {
  const id = new URLSearchParams(location.search).get("template");
  return templateInput(studyTemplates.find(t => t.id === id));
}
const sameFixedRef = (a: Ref, b: Ref) =>
  a.id === b.id && a.version === b.version && a.contentHash === b.contentHash;

async function invoke<T>(
  tool:
    | RealTool
    | "range_get"
    | "workspace_export"
    | "artifact_page"
    | "artifact_inspect",
  input: Record<string, unknown> = {},
  attempt = 0,
): Promise<T> {
  const connection = await connectAnalysis();
  const response = await fetch(
    `${connection.apiBase ?? "/api/analysis"}/call`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Riverline-Session": connection.token,
      },
      body: JSON.stringify({
        tool,
        input: {
          workspaceId: connection.workspaceId,
          requestId: crypto.randomUUID(),
          expectedRevision: connection.revision,
          ...input,
        },
      }),
    },
  );
  const reply = (await response.json()) as Reply;
  if (
    !reply.ok &&
    reply.code === "RESOURCE_LIMIT" &&
    [
      "real_solution_query",
      "real_turn_solution_query",
      "real_range_aggregate",
    ].includes(tool) &&
    attempt < 20
  ) {
    // A wide native read can outlive the previous path's UI. Give its bounded
    // slots time to drain without increasing process concurrency or resetting
    // the user's newly selected path.
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(250, 50 * (attempt + 1))),
    );
    return invoke<T>(tool, input, attempt + 1);
  }
  if (
    !reply.ok &&
    reply.code === "REVISION_CONFLICT" &&
    reply.message === "工作区已变化，请保留输入并读取新版本" &&
    attempt < 3
  )
    return invoke<T>(tool, input, attempt + 1);
  if (!reply.ok) throw Error(`${reply.code} · ${reply.message}`);
  return reply.data as T;
}
async function readRange(reference: Ref) {
  let cursor: string | undefined;
  const weights: Record<string, number> = {};
  do {
    const page = await invoke<{
      items: { combo: string; weight: number }[];
      nextCursor?: string;
    }>("range_get", {
      rangeId: `${reference.id}@${reference.version}`,
      limit: 200,
      cursor,
    });
    for (const r of page.items) weights[r.combo] = r.weight;
    cursor = page.nextCursor;
  } while (cursor);
  return rangeText(weights);
}

// Fixed solver inputs carry OOP/IP ranges, but no table labels. Keep the
// labels across refreshes of this exact case without changing its identity.
function caseSeats(ref: Ref, save?: string) {
  const key = "riverline.caseSeats." + ref.id + "." + ref.contentHash;
  try {
    if (save !== undefined) {
      if (readPreflopTableContext(save)) sessionStorage.setItem(key, save);
      else sessionStorage.removeItem(key);
    }
    const saved = sessionStorage.getItem(key);
    if (saved && readPreflopTableContext(saved)) return saved;
  } catch {
    // Optional tab storage must not block solving or opening a case.
  }
  return "";
}

function replaceStudyLocation(
  data: unknown,
  unused: string,
  url?: string | URL | null,
) {
  const fisher =
    new URLSearchParams(location.search).get("layout") === "fisher";
  const mounted = isMountedReference();
  if (url && (fisher || mounted)) {
    const target = new URL(url, location.href);
    if (
      target.origin === location.origin &&
      target.pathname === "/solver/real"
    ) {
      if (fisher) target.searchParams.set("layout", "fisher");
      if (mounted) target.searchParams.set("reference", "hu-v1");
    }
    history.replaceState(data, unused, target);
  } else history.replaceState(data, unused, url);
}

export function RealAnalysisPage() {
  const route = useLocation();
  if (!trial || route.pathname !== "/solver/real") return <ResearchRoute />;
  return <ResearchFrame key={new URLSearchParams(route.search).get("presentation")==="1"?"external":"local"}><ResearchRoute /></ResearchFrame>;
}
function ResearchRoute() {
  const route = useLocation();
  const archiveUrl = new URLSearchParams(route.search);
  if (
    route.pathname === "/solver/real" &&
    archiveUrl.get("presentation") === "1"
  )
    return <ResearchPresentation />;
  const archiveStudy = archiveUrl.get("offlineStudy");
  if (archiveStudy && route.pathname === "/solver/real") {
    return (
      <ArchiveWorkspace
        workspaceKey={route.search}
        study={archiveStudy}
        profile={archiveUrl.get("offlineProfile")}
        initialPath={archiveUrl.get("offlinePath")}
        initialSeat={archiveUrl.get("offlineSeat") === "1" ? 1 : archiveUrl.get("offlineSeat") === "0" ? 0 : undefined}
      />
    );
  }
  const handoff = route.state?.studioDraft ? route.key : "";
  return <ResearchPage key={route.pathname + route.search + handoff} />;
}
function ResearchPage() {
  const rawConditional=useRawConditionalFrequencies();
  const { t } = useProductLocale();
  const mountedReference = isMountedReference();
  const referenceOnly =
    mountedReference ||
    document.documentElement.dataset.riverlineReference === "true";
  const fisherLayout = true;
  const { coral, night } = useProductAppearance();
  const huThemeKey = "riverline.hu.theme.v1";
  const skinKey = "riverline.hu.skin.v1";
  const skinNames = {
    glass: "蓝灰微玻璃",
    silver: "雾银工作站",
    felt: "纸牌与墨绿",
  } as const;
  type Skin = keyof typeof skinNames;
  const isSkin = (id: string | null): id is Skin =>
    id === "glass" || id === "silver" || id === "felt";
  const [skin, setSkin] = useState<Skin>(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("huSkin");
    if (isSkin(requested)) return requested;
    const legacy = params.get("huVisual");
    if (legacy === "glass") return "glass";
    if (legacy === "matte" || legacy === "classic") return "silver";
    try {
      const saved = window.localStorage.getItem(skinKey);
      if (isSkin(saved)) return saved;
    } catch {
      /* storage may be unavailable */
    }
    return "glass";
  });
  const chooseSkin = (value: string) => {
    if (!isSkin(value)) return;
    setSkin(value);
    const url = new URL(window.location.href);
    if (url.searchParams.has("huSkin") || url.searchParams.has("huVisual")) {
      url.searchParams.delete("huSkin");
      url.searchParams.delete("huVisual");
      window.history.replaceState(window.history.state, "", url);
    }
    try {
      window.localStorage.setItem(skinKey, value);
      window.localStorage.setItem(
        huThemeKey,
        huVisual === "day" ? "day" : "matte",
      );
    } catch {
      /* available for this visit */
    }
  };
  const [huVisual, setHuVisual] = useState<"day" | "matte" | "glass">(() => {
    const url = new URLSearchParams(window.location.search).get("huVisual");
    if (url === "day" || url === "classic") return "day";
    if (url === "night" || url === "matte") return "matte";
    if (url === "glass") return "glass";
    try {
      const saved = window.localStorage.getItem(huThemeKey);
      if (saved === "day" || saved === "matte") return saved;
    } catch {
      /* storage may be unavailable */
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "matte"
      : "day";
  });
  const changeHuTheme = (value: "day" | "matte") => {
    setHuVisual(value);
    const url = new URL(window.location.href);
    if (url.searchParams.has("huVisual")) {
      url.searchParams.delete("huVisual");
      window.history.replaceState(window.history.state, "", url);
    }
    try {
      window.localStorage.setItem(huThemeKey, value);
    } catch {
      /* available for this visit */
    }
  };
  const day = huVisual === "day";
  const themeTarget = day ? "切换到夜间" : "切换到日间";
  const themeSwitch = coral ? null : (
    <div className="hu-theme-switch" role="group" aria-label="工作台外观">
      <HuMaterialPicker
        selected={skin}
        options={skinNames}
        onSelect={chooseSkin}
      />
      <button
        type="button"
        className="hu-theme-toggle"
        aria-label={themeTarget}
        title={(day ? "当前日间" : "当前夜间") + " · " + themeTarget}
        onClick={() => changeHuTheme(day ? "matte" : "day")}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {day ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4m11.2-11.2L19 5" />
            </>
          ) : (
            <path d="M20.9 13.34A8.5 8.5 0 0 1 10.66 3.1 8.5 8.5 0 1 0 20.9 13.34Z" />
          )}
        </svg>
      </button>
    </div>
  );

  const handStudy = useHandStudy();
  const [huToolsOpen, setHuToolsOpen] = useState(false);
  const huToolsTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!huToolsOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHuToolsOpen(false);
        huToolsTrigger.current?.focus();
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [huToolsOpen]);
  const route = useLocation();
  const recordState = route.state?.recordQuery;
  // Keep mutable inputs on their own history entry, separate from persisted studies.
  const [returnDraft] = useState(() => {
    const params = new URLSearchParams(location.search);
    if (referenceOnly || params.has("session")) return;
    const candidate =
      route.state?.returnDraft ??
      (params.get("new") === "1" ? route.state?.studioDraft : undefined);
    const parsed = studyDraftSchema.safeParse(candidate);
    return parsed.success ? parsed.data : undefined;
  });
  const [recordsOpen, setRecordsOpen] = useState(
    !!recordState || new URLSearchParams(location.search).has("records"),
  );
  const routeSession = useRef(
    new URLSearchParams(location.search).get("session"),
  );
  const [phase, setPhase] = useState<"preflop" | "postflop">(
    initialStudyPhase(location.search),
  );
  const [libraryOpen, setLibraryOpen] = useState(() => new URLSearchParams(location.search).get("library")==="1");
  const [referenceEntry, setReferenceEntry] =
    useState<FixedReferenceEntry | null>();
  useEffect(() => {
    if (referenceOnly || referenceEntry !== undefined) return;
    let active = true;
    void readFixedReferenceCatalog().then(
      (entry) => {
        if (active) setReferenceEntry(entry);
      },
      () => {
        if (active) setReferenceEntry(null);
      },
    );
    return () => {
      active = false;
    };
  }, [referenceOnly, referenceEntry]);
  const [preferredPreflop, setPreflopDataset] = useState<
    PreflopStudySource | undefined
  >(
    () =>
      preflopStudySource.safeParse(
        new URLSearchParams(location.search).get("preflop"),
      ).data,
  );
  const [defaultPreflop, setDefaultPreflop] = useState<PreflopStudySource>();
  const [preflopReady, setPreflopReady] = useState(false);
  const [residentSession, setResidentSession] = useState<ResidentKey | undefined>(() => {
    const match = /^#gpu=([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(location.hash);
    return match ? { id: match[1], manifest: match[2] } : undefined;
  });
  function showResident(key?: ResidentKey) {
    const target = new URL(location.href);
    target.hash = key ? `gpu=${key.id}.${key.manifest}` : "";
    if (key) stashEditor();
    else setInputsCollapsed(false);
    window.history.replaceState(window.history.state, "", target);
    setResidentSession(key);
  }
  const [residentFlop, setResidentFlop] = useState<
    boolean | "driver" | "python"
  >(false);
  const [independentFlopRoundLimit, setIndependentFlopRoundLimit] =
    useState<number>();
  const preflopDataset = preferredPreflop ?? defaultPreflop ?? "hu-v1";
  useEffect(() => {
    let current = true;
    const finish = (source?: PreflopStudySource | null) => {
      if (!current) return;
      setDefaultPreflop(source ?? undefined);
      setPreflopReady(true);
    };
    void connectAnalysis().then(
      (connection) => {
        if (current)
          setIndependentFlopRoundLimit(connection.independentFlopRoundLimit);
        if (current)
          setResidentFlop(
            connection.residentIssue ?? connection.residentFlop === true,
          );
        finish(connection.defaultHuPreflopSource);
      },
      () => finish(),
    );
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (preflopReady && !preferredPreflop && !defaultPreflop) {
      setPhase("postflop");
    }
  }, [preflopReady, preferredPreflop, defaultPreflop]);
  const preflopSource = useRef(returnDraft?.preflopSource ?? "");
  const [rangeContext, setRangeContext] = useState(0);
  const [reportView, setReportView] = useState<ChanceReportView>();
  const [nodeFilters, setNodeFilters] = useState<{
    identity: string;
    value: NodeFilters;
  }>();
  const filterIdentity = (solution: Ref, path: unknown, player: number) =>
    JSON.stringify([solution.contentHash, path, player]);
  const [study, setStudy] = useState<StudyRecord>();
  const [studyName, setStudyName] = useState(
    () =>
      returnDraft?.name ??
      templateFromUrl()?.name ??
      newStudyDraft.name,
  );
  const studyId = useRef(new URLSearchParams(location.search).get("study"));
  const studyLoading = useRef(!!studyId.current);
  const [research, setResearch] = useState<ResearchSession>();
  const [researchMode, setResearchMode] = useState<"original" | "hypothesis">(
    "original",
  );
  const [alternatives, setAlternatives] = useState<
    { id: string; name: string }[]
  >([]);
  const [researchConflict, setResearchConflict] = useState(false);
  const researchRef = useRef<ResearchSession | undefined>(undefined);
  const researchReady = useRef(!routeSession.current);
  const researchQueue = useRef(Promise.resolve());
  const blockedSave = useRef(false);
  const desiredSave = useRef("");
  const pendingSave = useRef<(() => Promise<void>) | undefined>(undefined);
  const pinnedCase = useRef<Ref | undefined>(undefined);
  const loadedDraft = useRef(initial);

  const [browseStatus, setBrowseStatus] = useState(""),
    [queryLoading, setQueryLoading] = useState(false),
    [matrixLoading, setMatrixLoading] = useState(false),
    [nodeError, setNodeError] = useState(""),
    [pathLabels, setPathLabels] = useState<string[]>([]),
    [inputsCollapsed, setInputsCollapsed] = useState(
      !!(
        new URLSearchParams(location.search).get("case") ||
        new URLSearchParams(location.search).get("session")
      ),
    );
  const openTicket = useRef(0),
    heroChosen = useRef(false),
    lastSaved = useRef("");
  const follow = useRef<
    { jobId: string; caseHash: string; opened?: boolean } | undefined
  >(
    new URLSearchParams(location.search).get("job")
      ? {
          jobId: new URLSearchParams(location.search).get("job")!,
          caseHash: "",
        }
      : undefined,
  );
  const [practiceSource, setPracticeSource] = useState<ResearchSource>();
  const [researchNote, setResearchNote] = useState("");
  const [linkedPractice, setLinkedPractice] = useState<PracticeOrigin>();
  const [practiceEvent, setPracticeEvent] = useState<GameAction>();
  const [practiceError, setPracticeError] = useState("");
  const directPractice = useRef(
    new URLSearchParams(location.search).get("from") === "hu-practice" &&
      new URLSearchParams(location.search).has("source"),
  );
  const [sourceExpanded, setSourceExpanded] = useState(
    !(
      new URLSearchParams(location.search).get("case") ||
      new URLSearchParams(location.search).get("session")
    ),
  );
  const [accessError, setAccessError] = useState("");
  const sourceId = useRef(
    new URLSearchParams(location.search).get("source") ?? "",
  );
  const [caseSaveConflict, setCaseSaveConflict] = useState<string>();
  const actionInFlight = useRef(false);
  const [workspace, setWorkspace] = useState<Workspace>(),
    [draft, setDraft] = useState(
      () =>
        returnDraft ?? {
          ...newStudyDraft,
          ...templateFromUrl(),
        },
    ),
    [selected, setSelected] = useState<RealCase>(),
    [spec, setSpec] = useState<RealSpec>(),
    [preferCuda, setPreferCuda] = useState(false),
    [builtTree, setBuiltTree] = useState<{
      draftKey: string;
      caseHash: string;
      estimatedBytes?: number;
      engineAdmission?: "not-checked";
      memoryLimitBytes: number;
      cpuMemory?: {
        hostWorkingBudgetBytes: number;
        engineOverheadBytes: number;
      };
      cudaConfigured?: boolean;
    }>(),
    [solution, setSolution] = useState<RealSolution>(),
    [solutionSpec, setSolutionSpec] = useState<RealSpec>(),
    [resultQuery, setQuery] = useState<Query>(),
    [matrixRows, setMatrixRows] = useState<Row[]>([]),
    [matrixMetric, setMatrixMetric] = useState<
      "strategy" | "weight" | "equity" | "ev"
    >("strategy"),
    [aggregate, setAggregate] = useState<Aggregate>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [player, setPlayer] = useState<0 | 1>(0),
    [path, setPath] = useState<number[]>([]),
    [turnPath, setTurnPath] = useState<TurnPath>([]),
    [hand, setHand] = useState(""),
    [offset, setOffset] = useState(0),
    [showAll, setShowAll] = useState(false),
    [queryTick, setQueryTick] = useState(0),
    [hero, setHero] = useState("AdAc");
  const activePath = usesTurnPath(solution?.queryModel) ? turnPath : path;
  const nodeKey = solution
    ? JSON.stringify([solution.ref.id, solution.ref.contentHash, activePath])
    : "";
  const resolvedSeatNode = useRef("");
  const activeNodeKey = useRef("");
  const nodeEpoch = useRef(0);
  useLayoutEffect(() => {
    activeNodeKey.current = nodeKey;
    ++nodeEpoch.current;
    return () => {
      activeNodeKey.current = "";
      ++nodeEpoch.current;
    };
  }, [nodeKey]);
  const query =
    resultQuery &&
    solution &&
    resultQuery.solution.id === solution.ref.id &&
    resultQuery.solution.contentHash === solution.ref.contentHash &&
    resultQuery.player === player &&
    JSON.stringify(resultQuery.node.path) === JSON.stringify(activePath)
      ? resultQuery
      : undefined;
  const selectedId = useRef(
      new URLSearchParams(location.search).get("case") ?? "",
    ),
    loaded = useRef(""),
    solutionId = useRef(""),
    loadedRanges = useRef<[string, string]>([initial.oop, initial.ip]),
    dirty = useRef(
      !!returnDraft || (!!sourceId.current && !selectedId.current),
    ),
    restricted = useRef(false),
    loadingCase = useRef(""),
    loadTicket = useRef(0),
    alive = useRef(true);
  function stashEditor() {
    if (
      referenceOnly ||
      routeSession.current ||
      phase !== "postflop" ||
      !dirty.current
    )
      return;
    const state = window.history.state;
    window.history.replaceState(
      {
        ...state,
        usr: {
          ...state?.usr,
          returnDraft: draft,
          returnVersion: study?.version,
        },
      },
      "",
    );
  }
  useBeforeWorkspaceLeave(stashEditor);
  async function adopt(c: RealCase) {
    if (loadingCase.current === c.ref.contentHash) return;
    loadingCase.current = c.ref.contentHash;
    const ticket = ++loadTicket.current;
    try {
      const [oop, ip] = await Promise.all(c.ranges.map(readRange));
      if (
        !alive.current ||
        restricted.current ||
        dirty.current ||
        ticket !== loadTicket.current
      )
        return;
      setSelected(c);
      setCaseSaveConflict(undefined);
      if (selectedId.current !== c.ref.id) {
        ++openTicket.current;
        solutionId.current = "";
        setSolution(undefined);
        setSolutionSpec(undefined);
        setQuery(undefined);
        setAggregate(undefined);
      }
      selectedId.current = c.ref.id;
      loaded.current = c.ref.contentHash;
      loadedRanges.current = [oop, ip];
      const inputs = {
        ...initial,
        name: c.name,
        preflopTableContext: caseSeats(c.ref),
        preflopSource: preflopSource.current,
        board: c.board.join(" "),
        pot: String(c.pot / 100),
        stack: String(c.stack / 100),
        betPercent: c.betPercent,
        model: c.turn
          ? c.turn.kind === "hu-compressed-postflop/9"
            ? "compressed"
            : c.turn.kind === "hu-general-postflop/8"
              ? "general"
              : c.turn.kind === "hu-wide-postflop/7"
                ? "postflop"
                : c.turn.kind === "hu-flop/6"
                  ? "flop-wide"
                  : c.turn.kind === "hu-flop/5"
                    ? "flop"
                    : "turn"
          : c.tree
            ? "explicit"
            : "simple",
        streetMenus: hasStreetMenus(c.turn)
          ? c.turn.streetMenus
          : initial.streetMenus,
        flopOop: String(
          (c.turn && "flopBets" in c.turn
            ? (c.turn.flopBets?.[0] ?? 100)
            : 100) / 100,
        ),
        flopIp: String(
          (c.turn && "flopBets" in c.turn
            ? (c.turn.flopBets?.[1] ?? 100)
            : 100) / 100,
        ),
        turnOop: String(
          (c.turn && "turnBets" in c.turn ? c.turn.turnBets[0] : 500) / 100,
        ),
        turnIp: String(
          (c.turn && "turnBets" in c.turn ? c.turn.turnBets[1] : 500) / 100,
        ),
        riverOop: String(
          (c.turn && "riverBets" in c.turn ? c.turn.riverBets[0] : 500) / 100,
        ),
        riverIp: String(
          (c.turn && "riverBets" in c.turn ? c.turn.riverBets[1] : 500) / 100,
        ),
        treeText:
          c.turn?.kind === "hu-wide-postflop/7"
            ? formatTree({ kind: "explicit-river/v2", lines: c.turn.treeLines })
            : c.tree
              ? formatTree(c.tree)
              : initial.treeText,
        oop,
        ip,
      };
      loadedDraft.current = inputs;
      setDraft(inputs);
      if (researchRef.current) pinnedCase.current = c.ref;
      if (!routeSession.current && !studyId.current)
        replaceStudyLocation(
          null,
          "",
          `/solver/real?case=${encodeURIComponent(c.ref.id)}${sourceId.current ? `&source=${encodeURIComponent(sourceId.current)}` : ""}${follow.current ? `&job=${encodeURIComponent(follow.current.jobId)}` : ""}`,
        );
    } catch (e) {
      if (alive.current) setMessage(String(e));
    } finally {
      if (ticket === loadTicket.current) loadingCase.current = "";
    }
  }
  async function sync() {
    if (!researchReady.current || studyLoading.current) return;
    const requestedCaseId = selectedId.current;
    const requestedSolutionId = solutionId.current;
    const caseTicket = loadTicket.current;
    const state = await invoke<Workspace>("real_workspace_get", {
      ...(requestedCaseId
        ? {
            caseId: pinnedCase.current
              ? `${pinnedCase.current.id}@${pinnedCase.current.version}`
              : requestedCaseId,
          }
        : {}),
      ...(requestedSolutionId ? { solutionId: requestedSolutionId } : {}),
    });
    // Discard a poll that began before a save or deliberate case change.
    if (
      !alive.current ||
      !researchReady.current ||
      caseTicket !== loadTicket.current ||
      requestedCaseId !== selectedId.current ||
      requestedSolutionId !== solutionId.current
    )
      return;
    restricted.current = state.restricted;
    setWorkspace(state);
    if (state.restricted) {
      solutionId.current = "";
      setSolution(undefined);
      setQuery(undefined);
      setAggregate(undefined);
      return;
    }
    if (selectedId.current && !state.selectedCase && routeSession.current) {
      setMessage(
        "原固定输入不在当前工作区，已保留原决策和目标；请恢复原备份。",
      );
      return;
    }
    if (selectedId.current && !state.selectedCase) {
      selectedId.current = "";
      loaded.current = "";
      ++loadTicket.current;
      loadingCase.current = "";
      setSelected(undefined);
      setSpec(undefined);
      solutionId.current = "";
      setSolution(undefined);
      setSolutionSpec(undefined);
      setQuery(undefined);
      setAggregate(undefined);
      replaceStudyLocation(null, "", "/solver/real");
      setMessage("原局面已不在当前工作区索引中，草稿保留，可另存为新作品。");
    }
    if (solutionId.current && !state.selectedSolution) {
      solutionId.current = "";
      setSolution(undefined);
      setSolutionSpec(undefined);
      setQuery(undefined);
      setAggregate(undefined);
      setMessage("该固定解不在当前恢复的工作区中，已清除旧结果显示。");
    }
    const current = state.selectedCase;
    if (
      current &&
      current.ref.contentHash !== loaded.current &&
      !dirty.current &&
      !studyId.current
    )
      await adopt(current);
    if (
      !solutionId.current &&
      !follow.current &&
      !dirty.current &&
      current &&
      state.browse &&
      !studyId.current &&
      !routeSession.current &&
      loaded.current === current.ref.contentHash
    )
      await openSolution(state.browse.solution.id);
    const tracking = follow.current;
    if (tracking && !tracking.opened && !dirty.current) {
      const job = state.jobs.find((j) => j.ref.id === tracking.jobId),
        jobSpec = state.specs.find((sp) => sp.ref.id === job?.spec.id);
      if (
        job?.status === "completed" &&
        job.result &&
        jobSpec &&
        sameFixedRef(job.spec, jobSpec.ref) &&
        jobSpec.situation.id === selectedId.current &&
        (!tracking.caseHash ||
          tracking.caseHash === jobSpec.situation.contentHash) &&
        loaded.current === jobSpec.situation.contentHash
      ) {
        tracking.opened = true;
        await openSolution(
          job.result.id,
          jobSpec.situation.contentHash,
          studyId.current ? null : undefined,
          {
            solution: job.result,
            spec: job.spec,
            caseRef: jobSpec.situation,
          },
        );
      }
    }
  }
  useEffect(() => {
    if (!sourceId.current || routeSession.current || directPractice.current)
      return;
    let active = true;
    void gameCall<ResearchSource>("game_study_get", {
      studyId: sourceId.current,
    })
      .then((source) => {
        if (!active) return;
        setPracticeSource(source);
        setResearchNote(source.note ?? "");
        if (selectedId.current || returnDraft) return;
        if (source.caseRef) {
          selectedId.current = source.caseRef.id;
          dirty.current = false;
          void sync();
          return;
        }
        const root = source.root;
        const path: string[] = [],
          lines: string[] = [];
        let wagered = false;
        for (const action of root?.path ?? []) {
          path.push(
            action.kind === "raise"
              ? `${wagered ? "加注" : "下注"}至 ${action.amount! / 100}`
              : action.kind === "check"
                ? "过牌"
                : action.kind === "call"
                  ? "跟注"
                  : "弃牌",
          );
          if (action.kind === "raise") {
            lines.push(path.join(" > "));
            wagered = true;
          }
        }
        const bet = root
          ? Math.max(1, Math.min(root.stack, Math.round(root.pot / 2))) / 100
          : 1;
        const autoRanges =
          root && root.heroPlayer !== undefined
            ? referenceRanges(
                root.board,
                source.snapshot.heroCards,
                root.heroPlayer,
                "standard",
              )
            : undefined;
        setSelected(undefined);
        setSpec(undefined);
        setSolution(undefined);
        setQuery(undefined);
        setAggregate(undefined);
        setDraft({
          ...initial,
          name: `第 ${source.snapshot.number} 手 · 决策研究`,
          board: (root?.board ?? source.snapshot.board).join(" "),
          pot: String((root?.pot ?? source.snapshot.pot) / 100),
          stack: String(
            (root?.stack ??
              Math.min(
                ...source.snapshot.stacks.filter(
                  (_, i) => source.snapshot.active[i],
                ),
              )) / 100,
          ),
          model:
            root?.board.length === 3
              ? "flop-wide"
              : root?.board.length === 4
                ? "turn"
                : "explicit",
          flopOop: String(bet),
          flopIp: String(bet),
          turnOop: String(bet),
          turnIp: String(bet),
          riverOop: String(bet),
          riverIp: String(bet),
          treeText: lines.length
            ? lines.join("\n")
            : `下注至 ${bet}\n过牌 > 下注至 ${bet}`,
          oop: autoRanges ? rangeText(autoRanges[0]) : "",
          ip: autoRanges ? rangeText(autoRanges[1]) : "",
        });
      })
      .catch((e) => {
        if (active) setMessage(String(e));
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const id =
      linkedPractice?.sourceId ??
      (directPractice.current ? sourceId.current : "");
    if (!id || (practiceSource?.id === id && practiceEvent)) return;
    let active = true;
    setPracticeError("");
    void (async () => {
      const source = await gameCall<ResearchSource>("game_study_get", {
        studyId: id,
      });
      const hand = await gameCall<HandView>("game_get", {
        handId: source.handId,
      });
      const { draft: fromHand, event } = practiceSeed(source, hand);
      if (linkedPractice && source.handHash !== linkedPractice.handHash)
        throw Error("保存的来源与原牌局不一致，未替换原始事实。");
      if (!active) return;
      if (!linkedPractice && !returnDraft) {
        dirty.current = true;
        setDraft(fromHand);
        setStudyName(fromHand.name);
        setInputsCollapsed(false);
      }
      setPracticeEvent(event);
      setPracticeSource(source);
    })().catch((e) => {
      if (active) setPracticeError(String(e));
    });
    return () => {
      active = false;
    };
  }, [linkedPractice]);
  useEffect(() => {
    alive.current = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        await sync();
      } catch (e) {
        if (alive.current) {
          setMessage(String(e));
          if (String(e).includes("INFORMATION_RESTRICTED")) {
            restricted.current = true;
            setAccessError(
              String(e).replace(/^Error: INFORMATION_RESTRICTED · /, ""),
            );
            setSolution(undefined);
            setQuery(undefined);
            setMatrixRows([]);
          }
        }
      } finally {
        inFlight = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 1000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, []);
  async function readCase(reference: Ref) {
    return invoke<RealCase>("artifact_inspect", {
      artifactId: `${reference.id}@${reference.version}`,
    });
  }
  async function restoreOriginal() {
    await pendingSave.current?.();
    setBrowseStatus("正在保存研究位置与草稿…");
    desiredSave.current = "";
    const context = researchRef.current;
    if (!context) return;
    researchReady.current = false;
    dirty.current = false;
    follow.current = undefined;
    if (context.origin.caseRef)
      await adopt(await readCase(context.origin.caseRef));
    const original = context.origin.original;
    if (original) await openSolution(original.solution.id, undefined, original);
    else {
      setSolution(undefined);
      solutionId.current = "";
      setQuery(undefined);
    }
    setResearchMode("original");

    researchReady.current = true;
    setMessage(
      original
        ? "已回到原报告的原决策节点。保存的假设仍可继续。"
        : "原决定尚无可定位的固定解，保留原事实。",
    );
  }
  async function resumeHypothesis(target = researchRef.current) {
    await pendingSave.current?.();
    setBrowseStatus("正在保存研究位置与草稿…");
    desiredSave.current = "";
    if (!target?.hypothesis) return;
    researchReady.current = false;
    dirty.current = false;
    follow.current = undefined;
    const h = target.hypothesis;
    if (h.caseRef) await adopt(await readCase(h.caseRef));
    if (h.view) await openSolution(h.view.solution.id, undefined, h.view);
    else {
      setSolution(undefined);
      solutionId.current = "";
      setQuery(undefined);
    }
    const restored = {
      ...initial,
      ...h.draft,
      streetMenus: h.draft.streetMenus
        ? generalPostflopProfileSchema.shape.streetMenus.parse(
            JSON.parse(h.draft.streetMenus),
          )
        : initial.streetMenus,
    };
    setDraft(restored);
    dirty.current =
      !h.caseRef || !sameStudyDraft(restored, loadedDraft.current);
    follow.current = h.jobId
      ? { jobId: h.jobId, caseHash: h.caseRef?.contentHash ?? "" }
      : undefined;
    if (researchRef.current) researchRef.current.hypothesis = h;
    setResearchMode("hypothesis");

    researchReady.current = true;
    setMessage("已继续保存的假设；原报告与原节点保持固定。");
  }
  useEffect(() => {
    if (!studyId.current) return;
    let active = true;
    void (async () => {
      const record = studyRecordSchema.parse(
        await invoke<StudyRecord>("real_study_get", {
          studyId: studyId.current,
        }),
      );
      if (!active) return;
      setMessage("正在打开已保存的研究…");
      if (returnDraft) {
        const mismatch = route.state?.returnVersion !== record.version;
        if (!mismatch) setStudy(record);
        else studyId.current = null;
        setLinkedPractice(record.practiceOrigin);
        setInputsCollapsed(false);
        studyLoading.current = false;
        setMessage(
          mismatch
            ? "原研究已更新，保留返回前的输入，请另存。"
            : "已恢复离开前的研究输入。",
        );
        return;
      }
      setStudy(record);
      setLinkedPractice(record.practiceOrigin);
      setStudyName(record.name);
      preflopSource.current = record.input.draft.preflopSource ?? "";
      if (record.input.caseRef) {
        dirty.current = false;
        await adopt(await readCase(record.input.caseRef));
      }
      const h = record.input;
      // A read-only reference displays its persisted, audited case, never an editable draft.
      // Keep the normal editable-study mismatch protection unchanged.
      const restored =
        referenceOnly && h.caseRef?.contentHash === loaded.current
          ? loadedDraft.current
          : restoreStudyDraft(h.draft);
      setDraft(restored);
      dirty.current =
        !h.caseRef || !sameFixedStudyInputs(restored, loadedDraft.current);
      let opened = false;
      let resultError: string | undefined;
      try {
        if (h.caseRef && !dirty.current && active) {
          let candidate: { solution: Ref; spec?: Ref } | undefined;
          if (h.view) candidate = { solution: h.view.solution };
          else if (h.jobId) {
            // Look up this job directly; the workspace list only exposes a short tail.
            const job = await invoke<RealJob>("real_analysis_get", {
              jobId: h.jobId,
            });
            if (job.status === "completed" && job.result)
              candidate = { solution: job.result, spec: job.spec };
          } else if (!record.copiedFrom) {
            const state = await invoke<Workspace>("real_workspace_get", {
              caseId: `${h.caseRef.id}@${h.caseRef.version}`,
            });
            if (
              state.selectedCase &&
              sameFixedRef(state.selectedCase.ref, h.caseRef)
            )
              candidate = state.completedCaseResult;
          }
          if (candidate && active) {
            opened = await openSolution(
              candidate.solution.id,
              h.caseRef.contentHash,
              h.view ?? null,
              { ...candidate, caseRef: h.caseRef },
            );
          }
        }
      } catch (error) {
        resultError = `保留已保存输入；固定解暂未打开：${String(error)}`;
      }
      if (!active) return;
      follow.current =
        h.jobId && h.caseRef
          ? {
              jobId: h.jobId,
              caseHash: h.caseRef.contentHash,
              opened: opened || !!h.view || !!resultError,
            }
          : undefined;
      studyLoading.current = false;
      await sync();
      if (!active) return;
      if (resultError) setMessage(resultError);
      else if (!opened && !solutionId.current)
        setMessage("已恢复研究输入；当前没有可直接打开的匹配固定解。");
    })().catch((e) => {
      if (active) {
        studyLoading.current = false;
        setMessage(String(e));
      }
    });
    return () => {
      active = false;
    };
  }, []);
  async function saveStudy(copy: boolean) {
    const view: ResearchView | undefined =
      solution &&
      !dirty.current &&
      selected &&
      solutionSpec?.situation.contentHash === selected.ref.contentHash
        ? {
            solution: solution.ref,
            path,
            turnPath,
            labels: pathLabels,
            player,
            hand,
            hero,
            report: reportView,
            filters:
              nodeFilters?.identity ===
              filterIdentity(solution.ref, activePath, player)
                ? nodeFilters.value
                : undefined,
            metric: matrixMetric,
            showAll,
            offset,
          }
        : undefined;
    const record = await invoke<StudyRecord>("real_study_save", {
      ...(!copy && study
        ? { studyId: study.id, studyVersion: study.version }
        : {}),
      name: studyName.trim() || setupLabel("未命名研究"),
      input: {
        draft: { ...draft, streetMenus: JSON.stringify(draft.streetMenus) },
        caseRef: !dirty.current ? selected?.ref : undefined,
        view,
        jobId: !dirty.current ? follow.current?.jobId : undefined,
      },
      copiedFrom: copy ? solution?.ref : study?.copiedFrom,
      practiceOrigin:
        linkedPractice ??
        (directPractice.current && practiceSource
          ? { sourceId: practiceSource.id, handHash: practiceSource.handHash }
          : undefined),
    });
    setStudy(record);
    studyId.current = record.id;
    replaceStudyLocation(
      null,
      "",
      `/solver/real?study=${encodeURIComponent(record.id)}`,
    );
    setMessage("独立研究已保存；刷新或重启后可从研究库打开。");
  }
  useEffect(() => {
    if (!routeSession.current) return;
    let active = true;
    void (async () => {
      const fromId = routeSession.current!;
      const context = await invoke<ResearchSession>("real_research_fork", {
        sessionId: fromId,
      });
      if (!active) return;
      try {
        const saved = sessionStorage.getItem(returnKey(routeSession.current!));
        if (saved) sessionStorage.setItem(returnKey(context.id), saved);
      } catch {
        /* Fixed-origin fallback remains available. */
      }
      const url = new URL(location.href);
      url.searchParams.set("session", context.id);
      replaceStudyLocation(history.state, "", url.pathname + url.search);
      routeSession.current = context.id;
      const pending = (() => {
        try {
          return sessionStorage.getItem(draftKey(fromId));
        } catch {
          return null;
        }
      })();
      researchRef.current = context;
      setResearch(context);
      if (pending) {
        const cached = JSON.parse(pending);
        const update = {
          mode: cached.mode,
          view: cached.view,
          hypothesis: cached.hypothesis,
        };
        const saved = await invoke<{ version: number }>("real_research_save", {
          sessionId: context.id,
          sessionVersion: context.version,
          ...update,
        });
        Object.assign(context, update, { version: saved.version });
        try {
          sessionStorage.removeItem(draftKey(fromId));
        } catch {
          /* The server copy is authoritative. */
        }
      }
      const source = await gameCall<ResearchSource>("game_study_get", {
        studyId: context.origin.sourceId,
      });
      if (!active) return;
      if (source.handHash !== context.origin.handHash)
        throw Error("原手事实与固定研究原点不一致，请恢复原备份");
      setPracticeSource({ ...source, caseRef: context.origin.caseRef });
      setResearchNote(source.note ?? "");
      sourceId.current = context.origin.sourceId;
      if (context.origin.caseRef) {
        dirty.current = false;
        await adopt(await readCase(context.origin.caseRef));
      }
      if (!active) return;
      if (context.mode === "hypothesis" && context.hypothesis)
        await resumeHypothesis(context);
      else if (context.view ?? context.origin.original) {
        const view = context.view ?? context.origin.original!;
        await openSolution(view.solution.id, undefined, view);
      } else {
        dirty.current = false;
        setDraft({
          ...initial,
          board: (source.root?.board ?? source.snapshot.board).join(" "),
          pot: String((source.root?.pot ?? source.snapshot.pot) / 100),
          stack: String(
            (source.root?.stack ??
              Math.min(
                ...source.snapshot.stacks.filter(
                  (_, i) => source.snapshot.active[i],
                ),
              )) / 100,
          ),
          model:
            (source.root?.board.length ?? source.snapshot.board.length) === 3
              ? "flop-wide"
              : (source.root?.board.length ?? source.snapshot.board.length) ===
                  4
                ? "turn"
                : "explicit",
          oop: "",
          ip: "",
        });
      }
      if (!active) return;
      setResearchMode(context.mode);
      setResearch(context);
      researchReady.current = true;
      setAlternatives(
        await invoke<{ id: string; name: string }[]>("real_research_list", {
          sessionId: context.id,
        }),
      );
    })().catch((e) => {
      if (active) {
        setMessage(String(e));
        setAccessError(
          String(e).includes("INFORMATION_RESTRICTED") ? String(e) : "",
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (
      !research ||
      !researchReady.current ||
      blockedSave.current ||
      restricted.current
    )
      return;
    const current = researchRef.current!;
    const view: ResearchView | undefined = solution
      ? {
          solution: solution.ref,
          path,
          turnPath,
          labels: pathLabels,
          player,
          hand,
          hero,
          filters:
            nodeFilters?.identity ===
            filterIdentity(solution.ref, activePath, player)
              ? nodeFilters.value
              : undefined,
          report: reportView,
          metric: matrixMetric,
          showAll,
          offset,
        }
      : undefined;
    const fixedView =
      !dirty.current &&
      selected &&
      solutionSpec?.situation.contentHash === selected.ref.contentHash
        ? view
        : undefined;
    const hypothesis: ResearchHypothesis | undefined =
      researchMode === "hypothesis"
        ? {
            draft: { ...draft, streetMenus: JSON.stringify(draft.streetMenus) },
            caseRef: !dirty.current ? selected?.ref : undefined,
            view: fixedView,
            jobId: !dirty.current ? follow.current?.jobId : undefined,
          }
        : current.hypothesis;
    // Retain a computed hypothesis while a new edit is still a draft. Its old result is not rebound to the edited inputs.
    const snapshot = {
      mode: researchMode,
      view: researchMode === "original" ? view : fixedView,
      hypothesis,
    };
    if (researchMode === "hypothesis") current.hypothesis = hypothesis;
    const key = JSON.stringify(snapshot);
    desiredSave.current = key;
    try {
      if (key !== lastSaved.current)
        sessionStorage.setItem(draftKey(current.id), key);
    } catch {
      /* Server save status remains explicit. */
    }
    if (key === lastSaved.current) {
      pendingSave.current = () => researchQueue.current;
      return;
    }
    setBrowseStatus("正在保存研究位置与草稿…");
    const enqueue = () => {
      const id = current.id;
      researchQueue.current = researchQueue.current.then(async () => {
        if (blockedSave.current || researchRef.current?.id !== id) return;
        try {
          const result = await invoke<{ id: string; version: number }>(
            "real_research_save",
            {
              sessionId: id,
              sessionVersion: researchRef.current.version,
              ...snapshot,
            },
          );
          if (researchRef.current?.id === id) {
            researchRef.current = {
              ...researchRef.current,
              ...snapshot,
              version: result.version,
            };
            lastSaved.current = key;
            try {
              if (sessionStorage.getItem(draftKey(id)) === key)
                sessionStorage.removeItem(draftKey(id));
            } catch {
              /* Server save has completed. */
            }
            if (alive.current)
              setBrowseStatus(
                desiredSave.current === key
                  ? "研究位置与草稿已保存"
                  : "正在保存研究位置与草稿…",
              );
          }
        } catch (e) {
          if (String(e).includes("RESEARCH_CONFLICT")) {
            blockedSave.current = true;
            if (alive.current) setResearchConflict(true);
          }
          if (alive.current) {
            setBrowseStatus("研究尚未保存");
            setMessage(String(e));
          }
        }
      });
      return researchQueue.current;
    };
    pendingSave.current = enqueue;
    const timer = setTimeout(() => void enqueue(), 350);
    return () => clearTimeout(timer);
  }, [
    research?.id,
    researchMode,
    JSON.stringify(draft),
    selected?.ref.contentHash,
    solution?.ref.contentHash,
    JSON.stringify(path),
    JSON.stringify(turnPath),
    JSON.stringify(pathLabels),
    player,
    hand,
    hero,
    matrixMetric,
    nodeFilters,
    reportView,
    showAll,
    offset,
    solutionSpec?.ref.contentHash,
    workspace?.revision,
  ]);
  useEffect(() => {
    const flush = () => {
      void pendingSave.current?.();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const run = async (task: () => Promise<unknown>) => {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true);
    setMessage("正在处理，请稍候…");
    try {
      await task();
      await sync();
    } catch (e) {
      setMessage(String(e));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  };
  async function saveCase(asCopy = false) {
    if (researchRef.current) {
      setResearchMode("hypothesis");
    }
    const effective = validateStudySpot(draft);
    const rawDraft = draft;
    const pot = effective.potCbb, stack = effective.stackCbb;
    const createNew =
      asCopy || !selected || !!routeSession.current || !!study?.copiedFrom;
    const payload = {
      name: draft.name.trim() || setupLabel("未命名研究"),
      board: effective.board,
      pot,
      stack,
      betPercent: draft.betPercent,
      ...(["general", "compressed"].includes(draft.model)
        ? {
            turn: (draft.model === "compressed"
              ? compressedPostflopProfileSchema
              : generalPostflopProfileSchema
            ).parse({
              kind:
                draft.model === "compressed"
                  ? "hu-compressed-postflop/9"
                  : "hu-general-postflop/8",
              streetMenus: solverStreetMenus(draft),
            }),
          }
        : draft.model === "postflop"
          ? {
              turn: {
                kind: "hu-wide-postflop/7",
                treeLines: parseRiverTree(draft.treeText, pot, stack).lines,
                turnBets:
                  studyBoard(draft.board).length === 3
                    ? [centibb(draft.turnOop), centibb(draft.turnIp)]
                    : [0, 0],
                riverBets: [centibb(draft.riverOop), centibb(draft.riverIp)],
              },
            }
          : [
                "turn",
                "flop",
                "flop-wide",
                "postflop",
                "general",
                "compressed",
              ].includes(draft.model)
            ? {
                turn: {
                  kind:
                    draft.model === "flop-wide"
                      ? "hu-flop/6"
                      : draft.model === "flop"
                        ? "hu-flop/5"
                        : "hu-turn/4",
                  ...(["flop", "flop-wide"].includes(draft.model)
                    ? {
                        flopBets: [
                          centibb(draft.flopOop),
                          centibb(draft.flopIp),
                        ],
                      }
                    : {}),
                  turnBets: [centibb(draft.turnOop), centibb(draft.turnIp)],
                  riverBets: [centibb(draft.riverOop), centibb(draft.riverIp)],
                },
              }
            : !createNew
              ? { turn: null }
              : {}),
      ...(draft.model === "explicit"
        ? {
            tree: parseRiverTree(
              draft.treeText,
              centibb(draft.pot),
              centibb(draft.stack),
            ),
          }
        : !createNew
          ? { tree: null }
          : {}),
      ranges: effective.ranges.map((r) => r.weights),
    };
    let c: RealCase;
    if (createNew) {
      c = await invoke<RealCase>("real_case_create", payload);
    } else {
      try {
        c = await invoke<RealCase>("real_case_revise", {
          ...payload,
          caseId: `${selected!.ref.id}@${selected!.ref.version}`,
        });
      } catch (error) {
        if (String(error).includes("REVISION_CONFLICT · 局面版本已更新")) {
          dirty.current = true;
          setCaseSaveConflict(selected!.ref.id);
          throw Error("局面已有更新。当前草稿仍在此页，未覆盖已保存的版本。");
        }
        throw error;
      }
    }
    setCaseSaveConflict(undefined);
    dirty.current = false;
    caseSeats(c.ref, rawDraft.preflopTableContext);
    await adopt(c);
    setDraft(rawDraft);
    if (
      !routeSession.current &&
      !isPracticeOrigin &&
      practiceSource?.eligible &&
      practiceSource.root?.board.join() === c.board.join()
    ) {
      setPracticeSource(
        await gameCall<ResearchSource>("game_study_link", {
          studyId: practiceSource.id,
          caseId: c.ref.id,
        }),
      );
    }
    setSpec(undefined);
    setMessage("局面与范围版本已保存。旧规格和旧解保持固定。");
    return c;
  }
  function treeDraftKey() {
    const {
      maxSeconds: _time,
      maxIterations: _iterations,
      targetQuality: _quality,
      preflopTableContext: _context,
      ...tree
    } = draft;
    return JSON.stringify(tree);
  }
  const treeReady =
    !!builtTree &&
    builtTree.draftKey === treeDraftKey() &&
    builtTree.caseHash === selected?.ref.contentHash;
  async function freeze(current = selected) {
    if (!current) throw Error("请先保存局面和范围");
    if (
      dirty.current &&
      !(treeReady && builtTree?.caseHash === current.ref.contentHash)
    )
      throw Error("树或范围变更后，请重新保存输入并预检");
    const requestedRounds = Number(draft.maxIterations);
    const maxIterations =
      current.board.length === 3 && independentFlopRoundLimit
        ? Math.min(requestedRounds, independentFlopRoundLimit)
        : requestedRounds;
    const fixed = await invoke<RealSpec>("real_spec_create", {
      caseId: `${current.ref.id}@${current.ref.version}`,
      maxSeconds: Number(draft.maxSeconds),
      maxIterations,
      targetNashConvPotFraction: Number(draft.targetQuality) / 100,
    });
    setSpec(fixed);
    const check = await invoke<{
      supported: boolean;
      reason?: string;
      estimatedBytes?: number;
      engineAdmission?: "not-checked";
      memoryLimitBytes: number;
      cpuMemory?: {
        hostWorkingBudgetBytes: number;
        engineOverheadBytes: number;
      };
      cudaConfigured?: boolean;
    }>("real_preflight", { specId: fixed.ref.id });
    if (check.supported)
      setBuiltTree({
        draftKey: treeDraftKey(),
        caseHash: current.ref.contentHash,
        estimatedBytes: check.estimatedBytes,
        engineAdmission: check.engineAdmission,
        memoryLimitBytes: check.memoryLimitBytes,
        cpuMemory: check.cpuMemory,
        cudaConfigured: check.cudaConfigured,
      });
    else setBuiltTree(undefined);
    setMessage(
      check.supported
        ? (check.engineAdmission === "not-checked"
            ? "输入格式通过；启动时再检查此树的资源和容量。"
            : "原生引擎预检通过，可以发起真实分析。") +
            (maxIterations < requestedRounds
              ? ` 此 CPU 翻牌模式最多 ${maxIterations} 轮。`
              : "")
        : `未支持：${check.reason}`,
    );
    if (!check.supported) throw Error(`未支持：${check.reason}`);
    return fixed;
  }
  async function start(current = spec) {
    if (!current) throw Error("请先固定规格并预检");
    const j = await invoke<RealJob>("real_analysis_start", {
      specId: current.ref.id,
      ...(builtTree?.cudaConfigured && preferCuda ? { preferCuda: true } : {}),
    });
    setMessage(`真实作业已保存：${statuses[j.status]}。刷新页面不会取消计算。`);
    return j;
  }
  async function analyze() {
    validateStudySpot(draft);
    const current = selected;
    if (!current || !treeReady) throw Error("请先建树并预检内存，再开始分析");
    const fixed = await freeze(current),
      job = await start(fixed);
    dirty.current = false;
    follow.current = { jobId: job.ref.id, caseHash: current.ref.contentHash };
    setInputsCollapsed(true);
    const url = new URL(location.href);
    url.searchParams.set("job", job.ref.id);
    replaceStudyLocation(null, "", url.pathname + url.search);
  }
  async function openSolution(
    id: string,
    autoCaseHash?: string,
    explicitView?: ResearchView | null,
    expected?: { solution: Ref; spec?: Ref; caseRef: Ref },
  ): Promise<boolean> {
    if (routeSession.current) {
      setBrowseStatus("正在保存研究位置与草稿…");
      desiredSave.current = "";
    }
    const ticket = ++openTicket.current;
    const result = await invoke<RealSolution>("real_solution_load", {
      solutionId: id,
    });
    const source = await invoke<RealSpec>("artifact_inspect", {
      artifactId: `${result.spec.id}@${result.spec.version}`,
    });
    if (
      expected &&
      (!sameFixedRef(expected.solution, result.ref) ||
        (expected.spec && !sameFixedRef(expected.spec, result.spec)) ||
        !sameFixedRef(result.spec, source.ref) ||
        !sameFixedRef(expected.caseRef, source.situation) ||
        result.execution !== "completed" ||
        result.availability !== "available")
    )
      throw Error("固定解与已保存局面不一致，未替换研究。");
    const saved =
      explicitView !== undefined
        ? explicitView
        : routeSession.current
          ? null
          : await invoke<ResearchView | null>("real_browse_get", {
              solutionId: id,
            });
    if (!alive.current || restricted.current || ticket !== openTicket.current)
      return false;
    if (autoCaseHash && (dirty.current || loaded.current !== autoCaseHash))
      return false;
    setReportView(saved?.report);
    setNodeFilters(
      saved?.filters
        ? {
            identity: filterIdentity(
              result.ref,
              usesTurnPath(result.queryModel) ? saved.turnPath : saved.path,
              saved.player,
            ),
            value: saved.filters,
          }
        : undefined,
    );
    setPhase("postflop");
    setInputsCollapsed(true);
    setSolution(result);
    solutionId.current = result.ref.id;
    setSolutionSpec(source);
    heroChosen.current = !!saved;
    lastSaved.current = saved ? JSON.stringify(saved) : "";
    setQuery(undefined);
    // Reopening the same saved node still needs to repopulate the cleared query.
    setQueryTick((tick) => tick + 1);
    setPath(saved?.path ?? []);
    setTurnPath(saved?.turnPath ?? []);
    setPathLabels(saved?.labels ?? []);
    setHand(saved?.hand ?? "");
    setOffset(saved?.offset ?? 0);
    // A saved view may intentionally inspect the other seat at this exact node.
    resolvedSeatNode.current = saved
      ? JSON.stringify([
          result.ref.id,
          result.ref.contentHash,
          usesTurnPath(result.queryModel) ? saved.turnPath : saved.path,
        ])
      : "";
    setPlayer(saved?.player ?? 0);
    setMatrixMetric(saved?.metric ?? "strategy");
    setShowAll(saved?.showAll ?? false);
    if (saved) setHero(saved.hero);
    if (result.algorithm === "riverline-resident-cfr-plus-replay/1") {
      setMessage(
        "已打开真实 GPU 解库。可查策略、行动线到达率和河牌权益；此存档不含逐手 EV 或翻牌、转牌权益。",
      );
      return true;
    }
    setMessage(
      result.quality === "target-met"
        ? saved
          ? "已恢复上次研究位置，固定真实解质量达标。"
          : "已读取固定真实解，质量目标达标。"
        : "执行已结束，但预算内未达到所请求的质量目标。请结合指标使用。",
    );
    return true;
  }
  useEffect(() => {
    let active = true;
    setNodeError("");
    if (!solution || restricted.current) return;
    setQuery(undefined);
    setAggregate(undefined);
    setMatrixRows([]);
    setMatrixLoading(true);
    setHeroRow(undefined);
    setQueryLoading(true);
    const turn = usesTurnPath(solution.queryModel),
      tool = turn ? "real_turn_solution_query" : "real_solution_query",
      nodePath = turn ? turnPath : path;
    const isCurrent = () =>
      active &&
      !restricted.current &&
      activeNodeKey.current === nodeKey &&
      solutionId.current === solution.ref.id;
    const matches = (result: Query) =>
      result.solution.id === solution.ref.id &&
      result.solution.contentHash === solution.ref.contentHash &&
      JSON.stringify(result.node.path) === JSON.stringify(nodePath) &&
      result.player === player;
    const read = async () => {
      if (resolvedSeatNode.current !== nodeKey) {
        // Resolve the actual child actor before showing or fetching a matrix.
        // Chance and terminal nodes have no actor and keep the inspected seat.
        resolvedSeatNode.current = "";
        const meta = await invoke<Query>(tool, {
          solutionId: solution.ref.id,
          path: nodePath,
          player,
          limit: 1,
          inRangeOnly: true,
        });
        if (!isCurrent()) return;
        if (!matches(meta)) throw Error("返回节点与目标路径不一致。");
        resolvedSeatNode.current = nodeKey;
        const actor =
          meta.node.terminal || meta.node.kind === "chance"
            ? null
            : meta.node.actor;
        if ((actor === 0 || actor === 1) && actor !== player) {
          setPlayer(actor);
          setOffset(0);
          return;
        }
      }
      const [q, m] = await Promise.all([
        invoke<Query>(tool, {
          solutionId: solution.ref.id,
          path: nodePath,
          player,
          offset,
          limit: 30,
          inRangeOnly: !showAll,
          hand: hand || undefined,
        }),
        invoke<Query>(tool, {
          solutionId: solution.ref.id,
          path: nodePath,
          player,
          limit: turn ? 100 : 200,
          inRangeOnly: true,
        }),
      ]);
      if (!isCurrent()) return;
      if (!matches(q) || !matches(m)) throw Error("返回节点与目标路径不一致。");
      // A wide solution's first page already contains the global aggregate.
      // Show its decision and Hero query before fetching the remaining matrix.
      if (usesNativeFile(solution.queryModel) && isCurrent()) {
        setQuery(q);
        setQueryLoading(false);
        setAggregate(q.aggregate!);
        if (!heroChosen.current) {
          heroChosen.current = true;
          setHero(
            (old) =>
              m.items.find((r) => r.availability === "available")?.combo ?? old,
          );
        }
      }
      while (
        isCurrent() &&
        m.nextOffset !== null &&
        m.nextOffset !== undefined
      ) {
        const next = await invoke<Query>(tool, {
          solutionId: solution.ref.id,
          path: nodePath,
          player,
          offset: m.nextOffset,
          limit: turn ? 100 : 200,
          inRangeOnly: true,
        });
        if (!isCurrent()) return;
        if (!matches(next)) throw Error("返回矩阵与目标路径不一致。");
        m.items.push(...next.items);
        m.nextOffset = next.nextOffset;
      }
      if (!isCurrent()) return;
      const a = turn
        ? q.aggregate!
        : await invoke<Aggregate>("real_range_aggregate", {
            solutionId: solution.ref.id,
            path,
            player,
          });
      return { q, m, a };
    };
    void read()
      .then((result) => {
        if (result && isCurrent()) {
          const { q, m, a } = result;
          setQuery(q);
          setQueryLoading(false);
          setAggregate(a);
          setMatrixRows(m.items);
          setMatrixLoading(false);
          if (!heroChosen.current) {
            heroChosen.current = true;
            setHero(
              (old) =>
                m.items.find((r) => r.availability === "available")?.combo ??
                old,
            );
          }
        }
      })
      .catch((e) => {
        if (isCurrent()) {
          setQueryLoading(false);
          setMatrixLoading(false);
          setNodeError(
            String(e).includes("RESOURCE_LIMIT")
              ? "查询暂时繁忙，已保留当前路径，可重新读取。"
              : nodePath.length
                ? `目标路径暂不可读取，已保留原目标；可重新读取或明确回到求解起点。${String(e)}`
                : String(e),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [
    solution?.ref.contentHash,
    JSON.stringify(path),
    JSON.stringify(turnPath),
    player,
    offset,
    hand,
    showAll,
    queryTick,
  ]);
  useEffect(() => {
    if (
      !!routeSession.current ||
      !solution ||
      !query ||
      restricted.current ||
      query.solution.contentHash !== solution.ref.contentHash
    )
      return;
    const turn = usesTurnPath(solution.queryModel);
    if (
      JSON.stringify(query.node.path) !== JSON.stringify(turn ? turnPath : path)
    )
      return;
    const view: ResearchView = {
      solution: solution.ref,
      path: turn ? [] : path,
      turnPath: turn ? turnPath : [],
      labels: pathLabels,
      player,
      hand,
      hero,
      report: reportView,
      filters:
        nodeFilters?.identity ===
        filterIdentity(solution.ref, activePath, player)
          ? nodeFilters.value
          : undefined,
      metric: matrixMetric,
      showAll,
      offset,
    };
    const key = JSON.stringify(view);
    if (key === lastSaved.current) {
      setBrowseStatus("研究位置已保存");
      return;
    }
    setBrowseStatus("正在保存研究位置…");
    let active = true;
    const timer = setTimeout(() => {
      void invoke("real_browse_save", { view })
        .then(() => {
          if (active) {
            lastSaved.current = key;
            setBrowseStatus("研究位置已保存");
          }
        })
        .catch((e) => {
          if (active) {
            setBrowseStatus("研究位置尚未保存");
            setMessage(`浏览位置尚未保存：${String(e)}`);
          }
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    solution?.ref.contentHash,
    query,
    JSON.stringify(path),
    JSON.stringify(turnPath),
    player,
    hand,
    hero,
    matrixMetric,
    nodeFilters,
    reportView,
    showAll,
    offset,
    JSON.stringify(pathLabels),
  ]);
  const [heroRow, setHeroRow] = useState<Row>();
  useEffect(() => {
    let active = true;
    if (!solution || restricted.current) {
      setHeroRow(undefined);
      return;
    }
    const currentPath = usesTurnPath(solution.queryModel) ? turnPath : path;
    if (
      !query ||
      query.solution.contentHash !== solution.ref.contentHash ||
      query.player !== player ||
      JSON.stringify(query.node.path) !== JSON.stringify(currentPath)
    )
      return;
    setHeroRow(undefined);
    void invoke<Query>(
      usesTurnPath(solution.queryModel)
        ? "real_turn_solution_query"
        : "real_solution_query",
      {
        solutionId: solution.ref.id,
        path: usesTurnPath(solution.queryModel) ? turnPath : path,
        inRangeOnly: false,
        player,
        combos: [hero],
      },
    )
      .then((q) => {
        if (active && !restricted.current) setHeroRow(q.items[0]);
      })
      .catch(() => {
        if (active) setHeroRow(undefined);
      });
    return () => {
      active = false;
    };
  }, [
    solution?.ref.contentHash,
    JSON.stringify(path),
    JSON.stringify(turnPath),
    player,
    hero,
    queryTick,
    query,
  ]);
  const [studyArchive, setStudyArchive] = useState<{
    source: string;
    message: string;
    key?: string;
  }>();
  const archiveSource = JSON.stringify([
    solution?.ref.contentHash,
    turnPath.slice(0, turnPath.map((p) => p.kind).lastIndexOf("deal") + 1),
  ]);
  const studyWrite = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => studyWrite.current?.abort(), [archiveSource]);
  useEffect(() => {
    if (!message?.startsWith("研究档已写入")) return;
    const timer = setTimeout(() => setMessage(""), 3000);
    return () => clearTimeout(timer);
  }, [message]);
  const canArchiveCpu =
    solution?.algorithm === "upstream-dcfr-gamma3-v1" &&
    usesPagedPath(solution.queryModel) &&
    !referenceOnly;
  async function saveArchive() {
    if (!canArchiveCpu || !solution) return;
    const source = archiveSource;
    const controller = new AbortController();
    studyWrite.current = controller;
    setStudyArchive({ source, message: "正在保存当前街及后续完整分支…" });
    try {
      const session = await connectAnalysis();
      const res = await fetch("/api/analysis/cpu-study", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          "x-riverline-session": session.token,
        },
        body: JSON.stringify({
          solutionId: solution.ref.id,
          contentHash: solution.ref.contentHash,
          path: turnPath,
        }),
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || !/^study-[a-f0-9]{64}$/.test(data.key))
        throw Error(data.message ?? "保存研究档失败");
      setStudyArchive({
        source,
        key: data.key,
        message: "打开 " + data.format + " · " + data.nodes + " 节点",
      });
      setMessage("研究档已写入离线解库 · " + (data.format === "S2" ? "S2 整树" : turnPath.some(p=>p.kind==="deal") ? "S1 子树" : "S1 完整分支"));
    } catch (e) {
      if (controller.signal.aborted) {
        setStudyArchive(undefined);
        setMessage("已停止保存研究档。");
        return;
      }
      setMessage(
        "研究档保存失败，原解保留。" + (e instanceof Error ? e.message : ""),
      );
      setStudyArchive({
        source,
        message: e instanceof Error ? e.message : "保存研究档失败",
      });
    } finally {
      studyWrite.current = undefined;
    }
  }

  async function backup() {
    const item = await invoke<{ ref: Ref; pages: number }>("workspace_export");
    const chunks: Uint8Array[] = [];
    for (let page = 0; page < item.pages; page++) {
      const part = await invoke<{ data: string }>("artifact_page", {
        artifactId: item.ref.id,
        page,
      });
      chunks.push(Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0)));
    }
    const url = URL.createObjectURL(
      new Blob(chunks as BlobPart[], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "asksolver-analysis-backup.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("已导出同一工作区备份，包含固定真实输入、原生解和节点制品。");
  }
  function markStudyInputsChanged() {
    if (researchRef.current) {
      setResearchMode("hypothesis");
    }
    dirty.current = true;
    follow.current = undefined;
    const url = new URL(location.href);
    url.searchParams.delete("job");
    replaceStudyLocation(null, "", url.pathname + url.search);
  }
  function applyStudioRanges(ranges: StudioRangeSetup) {
    markStudyInputsChanged();
    preflopSource.current = ranges.preflopSource;
    setDraft((old) => ({ ...old, ...ranges }));
    setRangeContext((context) => context + 1);
    setMessage("已更新双方范围，请重新预检。");
  }
  const update = <K extends keyof typeof initial>(
    key: K,
    value: (typeof initial)[K],
  ) => {
    if (key === "preflopTableContext") {
      setDraft((old) => ({ ...old, [key]: value }));
      return;
    }
    markStudyInputsChanged();
    setDraft((old) => ({ ...old, [key]: value }));
    if (
      key !== "name" &&
      key !== "maxSeconds" &&
      key !== "maxIterations" &&
      key !== "targetQuality"
    ) {
      setMessage((previous) =>
        previous.includes("预检通过") ? "输入已变更，请重新预检。" : previous,
      );
    }
    if (key === "name" && typeof value === "string" && !researchRef.current)
      setStudyName(value);
  };
  function loadTemplate(template: StudyTemplate) {
    if (routeSession.current || isPracticeOrigin) {
      window.location.assign(
        `/solver/real?new=1&template=${encodeURIComponent(template.id)}`,
      );
      return;
    }
    preflopSource.current = "";
    follow.current = undefined;
    sourceId.current = "";
    directPractice.current = false;
    setLinkedPractice(undefined);
    setPracticeEvent(undefined);
    setPracticeError("");
    selectedId.current = "";
    loaded.current = "";
    solutionId.current = "";
    studyId.current = null;
    ++loadTicket.current;
    ++openTicket.current;
    dirty.current = true;
    setStudy(undefined);
    setSelected(undefined);
    setSpec(undefined);
    setSolution(undefined);
    setSolutionSpec(undefined);
    setQuery(undefined);
    setReportView(undefined);
    setPracticeSource(undefined);
    setResearchNote("");
    setPath([]);
    setTurnPath([]);
    setPathLabels([]);
    const input = templateInput(template)!;
    setDraft({ ...newStudyDraft, ...input });
    setStudyName(input.name);
    setRangeContext((v) => v + 1);
    setPhase("postflop");
    setInputsCollapsed(false);
    setLibraryOpen(false);
    setMessage("已载入模板 · 尚未求解。");
    replaceStudyLocation(null, "", "/solver/real?new=1");
  }
  function loadExample(index: number) {
    if (routeSession.current) {
      window.location.assign("/solver/real");
      return;
    }
    preflopSource.current = "";
    setPhase("postflop");
    setLibraryOpen(false);
    setInputsCollapsed(false);
    setRangeContext((value) => value + 1);
    const { id: _, ...example } = researchExamples[index];
    follow.current = undefined;
    sourceId.current = "";
    directPractice.current = false;
    setLinkedPractice(undefined);
    setPracticeEvent(undefined);
    setPracticeError("");
    selectedId.current = "";
    loaded.current = "";
    dirty.current = true;
    ++loadTicket.current;
    setDraft({ ...initial, ...example });
    setStudyName(example.name);
    setPracticeSource(undefined);
    setResearchNote("");
    setSelected(undefined);
    setSpec(undefined);
    setSolution(undefined);
    setQuery(undefined);
    setPath([]);
    setTurnPath([]);
    setPathLabels([]);
    replaceStudyLocation(null, "", "/solver/real");
    setMessage("研究输入已加载。点击开始分析，由本机引擎计算结果。");
  }
  const isPracticeOrigin = directPractice.current || !!linkedPractice;
  const practiceBack = practiceSource
    ? practiceReplayUrl(practiceSource.handId, practiceSource.sequence)
    : "/play";
  const sourcePending = directPractice.current && !practiceSource;
  const origin = research?.origin;
  const targetBoard =
    researchMode === "hypothesis" && dirty.current
      ? draft.board
      : [
          ...(selected?.board ?? origin?.facts.rootBoard ?? []),
          ...turnPath
            .filter((step) => step.kind === "deal")
            .map((step) => (step.kind === "deal" ? step.card : "")),
        ].join(" ");
  const currentPath = usesTurnPath(solution?.queryModel) ? turnPath : path;
  // Multi-street profiles have no reraises. Matched earlier-street investments
  // are sunk in potBb; their action amounts start again at zero each street.
  const multiStreet = usesTurnPath(solution?.queryModel);
  const displayBlind = practiceSource?.snapshot.sng?.bigBlind ?? 100;
  const evScale = 100 / displayBlind;
  const originActor =
    !practiceSource?.snapshot.session ||
    origin?.facts.hero === practiceSource.snapshot.session.heroSeat
      ? "Hero"
      : "Bot";
  const sizeContext = query
    ? nodeActionSizeContext(solution?.queryModel, query.node, displayBlind)
    : undefined;
  const nodeLabel = (action: string) => label(action, sizeContext);
  const lastStep = activePath[activePath.length - 1];
  const previousActionIndex =
    typeof lastStep === "number"
      ? lastStep
      : lastStep?.kind === "action"
        ? lastStep.index
        : undefined;
  const loadPriorAction =
    solution && previousActionIndex !== undefined
      ? async () => {
          const parentPath = activePath.slice(0, -1);
          const tool = usesTurnPath(solution.queryModel)
            ? "real_turn_solution_query"
            : "real_solution_query";
          const epoch = nodeEpoch.current;
          const stillCurrent = () =>
            !restricted.current &&
            nodeEpoch.current === epoch &&
            activeNodeKey.current === nodeKey &&
            solutionId.current === solution.ref.id;
          const read = (seat: 0 | 1, offset: number, limit: number) =>
            invoke<Query>(tool, {
              solutionId: solution.ref.id,
              path: parentPath,
              player: seat,
              offset,
              limit,
              inRangeOnly: true,
            });
          const matchesParent = (q: Query) =>
            q.solution.id === solution.ref.id &&
            q.solution.contentHash === solution.ref.contentHash &&
            JSON.stringify(q.node.path) === JSON.stringify(parentPath);
          if (!stillCurrent()) return;
          const parent = await read(0, 0, 1);
          if (!stillCurrent() || !matchesParent(parent)) return;
          const actor = parent.node.actor;
          const action = parent.node.actions[previousActionIndex];
          if ((actor !== 0 && actor !== 1) || !action || parent.node.terminal)
            return;
          const comboContributions: {
            combo: string;
            reach: number;
            frequency: number;
          }[] = [];
          let offset: number | null = 0;
          do {
            const page: Query = await read(actor, offset, 100);
            if (
              !stillCurrent() ||
              !matchesParent(page) ||
              page.player !== actor
            )
              return;
            for (const row of page.items) {
              const reach = row.ownReachWeight;
              if (!Number.isFinite(reach) || reach < 0) return;
              if (reach === 0) continue;
              const mix = row.allocation;
              // Never normalize a partially available positive-reach range.
              if (
                row.availability !== "available" ||
                !mix ||
                mix.length !== parent.node.actions.length ||
                mix.some((p) => !Number.isFinite(p) || p < 0 || p > 1)
              )
                return;
              const frequency = mix[previousActionIndex];
              if (frequency > 0)
                comboContributions.push({ combo: row.combo, reach, frequency });
            }
            offset = page.nextOffset ?? null;
          } while (offset !== null);
          return {
            actor,
            action: label(
              action,
              nodeActionSizeContext(
                solution.queryModel,
                parent.node,
                displayBlind,
              ),
            ),
            comboContributions,
          };
        }
      : undefined;

  const originalPath = origin?.original
    ? origin.original.turnPath.length
      ? origin.original.turnPath
      : origin.original.path
    : [];
  const commonDepth = (() => {
    let i = 0;
    while (
      i < currentPath.length &&
      i < originalPath.length &&
      JSON.stringify(currentPath[i]) === JSON.stringify(originalPath[i])
    )
      i++;
    return i;
  })();
  const atOriginal =
    !!origin?.original &&
    researchMode === "original" &&
    solution?.ref.contentHash === origin.original.solution.contentHash &&
    commonDepth === currentPath.length &&
    currentPath.length === originalPath.length;
  function readablePath(
    labels: string[],
    steps: TurnPath | number[],
    rootBoard: string[],
  ) {
    let street = rootBoard.length - 2,
      actor = 0;
    return labels.map((text, i) => {
      const step = steps[i];
      if (typeof step === "object" && step.kind === "deal") {
        street++;
        actor = 0;
        return `${streetNames[street]} ${step.card}`;
      }
      const prefix = `${streetNames[street] ?? "当前街"} · ${actor === 0 ? "OOP" : "IP"}`;
      actor = 1 - actor;
      return `${prefix} ${text}`;
    });
  }
  function returnToReview() {
    if (!origin) return "";
    let query = new URLSearchParams();
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(returnKey(researchRef.current!.id)) ?? "{}",
      );
      if (typeof saved.url === "string" && saved.url.startsWith("/hands?"))
        query = new URLSearchParams(saved.url.split("?")[1]);
    } catch {
      /* Fall back to the immutable origin. */
    }
    query.set("hand", origin.handId);
    query.set("decision", String(origin.decision));
    if (origin.reportId) query.set("report", origin.reportId);
    else query.delete("report");
    query.delete("resume");
    return `/solver/real?${query}`;
  }
  async function copyLocalBranch() {
    if (!researchRef.current) return;
    const oldId = researchRef.current.id;
    const copy = await invoke<ResearchSession>("real_research_fork", {
      sessionId: oldId,
    });
    copy.hypothesis = researchRef.current.hypothesis;
    researchRef.current = copy;
    routeSession.current = copy.id;
    try {
      const saved = sessionStorage.getItem(returnKey(oldId));
      if (saved) sessionStorage.setItem(returnKey(copy.id), saved);
      const pending = sessionStorage.getItem(draftKey(oldId));
      if (pending) {
        sessionStorage.setItem(draftKey(copy.id), pending);
        sessionStorage.removeItem(draftKey(oldId));
      }
    } catch {
      /* Fixed origin remains available. */
    }
    const url = new URL(location.href);
    url.searchParams.set("session", copy.id);
    replaceStudyLocation(history.state, "", url.pathname + url.search);
    lastSaved.current = "";
    blockedSave.current = false;
    setResearchConflict(false);
    setResearch(copy);
  }
  const newerCase =
    workspace?.selectedCase &&
    selected &&
    workspace.selectedCase.ref.id === selected.ref.id &&
    workspace.selectedCase.ref.version > selected.ref.version
      ? workspace.selectedCase
      : undefined;
  const conflict =
    !!selected &&
    Boolean(
      (dirty.current && newerCase) || caseSaveConflict === selected.ref.id,
    );
  const showingDraft =
    !!research &&
    researchMode === "hypothesis" &&
    (dirty.current ||
      !selected ||
      !solution ||
      selected.ref.contentHash !== solutionSpec?.situation.contentHash);
  const fixedEditor =
    fisherLayout &&
    phase === "postflop" &&
    !inputsCollapsed &&
    (!handStudy.handId || !!handStudy.sessionId);
  const fisherCompact =
    fisherLayout &&
    (phase === "preflop" || (inputsCollapsed && !!solution && !showingDraft));
  const currentJobs =
    workspace?.jobs.filter(
      (j) =>
        (!selected && !practiceSource) ||
        workspace.specs.find((sp) => sp.ref.id === j.spec.id)?.situation.id ===
          selected?.ref.id,
    ) ?? [];
  if (workspace?.restricted || accessError)
    return (
      <main className={s.protected}>
        <h1>{studyText("navIndependentPracticeInProgress")}</h1>
        <p>{accessError ? studyTerm(accessError.replace(/^Error: INFORMATION_RESTRICTED · /, "")) : studyText("navFinishTheDecisionOrRecordYourUseOfAReferenceBeforeOpeningStudy")}</p>
        <a href={accessError ? "/play" : "/solver"}>{studyText("navReturnToPractice")}</a>
      </main>
    );
  if (residentSession && residentFlop === true && !practiceSource && !handStudy.handId)
    return (
      <main className={`${s.page} riverline-study riverline-hu-product hu-compact-mode`}
        data-hu-visual={coral ? (night ? "matte" : "day") : huVisual}
        data-hu-skin={coral ? "coral" : skin} data-four-color>
        <ResidentStudy key={residentSession.id + ":" + residentSession.manifest} session={residentSession} onExit={() => showResident()}
          onOpen={key=>{if(key.id===residentSession.id) location.reload();else showResident(key)}}
          onEdit={input=>{showResident();loadTemplate({id:"gpu",name:input.name,description:"",input});setMessage(studyText("navGPUSpotLoadedResolvingYourChangesWillPreserveTheOriginalStudy"))}}
          appearance={<><button onClick={()=>setRecordsOpen(true)}>{studyText("navHandHistory")}</button>{themeSwitch}</>} />
        <HandRecordsDrawer onLeaveStudy={stashEditor} open={recordsOpen} onClose={()=>setRecordsOpen(false)}/>
      </main>
    );
  return (
    <main
      className={`${s.page} riverline-study${fisherLayout ? " riverline-hu-product" : ""}${fisherCompact ? " hu-compact-mode" : ""}${fixedEditor ? " hu-editor-mode" : ""}`}
      data-hu-visual={
        fisherLayout
          ? coral
            ? night
              ? "matte"
              : "day"
            : huVisual
          : undefined
      }
      data-hu-skin={fisherLayout ? (coral ? "coral" : skin) : undefined}
      data-solve-active={busy || workspace?.jobs.some((j) => ["queued", "running", "cancel_requested"].includes(j.status)) || undefined}
      data-four-color={fisherLayout || undefined}
    >
      {fisherCompact ? (
        <div className="study-command-row">
          <div className="hu-nav-controls">
            <button type="button" onClick={()=>setRecordsOpen(true)}>{studyText("navHandHistory")}</button>
            {themeSwitch}
          </div>
          <header className="hu-compact-bar" aria-label={studyText("navHUStudyTools")}>
            <div className="hu-compact-identity">
              <b>
                {phase === "postflop" &&
                readPreflopTableContext(draft.preflopTableContext)?.table ===
                  "6max"
                  ? studyText("nav6MaxHeadsUpPostflop")
                  : "HU"}
              </b>
              <span
                title={
                  phase === "preflop"
                    ? studyTerm(preflopSourceNames[preflopDataset])
                    : mountedReference ? studyTerm(studyName || draft.name) : studyName || draft.name
                }
              >
                {phase === "preflop"
                  ? studyTerm(preflopSourceNames[preflopDataset])
                  : mountedReference ? studyTerm(studyName || draft.name) : studyName || draft.name}
              </span>
              {phase === "postflop" && dirty.current && (
                <span className="hu-draft-note">{studyText("navUnappliedChanges")}</span>
              )}
            </div>
            <div className="hu-compact-actions" data-reference={referenceOnly}>
              {fisherCompact && !fixedEditor && message?.startsWith("独立研究已保存") && (
                <span className="study-saved" role="status" title={studyTerm(message)}>{studyText("navSaved")}</span>
              )}
              {referenceOnly && (
                <span className="hu-reference-status">{studyText("navReadOnlyLibrary")}</span>
              )}
              <button
                type="button"
                onClick={() => {
                  if (mountedReference) {
                    location.assign("/solver/real");
                    return;
                  }
                  setHuToolsOpen(false);
                  setLibraryOpen(true);
                }}
              >
                {mountedReference ? t("returnWorkbench") : t("openStudy")}
              </button>
              <button
                type="button"
                disabled={
                  referenceOnly || (!!handStudy.handId && !handStudy.sessionId)
                }
                title={
                  referenceOnly ? studyText("navThisReferenceIsReadOnlyReturnToTheWorkspaceToEditIt") : undefined
                }
                onClick={() => {
                  setHuToolsOpen(false);
                  setPhase("postflop");
                  setInputsCollapsed(false);
                }}
              >
                {studyText("navEditSpot")}</button>
              <button
                type="button"
                disabled={
                  referenceOnly ||
                  phase === "preflop" ||
                  busy ||
                  (!!handStudy.handId && !handStudy.sessionId)
                }
                onClick={() =>
                  void run(async () => {
                    if (researchRef.current) {
                      await pendingSave.current?.();
                      await researchQueue.current;
                    } else await saveStudy(false);
                    if(canArchiveCpu)await saveArchive();
                  })
                }
              >
                {busy && studyWrite.current ? studyText("navSavingStudy") : studyText("navSaveStudy")}
              </button>
              {busy && studyWrite.current && (
                <button type="button" onClick={()=>studyWrite.current?.abort()}>{studyText("navStopSaving")}</button>
              )}
              {phase === "postflop" && !referenceOnly && (
                <button
                  type="button"
                  aria-expanded={huToolsOpen}
                  ref={huToolsTrigger}
                  aria-controls="hu-tools"
                  onClick={() => setHuToolsOpen((v) => !v)}
                >
                  {studyText("navMore")}</button>
              )}
            </div>
          </header>
        </div>
      ) : (
        <>
          <StudyToolbar
            configuring={fixedEditor}
            canArchive={canArchiveCpu}
            tools={fixedEditor && <div className="hu-nav-controls">
              <button onClick={() => setRecordsOpen(true)}>{studyText("navHandHistory")}</button>
              {themeSwitch}
            </div>}
            name={
              handStudy.hand
                ? studyText("navHand0Decision1",handStudy.hand.number,(handStudy.decision ?? 0)+1)
                : phase === "preflop"
                  ? studyTerm(preflopSourceNames[preflopDataset])
                  : mountedReference ? studyTerm(studyName || draft.name) : studyName || draft.name
            }
            phase={phase}
            inputAvailable={
              !sourcePending && (!handStudy.handId || !!handStudy.sessionId)
            }
            onLibrary={() => setLibraryOpen(true)}
            onConfig={() => {
              setPhase("postflop");
              setInputsCollapsed(false);
            }}
            onSave={() =>
              void run(async () => {
                if (researchRef.current) {
                  await pendingSave.current?.();
                  await researchQueue.current;
                } else await saveStudy(false);
                if(canArchiveCpu)await saveArchive();
              })
            }
            busy={busy}
            appearance={themeSwitch}
          >
            {referenceEntry &&
              !dirty.current &&
              !busy &&
              !research &&
              !handStudy.handId &&
              !solution && (
                <a
                  className="hu-open-sample"
                  href={referenceEntry.url}
                  title={studyTerm(referenceEntry.name)}
                >
                  {t("caseNav")}
                </a>
              )}
            {!fixedEditor && <button onClick={() => setRecordsOpen(true)}>{studyText("navHandHistory")}</button>}
            {practiceSource && !research && !isPracticeOrigin && (
              <a
                href={
                  "/hands?hand=" +
                  encodeURIComponent(practiceSource.handId) +
                  "&decision=" +
                  practiceSource.sequence
                }
              >
                {studyText("navBackToOriginalHand")}</a>
            )}
            <details className="study-secondary">
              <summary>{studyText("navMore")}</summary>
              <div className="study-secondary-menu">
                <UpdateActions />
                <button disabled={busy} onClick={() => void run(backup)}>
                  {studyText("navExportStudy")}</button>
              </div>
            </details>
          </StudyToolbar>
        </>
      )}
      <HandStudyContext value={handStudy} />
      <HandRecordsDrawer
        onLeaveStudy={stashEditor}
        open={recordsOpen}
        onClose={() => setRecordsOpen(false)}
      />
      {phase === "preflop" && (preferredPreflop || defaultPreflop) && (
        <PreflopStudy
          dataset={preflopDataset}
          onDataset={setPreflopDataset}
          onHandoff={(value) => {
            ++loadTicket.current;
            ++openTicket.current;
            loadingCase.current = "";
            pinnedCase.current = undefined;
            solutionId.current = "";
            setReportView(undefined);
            routeSession.current = null;
            researchRef.current = undefined;
            researchReady.current = true;
            setResearch(undefined);
            setPracticeSource(undefined);
            setStudy(undefined);
            studyId.current = null;
            sourceId.current = "";
            directPractice.current = false;
            setLinkedPractice(undefined);
            setPracticeEvent(undefined);
            setPracticeError("");
            selectedId.current = "";
            loaded.current = "";
            follow.current = undefined;
            setSelected(undefined);
            setSpec(undefined);
            setSolution(undefined);
            setSolutionSpec(undefined);
            setQuery(undefined);
            preflopSource.current = `${value.note} 来源 ${value.source.name} · ${value.source.blueprintHash} · 路径 ${value.path.join("/")}`;
            setDraft({
              ...initial,
              name: value.name,
              preflopSource: preflopSource.current,
              board: value.board.join(" "),
              pot: String(value.pot / 100),
              stack: String(value.stack / 100),
              model: "compressed",
              maxSeconds: "120",
              oop: rangeText(value.ranges[0]),
              ip: rangeText(value.ranges[1]),
            });
            setStudyName(value.name);
            dirty.current = true;
            setRangeContext((v) => v + 1);
            setPhase("postflop");
            setInputsCollapsed(false);
            setMessage("已带入双方翻前条件范围。翻后是独立研究，不计入评分。");
            replaceStudyLocation(null, "", "/solver/real?new=1");
          }}
        />
      )}
      <StudyDrawer
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        title={t("library")}
        surface="study-library"
        label={t("openPanel")}
        headerActions={<WorkbenchGuide />}
      >
        {!referenceOnly && referenceEntry && (
          <section className={s.fixedReferenceCard} data-surface="starter-reference" aria-label={t("rootAccess")}>
            <div>
              <strong>{t("examples")}</strong>
              <small>
                {studyTerm("只读 · 总 NashConv")} {(referenceEntry.quality * 100).toFixed(3)}%
              </small>
            </div>
            <a href={referenceEntry.url}>{studyTerm(referenceEntry.name)} ↗</a>
          </section>
        )}
        <StudyLibraryTabs
          openGpu={!practiceSource && !handStudy.handId ? (key) => {
            setLibraryOpen(false);
            showResident(key);
          } : undefined}
          onTemplate={loadTemplate}
          onPreset={(player, weights) => {
            update(player, rangeText(weights));
            setPhase("postflop");
            setInputsCollapsed(false);
            setLibraryOpen(false);
          }}
          sources={
            <>
              {" "}
              {(
                [
                  ["hu-v1", "HU 翻前参考 V1"],
                  ["hu-open-fold", "HU Open/Fold（无 Limp）"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => {
                    setPreflopDataset(id);
                    setPhase("preflop");
                    setLibraryOpen(false);
                  }}
                >
                  {studyTerm(label)}
                </button>
              ))}
            </>
          }
          saved={
            <>
              {" "}
              {!routeSession.current &&
                (!practiceSource || isPracticeOrigin) && (
                  <StudyLibraryPanel
                    current={study}
                    name={studyName}
                    onName={setStudyName}
                    onSave={saveStudy}
                    call={invoke}
                    onNew={() => {
                      location.href = "/solver/real";
                    }}
                  />
                )}
            </>
          }
          examples={
            <>
              {" "}
              <section
                className={s.examples}
                aria-label={studyTerm("研究案例")}
                hidden={!!practiceSource}
              >
                <strong>{studyTerm("研究案例")}</strong>
                {researchExamples.map((example, i) => (
                  <button
                    key={example.id}
                    disabled={busy}
                    onClick={() => loadExample(i)}
                  >
                    {studyTerm(example.name)}
                  </button>
                ))}
              </section>
            </>
          }
        />
      </StudyDrawer>
      <div
        hidden={
          phase !== "postflop" || (!!handStudy.handId && !handStudy.sessionId)
        }
        className="study-postflop"
      >
        {origin && (
          <details className={s.researchContext} data-surface="decision-context" aria-label={studyTerm("原决策与当前研究")}>
            <summary>
              原手与当前研究 ·{" "}
              {researchMode === "original" ? "原手固定参考" : "自定义假设"}
            </summary>
            <div className={s.actions}>
              <strong>
                第 {origin.facts.number} 手 · {streetNames[origin.facts.street]}{" "}
                ·{originActor} {origin.facts.heroPosition} · 第{" "}
                {origin.facts.heroDecisionOrdinal} 次决定
              </strong>
              <a
                href={returnToReview()}
                onClick={(event) => {
                  if (
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  void run(async () => {
                    await pendingSave.current?.();
                    await researchQueue.current;
                    if (blockedSave.current)
                      throw Error("请先处理研究分支冲突，避免丢失本地内容");
                    window.location.assign(returnToReview());
                  });
                }}
              >
                查看原手决定
              </a>
            </div>
            <div
              className={`${s.spotSummary} study-spot`}
              aria-label="研究局面摘要"
            >
              <Board cards={query?.node.board ?? origin.facts.board} small />
              <strong>
                底池{" "}
                {(
                  (query?.node.potBb ?? origin.facts.pot / 100) * evScale
                ).toFixed(2)}{" "}
                bb
              </strong>
              <span>
                {researchMode === "hypothesis"
                  ? "假设研究"
                  : atOriginal
                    ? "原决策节点"
                    : "探索其他线路"}
              </span>
              <span>
                关注手牌{" "}
                <ComboCards combo={hero || origin.facts.heroCards.join("")} />
              </span>
            </div>
            <details>
              <summary>当前位置与保存状态</summary>
              <p aria-label="当前研究位置">
                {origin.reportId
                  ? "报告版本已固定"
                  : "旧报告未记录版本；本次原决策与解已固定"}
                {origin.reportUpdated
                  ? `（${new Date(origin.reportUpdated).toLocaleString("zh-CN", { hour12: false })}）`
                  : ""}{" "}
                · 原报告求解起点：
                {streetNames[origin.facts.rootBoard.length - 2] ?? "未覆盖"} ·
                当前：
                {researchMode === "hypothesis"
                  ? "假设研究"
                  : atOriginal
                    ? "原决策节点"
                    : commonDepth === currentPath.length &&
                        currentPath.length < originalPath.length
                      ? "回看原线路"
                      : `正在探索另一条线路（共同前缀 ${commonDepth} 步）`}
                {query
                  ? ` · ${streetNames[query.node.board.length - 2]} · ${query.node.actor === null ? "发牌/终局" : query.node.actor === 0 ? "OOP 行动" : "IP 行动"}`
                  : nodeError
                    ? " · 读取失败，目标已保留"
                    : solution
                      ? " · 正在读取目标"
                      : researchMode === "hypothesis"
                        ? " · 假设尚无固定解"
                        : origin.original
                          ? " · 正在打开原固定解"
                          : " · 原决定未覆盖"}
              </p>
              <p>
                当前目标：{targetBoard || "尚未计算"} ·{" "}
                {pathLabels.at(-1) ?? "求解起点"}
              </p>
            </details>
            <div className={s.actions}>
              <button
                disabled={busy || !researchReady.current}
                onClick={() => void run(restoreOriginal)}
              >
                回到原决策节点
              </button>
              <button
                disabled={busy || !solution}
                onClick={() => {
                  setPath([]);
                  setTurnPath([]);
                  setPathLabels([]);
                  setOffset(0);
                }}
              >
                回到求解起点
              </button>
              {(researchRef.current?.hypothesis || alternatives.length > 0) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const target = researchRef.current?.hypothesis
                        ? researchRef.current
                        : await invoke<ResearchSession>("real_research_get", {
                            sessionId: alternatives[0].id,
                          });
                      await resumeHypothesis(target);
                    })
                  }
                >
                  继续已保存假设
                </button>
              )}
            </div>
            {alternatives.length > 0 && (
              <details>
                <summary>选择其他已保存假设</summary>
                {alternatives.map((item, index) => (
                  <button
                    key={item.id}
                    disabled={busy}
                    onClick={() =>
                      void run(async () =>
                        resumeHypothesis(
                          await invoke<ResearchSession>("real_research_get", {
                            sessionId: item.id,
                          }),
                        ),
                      )
                    }
                  >
                    {item.name} · 分支 {index + 1}
                  </button>
                ))}
              </details>
            )}
            {!origin.original && (
              <p>原决定尚无可定位的固定解；假设研究不会成为原手评分。</p>
            )}
            <details>
              <summary>原报告、原线路与固定引用</summary>
              <p>
                报告 {origin.reportId ?? "旧入口未固定报告版本"} · 来源{" "}
                {origin.referenceHash ?? "未指定"}
              </p>
              <p>
                {origin.original
                  ? readablePath(
                      origin.original.labels,
                      originalPath,
                      origin.facts.rootBoard,
                    ).join(" → ") || "原决策位于求解起点"
                  : "原决策尚未覆盖"}
              </p>
              <p>
                固定案例{" "}
                {origin.caseRef
                  ? `${origin.caseRef.id}@${origin.caseRef.version}`
                  : "无"}{" "}
                · 固定解 {origin.original?.solution.id ?? "无"}
              </p>
            </details>
            {researchConflict && (
              <div role="alert">
                <p>研究分支发生并发更新。本地内容已保留，请选择处理方式。</p>
                <button onClick={() => void run(copyLocalBranch)}>
                  复制为新分支
                </button>
                <button
                  onClick={() => {
                    try {
                      sessionStorage.removeItem(
                        draftKey(researchRef.current!.id),
                      );
                    } catch {
                      /* Explicit reload discards pending local edits. */
                    }
                    window.location.reload();
                  }}
                >
                  重新读取保存版本
                </button>
              </div>
            )}
          </details>
        )}
        {routeSession.current && !research && (
          <p role="status">{message || "正在恢复固定原决策与研究会话…"}</p>
        )}
        {practiceSource && !research && !isPracticeOrigin && (
          <p className={s.warning}>
            旧入口未固定报告版本；返回原手后可从指定报告重新进入。
          </p>
        )}
        {isPracticeOrigin && practiceError && (
          <p role="alert">
            原牌局来源未能读取：{practiceError}{" "}
            <a href={practiceBack}>返回练习</a>
          </p>
        )}
        {sourcePending && !practiceError && (
          <p role="status">正在核对原牌局与所选决策…</p>
        )}
        {isPracticeOrigin && practiceSource && practiceEvent && (
          <PracticeOriginStrip
            source={practiceSource}
            event={practiceEvent}
            back={practiceBack}
            onReference={
              fixedEditor && practiceSource.root?.heroPlayer !== undefined
                ? () => {
                    const source = practiceSource;
                    const root = source.root!;
                    const ranges = referenceRanges(
                      root.board,
                      source.snapshot.heroCards,
                      root.heroPlayer!,
                      "standard",
                    );
                    if (!draft.oop.trim()) update("oop", rangeText(ranges[0]));
                    if (!draft.ip.trim()) update("ip", rangeText(ranges[1]));
                    setMessage(
                      "已为留空一方填入参考假设。它不是原手真实范围，也未按翻前行动条件化。",
                    );
                  }
                : undefined
            }
            referenceDisabled={
              busy || (!!draft.oop.trim() && !!draft.ip.trim())
            }
          />
        )}
        {practiceSource && !isPracticeOrigin && (
          <details
            className={s.source}
            open={sourceExpanded}
            onToggle={(e) => setSourceExpanded(e.currentTarget.open)}
            data-surface="hand-source" aria-label={studyTerm("原手牌研究来源")}
          >
            <summary>原决策与研究笔记</summary>
            <div>
              <strong>
                来自第 {practiceSource.snapshot.number} 手 · 全手第{" "}
                {practiceSource.sequence + 1} 步行动前
              </strong>
              <span>
                {practiceSource.eligible
                  ? origin?.analysisTarget === "bot"
                    ? origin.original
                      ? "已带入原报告的固定Bot条件范围与结果；改变输入将形成独立假设。"
                      : "原报告采用Bot动作条件范围，当前决定尚无固定结果；可返回复盘查看覆盖状态，或明确设置新假设。未用标准范围自动补齐。"
                    : `以${(origin?.facts.rootBoard.length ?? practiceSource.root?.board.length) === 3 ? "翻牌" : (origin?.facts.rootBoard.length ?? practiceSource.root?.board.length) === 4 ? "转牌" : "河牌"}开始时为根；${practiceSource.caseRef ? "已带入固定研究范围与结果。" : practiceSource.root?.heroPlayer !== undefined ? rangeNotice : "旧来源未记录玩家映射，双方范围需要你设定。"}`
                  : "该节点暂不支持真实求解，可先保存研究问题。"}
              </span>
            </div>
            <details>
              <summary>原行动与分析边界</summary>
              <Board cards={practiceSource.snapshot.board} />
              <p>
                Hero{" "}
                <ComboCards
                  combo={practiceSource.snapshot.heroCards.join("")}
                />{" "}
                · 当时底池{" "}
                {practiceSource.snapshot.pot /
                  (practiceSource.snapshot.sng?.bigBlind ?? 100)}{" "}
                bb
              </p>
              <p>
                {practiceSource.snapshot.events
                  .map(
                    (a) =>
                      `座位 ${a.actor + 1} ${a.kind}${a.amount ? ` ${a.amount / (practiceSource.snapshot.sng?.bigBlind ?? 100)} bb` : ""}`,
                  )
                  .join(" → ") || "翻前首个决策"}
              </p>
              <p>
                两人局部模型，无抽水；原背景 {practiceSource.snapshot.players}{" "}
                人。
                {origin?.referenceHash && origin.original
                  ? "范围来自已接纳来源的原手条件化；翻后仍限声明行动树，不代表完整 GTO。"
                  : "输入范围属于局部研究假设，忽略弃牌私牌相关性；结果不代表整手或六人均衡。"}
              </p>
            </details>
            {practiceSource.snapshot.sng && (
              <p>
                原手牌金额按当手大盲 {practiceSource.snapshot.sng.bigBlind}{" "}
                筹码换算；策略、EV和权益曲线均按当手大盲显示。高级输入保留原求解金额单位，不改变原解。
              </p>
            )}
            <label>
              研究问题
              <textarea
                aria-label="研究问题"
                value={researchNote}
                rows={2}
                onChange={(e) => setResearchNote(e.target.value)}
              />
            </label>
            <div className={s.actions}>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const saved = await gameCall<ResearchSource>(
                      "game_study_note",
                      { studyId: practiceSource.id, note: researchNote },
                    );
                    setPracticeSource({
                      ...saved,
                      caseRef:
                        researchRef.current?.origin.caseRef ?? saved.caseRef,
                    });
                    setMessage("研究问题已保存");
                  })
                }
              >
                保存笔记
              </button>
              <a href="/solver/real">新建独立研究</a>
            </div>
          </details>
        )}
        {message && !fixedEditor && !(fisherCompact && message.startsWith("独立研究已保存")) && (
          <div
            className={`${s.notice}${fisherCompact ? (/研究档已写入|独立研究已保存|失败|错误|无法|不允许/.test(message) ? " hu-save-toast" : " hu-notice-offscreen") : ""}`}
            role="status"
          >
            {studyTerm(message)}
          </div>
        )}
        {nodeError && !fisherCompact && (
          <div className={s.notice} role="alert">
            {nodeError}
          </div>
        )}
        {queryLoading && !fisherCompact && (
          <p aria-live="polite">正在读取所选节点…</p>
        )}
        {(solution || research) && (
          <small
            className={fisherCompact ? "hu-sr-status" : undefined}
            data-surface="save-status" aria-label={studyTerm("研究位置保存状态")}
            aria-live="polite"
          >
            {studyTerm(browseStatus)}
          </small>
        )}
        <div
          className={`${s.layout} ${inputsCollapsed ? s.wide : ""}${fixedEditor ? " hu-editor-layout" : ""}`}
        >
          {conflict && !inputsCollapsed && (
            <div role="alert">
              <p>
                其他入口已保存新版本。当前草稿保留在此页，尚未覆盖任何版本。
                接收最新版本会替换当前草稿。
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const current = await saveCase(true);
                    await freeze(current);
                  })
                }
              >
                保留草稿另存局面并预检
              </button>
              {newerCase && (
                <button
                  type="button"
                  disabled={busy}
                  title="放弃此页未保存的改动"
                  onClick={() =>
                    void run(async () => {
                      const latest = await readCase(newerCase.ref);
                      dirty.current = false;
                      await adopt(latest);
                    })
                  }
                >
                  接收最新版本
                </button>
              )}
            </div>
          )}
          <StudyEditor
            studio={
              referenceOnly
                ? undefined
                : { onApply: applyStudioRanges, onLeave: stashEditor }
            }
            open={
              !inputsCollapsed &&
              !studyLoading.current &&
              !sourcePending &&
              phase === "postflop" &&
              (!handStudy.handId || !!handStudy.sessionId)
            }
            draft={draft}
            update={update}
            busy={busy || practiceSource?.eligible === false || sourcePending}
            rangeContext={JSON.stringify([
              rangeContext,
              selected?.ref.contentHash,
            ])}
            onClose={() => setInputsCollapsed(true)}
            onTemplate={loadTemplate}
            residentFlop={!practiceSource && !handStudy.handId && residentFlop}
            onOpenResident={showResident}
            onSave={() => void run(() => saveStudy(false))}
            onPreflight={() =>
              void run(async () => {
                const current = await saveCase();
                await freeze(current);
              })
            }
            onAnalyze={() => void run(analyze)}
            treeCheck={treeReady ? builtTree : undefined}
            independentFlopRoundLimit={independentFlopRoundLimit}
            preferCuda={preferCuda}
            setPreferCuda={setPreferCuda}
            message={message}
          />
          <section
            hidden={!inputsCollapsed}
            className={`${s.content} study-content`}
          >
            <details
              id={fisherCompact ? "hu-tools" : undefined}
              hidden={fisherCompact && !huToolsOpen}
              className={`${s.panel} study-jobs${fisherCompact ? " hu-tools-popup" : ""}`}
              open={
                fisherCompact
                  ? huToolsOpen
                  : !solution ||
                    currentJobs.some((j) =>
                      [
                        "queued",
                        "running",
                        "postprocessing",
                        "cancel_requested",
                      ].includes(j.status),
                    )
              }
            >
              <summary
                onClick={
                  fisherCompact
                    ? (e) => {
                        e.preventDefault();
                        setHuToolsOpen(false);
                      }
                    : undefined
                }
              >
                计算与结果
              </summary>

              {fisherCompact && (
                <div className="hu-tool-links">
                  <a href="/solver/real?new=1">新建研究</a>
                  <UpdateActions />
                  {canArchiveCpu && <button type="button" disabled={busy} onClick={()=>void run(saveArchive)}>
                    保存当前街 .rls
                  </button>}
                  {studyArchive?.source===archiveSource && (studyArchive.key ?
                    <a href={"/solver/real?offlineProfile=solutions&offlineStudy="+studyArchive.key}>{studyArchive.message}</a>
                    : <span role="status">{studyArchive.message}</span>)}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(backup)}
                  >
                    导出工作区备份
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHuToolsOpen(false);
                      huToolsTrigger.current?.focus();
                    }}
                  >
                    关闭
                  </button>
                  {practiceSource && !research && (
                    <a
                      href={
                        isPracticeOrigin
                          ? practiceBack
                          : "/hands?hand=" +
                            encodeURIComponent(practiceSource.handId) +
                            "&decision=" +
                            practiceSource.sequence
                      }
                    >
                      返回原手牌
                    </a>
                  )}
                  {solution && (
                    <details className="hu-tools-detail">
                      <summary>解的来源与能力</summary>
                      <p>
                        固定解 {solution.ref.id} ·{" "}
                        {solution.quality === "target-met"
                          ? "质量达标"
                          : "精度目标未达"}
                      </p>
                      <p>
                        转牌、河牌非终局可查询 EV
                        构成；可用手牌支持阻挡对照和打法分组。跨翻牌聚合与 EQR
                        只展示符合条件的已解样本。节点锁定未开放。
                      </p>
                      <p>
                        组合按当前节点条件概率计算，行动汇总按筛选后的范围加权。
                      </p>
                    </details>
                  )}
                </div>
              )}

              {!currentJobs.length && <p>还没有真实作业。</p>}
              {currentJobs
                .slice()
                .reverse()
                .map((j) => (
                  <div className={s.job} key={j.ref.id}>
                    <div>
                      <strong>{statuses[j.status]}</strong>
                      <small>
                        第 {j.attempt} 次尝试 · {j.iterations.toLocaleString()}{" "}
                        迭代{" "}
                        {j.exploitabilityBb !== null
                          ? `· 可利用性 ${j.exploitabilityBb.toFixed(6)} bb`
                          : ""}
                      </small>
                      {j.backend && (
                        <small>
                          实际后端：
                          {j.backend === "cuda" ? "CUDA（实验）" : "CPU"}
                        </small>
                      )}
                      {j.fallbackReason && <small>{j.fallbackReason}</small>}
                      {j.error && (
                        <p className={s.error}>
                          {/public node budget exceeded/i.test(j.error)
                            ? "行动树超过此 CPU 引擎的节点上限。请在「修改局面」中减少下注尺度或加注次数，再重新预检。延长时间无法扩大节点上限。"
                            : j.error}
                        </p>
                      )}
                    </div>
                    <div className={s.actions}>
                      {j.result && (
                        <button
                          onClick={() =>
                            void run(() => openSolution(j.result!.id))
                          }
                        >
                          打开真实解
                        </button>
                      )}
                      {["queued", "running", "cancel_requested"].includes(
                        j.status,
                      ) && (
                        <button
                          onClick={() =>
                            void run(async () => {
                              await invoke("real_analysis_cancel", {
                                jobId: j.ref.id,
                              });
                              setMessage("取消请求已处理，请以作业状态为准。");
                            })
                          }
                        >
                          取消
                        </button>
                      )}
                      {["failed", "interrupted", "cancelled"].includes(
                        j.status,
                      ) && (
                        <button
                          onClick={() =>
                            void run(async () => {
                              await invoke("real_analysis_retry", {
                                jobId: j.ref.id,
                              });
                              setMessage("已用原固定规格创建新尝试。");
                            })
                          }
                        >
                          按原规格重试
                        </button>
                      )}
                      {j.status === "failed" &&
                        /budget-exceeded:\s*time|wall-time budget exceeded/i.test(
                          j.error ?? "",
                        ) &&
                        (["extended", "preview"] as const)
                          .filter(
                            (mode) => mode === "extended" || j.iterations > 0,
                          )
                          .map((mode) => (
                            <button
                              key={mode}
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const next = await invoke<RealJob>(
                                    "real_analysis_retry",
                                    { jobId: j.ref.id, budgetMode: mode },
                                  );
                                  const caseHash = workspace?.specs.find(
                                    (s) => s.ref.id === j.spec.id,
                                  )?.situation.contentHash;
                                  if (
                                    caseHash &&
                                    selected?.ref.contentHash === caseHash
                                  )
                                    follow.current = {
                                      jobId: next.ref.id,
                                      caseHash,
                                    };
                                  setMessage(
                                    mode === "extended"
                                      ? "已用同一局面延长时间重算。"
                                      : "已按上次记录的轮数开始试算；未达目标的解会标注。",
                                  );
                                })
                              }
                            >
                              {mode === "extended"
                                ? "延长时间重试"
                                : `先给试算结果（最多 ${j.iterations} 轮）`}
                            </button>
                          ))}
                    </div>
                  </div>
                ))}
              <div className={s.actions}>
                {workspace?.solutions
                  .filter(
                    (m) =>
                      !practiceSource ||
                      (!!selected &&
                        workspace.specs.find((sp) => sp.ref.id === m.spec.id)
                          ?.situation.id === selected.ref.id),
                  )
                  .slice()
                  .reverse()
                  .map((m) => (
                    <button
                      key={m.ref.id}
                      onClick={() =>
                        void run(async () => {
                          if (researchRef.current) {
                            setResearchMode("hypothesis");

                            const target = await invoke<RealSpec>(
                              "artifact_inspect",
                              { artifactId: `${m.spec.id}@${m.spec.version}` },
                            );
                            dirty.current = false;
                            await adopt(await readCase(target.situation));
                          }
                          await openSolution(m.ref.id);
                        })
                      }
                    >
                      固定解 ·{" "}
                      {m.quality === "target-met" ? "达标" : "预算结束"} ·{" "}
                      {m.iterations} 次
                    </button>
                  ))}
              </div>
            </details>
            {showingDraft && (
              <p className={s.notice}>
                当前假设尚无匹配的固定结果；可回到原决策节点查看原报告结果。
              </p>
            )}
            {solution && !showingDraft && (
              <>
                {fisherLayout && (
                  <>
                    <HuResearchWorkbench
                      key={solution.ref.contentHash}
                      solution={solution}
                      rows={
                        query
                          ? matrixRows.map((row) => scaleEvRow(row, evScale))
                          : []
                      }
                      priorActionKey={loadPriorAction ? nodeKey : undefined}
                      loadPriorAction={loadPriorAction}
                      path={path}
                      turnPath={multiStreet ? turnPath : undefined}
                      pathLabels={readablePath(
                        pathLabels,
                        currentPath,
                        selected?.board ?? origin?.facts.rootBoard ?? [],
                      )}
                      player={player}
                      actor={query?.node.actor ?? null}
                      kind={
                        !query
                          ? "unavailable"
                          : query.node.terminal
                            ? "terminal"
                            : query.node.kind === "chance"
                              ? "chance"
                              : "decision"
                      }
                      board={query?.node.board ?? []}
                      pot={query ? query.node.potBb * evScale : null}
                      remainingStacksBb={
                        query?.node.remainingStacksBb
                          ? [
                              query.node.remainingStacksBb[0] * evScale,
                              query.node.remainingStacksBb[1] * evScale,
                            ]
                          : null
                      }
                      actions={query?.node.actions ?? []}
                      sizeContext={sizeContext}
                      evScale={evScale}
                      loading={
                        !nodeError && (!query || queryLoading || matrixLoading)
                      }
                      error={nodeError}
                      hero={hero}
                      metric={matrixMetric}
                      filters={
                        nodeFilters?.identity ===
                        filterIdentity(solution.ref, activePath, player)
                          ? nodeFilters.value
                          : undefined
                      }
                      onFilters={(value) =>
                        setNodeFilters({
                          identity: filterIdentity(
                            solution.ref,
                            activePath,
                            player,
                          ),
                          value,
                        })
                      }
                      onMetric={setMatrixMetric}
                      onPlayer={(next) => {
                        setPlayer(next);
                        setOffset(0);
                      }}
                      onInspect={setHero}
                      onRefresh={() => setQueryTick((n) => n + 1)}
                      branch={{
                        read: async (depth) => {
                          const prefix = currentPath.slice(0, depth);
                          const epoch = nodeEpoch.current;
                          const parent = await invoke<Query>(
                            multiStreet ? "real_turn_solution_query" : "real_solution_query",
                            {solutionId: solution.ref.id, path: prefix, player: 0, offset: 0, limit: 1, inRangeOnly: true},
                          );
                          if (nodeEpoch.current !== epoch || restricted.current ||
                              parent.solution.id !== solution.ref.id ||
                              parent.solution.contentHash !== solution.ref.contentHash ||
                              JSON.stringify(parent.node.path) !== JSON.stringify(prefix) ||
                              parent.node.actor === null || parent.node.terminal ||
                              parent.node.kind !== "decision") return;
                          return {actor:parent.node.actor,actions:parent.node.actions,
                            context:nodeActionSizeContext(solution.queryModel,parent.node,displayBlind)};
                        },
                        replace: (depth,index,actionText) => {
                          if (!query || queryLoading || matrixLoading || nodeError ||
                              depth < 0 || depth >= currentPath.length) return;
                          setQuery(undefined);
                          desiredSave.current = "";
                          setReportView(undefined);
                          if(multiStreet) setTurnPath([...turnPath.slice(0,depth),{kind:"action",index}]);
                          else setPath([...path.slice(0,depth),index]);
                          setPathLabels([...pathLabels.slice(0,depth),actionText]);
                          setOffset(0);
                        },
                      }}
                      onDepth={(depth) => {
                        if (depth === currentPath.length) return;
                        setQuery(undefined);
                        desiredSave.current = "";
                        setPath(path.slice(0, depth));
                        setTurnPath(turnPath.slice(0, depth));
                        setPathLabels(pathLabels.slice(0, depth));
                        setOffset(0);
                      }}
                      onContinue={(index) => {
                        if (
                          !query ||
                          query.node.kind !== "decision" ||
                          !query.node.actions[index]
                        )
                          return;
                        setQuery(undefined);
                        if (multiStreet)
                          setTurnPath([...turnPath, { kind: "action", index }]);
                        else setPath([...path, index]);
                        setPathLabels([
                          ...pathLabels,
                          nodeLabel(query.node.actions[index]),
                        ]);
                        setOffset(0);
                      }}
                      onReport={
                        multiStreet && query?.node.kind === "chance"
                          ? () =>
                              setReportView({
                                path: [...turnPath],
                                labels: [...pathLabels],
                                sort: "card",
                                descending: false,
                              })
                          : undefined
                      }
                      onAttribution={
                        multiStreet &&
                        query &&
                        !query.node.terminal &&
                        query.node.board.length >= 4
                          ? async (limit, actionIndex, riverCards) => {
                              const ask = (
                                path: TurnPath,
                                selectedCards?: string[],
                              ) =>
                                readAttributionPages((offset) =>
                                  invoke<HuAttribution>("real_ev_attribution", {
                                    solutionId: solution.ref.id,
                                    path,
                                    player,
                                    limit,
                                    offset,
                                    ...(selectedCards
                                      ? {
                                          riverCards: selectedCards,
                                          actionIndex,
                                        }
                                      : {}),
                                  }),
                                );
                              if (riverCards?.length)
                                return ask(turnPath, riverCards);
                              if (actionIndex === undefined)
                                return ask(turnPath);
                              const action = query.node.actions[actionIndex];
                              if (
                                query.node.actor !== player ||
                                !action ||
                                matrixLoading
                              )
                                throw Error(
                                  "请在范围加载完成后对当前行动方选择行动",
                                );
                              const path: TurnPath = [
                                ...turnPath,
                                { kind: "action", index: actionIndex },
                              ];
                              const child = await invoke<Query>(
                                "real_turn_solution_query",
                                {
                                  solutionId: solution.ref.id,
                                  player,
                                  path,
                                  limit: 1,
                                },
                              );
                              const matches =
                                path.length === child.node.path.length &&
                                path.every((step, i) => {
                                  const item = child.node.path[i];
                                  return (
                                    typeof item === "object" &&
                                    (step.kind === "action"
                                      ? item.kind === "action" &&
                                        item.index === step.index
                                      : item.kind === "deal" &&
                                        item.card === step.card)
                                  );
                                });
                              if (
                                child.solution.contentHash !==
                                  solution.ref.contentHash ||
                                !matches
                              )
                                throw Error("行动子节点与固定解身份不一致");
                              const result = child.node.terminal
                                ? undefined
                                : await ask(path);
                              const committedBb = child.node.terminal
                                ? 0
                                : child.node.investedBb[player] -
                                  query.node.investedBb[player];
                              return attributeFixedAction({
                                rootRows: matrixRows,
                                action,
                                actionIndex,
                                p: player,
                                solution: solution.ref,
                                limit,
                                child: result,
                                terminal: child.node.terminal,
                                committedBb,
                              });
                            }
                          : undefined
                      }
                      reportOpen={!!reportView}
                      crossFlopReport={
                        multiStreet &&
                        query?.node.kind === "decision" &&
                        query.node.board.length === 3 &&
                        turnPath.every((step) => step.kind === "action") ? (
                          referenceOnly ? (
                            <div className="hu-empty" role="note">
                              <strong>
                                {studyText("singleFlopAggregateUnavailable")}
                              </strong>
                              <p>{studyText("followLineToRunouts")}</p>
                            </div>
                          ) : (
                            <Suspense
                              fallback={
                                <p role="status">正在加载公共牌报告…</p>
                              }
                            >
                              <HuCrossFlopReport
                                key={
                                  solution.ref.contentHash +
                                  JSON.stringify(turnPath)
                                }
                                solution={solution}
                                evScale={evScale}
                                currentFlopPath={turnPath}
                                currentBoard={query.node.board}
                                call={invoke}
                              />
                            </Suspense>
                          )
                        ) : undefined
                      }
                      report={
                        reportView && multiStreet ? (
                          <ChanceReport
                            solution={solution}
                            bigBlind={displayBlind}
                            view={reportView}
                            onView={setReportView}
                            call={invoke}
                            onNavigate={(next, labels) => {
                              setQuery(undefined);
                              setReportView(undefined);
                              setTurnPath(next);
                              setPath([]);
                              setPathLabels(labels);
                              setOffset(0);
                            }}
                          />
                        ) : undefined
                      }
                      publicDeal={
                        multiStreet && query?.node.kind === "chance"
                          ? query.node.chanceCards?.map((c) => ({
                              card: c.card,
                              allowed:
                                c.probability !== null && c.probability > 0,
                              onPick: () => {
                                setQuery(undefined);
                                setTurnPath([
                                  ...turnPath,
                                  { kind: "deal", card: c.card },
                                ]);
                                setPathLabels([
                                  ...pathLabels,
                                  `${query.node.board.length === 3 ? "转牌" : "河牌"} ${c.card}`,
                                ]);
                                setOffset(0);
                              },
                            }))
                          : undefined
                      }
                      chance={
                        query?.node.kind === "chance" ? (
                          <section className={s.chance} data-surface="board-deals" aria-label={studyTerm("合法公共牌")}>
                            {query.node.chanceCards?.some(c => !c.probability) && (
                              <p className={s.muted}>— 缺少概率 · 0% 无法到达</p>
                            )}
                            <div className={s.chanceCards}>
                              {query.node.chanceCards?.map((c) => (
                                <button
                                  key={c.card}
                                  type="button"
                                  aria-label={`选择公共牌 ${c.card}`}
                                  disabled={
                                    c.probability === null ||
                                    c.probability === 0
                                  }
                                  onClick={() => {
                                    setQuery(undefined);
                                    setTurnPath([
                                      ...turnPath,
                                      { kind: "deal", card: c.card },
                                    ]);
                                    setPathLabels([
                                      ...pathLabels,
                                      `${query.node.board.length === 3 ? "转牌" : "河牌"} ${c.card}`,
                                    ]);
                                    setOffset(0);
                                  }}
                                >
                                  <Board cards={[c.card]} />
                                  <small>{pct(c.probability)}</small>
                                </button>
                              ))}
                            </div>
                          </section>
                        ) : undefined
                      }
                    />
                  </>
                )}

                {!fisherLayout && (
                  <section className={`${s.panel} study-result-panel`}>
                    <div className={s.sectionHead}>
                      <h2>策略研究</h2>
                    </div>
                    {(dirty.current ||
                      (selected &&
                        solutionSpec &&
                        selected.ref.contentHash !==
                          solutionSpec.situation.contentHash)) && (
                      <p className={s.warning}>
                        当前局面或范围与此固定解不同。这里保留旧输入的真实解；请用新规格重新分析，不会把旧值套到新输入。
                      </p>
                    )}
                    <details>
                      <summary>
                        计算质量与模型范围 ·{" "}
                        {solution.quality === "target-met"
                          ? "质量达标"
                          : "精度未达标"}
                      </summary>
                      <p
                        className={
                          solution.quality === "target-met"
                            ? s.muted
                            : s.warning
                        }
                      >
                        {" "}
                        {solution.quality === "target-met"
                          ? "质量目标达标"
                          : "质量目标未达到"}{" "}
                        ·{" "}
                        {solution.metricDefinition.quality ===
                        "fixed-public-prefix-half-constrained-nashconv"
                          ? "固定公共前缀下的约束 NashConv"
                          : "NashConv"}{" "}
                        {(solution.nashConvBb * evScale).toFixed(6)} bb
                      </p>
                      {solution.gpuExecution && (
                        <p>
                          实际 CUDA（实验） · {solution.gpuExecution.device} ·
                          FP32
                        </p>
                      )}
                      {solution.cpuExecution && (
                        <p>
                          实际 CPU · {solution.cpuExecution.threads} 线程 ·{" "}
                          {solution.cpuExecution.backendId ===
                          "upstream-dcfr-cpu-rayon/1"
                            ? "并行"
                            : "单线程"}
                        </p>
                      )}
                    </details>
                    {research && (
                      <NodePath
                        rootLabel={
                          origin?.original && originalPath.length === 0
                            ? "求解起点（原决策）"
                            : "求解起点"
                        }
                        labels={readablePath(
                          pathLabels,
                          currentPath,
                          selected?.board ?? origin?.facts.rootBoard ?? [],
                        ).map((text, i) =>
                          researchMode === "original" &&
                          commonDepth > i &&
                          i + 1 === originalPath.length
                            ? `${text}（原决策）`
                            : text,
                        )}
                        onSelect={(depth) => {
                          setBrowseStatus("正在保存研究位置与草稿…");
                          desiredSave.current = "";
                          setPath(path.slice(0, depth));
                          setTurnPath(turnPath.slice(0, depth));
                          setPathLabels(pathLabels.slice(0, depth));
                          setOffset(0);
                        }}
                      />
                    )}
                    {query && (
                      <div className="study-node-nav">
                        <div className={`${s.spotSummary} study-spot`}>
                          <Board cards={query.node.board} />
                          <strong>
                            底池 {(query.node.potBb * evScale).toFixed(2)} bb
                          </strong>
                          <span>
                            {query.node.kind === "decision"
                              ? `${query.node.actor === 0 ? "OOP" : "IP"} 行动`
                              : query.node.kind === "chance"
                                ? "选择下一张公共牌"
                                : "终局"}
                          </span>
                        </div>
                        <div className={s.actions}>
                          <button
                            aria-pressed={player === 0}
                            onClick={() => {
                              setPlayer(0);
                              setOffset(0);
                            }}
                          >
                            OOP
                          </button>
                          <button
                            aria-pressed={player === 1}
                            onClick={() => {
                              setPlayer(1);
                              setOffset(0);
                            }}
                          >
                            IP
                          </button>
                          {!research && (
                            <button
                              onClick={() => {
                                setPath([]);
                                setTurnPath([]);
                                setPathLabels([]);
                                setOffset(0);
                              }}
                            >
                              回到根节点
                            </button>
                          )}
                          {query.node.path.length > 0 && (
                            <button
                              onClick={() => {
                                setPath(path.slice(0, -1));
                                setTurnPath(turnPath.slice(0, -1));
                                setPathLabels(pathLabels.slice(0, -1));
                                setOffset(0);
                              }}
                            >
                              上一步
                            </button>
                          )}
                        </div>
                        {!research && (
                          <NodePath
                            labels={
                              research
                                ? readablePath(
                                    pathLabels,
                                    currentPath,
                                    solutionSpec
                                      ? (selected?.board ??
                                          origin?.facts.rootBoard ??
                                          [])
                                      : (origin?.facts.rootBoard ?? []),
                                  )
                                : pathLabels
                            }
                            onSelect={(depth) => {
                              setPath(path.slice(0, depth));
                              setTurnPath(turnPath.slice(0, depth));
                              setPathLabels(pathLabels.slice(0, depth));
                              setOffset(0);
                            }}
                          />
                        )}
                        <p className="study-node-description">
                          {query.node.terminal
                            ? query.node.board.length === 4 &&
                              query.node.investedBb[0] ===
                                query.node.investedBb[1]
                              ? "终局 · 已全下，后续河牌已枚举计入价值"
                              : "终局"
                            : query.node.kind === "chance"
                              ? "选择下一张公共牌"
                              : query.node.actor === 0
                                ? "OOP 行动"
                                : "IP 行动"}{" "}
                          · 底池 {(query.node.potBb * evScale).toFixed(2)} bb
                        </p>
                        {query.node.kind === "chance" && (
                          <section
                            aria-label={
                              query.node.board.length === 3
                                ? "合法转牌"
                                : "合法河牌"
                            }
                            className={s.chance}
                          >
                            <p className={s.muted}>
                              概率按双方兼容私牌和当前路径计算。—
                              表示路径不可达，0% 表示该发牌在当前范围中不可能。
                            </p>
                            <button
                              onClick={() =>
                                setReportView({
                                  path: [...turnPath],
                                  labels: [...pathLabels],
                                  sort: "card",
                                  descending: false,
                                })
                              }
                            >
                              打开同解公牌报告
                            </button>
                            <div className={s.chanceCards}>
                              {query.node.chanceCards?.map((c) => (
                                <button
                                  key={c.card}
                                  aria-label={`${query.node.board.length === 3 ? "转牌" : "河牌"} ${c.card}`}
                                  disabled={
                                    c.probability === null ||
                                    c.probability === 0
                                  }
                                  onClick={() => {
                                    setQuery(undefined);
                                    setTurnPath([
                                      ...turnPath,
                                      { kind: "deal", card: c.card },
                                    ]);
                                    setPathLabels([
                                      ...pathLabels,
                                      `${query.node.board.length === 3 ? "转牌" : "河牌"} ${c.card}`,
                                    ]);
                                    setOffset(0);
                                  }}
                                >
                                  <Board cards={[c.card]} />
                                  <small>{pct(c.probability)}</small>
                                </button>
                              ))}
                            </div>
                          </section>
                        )}
                      </div>
                    )}
                    <button
                      className="study-refresh"
                      onClick={() => setQueryTick((t) => t + 1)}
                    >
                      重新读取节点
                    </button>
                    <ResearchWorkbench
                      reportView={reportView}
                      reportContent={
                        reportView &&
                        solution &&
                        usesTurnPath(solution.queryModel) && (
                          <ChanceReport
                            bigBlind={displayBlind}
                            solution={solution}
                            view={reportView}
                            onView={setReportView}
                            call={invoke}
                            onNavigate={(next, labels) => {
                              setQuery(undefined);
                              setTurnPath(next);
                              setPath([]);
                              setPathLabels(labels);
                              setOffset(0);
                            }}
                          />
                        )
                      }
                      evScale={evScale}
                      rows={matrixRows.map((row) => scaleEvRow(row, evScale))}
                      classes={aggregate?.classes ?? []}
                      actions={query?.node.actions ?? []}
                      sizeContext={sizeContext}
                      heroRow={
                        heroRow ? scaleEvRow(heroRow, evScale) : undefined
                      }
                      hero={hero}
                      player={player}
                      solutionId={solution.ref.id}
                      path={path}
                      turnPath={turnPath}
                      board={
                        query?.node.board ?? [
                          ...(selected?.board ?? origin?.facts.rootBoard ?? []),
                          ...turnPath.flatMap((step) =>
                            step.kind === "deal" ? [step.card] : [],
                          ),
                        ]
                      }
                      loading={queryLoading || matrixLoading}
                      error={nodeError}
                      metric={matrixMetric}
                      filters={
                        nodeFilters?.identity ===
                        filterIdentity(solution.ref, activePath, player)
                          ? nodeFilters.value
                          : undefined
                      }
                      onFilters={(value) =>
                        setNodeFilters({
                          identity: filterIdentity(
                            solution.ref,
                            activePath,
                            player,
                          ),
                          value,
                        })
                      }
                      onContinue={
                        query?.node.actor !== null
                          ? (index) => {
                              setQuery(undefined);
                              if (usesTurnPath(solution.queryModel))
                                setTurnPath([
                                  ...turnPath,
                                  { kind: "action", index },
                                ]);
                              else setPath([...path, index]);
                              setPathLabels([
                                ...pathLabels,
                                nodeLabel(query!.node.actions[index]),
                              ]);
                              setOffset(0);
                            }
                          : undefined
                      }
                      onSelectRangeCombo={(nextPlayer, combo) => {
                        setPlayer(nextPlayer);
                        setHero(combo);
                      }}
                      onMetric={setMatrixMetric}
                      onInspect={setHero}
                      pathLabels={pathLabels}
                      nodeReady={!!query}
                      onNavigatePath={(target) => {
                        setQuery(undefined);
                        setBrowseStatus("正在读取所选街道的固定节点…");
                        desiredSave.current = "";
                        setPath([...target.path]);
                        setTurnPath(
                          target.turnPath ? [...target.turnPath] : [],
                        );
                        setPathLabels([...target.labels]);
                        setOffset(0);
                      }}
                    />
                    <CardSlots
                      label="关注手牌"
                      cards={hero.match(/.{2}/g) ?? []}
                      count={2}
                      dead={query?.node.board ?? []}
                      onChange={(cards) => setHero(cards.join(""))}
                    />
                    <details>
                      <summary>手牌代码输入</summary>
                      <label>
                        Hero 具体组合
                        <input
                          aria-label="Hero 具体组合"
                          value={hero}
                          onChange={(e) => setHero(e.target.value)}
                        />
                      </label>
                    </details>
                    <p className={s.muted}>
                      EV 以当前引擎节点为原点，历史投入视为沉没；终局 EV
                      包含未跟注返还，无抽水。组合比例在兼容私牌与当前路径上条件化，不是从根到达概率。
                    </p>
                    {!queryLoading && query && heroRow?.allocation && (
                      <details>
                        <summary>精确行动数值</summary>{" "}
                        <table aria-label="Hero 行动比较">
                          <thead>
                            <tr>
                              <th>行动</th>
                              <th>频率</th>
                              <th>行动 EV</th>
                            </tr>
                          </thead>
                          <tbody>
                            {heroRow.allocation.map((f, i) => (
                              <tr key={i}>
                                <td>
                                  {nodeLabel(query?.node.actions[i] ?? "")}
                                </td>
                                <td>{formatStrategyProbability(f,{digits:2})}</td>
                                <td>
                                  {bb(
                                    heroRow.actionEvBb?.[i] === undefined
                                      ? null
                                      : heroRow.actionEvBb[i] * evScale,
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                    )}
                    <details open={!!hand}>
                      <summary>组合明细与派生范围</summary>
                      <div className={s.actions}>
                        <button
                          onClick={() => {
                            setHand("");
                            setOffset(0);
                          }}
                        >
                          全部组合
                        </button>
                        <button
                          onClick={() => {
                            setShowAll(!showAll);
                            setOffset(0);
                          }}
                        >
                          {showAll ? "只看输入范围" : "显示全部 1,326 组合"}
                        </button>
                        {query?.items.some(r=>projectConditionalFrequency(r.allocation,query.node.actions.length).projected)&&<button type="button" aria-pressed={rawConditional} onClick={()=>setRawConditionalFrequencies(!rawConditional)}>{rawConditional?"淡化近零":"显示近零原值"}</button>}
                        {aggregate?.frequencies.map((a) => (
                          <span className={s.stat} key={a.action}>
                            {nodeLabel(a.action)} {formatStrategyProbability(a.frequency,{digits:2})}
                          </span>
                        ))}
                      </div>
                      <div
                        className={s.tableWrap}
                        role="region"
                        aria-label="具体组合表"
                      >
                        <table>
                          <thead>
                            <tr>
                              <th>具体组合</th>
                              <th>输入 / 路径权重</th>
                              <th>条件占比</th>
                              <th>权益</th>
                              <th>EV</th>
                              <th>动作频率</th>
                            </tr>
                          </thead>
                          <tbody>
                            {query?.items.map((r) => (
                              <tr
                                key={r.combo}
                                onClick={() => setHero(r.combo)}
                              >
                                <td>
                                  <ComboCards combo={r.combo} />
                                </td>
                                <td>
                                  {pct(r.inputWeight)} / {pct(r.ownReachWeight)}
                                </td>
                                <td>{pct(r.conditionalProbability)}</td>
                                <td>{formatStrategyProbability(r.equity,{digits:2})}</td>
                                <td>
                                  {bb(
                                    r.evBb === null ? null : r.evBb * evScale,
                                  )}
                                </td>
                                <td>
                                  {r.allocation
                                    ? r.allocation
                                        .map(
                                          (_, i) =>
                                            `${nodeLabel(query.node.actions[i])} ${conditionalFrequencyLabel(projectConditionalFrequency(r.allocation,query.node.actions.length,rawConditional),i,2)}`,
                                        )
                                        .join(" / ")
                                    : r.availability === "dead"
                                      ? "牌面冲突"
                                      : r.availability === "unreachable"
                                        ? "不可达"
                                        : r.availability ===
                                            "outside-input-range"
                                          ? "不在输入范围"
                                          : "该玩家当前不行动"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className={s.actions}>
                        <button
                          disabled={offset === 0}
                          onClick={() => setOffset(Math.max(0, offset - 30))}
                        >
                          上一页
                        </button>
                        <span>
                          {offset + 1}–
                          {Math.min(offset + 30, query?.total ?? 0)} /{" "}
                          {query?.total ?? 0}
                        </span>
                        <button
                          disabled={query?.nextOffset === null}
                          onClick={() => setOffset(query?.nextOffset ?? 0)}
                        >
                          下一页
                        </button>
                        {query &&
                          !multiStreet &&
                          !query.node.terminal &&
                          query.node.actions.map((action, index) => (
                            <button
                              key={action}
                              onClick={() =>
                                void run(async () => {
                                  const r = await invoke<{ ref: Ref }>(
                                    "real_range_derive",
                                    {
                                      solutionId: solution.ref.id,
                                      path,
                                      action: index,
                                    },
                                  );
                                  setMessage(
                                    `已沿固定行动保存派生范围 ${r.ref.id}；来源与原解保留，编辑它会创建新假设。`,
                                  );
                                })
                              }
                            >
                              保存{nodeLabel(action)}后的范围
                            </button>
                          ))}
                      </div>
                    </details>
                    <details>
                      <summary>固定来源与计算说明</summary>
                      <p>
                        解 {solution.ref.id} · 规格 {solution.spec.id}
                      </p>
                      <p>
                        完整引擎提交 {solution.engineCommit} ·{" "}
                        {solution.algorithm}
                      </p>
                      <p>二进制 {solution.binaryHash}</p>
                      {solutionSpec && (
                        <p>
                          固定局面 v{solutionSpec.situation.version} · OOP 范围
                          v{solutionSpec.ranges[0].version} / IP 范围 v
                          {solutionSpec.ranges[1].version} · 下注树{" "}
                          {solutionSpec.treeHash}
                        </p>
                      )}
                      <p>
                        本地原生解、节点制品与输入均随工作区备份保存。此解只属于给定范围与受限下注树，不代表整体扑克
                        GTO 或六人均衡。
                      </p>
                    </details>
                  </section>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
