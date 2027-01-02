import { isSetupEnglish, setupDiagnostic, setupCatalogLabel, setupLabel } from "../../i18n/study-setup";
import { useProductLocale } from "../../i18n/product-locale";
import { StudioPositionPresets } from "./StudioPositionPresets";
import { StudioLineImport } from "./StudioLineImport";
import { prepareCallFit, prepareTuning } from "./studio-adjustment";
import { useWorkspaceFit } from "./studio-workspace-fit";
import { ScrubSlider } from "../../shared/ScrubSlider";
import { useMemo, useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { RangeWeights } from "../study/domain";
import type { StudyDraft } from "./study-draft";
import { RangeScenarios } from "./RangeScenarios";
import { hasSnapshot } from "./studio-favorites";
import { draftFromScene, lineFromScene, sceneFromLine, studyLine, type BoundLine } from "./studio-handoff";
import type { SceneStep } from "./studio-scene";
import { RangeInput } from "./RangeInput";
import { amount } from "./RangeBuilderControls";
import { generateRange, weightedCombos } from "./range-builder-model";
import { RangeDecisionEditor } from "./RangeDecisionEditor";
import { HuReferenceButton } from "./HuReference";
import { SixmaxStudy } from "./SixmaxStudy";
import { lineDecision, type DecisionRequest } from "./studio-decision-plan";
import { sceneError } from "./studio-scene";
import { rangeRevision, rememberTargets, resizeLine, restoreTargets, type RangeRevision } from "./studio-automatic";
import { automaticDecision, type AutomaticTarget, basisMass, commitReactionSplit, continuingRange, editConditional, profileAllocation, profileExample, profileVersion, reactionSlots, type ReactionSplit } from "./range-studio-profile";
import {
  capacity,
  editSlot,
  prepareInterpolation,
  type Slot,
} from "./studio-line";
import {
  coverage,
  lines,
  lineKeys,
  readStudioDraft,
  saveStudioDraft,
  studioFileText,
  readStudioFile,
  slots,
  sixSeats,
  type SixSeat,
  type Pair,
  pairKey,
  lastPairKey,
  readPair,
  positionNames,
  tableFor,
  describeLine,
  path,
  transfer,
  type StudioData,
} from "./studio-session";
import {
  foldedBlinds,
  preflopSeatRoles,
  readPreflopTableContext,
} from "./preflop-table-context";
import s from "./RangeStudio.module.css";
import { studioModelContext, profilePreferences, updateProfilePreferences } from "./studio-profile-settings";

const tr = (zh: string, en: string) => isSetupEnglish() ? en : zh;
const noBoard: string[] = [];
const packKey = "riverline.rangeStudio.imported.v1";
function readLibrary() {
  try {
    const text = sessionStorage.getItem(packKey);
    if (text) return readStudioFile(text);
  } catch {
    // The selected line is restored independently from its local draft.
  }
  return undefined;
}
function freshStudio(pair?: Pair): StudioData {
  return {
    pair,
    ranges: { open: {}, call: {}, three: {}, defend: {}, four: {}, last: {} },
    sizes: { stack: "", open: "", three: "", four: "" },
    anchors: {},
    slot: "open",
  };
}
function restore(pair?: Pair) {
  try {
    const data = restoreTargets(readStudioDraft(localStorage, pair) ?? freshStudio(pair));
    // Return an untouched sizing draft to the first action. Once a range or
    // explicit target exists, its selected branch also determines the study.
    const empty = !data.automatic && !data.profiles && !Object.keys(data.anchors).length &&
      lineKeys.every((k) => Object.keys(data.ranges[k]).length === 0);
    return { data: empty ? { ...data, slot: "open" as const } : data, broken: false };
  } catch {
    return { data: freshStudio(pair), broken: true };
  }
}
function lastPair() {
  try {
    return readPair(localStorage.getItem(lastPairKey));
  } catch {
    return undefined;
  }
}
function initialPair(text: string | undefined): Pair | undefined {
  if (text === undefined) return lastPair();
  const context = readPreflopTableContext(text);
  if (context?.table !== "6max") return;
  const seats = sixSeats.filter((s) => context.seats.includes(s));
  return [seats[0], seats[1]];
}
const groups: Slot[][] = [
  ["open"],
  ["call", "three"],
  ["defend", "four"],
  ["last"],
];
const percent = (v: number) => amount(v, 3) + "%";
const other: Partial<Record<Slot, Slot>> = {
  three: "call",
  call: "three",
  defend: "four",
  four: "defend",
};
function summary(data: StudioData) {
  try {
    return { draft: transfer(data, slots[data.slot][1]), error: "" };
  } catch (e) {
    return {
      draft: undefined,
      error: e instanceof Error ? e.message : setupLabel("请检查范围与金额"),
    };
  }
}
export type StudioRangeSetup = Pick<
  StudyDraft,
  "oop" | "ip" | "preflopSource" | "preflopTableContext"
> & Partial<Pick<StudyDraft,"pot"|"stack">>;

/** Range-only transfer must leave the study's public inputs intact. */
export function studioSetup(next:StudyDraft,amounts:boolean):StudioRangeSetup{
  const {oop,ip,preflopSource,preflopTableContext,pot,stack}=next;
  return {oop,ip,preflopSource,preflopTableContext,...(amounts?{pot,stack}:{})};
}

type StudioConfiguration = {
  tableContext: string;
  draft: StudyDraft;
  onLeave: () => void;
  onApply: (ranges: StudioRangeSetup) => void;
  active?: boolean;
};

export function RangeStudio({ configuration }: { configuration?: StudioConfiguration }) {
  return configuration ? <StudyLine configuration={configuration} /> : <LineWorkspace />;
}

// Study drafts and the separate browser scratchpad are independent. Opening
// a saved study never writes to, or falls back to, another line for that pair.
function StudyLine({ configuration }: { configuration: StudioConfiguration }) {
  useProductLocale();
  const { draft, active = true } = configuration;
  const { pot, stack, oop, ip, preflopTableContext, preflopSource } = draft;
  const [result, setResult] = useState<{ bound?: BoundLine; warning?: string; scene?: boolean }>();
  useEffect(() => {
    let live = true;
    setResult(undefined);
    const source = { pot, stack, oop, ip, preflopTableContext, preflopSource };
    const context = readPreflopTableContext(preflopTableContext);
    if (!hasSnapshot(preflopSource)) {
      setResult({
        scene: context?.table === "9max",
        warning: oop || ip ? tr(
          "当前两席未记录完整翻前分支。新行动线从空白开始，原两席保留到应用时。",
          "No recorded sibling actions. The new line starts empty. Existing ranges stay until you apply.",
        ) : undefined,
      });
      return;
    }
    void studyLine(source).then(bound => {
      if (live) setResult({bound});
    }).catch(error => {
      if (live) setResult({ scene: true, warning: sceneError(error) });
    });
    return () => { live = false; };
  }, [pot, stack, oop, ip, preflopTableContext, preflopSource]);
  if (!result) return <p role="status">{tr("正在核对行动历史与范围…", "Checking action history and ranges…")}</p>;
  if (result.scene) return (
    <section className={s.bound} aria-label={tr("已保存的行动线", "Saved line")}>
      <h3>{tr("用当前场景编辑", "Edit the current scene")}</h3>
      <p>{result.warning ?? sceneError(Error("range-line-unsupported"))}</p>
      {active && <RangeScenarios draft={draft} startOpen onApply={(next,amounts) => configuration.onApply(studioSetup(next,amounts))}/>}
      <button type="button" onClick={() => setResult({})}>
        {tr("另起空白 HU / 六人桌行动线", "Start a separate blank HU / 6-max line")}
      </button>
    </section>
  );
  return <LineWorkspace configuration={configuration} initial={result.bound} warning={result.warning} />;
}

function LineWorkspace({ configuration, initial, warning }: {
  configuration?: StudioConfiguration;
  initial?: BoundLine;
  warning?: string;
}) {
  // setupLabel reads the shared locale; subscribe this standalone workspace.
  useProductLocale();
  const picker = useRef<HTMLInputElement>(null);
  const fitGuide = useRef<HTMLDialogElement>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const [joint, setJoint] = useState(false);
  const [huStudy, setHuStudy] = useState(false);
  const [sixStudy, setSixStudy] = useState(false);
  const [isPreview, setPreview] = useState(false);
  const [incoming, setIncoming] = useState<StudioData[]>();
  const [library, setLibrary] = useState<StudioData[] | undefined>(readLibrary);
  const navigate = useNavigate();
  const [start] = useState(() =>
    configuration ? { data: initial?.data ?? freshStudio(initialPair(configuration.tableContext)), broken: false } : restore(initialPair(undefined)),
  );
  const drafts = useRef(new Map<string, StudioData>());
  const [bound, setBound] = useState(initial);
  const [sending, setSending] = useState(false);
  const [broken, setBroken] = useState(start.broken);
  const lastSix = useRef<Pair>(start.data.pair ?? ["BTN", "BB"]);
  const [data, setData] = useState(start.data);
  const [saveIssue, setSaveIssue] = useState<"line" | "seat" | "">("");
  const [keepConditional, setKeepConditional] = useState(false);
  const [redistribute, setRedistribute] = useState(false),
    [mixed, setMixed] = useState(false);
  const [past, setPast] = useState<RangeRevision[]>([]),
    [future, setFuture] = useState<RangeRevision[]>([]);
  const [note, setNote] = useState(warning ?? ""),
    [anchorTarget, setAnchorTarget] = useState<number>();
  const { ranges: r, sizes, slot } = data;
  const [rawAction, end] = slots[slot];
  const action = setupCatalogLabel(rawAction);
  const { pair } = data;
  function checkpoint() {
    setPast([...past.slice(-49), rangeRevision(data)]);
    setFuture([]);
  }
  const names = positionNames(pair),
    seat = names[slot];
  const context = tableFor(pair, end);
  const roles = preflopSeatRoles(context);
  const roleName = (p: string) => (p === "BTN/SB" ? "SB" : p);
  const node = reactionSlots(slot);
  const locked = node && data.automatic?.[node.call]?.locks;
  const actor = seat + (node?.call === "call" ? tr(" 面对开池", " vs open") : tr(" 面对 3-bet", " vs 3-bet"));
  const blocked = sending || joint || huStudy || sixStudy || isPreview || anchorTarget !== undefined || !!incoming;
  function replaceLine(next: StudioData, invalid = false, step?: SceneStep) {
    setFitRequest(0);
    const restored = restoreTargets(next);
    setBound(step ? { data: restored, step, rangesOnly: false } : undefined);
    setData(restored);
    setPast([]);
    setFuture([]);
    setMixed(false);
    setBroken(invalid);
    setSaveIssue("");
    setIncoming(undefined);
    setAnchorTarget(undefined);
    setRedistribute(false);
    setKeepConditional(false);
    setNote("");
    if (next.pair) lastSix.current = next.pair;
  }
  function switchPair(pair?: Pair) {
    if (saveIssue === "line" && !window.confirm(tr(
      "当前行动线未保存。切换会丢失更改，仍要切换吗？",
      "Switching seats will discard the unsaved line. Continue?",
    ))) return;
    if (configuration) replaceLine(drafts.current.get(pairKey(pair)) ?? freshStudio(pair));
    else {
      const next = restore(pair);
      replaceLine(next.data, next.broken);
    }
  }
  const weights = r[slot],
    sibling = other[slot];
  const anchors = data.anchors[slot] ?? [];
  const limit = useMemo(
    () => capacity(r, slot, redistribute),
    [r, slot, redistribute],
  );
  const { draft, error } = useMemo(() => summary(data), [data]);
  const workspace = useWorkspaceFit(data);
  const fitSlot =
    slot === "open"
      ? "call"
      : slot === "three"
        ? "defend"
        : slot === "four"
          ? "last"
          : slot;
  const packFit = useMemo(
    () =>
      !redistribute
        ? prepareCallFit(library, {
            pair,
            reference: data.reference,
            sizes,
            slot: fitSlot,
          })
        : undefined,
    [redistribute, library, pair, data.reference, sizes, fitSlot],
  );
  const fit =
    packFit ??
    (!redistribute && fitSlot === "call" ? workspace.fit : undefined);
  const fitReason =
    !pair || pair[1] !== "BB" || Number(sizes.stack) !== 100
      ? setupLabel("请选择六人桌、100 bb，并将应对位置设为 BB。")
      : redistribute
        ? setupLabel("请先关闭「允许重分配」，再预览跟注拟合。")
        : fit
          ? setupLabel("将按其他开池位的 ") +
            fit.samples +
            setupLabel(" 条行动线预览。应用前不会更改范围。")
          : workspace.loading && fitSlot === "call"
            ? setupLabel("正在读取工作区的跟注和 3-bet 预设…")
            : workspace.failed && fitSlot === "call"
              ? setupLabel("工作区预设读取失败。请检查本机服务或导入行动线包。")
              : data.reference === "工作区位置预设" && fitSlot === "call"
                ? setupLabel("需匹配开池和 3-bet 尺度，且至少有三个其他开池位对 BB 的同源跟注和 3-bet 预设。")
                : setupLabel("请导入同来源的 100 bb 六人桌范围包并使用原尺度。需有至少三个其他开池位对 BB 的完整样本。");
  const tune = useMemo(
    () => (isPreview ? prepareTuning(weights, limit) : undefined),
    [isPreview, weights, limit],
  );
  const base =
    slot === "last"
      ? r.three
      : slot === "four" || slot === "defend"
        ? r.open
        : undefined;
  const parent = base ? weightedCombos(base) : 1326;
  const call =
    slot === "open"
      ? {}
      : slot === "last"
        ? r.last
        : slot === "three" || slot === "call"
          ? r.call
          : r.defend;
  const raise =
    slot === "open"
      ? r.open
      : slot === "last"
        ? {}
        : slot === "three" || slot === "call"
          ? r.three
          : r.four;
  const callPct = parent ? (100 * weightedCombos(call)) / parent : 0,
    raisePct = parent ? (100 * weightedCombos(raise)) / parent : 0;
  // A fixed flat may intentionally leave premiums outside both branches.
  const partial = !!data.reference || slot === "last" || !!node && (
    !callPct || !raisePct || data.automatic?.[node.call]?.call?.frontPct !== undefined
  );
  const onLine = path[slot];
  const upstream = useMemo(() => capacity(r, slot, true), [r, slot]);
  const splitSource = useMemo(() => continuingRange(r, slot), [r, slot]);
  function linkedPreferences(raise: AutomaticTarget) {
    // A restored decision carries its own intent even without local profiles.
    const saved = node && data.automatic?.[node.call]?.preferences;
    return saved ?? profilePreferences(data.profiles, data, raise.shape === "polar" ? "reaction:polar" : "reaction:linear");
  }
  function applyReaction(split: ReactionSplit, targets?: { call: AutomaticTarget; raise: AutomaticTarget }, request?: DecisionRequest) {
    const pair = reactionSlots(slot);
    if (!pair) return false;
    try {
      const next = commitReactionSplit(r, slot, split, keepConditional);
      const mode = targets?.raise.shape === "polar" ? "reaction:polar" : "reaction:linear";
      const preferences = request?.preferences ?? (targets ? linkedPreferences(targets.raise) : {});
      const saved = rememberTargets(data, next, request ?? (targets && { ...targets, preferences }));
      if (request) saved.profiles = updateProfilePreferences(data.profiles, data, mode, preferences);
      checkpoint();
      setData({ ...saved, slot: targets ? slot : pair.call });
      setMixed(true);
      setAnchorTarget(undefined);
      setNote(tr("跟注与反击已同时应用 · 可撤销", "Call and reaction applied together · undo available"));
      return true;
    } catch (error) {
      if (request) throw error;
      setNote(error instanceof Error && error.message === "range-lock-protected" ? sceneError(error) :
        tr("分拆超出当前行动线容量，原范围未更改", "Split exceeds current line capacity; original ranges unchanged"));
      return false;
    }
  }
  const constrain = (w: RangeWeights) => {
    const out: RangeWeights = {};
    for (const c of Object.keys(w)) out[c] = Math.min(w[c], limit[c] ?? 0);
    return out;
  };
  function persistLine() {
    if (configuration) {
      drafts.current.set(pairKey(data.pair), data);
      return;
    }
    if (broken) return;
    try {
      setSaveIssue(saveStudioDraft(localStorage, data) ? "" : "seat");
    } catch {
      setSaveIssue("line");
    }
  }
  useEffect(persistLine, [data, broken]);
  useEffect(() => {
    if (saveIssue !== "line") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveIssue]);
  function select(key: Slot, previewFit = false) {
    // A pending workspace read can finish with the guide open on this very slot.
    setFitRequest(previewFit ? fitRequest + 1 : 0);
    setData({ ...data, slot: key });
    if (previewFit) setMixed(false);
    setAnchorTarget(undefined);
    setRedistribute(false);
    setNote("");
  }
  function edit(desired: RangeWeights, target?: AutomaticTarget) {
    const next = keepConditional ? editConditional(r, slot, desired, redistribute) : editSlot(r, slot, desired, redistribute);
    const clipped = weightedCombos(desired) - weightedCombos(next[slot]);
    const changed = lineKeys.filter(
      (k) =>
        k !== slot &&
        (Object.keys(r[k]).some(c => r[k][c] !== next[k][c]) || Object.keys(next[k]).some(c => next[k][c] !== r[k][c])),
    );
    setNote(
      [
        clipped > 1e-7 ? setupLabel("已按上限扣除 ") + amount(clipped) + setupLabel(" 组") : "",
        changed.length
          ? setupLabel("联动调整 ") +
            changed.map((k) => names[k] + " " + setupCatalogLabel(slots[k][0])).join(isSetupEnglish() ? ", " : "、")
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    const same = JSON.stringify(next[slot]) === JSON.stringify(weights) && !changed.length;
    const branch = reactionSlots(slot);
    let saved: StudioData;
    try {
      saved = rememberTargets(data, same ? r : next, target && branch
        ? slot === branch.call ? { call: target } : { raise: target }
        : undefined);
    } catch (error) {
      setNote(sceneError(error));
      return;
    }
    if (same && JSON.stringify(saved.automatic) === JSON.stringify(data.automatic)) return;
    checkpoint();
    setData(saved);
    setAnchorTarget(undefined);
  }
  function travel(redo: boolean) {
    const entries = redo ? future : past;
    const next = entries.at(-1);
    if (!next) return;
    if (redo) {
      setPast([...past, rangeRevision(data)]);
      setFuture(entries.slice(0, -1));
    } else {
      setFuture([...future, rangeRevision(data)]);
      setPast(entries.slice(0, -1));
    }
    setData(restoreTargets({ ...data, ...next }));
    setNote((redo ? setupLabel("已重做") : setupLabel("已撤销")) + setupLabel(" · 全行动线"));
    setAnchorTarget(undefined);
  }
  function saveAnchors(next: RangeWeights[]) {
    setData({ ...data, anchors: { ...data.anchors, [slot]: next } });
    setAnchorTarget(undefined);
  }
  const first = coverage(anchors[0] ?? {}),
    last = coverage(anchors.at(-1) ?? {});
  const target =
    anchorTarget ?? Math.max(first, Math.min(last, coverage(weights)));
  const interpolate = useMemo(
    () => (anchors.length >= 2 ? prepareInterpolation(anchors) : undefined),
    [anchors],
  );
  const anchorPreview =
    anchorTarget == null ? undefined : interpolate?.(target);
  function backup() {
    const blob = new Blob([studioFileText(data)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download =
      "AskSolver-" +
      (pair ? "6max-" + pair.join("-") : "HU") +
      "-" +
      sizes.stack +
      "bb.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function readLine(file: File) {
    try {
      if (file.size > 4 * 1024 * 1024) throw Error();
      setIncoming(readStudioFile(await file.text()));
      setNote("");
    } catch {
      setNote(setupLabel("行动线文件无效或大于 4 MiB，原范围已保留"));
    }
  }
  const actionText = (k: Slot) =>
    setupCatalogLabel(slots[k][0]) +
    (k === "three" || k === "open" || k === "four"
      ? " " + (sizes[k] || "—")
      : "");
  function writeLine(step: SceneStep) {
    const next = lineFromScene(step);
    const existing = configuration
      ? drafts.current.get(pairKey(next.pair))
      : readStudioDraft(localStorage, next.pair);
    if (existing && lineKeys.some(k => Object.keys(existing.ranges[k]).length) &&
        JSON.stringify(existing.ranges) !== JSON.stringify(next.ranges) &&
        !window.confirm(tr(
          "将替换这两个位置上原有行动线的全部分支。继续吗？",
          "Replace the existing branches for these seats?",
        ))) return false;
    replaceLine(next, false, step);
    return true;
  }
  async function transferLine(rangesOnly: boolean) {
    if (!draft || sending) return;
    setSending(true);
    try {
      const next = await draftFromScene(sceneFromLine(data, bound), rangesOnly);
      if (configuration && rangesOnly) configuration.onApply(studioSetup(next, false));
      else {
        configuration?.onLeave();
        navigate("/solver/real?new=1", { state: { studioDraft: { ...next, name: draft.name } } });
      }
    } catch (error) {
      setNote(sceneError(error));
    } finally {
      setSending(false);
    }
  }
  const Workspace = configuration ? "section" : "main";
  return (
    <div
      className={configuration ? `${s.root} ${s.embedded}` : s.root}
      data-four-color
    >
      {sixStudy && <SixmaxStudy line={data} close={()=>setSixStudy(false)} />}
      {joint && node && (
        <RangeDecisionEditor actor={actor} plan={lineDecision(data)}
          close={() => setJoint(false)}
          apply={(request, split) => { applyReaction(split, request, request); }} />
      )}
      <Workspace
        className={s.studio}
        aria-label={configuration ? setupLabel("翻前行动线编辑") : undefined}
      >
        <header className={s.top}>
          {!configuration && (
            <div className={s.configurationTitle}>
              <Link to="/solver/real?new=1">{setupLabel("局面与双方范围")}</Link>
              <h1>Range Studio</h1>
            </div>
          )}
          <div className={s.segment} role="group" aria-label={setupLabel("翻前桌型")}>
            <button
              disabled={blocked}
              aria-pressed={!pair}
              onClick={() => {
                if (pair) switchPair();
              }}
            >
              HU
            </button>
            <button
              disabled={blocked}
              aria-pressed={!!pair}
              onClick={() => {
                if (!pair) switchPair(lastSix.current);
              }}
            >{setupLabel("六人桌")}</button>
          </div>
          {pair ? (
            <div className={s.positions}>
              <label>{setupLabel("开池")}<select
                  aria-label={setupLabel("开池位置")}
                  disabled={blocked}
                  value={pair[0]}
                  onChange={(e) => {
                    const next = e.target.value as SixSeat;
                    switchPair([
                      next,
                      sixSeats.indexOf(next) < sixSeats.indexOf(pair[1])
                        ? pair[1]
                        : "BB",
                    ]);
                  }}
                >
                  {sixSeats.slice(0, -1).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>{setupLabel("应对")}<select
                  aria-label={setupLabel("应对位置")}
                  disabled={blocked}
                  value={pair[1]}
                  onChange={(e) =>
                    switchPair([pair[0], e.target.value as SixSeat])
                  }
                >
                  {sixSeats.slice(sixSeats.indexOf(pair[0]) + 1).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <span>{setupLabel("SB 为按钮位 · 0.5 / 1 bb")}</span>
          )}
          {(
            [
              ["stack", setupLabel("初始筹码")],
              ["open", setupLabel("开池至")],
              ["three", setupLabel("3-bet 至")],
              ["four", setupLabel("4-bet 至")],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                aria-label={label}
                inputMode="decimal"
                disabled={blocked}
                maxLength={12}
                onFocus={(e) => e.target.select()}
                value={sizes[key]}
                onChange={(e) =>
                  setData(resizeLine(data, { ...sizes, [key]: e.target.value }))
                }
              />
            </label>
          ))}
          <small>bb</small>
          <RangeScenarios
            draft={configuration?.draft}
            currentLine={() => sceneFromLine(data, bound)}
            preferLine={!!draft}
            onLine={writeLine}
            disabled={blocked||!!anchorPreview||!!incoming||isPreview||!!configuration&&!draft}
            onApply={configuration?(next,amounts)=>configuration.onApply(studioSetup(next,amounts)):undefined}
          />
          <span className={s.push} role="status">
            {!broken && !saveIssue && (
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="8" />
                <path d="m6.5 10 2.4 2.4 4.7-5" />
              </svg>
            )}
            {broken
              ? setupLabel("本机草稿无法读取，未覆盖")
              : saveIssue === "line"
                ? tr("未保存，可导出行动线", "Unsaved · Export line available")
                : saveIssue === "seat"
                  ? tr("已保存，未记住位置", "Saved · Seat not remembered")
                  : configuration
                    ? bound?.rangesOnly
                      ? tr("来源金额 · 仅应用范围", "Source amounts · Ranges only")
                      : tr("研究内编辑 · 应用后生效", "Study copy · Apply to use")
                    : setupLabel("本浏览器自动保存")}
            {saveIssue && <button type="button" onClick={persistLine}>{tr("重试", "Retry")}</button>}
          </span>
        </header>
        <div className={s.layout}>
          <aside className={s.rail}>
            <div className={s.head}>
              <b>{setupLabel("翻前行动线")}</b>
              <small>{setupLabel("全牌覆盖")}</small>
            </div>
            {pair && (
              <div
                className={s.seatOrder}
                title={setupLabel("按翻前顺序排列，仅两席进入翻后")}
                aria-label={setupLabel("翻前顺序")}
              >
                {sixSeats.map((pos) => (
                  <span
                    key={pos}
                    data-live={pair.includes(pos)}
                    title={
                      pos +
                      (pair.includes(pos)
                        ? pos === pair[0]
                          ? setupLabel(" 开池")
                          : setupLabel(" 应对")
                        : setupLabel(" 弃牌"))
                    }
                  >
                    {pos}
                  </span>
                ))}
              </div>
            )}
            <div className={s.branches}>
              {groups
                .slice(
                  0,
                  onLine.includes("four")
                    ? 4
                    : onLine.includes("three")
                      ? 3
                      : 2,
                )
                .map(([first, ...rest], i) => (
                  <div className={s.branch} key={first}>
                    <div className={s.turn}>
                      <b>{names[first]}</b>
                      {
                        [
                          setupLabel("首入"),
                          setupLabel("面对开池 ") + sizes.open,
                          setupLabel("面对 3-bet ") + sizes.three,
                          setupLabel("面对 4-bet ") + sizes.four,
                        ][i]
                      }
                    </div>
                    {[first, ...rest].map((k) => (
                      <button
                        key={k}
                        aria-label={
                          names[k] +
                          " " +
                          actionText(k) +
                          " " +
                          percent(coverage(r[k])) +
                          (k === "last"
                            ? setupLabel(" 面对 4-bet")
                            : k === "call"
                              ? setupLabel(" 面对开池")
                              : k === "defend"
                                ? setupLabel(" 面对 3-bet")
                                : "")
                        }
                        className={s.node}
                        data-call={
                          k === "call" || k === "defend" || k === "last"
                        }
                        data-path={onLine.includes(k)}
                        disabled={blocked}
                        aria-pressed={slot === k}
                        onClick={() => select(k)}
                      >
                        <strong>{actionText(k)}</strong>
                        <b>{percent(coverage(r[k]))}</b>
                        <i aria-hidden="true">
                          <i style={{ width: coverage(r[k]) + "%" }} />
                        </i>
                      </button>
                    ))}
                  </div>
                ))}
            </div>
            {!pair && (
              <div className={s.suggest}>
                <HuReferenceButton
                  line={data}
                  disabled={blocked}
                  onToggle={setHuStudy}
                  onSeed={configuration || broken || saveIssue ? undefined : next => {
                    // A second tab may have filled this draft while the viewer was open.
                    if (localStorage.getItem(pairKey()) !== JSON.stringify(data)) return false;
                    checkpoint();
                    setData(next);
                    setNote(tr(
                      "已填入 HU 单尺度研究范围 · 翻后强制过牌 · 撤销保留金额",
                      "HU study ranges loaded · Forced checkdown · Undo keeps amounts",
                    ));
                    return true;
                  }}
                />
              </div>
            )}
            <div className={s.suggest}>
              <button type="button" disabled={blocked} onClick={()=>setSixStudy(true)}
                title={tr("100 bb · BTN 对 BB · 翻后过牌摊牌，仅供研究","100 bb · BTN vs BB · Forced checkdown, research only")}>
                {tr("六人预解库 · 实验","Six-max library · Lab")}
              </button>
            </div>
            {lineKeys.every((k) => Object.keys(r[k]).length === 0) && (
              <div className={s.suggest}>
                <button disabled={blocked} title={tr("使用已填尺寸；全空时以 100bb、2.5/10/24bb 示例填入。范围为启发式。", "Uses entered sizes; if all blank, fills the explicit 100bb, 2.5/10/24bb example. Heuristic ranges.")} onClick={() => {
                  try {
                    const exampleSizes = Object.values(sizes).every(v => !v) ? { stack: "100", open: "2.5", three: "10", four: "24" } : sizes;
                    const ranges = profileExample(pair, exampleSizes);
                    checkpoint();
                    setData({ ...data, automatic: undefined, ranges, sizes: exampleSizes, slot: "open", reference: profileVersion });
                    setNote(tr("已载入启发式示例；撤销仅恢复范围，保留尺寸", "Heuristic example loaded; undo restores ranges, retains sizes"));
                  } catch { setNote(tr("请填写完整合法的筹码与加注至金额", "Enter complete legal stack and raise-to amounts")); }
                }}>{tr("启发式行动线示例", "Heuristic line example")}</button>
              </div>
            )}
            {pair && lineKeys.every((k) => Object.keys(r[k]).length === 0) && (
              <div className={s.suggest}>
                <StudioPositionPresets
                  key={JSON.stringify([
                    pair,
                    sizes.stack,
                    sizes.open,
                    sizes.three,
                  ])}
                  pair={pair}
                  sizes={sizes}
                  disabled={blocked}
                  onApply={(ranges) => {
                    checkpoint();
                    setData({
                      ...data,
                      automatic: undefined,
                      ranges,
                      slot: "open",
                      reference: "工作区位置预设",
                    });
                    setNote(setupLabel("已载入匹配的工作区预设，其他动作留空 · 可撤销"));
                  }}
                />
              </div>
            )}
            <div className={s.order}>
              <small>{setupLabel("翻后顺序")}</small>
              <b>{roleName(roles.oop)}</b> → <b>{roleName(roles.ip)}</b>
            </div>
            <div className={s.files}>
              <input
                hidden
                type="file"
                accept=".json"
                ref={picker}
                aria-label={setupLabel("行动线文件")}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void readLine(f);
                }}
              />
              <button
                disabled={blocked}
                onClick={() => picker.current?.click()}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M3 13v3h14v-3M10 2v10m-4-4 4 4 4-4" />
                </svg>{setupLabel("导入行动线")}</button>
              <button title={setupLabel("保存全部节点与锚点为 JSON")} onClick={backup}>
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M3 13v3h14v-3M10 12V2m-4 4 4-4 4 4" />
                </svg>{setupLabel("导出行动线")}</button>
            </div>
            <dialog
              ref={fitGuide}
              className={s.importDialog}
              aria-labelledby="fit-guide-title"
            >
              <h2 id="fit-guide-title">{setupLabel("跟注拟合")}</h2>
              {slot !== fitSlot && (
                <p>{tr("当前：", "Current: ")}{seat} {actionText(slot)}{tr("。仅跟注可拟合；其他动作请用「生成范围」。", ". Fit applies to calls only. For other actions, use Generate range.")}</p>
              )}
              <p role="status">{fitReason}</p>
              <footer>
                <button onClick={() => fitGuide.current?.close()}>{setupLabel("关闭")}</button>
                {fit ? (
                  <button
                    onClick={() => {
                      fitGuide.current?.close();
                      select(fitSlot, true);
                    }}
                  >{setupLabel("预览 ")}{names[fitSlot]}{" "}
                    {fitSlot === "call"
                      ? setupLabel("跟开池")
                      : fitSlot === "defend"
                        ? setupLabel("跟 3-bet")
                        : setupLabel("跟 4-bet")}
                  </button>
                ) : (
                  !redistribute &&
                  !workspace.loading && (
                    <button
                      onClick={() => {
                        fitGuide.current?.close();
                        picker.current?.click();
                      }}
                    >{setupLabel("导入范围包")}</button>
                  )
                )}
              </footer>
            </dialog>
            {library && (
              <div className={s.suggest}>
                <button disabled={blocked} onClick={() => setIncoming(library)}>{setupLabel("切换导入的行动线 · ")}{library.length}
                </button>
              </div>
            )}
            {incoming && (
              <StudioLineImport
                lines={incoming}
                initial={
                  incoming.find((x) => pairKey(x.pair) === pairKey(pair)) ??
                  incoming[0]
                }
                onClose={() => setIncoming(undefined)}
                onApply={(line) => {
                  replaceLine(line);
                  setNote(setupLabel("已导入行动线与锚点"));
                  if (incoming.length > 1 && incoming !== library) {
                    setLibrary(incoming);
                    try {
                      sessionStorage.setItem(packKey, studioFileText(incoming));
                    } catch {
                      setNote(setupLabel("已导入所选行动线，刷新后需重新选择范围包"));
                    }
                  }
                }}
              />
            )}
            <fieldset className={s.anchor} disabled={isPreview}>
              <div className={s.head}>
                <b>{setupLabel("覆盖率锚点")}</b>
                <button
                  disabled={
                    anchors.length >= 12 ||
                    anchors.some(
                      (v) =>
                        Math.abs(coverage(v) - coverage(weights)) < 0.000001,
                    )
                  }
                  onClick={() =>
                    saveAnchors(
                      [...anchors, weights].sort(
                        (a, b) => coverage(a) - coverage(b),
                      ),
                    )
                  }
                >{setupLabel("＋ 记录当前")}</button>
              </div>
              <small>
                {seat} {action} ·{" "}
                {anchors.length < 2 ? setupLabel("两个锚点可插值") : setupLabel("按覆盖率插值")}
              </small>
              <div className={s.chips}>
                {anchors.map((w, i) => (
                  <span key={i}>
                    <button title={setupLabel("应用锚点")} onClick={() => edit(w)}>
                      {percent(coverage(w))}
                    </button>
                    <button
                      aria-label={setupLabel("删除锚点 ") + (i + 1)}
                      onClick={() =>
                        saveAnchors(anchors.filter((a) => a !== w))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              {interpolate && (
                <>
                  <ScrubSlider
                    aria-label={setupLabel("锚点覆盖率")}
                    min={first}
                    max={last}
                    step="any"
                    value={target}
                    onValue={setAnchorTarget}
                  />
                  <button onClick={() => edit(interpolate(target))}>{setupLabel("应用插值 ")}{percent(target)}
                  </button>
                  {anchorPreview && (
                    <button onClick={() => setAnchorTarget(undefined)}>{setupLabel("取消")}</button>
                  )}
                </>
              )}
            </fieldset>
          </aside>
          <section className={s.surface}>
            <div className={s.title}>
              <h2>
                {seat} · {actionText(slot)}
              </h2>
              <div className={s.segment}>
                <button
                  disabled={isPreview}
                  aria-pressed={!mixed}
                  onClick={() => setMixed(false)}
                >{setupLabel("当前范围")}</button>
                <button
                  disabled={isPreview}
                  aria-pressed={mixed}
                  onClick={() => setMixed(true)}
                >{setupLabel("动作分布")}</button>
              </div>
              {node && (
                <button className={s.joint} disabled={blocked || !parent} onClick={() => setJoint(true)}
                  aria-label={tr("联合编辑 · ", "Joint edit · ") + actor}>
                  {tr("联合编辑", "Joint edit")}{locked && Object.keys(locked).length > 0 && " · " + Object.keys(locked).length}
                </button>
              )}
              {sibling && (
                <label title={setupLabel("允许当前动作从同节点的另一动作转入份额，下游超额会一并收缩")}>
                  <input
                    type="checkbox"
                    checked={redistribute}
                    disabled={isPreview}
                    onChange={(e) => setRedistribute(e.target.checked)}
                  />{setupLabel("允许重分配")}</label>
              )}
              {(slot === "open" || slot === "three" || (slot === "call" && redistribute)) && (
                <label title={tr("保持已有组合的下游条件行动比例；新出现组合不补猜策略", "Preserve downstream conditional action ratios on existing combos; no inferred policy for newly supported hands")}>
                  <input type="checkbox" aria-label={tr("保持下游条件频率", "Keep downstream conditional rates")} checked={keepConditional} disabled={isPreview} onChange={e => setKeepConditional(e.target.checked)} />{tr("保持条件频率", "Keep conditional")}
                </label>
              )}
              <div className={s.push} aria-label={tr("已应用的上游内行动占比", "Applied within-parent action share")}>
                {isPreview && <small title={tr("上方行动占比为已应用范围，右侧为预览", "Top action shares reflect the applied range; the panel shows preview")}>{tr("已应用", "Applied")}</small>}
                {pair &&
                !Object.keys(call).length &&
                !Object.keys(raise).length ? (
                  setupLabel("尚未设置该节点范围")
                ) : parent > 0 ? (
                  <>
                    {slot !== "open" && (
                      <span
                        style={
                          { "--dot": "var(--mix-call)" } as React.CSSProperties
                        }
                      >{setupLabel("跟注 ")}<b>{percent(callPct)}</b>
                      </span>
                    )}
                    {slot !== "last" && (
                      <span
                        style={
                          { "--dot": "var(--mix-raise)" } as React.CSSProperties
                        }
                      >{setupLabel("加注 ")}<b>{percent(raisePct)}</b>
                      </span>
                    )}
                    <span
                      style={
                        { "--dot": "var(--mix-fold)" } as React.CSSProperties
                      }
                    >
                      {partial ? setupLabel("其余") : setupLabel("弃牌")}{" "}
                      <b>{percent(Math.max(0, 100 - callPct - raisePct))}</b>
                    </span>
                  </>
                ) : (
                  setupLabel("上游为空")
                )}
              </div>
            </div>
            <div
              className={s.canvas}
              data-call={
                slot === "call" || slot === "defend" || slot === "last"
              }
              data-node={slot}
            >
              <fieldset disabled={!!anchorPreview || !!incoming}>
                <RangeInput
                  key={pairKey(pair) + slot + fitRequest}
                  inline
                  label={seat + " " + action}
                  weights={weights}
                  board={noBoard}
                  onChange={edit}
                  maxCombos={1326}
                  studio={{
                    anchorPreview: anchorPreview && constrain(anchorPreview),
                    onPreviewChange: setPreview,
                    confirmUnchanged: () => {
                      const group = reactionSlots(slot);
                      if (group && data.automatic?.[group.call]) {
                        checkpoint();
                        setData(rememberTargets(data, r));
                      }
                    },
                    mix:
                      mixed && !anchorPreview
                        ? { call, raise, base, partial }
                        : undefined,
                    undo: past.length ? () => travel(false) : undefined,
                    redo: future.length ? () => travel(true) : undefined,
                    constrain,
                    maximum: coverage(limit),
                    profile: {
                      context: { pair, sizes, slot }, parent: upstream, capacity: limit, parentMass: parent,
                      locks: locked,
                      applied: node && slot === node.call && !redistribute ? data.automatic?.[node.call]?.call : undefined,
                      linkedRaise: node && slot === node.call && !redistribute ? data.automatic?.[node.call]?.raise : undefined,
                      readPreferences: (mode) => profilePreferences(data.profiles, { pair, sizes, slot }, mode),
                      savePreferences: (mode, preferences) => setData(previous => {
                        try {
                          const profiles = updateProfilePreferences(previous.profiles, { pair, sizes, slot }, mode, preferences);
                          return JSON.stringify(previous.profiles) === JSON.stringify(profiles) ? previous : {...previous, profiles};
                        } catch { return previous; }
                      }),
                    },
                    split: splitSource === undefined ? undefined : { combined: splitSource, apply: applyReaction },
                    startFit: fitRequest > 0,
                    showFitHelp: () => fitGuide.current?.showModal(),
                    fitCount:
                      pair?.[1] === "BB" &&
                      (slot === "call" || slot === "defend" || slot === "last")
                        ? (fit?.samples ?? 0)
                        : undefined,
                    generate: ({ shape, upper, lower, frontPct, frontByHand, backCombos, basis = "deck", overrides, continuing = false }) => {
                      if (shape === "linear" || shape === "polar" || shape === "condensed") {
                        try {
                          const context = { pair, sizes, slot };
                          studioModelContext(context);
                          const target = { shape, overrides, ...(frontPct !== undefined && {frontPct,frontByHand,backCombos}), basis, percent: Number(upper) } satisfies AutomaticTarget;
                          const branches = reactionSlots(slot);
                          const otherTarget = branches && !redistribute && !continuing
                            ? data.automatic?.[branches.call]?.[slot === branches.call ? "raise" : "call"] : undefined;
                          if (branches && otherTarget) {
                            const targets = slot === branches.call
                              ? { call: target, raise: otherTarget }
                              : { call: otherTarget, raise: target };
                            const preferences = linkedPreferences(targets.raise);
                            const linked = automaticDecision(upstream, context, targets, preferences, locked);
                            return { next: slot === branches.call ? linked.call : linked.raise,
                              linked, applyGenerated: () => applyReaction(linked, targets) };
                          }
                          if (locked && Object.keys(locked).length && (backCombos === undefined || redistribute))
                            throw Error("range-lock-protected");
                          const next = profileAllocation({
                            ...target, context, parentMass: parent, parent:upstream, locks:locked,
                            capacity: continuing && splitSource !== undefined ? upstream : limit,
                          }).weights;
                          return { next, applyGenerated: branches && !continuing && !redistribute
                            ? () => { edit(next, target); return true; } : undefined };
                        } catch (e) {
                          if (e instanceof Error && /^(range-lock-|range-generator-)/.test(e.message)) throw Error(sceneError(e));
                          if (e instanceof Error && ["profile-front-capacity","profile-front-sibling"].includes(e.message)) throw e;
                          if (e instanceof Error && e.message === "range-model-capacity")
                            throw Error(tr("慢打保留与目标冲突，请降低反击目标或调整慢打", "Reduce the raise target or adjust slowplay reserves"));
                          if (e instanceof Error && e.message === "profile-target-capacity") {
                            const denom = basisMass(basis, parent);
                            throw Error(tr("目标超出可用份额，上限 ", "Target exceeds available capacity; ceiling ") + amount(denom ? weightedCombos(continuing && splitSource !== undefined ? upstream : limit) / denom * 100 : 0, 3) + "%");
                          }
                          if (e instanceof Error && ["profile-scenario-amount","range-model-context"].includes(e.message))
                            throw Error(tr("先填写合法筹码与本行动所需加注额", "Enter legal stack and raise-to amounts for this action"));
                          throw Error(tr("检查目标比例与激活参数", "Check target and activation parameters"));
                        }
                      }
                      if (shape === "tune") {
                        if (!tune) throw Error(setupLabel("微调需要当前范围"));
                        return { next: tune(Number(upper)) };
                      }
                      if (shape === "fit") {
                        if (!fit)
                          throw Error(
                            setupLabel("请恢复导入尺度并关闭重分配，或选择其他生成方式"),
                          );
                        return { next: fit.allocate(limit, Number(upper)) };
                      }
                      if (shape === "reaction") throw Error(tr("先冻结继续范围", "Freeze the continuing source first"));
                      return { next: generateRange(
                        shape,
                        Number(upper),
                        shape === "band" &&
                          !Object.values(weights).some((w) => w > 0)
                          ? upstream
                          : weights,
                        Number(lower),
                      ) };
                    },
                    generatorHint:
                      keepConditional ? tr("应用后保持已有组合下游条件频率 · 可撤销", "Preserve downstream rates on existing combos · undo available") : setupLabel("已限制在可用份额内 · 应用后下游超额部分同步收缩，可撤销"),
                  }}
                />
              </fieldset>
            </div>
            <div className={s.status} role="status">
              {isPreview
                ? setupLabel("请先应用或取消生成预览，再进入翻后研究")
                : anchorPreview
                  ? setupLabel("正在预览锚点插值 · 请应用或取消")
                  : note ||
                    (pair && !Object.keys(weights).length
                      ? setupLabel("该动作尚无范围，可手工编辑、生成或导入预设")
                      : data.reference
                        ? setupLabel("参考 ") + (data.reference === profileVersion ? tr("启发式示例 · 非GTO", "Heuristic example · not GTO") : data.reference === "工作区位置预设" ? setupLabel("工作区位置预设") : data.reference) + setupLabel(" · 其余含弃牌及未建模动作")
                        : partial ? tr("模拟范围 · 其余含弃牌及未建模动作", "Simulated ranges · Remainder includes folds and unmodelled actions")
                        : setupLabel("模拟范围 · 非 GTO　　动作占比按本席到达量计算"))}
              <span>{setupLabel("可分配上限 ")}{percent(coverage(limit))}{setupLabel(" · 加权")}{" "}
                {amount(weightedCombos(limit))}{setupLabel(" 组")}</span>
            </div>
          </section>
        </div>
        <footer className={s.footer}>
          <div>
            <b>{setupCatalogLabel(lines[end])}{isSetupEnglish() ? " pot" : "底池"}</b>
            <span title={describeLine(data, end, true, setupCatalogLabel)}>
              {describeLine(data, end, false, setupCatalogLabel)}
            </span>
            {foldedBlinds(context) > 0 && (
              <small>{setupLabel("含弃牌盲注 ")}{foldedBlinds(context)} bb</small>
            )}
          </div>
          {draft ? (
            <div className={s.push}>
              <span>{setupLabel("底池 ")}<b>{draft.pot} bb</b>
              </span>
              <span>{setupLabel("有效后手 ")}<b>{draft.stack} bb</b>
              </span>
            </div>
          ) : (
            <span role="alert" className={s.push}>
              {setupDiagnostic(error)}
            </span>
          )}
          {configuration && (
            <button
              className={s.primary}
              data-hu-primary
              type="button"
              disabled={!draft || blocked}
              onClick={() => void transferLine(true)}
            >{setupLabel("应用双方范围")}</button>
          )}
          <button
            type="button"
            className={configuration ? undefined : s.primary}
            disabled={!draft || blocked}
            onClick={() => void transferLine(false)}
          >
            {configuration ? setupLabel("另建翻后研究") : setupLabel("新建翻后研究　→")}
          </button>
        </footer>
      </Workspace>
    </div>
  );
}
