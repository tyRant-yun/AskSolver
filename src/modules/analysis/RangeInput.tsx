import { DialogHost } from "../../shared/DialogPage";
import { SelectionEditor, SelectionToggle } from "./RangeSelectionTools";
import { percentageWeight } from "./range-text";
import { type RangeSelection, selectionKeys } from "./range-selection";
import { isSetupEnglish, setupDiagnostic, setupLabel, seatSetupLabel } from "../../i18n/study-setup";
import { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import { allCombos, handClasses, type RangeWeights } from "../study/domain";
import { compactNotation, readNotation } from "./range-notation";
import { RangeExchange, notationMessage, type ExchangeRef } from "./RangeExchange";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { RangeStudioImport } from "./RangeStudioImport";
import { RangePresetControls } from "./RangePresetControls";
import { RangeBuilderMatrix, type BrushPreview } from "./RangeBuilderMatrix";
import { historyFor, recordRange, travelRange } from "./range-builder-history";
import {
  amount,
  BrushControls,
  GeneratorControls,
  type GeneratorSettings,
} from "./RangeBuilderControls";
import {
  describeRange,
  generateRange,
  weightedCombos,
} from "./range-builder-model";
import { prepareTuning } from "./studio-adjustment";
import { profileAllocation, condensedFront, defaultActionRates, slowplayFor, type ProfileContext, type ReactionSplit } from "./range-studio-profile";
import s from "./RangeInput.module.css";
import { allocateStudioReaction, type StudioProfilePreferences } from "./studio-profile-settings";
import type { AutomaticTarget, ProfileShape, ReactionShape } from "./range-studio-profile";
import { backFromTotal, condensedBudget, totalPercent, type CondensedSource } from "./studio-condensed";
type ProfileMode = ProfileShape | `reaction:${ReactionShape}`;
const modeOf = (s:GeneratorSettings):ProfileMode|undefined => s.shape==="reaction" ? `reaction:${s.reactionShape??"polar"}` : s.shape==="linear"||s.shape==="polar"||s.shape==="condensed" ? s.shape : undefined;
const preferencesOf = (s:GeneratorSettings):StudioProfilePreferences => s.shape==="reaction" ? {reactionOverrides:s.reactionOverrides,premiumSlowplay:s.premiumSlowplay,individualSlowplay:s.individualSlowplay} : {overrides:s.overrides,...(s.shape==="condensed" && {frontPct:s.frontPct,frontByHand:s.frontByHand})};
const tr = (zh: string, en: string) => isSetupEnglish() ? en : zh;
type RangePreview = {
  next?: RangeWeights;
  issue: string;
  reaction?: ReactionSplit;
  linked?: ReactionSplit;
  applyGenerated?: () => boolean;
};

// A standalone seat has no known parent decision, price or opposing action.
// Generate over the whole deck. Board blockers are shown separately as live mass.
const deck = Object.fromEntries(allCombos.map(combo => [combo, 10000]));

export function RangeInput({
  label,
  weights,
  board,
  onChange,
  error,
  maxCombos = 200,
  inline = false,
  onFocusChange,
  raw,
  studio,
}: {
  label: string;
  weights: RangeWeights;
  board: string[];
  onChange: (weights: RangeWeights) => void;
  error?: string;
  maxCombos?: number;
  inline?: boolean;
  onFocusChange?: (value: boolean) => void;
  raw?: { value: string; onChange: (value: string) => void };
  studio?: {
    onPreviewChange: (on: boolean) => void;
    confirmUnchanged: () => void;
    undo?: () => void;
    redo?: () => void;
    constrain: (value: RangeWeights) => RangeWeights;
    generate: (settings: GeneratorSettings) => Pick<RangePreview, "next" | "linked" | "applyGenerated">;
    generatorHint: string;
    fitCount?: number;
    startFit?: boolean;
    showFitHelp: () => void;
    maximum: number;
    profile?: CondensedSource & { context: ProfileContext; applied?:AutomaticTarget; parentMass: number; readPreferences:(mode:ProfileMode)=>StudioProfilePreferences; savePreferences:(mode:ProfileMode,preferences:StudioProfilePreferences)=>void };
    split?: { combined: RangeWeights; apply: (split: ReactionSplit) => boolean };
    anchorPreview?: RangeWeights;
    mix?: {
      call: RangeWeights;
      raise: RangeWeights;
      base?: RangeWeights;
      partial?: boolean;
    };
  };
}) {
  const [focus, setFocus] = useState(false);
  const [selected, setSelected] = useState(0);
  const [percent, setPercent] = useState("100");
  const [expanded, setExpanded] = useState(false);
  const exchange = useRef<ExchangeRef>(null);
  const [fractionText, setFractionText] = useState<string>();
  const [message, setMessage] = useState("");
  const [tool, setTool] = useState<"select" | "paint" | "erase">("select");
  const [selection,setSelection]=useState<RangeSelection>();
  const pick={value:selection,update:(v?:RangeSelection)=>{
    setSelection(v);
    setTool("select");
    if(focus)changeFocus(false);
  }};
  const [stroke, setStroke] = useState<BrushPreview>();
  const [generating, setGenerating] = useState(!!studio?.startFit);
  const reportPreview = studio?.onPreviewChange;
  // The handoff button must be disabled in the first frame of a preview.
  useLayoutEffect(() => {
    reportPreview?.(generating);
    return () => reportPreview?.(false);
  }, [reportPreview, generating]);
  const currentMass = useMemo(() => weightedCombos(weights), [weights]);
  const center = (currentMass / allCombos.length) * 100;
  const [seatCurves, setSeatCurves] = useState<Partial<Record<ProfileMode, StudioProfilePreferences>>>({});
  const profile = studio?.profile ?? {
    context: undefined, parent: deck, capacity: deck, parentMass: allCombos.length,
    readPreferences: (mode: ProfileMode) => seatCurves[mode] ?? {},
    savePreferences: (mode: ProfileMode, preferences: StudioProfilePreferences) =>
      setSeatCurves(previous => ({ ...previous, [mode]: preferences })),
  };
  const tune = useMemo(() => !studio && generating && currentMass > 0
    ? prepareTuning(weights, deck) : undefined, [studio, generating, currentMass, weights]);
  function initialSettings(fit = false): GeneratorSettings {
    if (fit || currentMass > 0)
      return {
        shape: fit ? "fit" : "tune",
        upper: String(center),
        lower: "0",
        relative: true,
      };
    return withPreferences({ shape: "linear", upper: "15", lower: "0" });
  }
  function withPreferences(next:GeneratorSettings):GeneratorSettings {
    const mode=modeOf(next);
    const applied=studio?.profile?.applied;
    if (mode==="condensed" && !next.continuing && next.relative && applied?.backCombos !== undefined)
      return {...next,...applied,upper:String(applied.percent)};
    return mode ? { ...next, ...profile.readPreferences(mode) } : next;
  }
  const [settings, setSettings] = useState<GeneratorSettings>(() =>
    initialSettings(studio?.startFit),
  );
  function enterProfile(next: GeneratorSettings): GeneratorSettings {
    const value = withPreferences(next);
    const context = profile.context;
    const frontPct = condensedFront(value, context);
    if (frontPct === undefined || value.backCombos !== undefined || !profile.parentMass)
      return value;
    const unopened = !currentMass && settings.shape === "linear" && settings.upper === "15"
      && settings.relative === undefined && !settings.basis
      && (context?.slot === "defend" || context?.slot === "last");
    const reopening = settings.shape === "tune" && Number(settings.upper) === center;
    if (!unopened && !reopening) return value;
    try {
      const b = condensedBudget(profile, {frontPct, frontByHand:value.frontByHand});
      // Bound just the initial suggestion. Explicit targets and sibling conflicts
      // always go through validation. A 15% deck default can exceed an entire 3-bet.
      const backCombos = unopened
        ? Math.min(b.maximumBack, Math.max(0,
            profile.parentMass * defaultActionRates(context)[context.slot] / 100 - b.minimum))
        // Recover unpinned calls directly, even when a tiny tail would round
        // away if we subtracted the premium mass from a total.
        : weightedCombos(Object.fromEntries(Object.keys(b.tail).map(c => [c, weights[c] ?? 0])));
      const basis = unopened ? "parent" : value.basis;
      return { ...value, basis, backCombos, relative:true,
        upper:String(totalPercent(backCombos, b, basis === "parent" ? profile.parentMass : 1326)) };
    } catch {
      return value; // The regular preview exposes bad inputs and disables Apply.
    }
  }
  // This is a private, disposable checkpoint of the generator, not the
  // persisted seat/slot range. Every clip edit reads the same checkpoint.
  const [cropSource, setCropSource] = useState<{
    weights?: RangeWeights;
    settings: GeneratorSettings;
    issue?: string;
    fromPreview?: boolean;
  }>();
  const [previous, setHistory] = useState(() => historyFor(weights));
  const history = historyFor(weights, previous);
  if (history !== previous) {
    setHistory(history);
    setFractionText(undefined);
    setMessage("");
    setGenerating(false);
    setCropSource(undefined);
    setStroke(undefined);
  }
  const sources = useRef<HTMLDivElement>(null);
  const importPanel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function outside(e: PointerEvent) {
      const node = sources.current;
      if (!node || node.contains(e.target as Node)) return;
      for (const item of node.querySelectorAll<HTMLDetailsElement>(
        ":scope > details[open]",
      ))
        item.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  function saveRange() {
    const panel = importPanel.current;
    if (!panel) return;
    for (const sibling of sources.current?.querySelectorAll<HTMLDetailsElement>(
      ":scope > details[open]",
    ) ?? [])
      sibling.open = false;
    panel.open = true;
    panel.querySelector<HTMLInputElement>("input")?.focus();
  }
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!expanded || inline) return;
    const previous = document.activeElement;
    const node = dialog.current;
    node?.showModal();
    return () => {
      node?.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [expanded, inline]);
  function changeFocus(next: boolean) {
    setSelection(undefined);
    setFocus(next);
    onFocusChange?.(next);
  }
  function commit(next: RangeWeights, notice = "") {
    setGenerating(false);
    setCropSource(undefined);
    setMessage(notice);
    const updated = recordRange(history, next);
    if (!error && updated === history) {
      // Repainting an automatic 100% hand at 100% is still a manual decision.
      studio?.confirmUnchanged();
      return;
    }
    setHistory(updated);
    onChange(next);
  }
  function importText(input: string, unit: "percent" | "fraction") {
    try {
      const next = readNotation(input, unit);
      setFractionText(undefined);
      commit(next, setupLabel("范围文本已导入"));
    } catch (e) {
      setMessage(notationMessage(e));
    }
  }
  function step(redo: boolean) {
    if (studio) {
      if (!stroke && !generating) (redo ? studio.redo : studio.undo)?.();
      return;
    }
    const next = travelRange(history, redo);
    if (next === history || stroke || generating) return;
    setHistory(next);
    setMessage("");
    onChange(next.current);
  }
  const preview = useMemo<RangePreview | undefined>(() => {
    if (!generating) return;
    const { shape, upper, lower } = settings;
    try {
      if (!upper || !lower) throw Error(setupLabel("请输入范围比例"));
      if (shape === "reaction") {
        if (!studio?.split || !studio.profile || !cropSource?.weights || cropSource.issue)
          return { issue: cropSource?.issue || tr("需要非空的继续范围作为来源", "A non-empty continuing range is required") };
        const input = { source: cropSource.weights, context: studio.profile.context,
          shape: settings.reactionShape ?? "polar", basis: settings.reactionBasis ?? "source",
          percent: Number(upper), premiumSlowplayPct: settings.premiumSlowplay ?? slowplayFor(profile.context),
          reactionOverrides: settings.reactionOverrides, individualSlowplay: settings.individualSlowplay } as const;
        try {
          const reaction = allocateStudioReaction(input);
          return { next: settings.reactionView === "raise" ? reaction.raise : reaction.call, reaction, issue: "" };
        } catch (e) {
          if (e instanceof Error && e.message === "range-model-capacity") {
            const base = allocateStudioReaction({ ...input, percent: 0 });
            const denom = input.basis === "source" ? base.sourceMass : 1326;
            return { issue: tr("反击占比超过慢打保留后的上限 ", "Reaction exceeds ceiling after slowplay reserve ") + amount(base.maximumRaise / denom * 100, 3) + "%" };
          }
          return { issue: e instanceof Error && ["profile-scenario-amount","range-model-context"].includes(e.message)?tr("先填写合法筹码与本行动所需加注额", "Enter legal stack and raise-to amounts for this action"):tr("检查反击比例、来源与慢打参数", "Check reaction share, source and slowplay parameters") };
        }
      }
      // The empty end of a drag is a preview, never a request to restore or clear the saved range.
      if (Number(upper) <= Number(lower))
        return {
          next: {},
          issue:
            shape === "band" ? setupLabel("截取上限须大于排除前段") : setupLabel("目标覆盖率须大于 0%"),
        };
      // No sorting or projection on entry, including tiny suit weights.
      if (shape === "tune" && Number(upper) === center)
        return { next: weights, issue: "" };
      if (shape === "band" && cropSource) {
        if (cropSource.issue || !cropSource.weights)
          return {
            next: {},
            issue: cropSource.issue || setupLabel("请输入范围比例"),
          };
        return {
          next: generateRange(
            "band", Number(upper), cropSource.fromPreview === false && studio?.split ? weights : cropSource.weights, Number(lower),
          ),
          issue: "",
        };
      }
      const frontPct = condensedFront(settings,profile.context);
      const fixed = frontPct === undefined ? {} : {
        frontPct, frontByHand:settings.frontByHand,
        backCombos:settings.backCombos ?? backFromTotal(
          Number(upper) * (settings.basis==="parent" ? profile.parentMass : 1326) / 100,
          condensedBudget(profile, {frontPct,frontByHand:settings.frontByHand})),
      };
      if (studio) {
        const generated = studio.generate({...settings, frontPct:undefined, frontByHand:undefined, backCombos:undefined, ...fixed});
        const next = generated.next && !generated.linked && !(settings.continuing && studio.split)
          ? studio.constrain(generated.next) : generated.next;
        return { ...generated, next, issue: "" };
      }
      if (shape === "fit") throw Error(setupLabel("仅翻前范围支持此模式"));
      if (shape === "band")
        return { next: generateRange(shape, Number(upper), weights, Number(lower)), issue: "" };
      if (shape === "tune") {
        if (!tune) throw Error(setupLabel("微调需要当前范围"));
        return { next: tune(Number(upper)), issue: "" };
      }
      if (!Number.isFinite(Number(upper)) || Number(upper) > 100)
        throw Error(tr("目标覆盖率须在 0–100% 内", "Coverage must be between 0 and 100%"));
      const next = profileAllocation({
        shape, ...fixed, context: undefined, overrides: settings.overrides, capacity: deck,
        basis: "deck", parentMass: allCombos.length, percent: Number(upper),
      }).weights;
      return { next, issue: "" };
    } catch (e) {
      return {
        next: undefined,
        issue: e instanceof Error && e.message === "profile-front-capacity" ? tr("总量和前段保留冲突，请调整覆盖率或前段比例", "Adjust total coverage or the fixed premium share")
          : e instanceof Error && e.message === "profile-front-sibling" ? tr("手工加注已占用前段份额，请降低保留或调整兄弟动作", "Manual raises use this reach. Reduce the premium share or edit the sibling.")
          : e instanceof Error ? e.message : String(e),
      };
    }
  }, [generating, settings, weights, studio, center, cropSource, tune]);
  function changeSettings(next: GeneratorSettings) {
    const wasCrop = settings.shape === "band" || settings.shape === "reaction";
    const willCrop = next.shape === "band" || next.shape === "reaction";
    if (!wasCrop && willCrop) {
      // Capture the exact, already capacity-constrained physical weights,
      // not a reconstruction from the displayed rounded coverage.
      if (next.shape === "reaction") {
        const current = preview?.next === weights && !preview.issue && studio?.split;
        const source = current ? studio!.split!.combined : preview?.linked?.source ?? preview?.next;
        setCropSource({ weights: source, issue: preview?.issue, settings, fromPreview: !current });
        setSettings(withPreferences({ ...next, continuing: settings.continuing, reactionShape: settings.shape === "linear" ? "linear" : "polar" }));
        return;
      }
      if (preview?.next === weights && !preview.issue)
        setCropSource(undefined);
      else
        setCropSource({ weights: preview?.next, issue: preview?.issue, settings, fromPreview: true });
    } else if (wasCrop && willCrop && next.shape==="reaction" && !cropSource && studio?.split) {
      setCropSource({weights:{...studio.split.combined},settings:initialSettings(),fromPreview:false});
    } else if (wasCrop && !willCrop && cropSource) {
      const source = cropSource.settings;
      setCropSource(undefined);
      setSettings(
        next.shape === source.shape
          ? source
          : withPreferences({
              ...next,
              upper: source.basis === "parent" && (next.shape === "tune" || next.shape === "fit")
                ? String(Number(source.upper) * (studio?.profile?.parentMass ?? 1326) / 1326)
                : source.upper,
              basis: next.shape === "tune" || next.shape === "fit" ? undefined : source.basis,
              relative: source.relative,
              continuing: source.continuing && next.shape !== "fit" && next.shape !== "tune",
            }),
      );
      return;
    }
    const nextMode=modeOf(next), currentMode=modeOf(settings);
    if(nextMode&&nextMode!==currentMode){setSettings(enterProfile({...next,overrides:undefined,reactionOverrides:undefined,individualSlowplay:undefined,premiumSlowplay:next.shape==="reaction"?slowplayFor(profile.context):undefined}));return;}
    if(nextMode&&JSON.stringify(preferencesOf(next))!==JSON.stringify(preferencesOf(settings)))profile.savePreferences(nextMode,preferencesOf(next));
    setSettings(next);
  }
  function openCurrentReaction() {
    if (!studio?.split || !weightedCombos(studio.split.combined)) return;
    changeFocus(false);
    setCropSource({ weights: { ...studio.split.combined }, settings: initialSettings(), fromPreview: false });
    setSettings(withPreferences({ shape: "reaction", upper: "0", lower: "0", reactionShape: "polar", reactionBasis: "source", reactionView: "call", premiumSlowplay: slowplayFor(profile.context) }));
    setGenerating(true);
    setMessage("");
  }
  function cancelPreview() {
    setCropSource(undefined);
    setGenerating(false);
  }
  const visible = stroke
    ? (studio?.constrain(stroke.weights) ?? stroke.weights)
    : (studio?.anchorPreview ?? preview?.next ?? weights);
  const cards = board.filter(Boolean);
  const blocked = useMemo(
    () =>
      new Set(
        allCombos.filter(
          (c) => board.includes(c.slice(0, 2)) || board.includes(c.slice(2)),
        ),
      ),
    [board],
  );
  const { summary, boardError } = useMemo(() => {
    try {
      return {
        summary: describeRange(visible, board.filter(Boolean)),
        boardError: "",
      };
    } catch (e) {
      return { summary: undefined, boardError: String(e) };
    }
  }, [visible, board]);
  const originalCount = useMemo(
    () => Object.values(weights).filter((w) => w > 0).length,
    [weights],
  );
  const over = summary && summary.effectiveCount > maxCombos;
  const brush =
    generating || tool === "select"
      ? undefined
      : tool === "erase"
        ? 0
        : percent !== "" && Number(percent) >= 0 && Number(percent) <= 100
          ? percentageWeight(Number(percent))
          : undefined;
  const hand = handClasses[selected];
  return (
    <section
      className={s.editor}
      onCopy={e=>{
        if(!(e.target instanceof Element) || !e.target.closest("[data-range-cell]") || generating || stroke) return;
        e.preventDefault();
        e.clipboardData.setData("text/plain",compactNotation(selection?Object.fromEntries(selectionKeys(selection,blocked).map(c=>[c,weights[c]??0])):weights));
        setMessage(selection?tr("已复制选区简写。","Copied selection."):tr("已复制当前范围简写。","Copied current range."));
      }}
      onPaste={e=>{
        if(!(e.target instanceof Element) || !e.target.closest("[data-range-cell]") || generating || stroke) return;
        const value=e.clipboardData.getData("text/plain");
        if(!value||!importPanel.current)return;
        e.preventDefault();
        changeFocus(false);
        importPanel.current.open=true;
        exchange.current?.paste(value);
      }}
      data-surface="range-editor" data-reaction-view={preview?.reaction ? settings.reactionView ?? "call" : undefined} aria-label={seatSetupLabel(label, "图形范围")}
      onKeyDown={(e) => {
        if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target))
          return;
        if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey) return;
        if (e.key === "Escape") {
          const source = sources.current?.querySelector<HTMLDetailsElement>(
            ":scope > details[open]",
          );
          if (generating) cancelPreview();
          else if(selection) setSelection(undefined);
          else if (focus) changeFocus(false);
          else if (source) {
            source.open = false;
            source.querySelector("summary")?.focus();
          } else if (tool !== "select") setTool("select");
          else return;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (
          (e.target instanceof HTMLInputElement &&
            e.target.type !== "checkbox") ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement ||
          (e.target instanceof HTMLElement && e.target.isContentEditable) ||
          generating
        )
          return;
        if (
          (e.ctrlKey || e.metaKey) &&
          ["z", "y"].includes(e.key.toLowerCase())
        ) {
          e.preventDefault();
          e.stopPropagation();
          step(e.shiftKey || e.key.toLowerCase() === "y");
        }
      }}
    >
      {!inline && (
        <header className={s.header}>
          <strong>{label}</strong>
          <span>{setupLabel("输入 ")}{summary?.inputCount ?? 0}{setupLabel(" · 公共牌排除")}{" "}
            {summary?.excluded.length ?? 0}{setupLabel(" · 有效")}{" "}
            {summary?.effectiveCount ?? 0}
            {over && setupLabel(" · 当前模型有效组合上限") + maxCombos}
          </span>
          <button
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? setupLabel("收起范围编辑") : setupLabel("编辑范围")}
          </button>
        </header>
      )}
      {(error || boardError) && <p role="alert">{setupDiagnostic(error || boardError)}</p>}
      {!inline && !!summary?.excluded.length && (
        <details>
          <summary>{setupLabel("查看")}{summary.excluded.length}{setupLabel("个公牌排除组合（原始输入保留）")}</summary>
          <p>{summary.excluded.join(" ")}</p>
        </details>
      )}
      {(expanded || inline) && (
        <RangeEditorSurface
          dialogRef={dialog}
          inline={inline}
          className={s.dialog + " " + (focus ? s.focus : "")}
          aria-label={seatSetupLabel(label, "范围编辑器")}
          onClose={() => {
            cancelPreview();
            setExpanded(false);
          }}
        >
          {!inline && (
            <header className={s.header}>
              <h2>{label}{setupLabel(" · 原始范围权重")}</h2>
              <button onClick={() => {
                cancelPreview();
                setExpanded(false);
              }}>{setupLabel("完成范围编辑")}</button>
            </header>
          )}
          <div className={s.toolbar}>
            <div className={s.modes}>
              <button
                aria-pressed={!generating}
                onClick={cancelPreview}
              >{setupLabel("手工编辑")}</button>
              <button
                aria-pressed={generating}
                onClick={() => {
                  changeFocus(false);
                  if (!generating) {
                    setCropSource(undefined);
                    setSettings(initialSettings());
                  }
                  setGenerating(true);
                  setMessage("");
                }}
              >{setupLabel("生成范围")}</button>
              {!generating && !!studio?.split && weightedCombos(studio.split.combined) > 0 && (
                <button onClick={openCurrentReaction}>{tr("拆分继续范围", "Split continuing range")}</button>
              )}
              {studio && !generating && (
                <button
                  onClick={() => {
                    if (!studio.fitCount) {
                      studio.showFitHelp();
                      return;
                    }
                    changeFocus(false);
                    setSettings(initialSettings(true));
                    setGenerating(true);
                    setMessage("");
                  }}
                >{setupLabel("跟注拟合")}</button>
              )}
            </div>
            {!generating && (
              <>
                <div className={s.tools}>
                  {!focus && <SelectionToggle selection={pick} index={selected} disabled={!!stroke}/>}
                  <label
                    className={s.paint}
                    title={setupLabel("左键拖绘，右键临时擦除，Esc 取消当前笔画")}
                  >
                    <input
                      type="checkbox"
                      aria-label={setupLabel("拖动批量赋权")}
                      checked={tool === "paint"}
                      onChange={(e) => {
                        setSelection(undefined);
                        setTool(e.target.checked ? "paint" : "select");
                      }}
                    />
                    <svg aria-hidden="true" viewBox="0 0 20 20">
                      <path d="m4 12 9-9a2.6 2.6 0 0 1 4 4l-9 9-5 1zM11 5l4 4M4 12l4 4" />
                    </svg>{setupLabel("拖绘")}{focus && tool === "paint" ? " " + percent + "%" : ""}
                  </label>
                  <button
                    aria-label={setupLabel("拖绘擦除")}
                    aria-pressed={tool === "erase"}
                    title={setupLabel("拖动擦除牌类，再次点击退出")}
                    onClick={() => {
                      setSelection(undefined);
                      setTool(tool === "erase" ? "select" : "erase");
                    }}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20">
                      <path d="m3 11 8-8 6 6-8 8H7l-4-4zM6 8l6 6m-4 3h9" />
                    </svg>{setupLabel("擦除")}</button>
                </div>
                <div className={s.history}>
                  <button
                    aria-label={setupLabel("撤销范围编辑")}
                    title={setupLabel("撤销范围编辑 (Ctrl+Z)")}
                    disabled={
                      (studio ? !studio.undo : !history.past.length) || !!stroke
                    }
                    onClick={() => step(false)}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20">
                      <path d="M8 3 3 8l5 5M4 8h8a5 5 0 0 1 5 5v3" />
                    </svg>
                  </button>
                  <button
                    aria-label={setupLabel("重做范围编辑")}
                    title={setupLabel("重做范围编辑 (Ctrl+Shift+Z)")}
                    disabled={
                      (studio ? !studio.redo : !history.future.length) ||
                      !!stroke
                    }
                    onClick={() => step(true)}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20">
                      <path d="m12 3 5 5-5 5m4-5H8a5 5 0 0 0-5 5v3" />
                    </svg>
                  </button>
                  <button
                    aria-label={setupLabel("清空范围")}
                    title={setupLabel("清空当前席位范围")}
                    onClick={() => commit({})}
                  >{setupLabel("清空")}</button>
                </div>
              </>
            )}
            {summary && (
              <div className={s.stats}>
                {preview?.next && <strong>{preview.reaction ? settings.reactionView === "raise" ? tr("反击预览","Reaction preview") : tr("跟注预览","Call preview") : setupLabel("预览")}</strong>}
                <span title={setupLabel("公牌排除前，原始组合权重之和 ÷ 1,326")}>{setupLabel("覆盖 ")}<b>{amount(summary.coverage)}%</b>
                </span>
                <span title={setupLabel("公牌排除前，逐组合权重之和")}>{setupLabel("加权 ")}<b>{amount(summary.raw)}</b>
                </span>
                {!studio && (
                  <span title={setupLabel("剔除公牌阻断后，逐组合权重之和")}>{setupLabel("有效加权 ")}<b>{amount(summary.live)}</b>
                  </span>
                )}
              </div>
            )}
            {!generating && (
              <button
                aria-pressed={focus}
                aria-label={focus ? setupLabel("恢复范围详情") : setupLabel("范围矩阵聚焦")}
                title={focus ? setupLabel("恢复范围详情") : setupLabel("范围矩阵聚焦")}
                onClick={() => changeFocus(!focus)}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path
                    d={
                      focus
                        ? "M2 7h5V2m6 0v5h5m0 6h-5v5m-6 0v-5H2"
                        : "M7 3H3v4m14 0V3h-4m0 14h4v-4M3 13v4h4"
                    }
                  />
                </svg>
              </button>
            )}
          </div>
          <div className={s.workspace}>
            <RangeBuilderMatrix
              mix={preview?.linked
                ? { call: preview.linked.call, raise: preview.linked.raise, base: profile.parent, partial:true }
                : generating || stroke ? undefined : studio?.mix}
              label={preview?.reaction ? settings.reactionView === "raise" ? tr("反击预览","Reaction preview") : tr("跟注预览","Call preview") : label}
              weights={visible}
              blocked={blocked}
              selected={selected}
              onSelect={setSelected}
              selection={!generating && !focus && tool==="select"?pick:undefined}
              brush={brush}
              preview={stroke}
              onPreview={setStroke}
              onCommit={(next) => commit(next)}
            />
            {generating ? (
              <GeneratorControls
                studioHint={studio?.generatorHint}
                profile={{ ...profile, selected: hand, preview: preview?.next }}
                linked={preview?.linked}
                maximum={studio?.maximum}
                originalCount={originalCount}
                fitCount={studio?.fitCount}
                label={label}
                settings={settings}
                onSettings={changeSettings}
                cropFromPreview={!!cropSource?.fromPreview}
                combinedPreview={!!cropSource?.settings.continuing}
                cropSourceMass={cropSource?.weights && weightedCombos(cropSource.weights)}
                reactionSource={cropSource?.weights}
                canReact={!!studio?.split}
                reaction={preview?.reaction}
                issue={
                  preview?.issue ||
                  boardError ||
                  (preview?.reaction || summary?.effectiveCount
                    ? ""
                    : setupLabel("没有有效组合，请调整范围或公共牌"))
                }
                current={currentMass}
                generated={preview?.next ? summary?.raw : undefined}
                available={preview?.reaction ? Object.keys(preview.reaction.source).length : summary?.effectiveCount ?? 0}
                onApply={() => {
                  if(settings.continuing&&settings.shape!=="reaction"&&studio?.split){
                    changeSettings({shape:"reaction",upper:"0",lower:"0",reactionBasis:"source",reactionView:"call",premiumSlowplay:slowplayFor(profile.context)});
                    return;
                  }
                  if (preview?.reaction && !preview.issue && studio?.split) {
                    if(studio.split.apply(preview.reaction))cancelPreview();
                    return;
                  }
                  if (
                    preview?.next &&
                    !preview.issue &&
                    summary?.effectiveCount
                  ) {
                    if (preview.applyGenerated) {
                      if (preview.applyGenerated()) cancelPreview();
                    } else commit(preview.next, setupLabel("已应用 ") + seatSetupLabel(label, " 模拟范围"));
                  }
                }}
                onCancel={cancelPreview}
              />
            ) : (
              !focus && (selection ? <SelectionEditor selection={{...pick,value:selection}} weights={weights} blocked={blocked} limit={studio?.profile?.capacity} commit={next=>commit(next)} /> :
                <BrushControls
                  label={label}
                  weights={visible}
                  hand={hand}
                  blocked={blocked}
                  value={percent}
                  brush={brush}
                  stroke={stroke}
                  onValue={(v) => {
                    setPercent(v);
                    if (tool === "erase") setTool("paint");
                  }}
                  onApply={(combos, w) => {
                    const next = { ...weights };
                    for (const c of combos) next[c] = w;
                    commit(next);
                  }}
                />
              )
            )}
          </div>
          {over && inline && (
            <div className={s.warning} role="status">
              {generating ? setupLabel("预览 · ") : ""}{setupLabel("有效组合超过当前模型上限（")}{maxCombos}
              ）
            </div>
          )}
          {generating || focus ? (
            <div className={s.caption}>
              {hand.label}{setupLabel(" · 原始均重")}{" "}
              {amount(
                hand.combos.reduce((sum, c) => sum + (visible[c] ?? 0), 0) /
                  hand.combos.length /
                  100,
                3,
              )}{setupLabel("% · 公牌阻断 ")}{hand.combos.filter((c) => blocked.has(c)).length}/
              {hand.combos.length}
            </div>
          ) : null}
          <div
            className={s.sources}
            ref={sources}
            hidden={generating || focus}
            onClickCapture={(e) => {
              const target =
                e.target instanceof Element
                  ? e.target.closest("summary")?.parentElement
                  : null;
              if (
                target instanceof HTMLDetailsElement &&
                target.parentElement === e.currentTarget
              )
                for (const panel of e.currentTarget.querySelectorAll<HTMLDetailsElement>(
                  ":scope > details[open]",
                ))
                  if (panel !== target) panel.open = false;
            }}
          >
            <details ref={importPanel} className="study-range-import">
              <summary>{setupLabel("导入文本 / 我的范围预设")}</summary>
              <div className={s.importBody}>
                <RangeExchange ref={exchange} label={seatSetupLabel(label,"导入范围文本")} action={setupLabel("导入范围文本")}
                  weights={weights} board={cards} constrain={studio?.constrain}
                  onEdit={()=>setMessage("")}
                  apply={next=>{setFractionText(undefined);commit(next,setupLabel("范围文本已导入"));}}
                  extra={<WorkbenchGuide topic="ranges" label={setupLabel("范围格式")} />}
                />
                <RangePresetControls
                  weights={weights}
                  onLoad={(next) =>
                    commit(
                      next,
                      studio ? setupLabel("已按行动线约束载入预设") : setupLabel("已加载命名范围预设"),
                    )
                  }
                />
              </div>
            </details>
            <button type="button" onClick={saveRange}>{setupLabel("保存范围预设")}</button>
            <RangeStudioImport
              label={label}
              board={cards}
              onApply={(next) =>
                commit(next, setupLabel("已导入 ") + seatSetupLabel(label, " 模拟范围 · Range Studio"))
              }
            />
            {raw && (
              <details className="study-range-raw">
                <summary>{setupLabel("原始范围文本")}</summary>
                <div>
                  <label>
                    {fractionText === undefined
                      ? setupLabel("粘贴范围 · 百分比")
                      : setupLabel("按 0–1 导入（0.1 = 10%）")}
                    <textarea
                      aria-label={tr(`${label} 输入范围`, `${label} input range`)}
                      rows={5}
                      value={fractionText ?? raw.value}
                      onChange={(e) => {
                        if (fractionText === undefined) raw.onChange(e.target.value);
                        else {
                          setFractionText(e.target.value);
                          setMessage("");
                        }
                      }}
                    />
                  </label>
                  {fractionText === undefined ? (
                    <button type="button" onClick={() => setFractionText("")}>
                      {setupLabel("按 0–1 导入（0.1 = 10%）")}
                    </button>
                  ) : (
                    <div className={s.row}>
                      <button
                        type="button"
                        disabled={!fractionText.trim()}
                        onClick={() => importText(fractionText, "fraction")}
                      >{setupLabel("导入范围文本")}</button>
                      <button type="button" onClick={() => {
                        setFractionText(undefined);
                        setMessage("");
                      }}>
                        {setupLabel("取消")}
                      </button>
                    </div>
                  )}
                </div>
              </details>
            )}
            {message ? (
              <span role="status" className={s.notice}>
                {setupDiagnostic(message)}
              </span>
            ) : (
              <span className={s.legend}>
                {studio?.mix
                  ? setupLabel("动作占到达范围比例 · ● 花色混合")
                  : setupLabel("填充高度为原始均重 · ● 花色混合 · ／ 存在阻断")}
              </span>
            )}
          </div>
        </RangeEditorSurface>
      )}
    </section>
  );
}

function RangeEditorSurface({
  inline,
  dialogRef,
  onClose,
  children,
  ...props
}: {
  inline: boolean;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onClose: () => void;
  children: React.ReactNode;
  className: string;
  "aria-label": string;
}) {
  if (inline) return <div {...props}>{children}</div>;
  return (
    <DialogHost
      {...props}
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </DialogHost>
  );
}
