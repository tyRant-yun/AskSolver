import { useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import { projectConditionalFrequency, conditionalFrequencyLabel, useRawConditionalFrequencies } from "./conditional-frequency-display";
import { comboKey } from "./workbench-data";
import { type ReachPresentation } from "./effective-reach";
import { formatProbability, formatStrategyProbability, getProbabilityUnit, rawProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { handClasses } from "../study/domain";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import { actionLabel, type ActionSizeContext } from "./action-label";
import type { ResultRow } from "./ResultViews";
import { formatEntryReach, strategyHeightFraction, type StrategyHeightView } from "./strategy-range-height";
import { comboMap, comboMatrixSlots, comboSlotStatus, comboSuitSymbols, groupPhysicalComboSlots, physicalSuitPairs, physicalSuitOrder } from "./combo-slot-matrix";
import type { ActionLineReachDetail } from "./action-line-reach";
import { probabilityHeatMax, probabilityHeatIntensity, reachBandIndex, reachBandVariables, reachBands } from "./reach-palette";
import { useStudyPreference } from "./use-study-preference";
import s from "./ResultViews.module.css";
import m from "./ComboSlotMatrix.module.css";

const cards = (combo: string) =>
  `${combo[0]}${comboSuitSymbols[combo[1]]}${combo[2]}${comboSuitSymbols[combo[3]]}`;

// Keep pointer movement local to this readout, without repainting 1,326 slots.
type Inspection = { combo: string; hand: string; source: ActionLineReachDetail };
type ReadingControl = {
  preview: (value?: Inspection) => void;
  pin: (value?: Inspection) => void;
};

function ComboReading({ ref, source, selected, en, visible }: {
  ref: Ref<ReadingControl>;
  source?: ActionLineReachDetail;
  selected: string;
  en: boolean;
  visible: ReadonlySet<string>;
}) {
  const [hover, preview] = useState<Inspection>();
  const [picked, pin] = useState<Inspection>();
  useImperativeHandle(ref, () => ({ preview, pin }), []);
  const current = hover ?? (picked?.hand === selected ? picked : undefined);
  const combo = current?.source === source && current?.combo;
  const key = combo ? comboKey(combo) : undefined;
  const reading = key && visible.has(key) ? source?.combos[key] : undefined;
  const p = reading?.status === "available" ? reading.probability : null;
  const text = !combo || !key || !visible.has(key)
    ? (en ? "Class value · ← → combos" : "数字为整类 · ← → 看单组合")
    : cards(combo) + "  " + (reading?.status === "no-denominator"
      ? (en ? "No denominator" : "无分母")
      : formatProbability(p));
  return <output data-combo-reading className={m.reading}
    title={p == null ? text : text + " · " + rawProbability(p)}>{text}</output>;
}

export function ComboSlotMatrix({
  strategyHeight, rows, visibleRows, board, actions, sizeContext, ready, selected,
  onSelect, highlightAction, reachPresentation, showRawReach,
  metric = "strategy", lineReach, lineReachError,
}: {
  strategyHeight?: StrategyHeightView;
  rows: ResultRow[];
  visibleRows: ResultRow[];
  board: string[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  ready: boolean;
  selected: string;
  onSelect: (hand: string, combo?: string) => void;
  highlightAction?: string;
  reachPresentation?: ReachPresentation;
  showRawReach?: boolean;
  metric?: "strategy" | "line-reach";
  lineReach?: ActionLineReachDetail;
  lineReachError?: string;
}) {
  const raw = useRawConditionalFrequencies(), rawFrequency = showRawReach ?? raw;
  const en = getProductLocale() === "en";
  const copy = (zh: string, english: string) => en ? english : zh;
  const isReach = metric === "line-reach";
  const unit = getProbabilityUnit();
  const readingControl = useRef<ReadingControl>(null);
  const keyboard = useRef<Inspection | undefined>(undefined);
  const byCombo = useMemo(() => comboMap(rows), [rows]);
  const visible = useMemo(() => new Set(comboMap(visibleRows).keys()), [visibleRows]);
  const blockers = useMemo(() => new Set(board.map(card => card[0].toUpperCase() + card[1].toLowerCase())), [board]);
  const displayOrder = actionDisplayOrder(actions);
  const [focusedSuit, setFocusedSuit] = useState<string>();
  const [heatScale, setHeatScale] = useStudyPreference("asksolver.matrix.probabilityColor.v1", ["local", "absolute"] as const, "local");
  const maxHeat = probabilityHeatMax(Object.values(lineReach?.combos ?? {}).map(value => value.probability), heatScale);
  const selectSuit = (id: string) => setFocusedSuit(previous => previous === id ? undefined : id);
  const suit = (value: string) => <i data-suit={value}>{comboSuitSymbols[value]}</i>;

  return <>
    <div className={m.tools} data-surface="combo-suit-legend" aria-label={copy("花色位置图例", "Suit position legend")}>
      <span className={m.legendCaption}>{copy("不同花 / 对子", "Offsuit / pair")}</span>
      <span className={m.pairKeys}>
        {physicalSuitPairs.map(([a, b]) => <button type="button" key={a+b} data-suit-group-control={"p-"+a+b}
          aria-pressed={focusedSuit === "p-"+a+b} onClick={() => selectSuit("p-"+a+b)}
          title={copy("高亮无序花色对", "Highlight unordered suit pair") + " " + comboSuitSymbols[a] + comboSuitSymbols[b]}>{suit(a)}{suit(b)}</button>)}
      </span>
      <span className={m.assignment} title={copy("同一物理花色对的两个牌点指派独立；上格高牌取左花色，下格高牌取右花色。对子只有一个组合。", "Two rank assignments are distinct: top is high rank in the left suit, bottom in the right. A pocket pair has one combo.")}>
        {copy("上 / 下：高牌取左 / 右花色", "Top / bottom: high rank in left / right suit")}
      </span>
      <span className={m.legendCaption}>{copy("同花", "Suited")}</span>
      <span className={m.suitedKeys}>
        {physicalSuitOrder.map(value => <button type="button" key={value} data-suit-group-control={"s-"+value}
          aria-pressed={focusedSuit === "s-"+value} onClick={() => selectSuit("s-"+value)}
          title={copy("高亮同花组合", "Highlight suited combos") + " " + comboSuitSymbols[value]}>{suit(value)}</button>)}
      </span>
      {!isReach && <span className={m.actionKey}>
        {displayOrder.map(({action, index}) => <span key={index}><i style={{background:actionPaint(action,actions)}}/>{actionLabel(action,sizeContext,getProductLocale())}</span>)}
      </span>}
      {isReach && <ComboReading ref={readingControl} source={lineReach} visible={visible} selected={selected} en={en}/>}
      {isReach && <span className={m.heatKey} title={copy("色阶只改变颜色，不改变绝对概率；节点色阶用平方根增强对比。", "Colors only; probabilities are unchanged. Local colors use a square-root scale.")}>
        <span>{formatProbability(0)}</span>
        <span className={m.ramp}>{reachBands.map((_, index) => <i key={index} data-reach-band={index} style={reachBandVariables(index)}/>)}</span>
        <button type="button" data-heat-scale-toggle={heatScale} onClick={() => setHeatScale(heatScale === "local" ? "absolute" : "local")}>
          {copy(heatScale === "local" ? "节点色阶" : "绝对色阶", heatScale === "local" ? "Local scale" : "Absolute scale")} {maxHeat > 0 ? formatProbability(maxHeat) : "—"}
        </button>
      </span>}
    </div>
    <div className={`${s.matrix} ${m.matrix}`} data-matrix-role="strategy"
      aria-label={isReach ? copy("组合行动线到达率", "Combo line reach") : studyText("solvedStrategyMatrix")}
      data-matrix-metric={metric}
      data-matrix-presentation="combo-slots" data-combo-layout="unordered-suit-pairs"
      data-strategy-height={!isReach ? strategyHeight?.mode : undefined}
      data-probability-color={isReach ? heatScale : undefined}
      data-probability-color-max={isReach ? maxHeat : undefined}>
      {handClasses.map(({label, combos}) => {
        const slots = comboMatrixSlots(combos, blockers, byCombo, visible, actions.length, ready);
        const groups = groupPhysicalComboSlots(label, slots);
        const legal = slots.filter(slot => slot.status !== "blocked").length;
        const boardCount = studyText("value0UnblockedCombos12", label, legal, combos.length);
        // Use the full compatible-mass ratio already computed for the class.
        // Filtering only masks physical slots. Neither color scale normalizes this number.
        const inputs = isReach && lineReach && !lineReachError
          ? slots.flatMap(slot => {
              const key = comboKey(slot.combo);
              const reading = visible.has(key) && lineReach.combos[key];
              return reading && slot.status !== "blocked" ? [reading] : [];
            })
          : [];
        const classP = inputs.length ? lineReach?.classes[label] : undefined;
        const classStatus = !inputs.length ? undefined : classP != null
          ? classP === 0 ? "zero" : "available"
          : inputs.every(r => r.status === "no-denominator") ? "no-denominator" : "unknown";
        const classText = classStatus ? formatProbability(classP) : "";
        const scaled = classP != null ? classP * (unit === "‰" ? 1000 : 100) : 0;
        const compact = scaled > 0 && scaled < .1 && classText.length > 6
          ? (scaled < .01 ? "<0.01" : scaled.toFixed(3)) + unit : undefined;
        const classTitle = classStatus
          ? boardCount + " · " + copy("整类条件到达率", "Full class line reach") + " " +
            (classStatus === "no-denominator" ? copy("无分母", "No denominator") : classText)
          : boardCount;
        const inspect = (combo: string) => lineReach && { combo, hand: label, source: lineReach };
        const clearPreview = () => {
          keyboard.current = undefined;
          readingControl.current?.preview();
        };
        return <button type="button" key={label} aria-pressed={selected === label}
          aria-label={classTitle} title={classTitle} data-hand={label}
          onPointerLeave={isReach ? clearPreview : undefined}
          onBlur={isReach ? clearPreview : undefined}
          onKeyDown={isReach && lineReach ? event => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
            const available = groups.flatMap(group => group.slots).filter(slot =>
              slot.status !== "blocked" && slot.status !== "filtered" &&
              visible.has(comboKey(slot.combo)) && lineReach.combos[comboKey(slot.combo)]);
            if (!available.length) return;
            event.preventDefault();
            const index = available.findIndex(slot => slot.combo === keyboard.current?.combo);
            const next = event.key === "ArrowRight" ? index + 1 : (index <= 0 ? available.length : index) - 1;
            keyboard.current = inspect(available[next % available.length].combo);
            readingControl.current?.preview(keyboard.current);
          } : undefined}
          data-board-legal={legal} data-total-combos={combos.length}
          onClick={event => {
            const focus = keyboard.current;
            const combo = event.detail
              ? (event.target as HTMLElement).closest<HTMLElement>("[data-combo-slot]")?.dataset.comboSlot
              : isReach && focus && focus.hand === label && focus.source === lineReach ? focus.combo : undefined;
            const slot = combo && slots.find(slot => slot.combo === combo);
            if (isReach) readingControl.current?.pin(combo ? inspect(combo) : undefined);
            // Keep the established class selection path even when this physical slot has no inspectable result.
            onSelect(label, slot && ["strategy", "no-strategy", "unreachable"].includes(slot.status) ? slot.combo : undefined);
          }}>
          <b className={m.name}>{label}</b>
          <span className={m.slots} data-suited={label.endsWith("s") || undefined}>
            {groups.map(group => <span className={m.group} key={group.id} data-suit-group={group.id}
              data-group-muted={!!focusedSuit && focusedSuit !== group.id || undefined}>
              {group.slots.map(({combo, reach, allocation, status}) => {
                const key = comboKey(combo);
                const filtered = status === "filtered", blocked = status === "blocked";
                const shown = !blocked && visible.has(key);
                const effective = shown ? reachPresentation?.rows.get(key)?.status : undefined;
                const reading = shown ? lineReach?.combos[key] : undefined;
                const p = reading?.probability ?? null;
                const rawReach = shown ? byCombo.get(key)?.conditionalProbability : undefined;
                const low = !rawFrequency && (effective === "effective-zero" || effective === "low-reach");
                const resolvedStatus = isReach
                  ? blocked ? "blocked" : filtered ? "filtered" :
                    reading?.status === "available" ? p === 0 ? "zero" : "available" :
                    reading?.status === "no-denominator" ? "no-denominator" :
                    !lineReach ? "unknown" : status === "outside" && !reading ? "outside" : "unknown"
                  : status;
                const distribution = projectConditionalFrequency(allocation, actions.length, rawFrequency);
                const positive = isReach ? resolvedStatus === "available" && p !== null && p > 0 : status === "strategy" && reach !== null && reach > 0;
                const dot = positive && low;
                const canPaint = positive && !dot;
                const height = !isReach && canPaint && reach !== null
                  ? strategyHeight ? strategyHeightFraction(strategyHeight.mode, reach, strategyHeight.comboMaximum, true) : reach
                  : 0;
                const intensity = isReach ? probabilityHeatIntensity(p, maxHeat) : null;
                const band = isReach && p !== null ? reachBandIndex(heatScale === "absolute" ? p : intensity) : -1;
                const paint = isReach && canPaint && band >= 0 ? reachBandVariables(band) : undefined;
                const description = [
                  cards(combo),
                  resolvedStatus === "available" ? copy("到达率可用", "Line reach available") :
                  isReach && resolvedStatus === "zero" ? copy("条件到达率为零", "Zero conditional line reach") :
                  resolvedStatus === "no-denominator" ? copy("起始相容质量为零，条件概率未定义", "No compatible root mass; conditional probability undefined") : studyTerm(comboSlotStatus[resolvedStatus]),
                  dot && (effective === "effective-zero" ? studyText("effectiveZeroReach") : copy("低节点占比（非零）", "Low node share (positive)")),
                  shown && (isReach ? copy("条件到达率", "Conditional line reach") + " " + formatProbability(p) :
                    reach !== null && (!strategyHeight || strategyHeight.entry) ? studyText("ownReach") + formatEntryReach(reach) : undefined),
                  rawReach !== undefined && rawReach !== null ? copy("节点占比", "Node share") + " " + formatProbability(rawReach) : undefined,
                  !isReach && allocation && displayOrder.map(({action, index}) =>
                    actionLabel(action,sizeContext,getProductLocale()) + " " + conditionalFrequencyLabel(distribution,index) +
                    (distribution.muted.has(index) ? " (" + formatStrategyProbability(allocation[index]) + ")" : "")).join(" · "),
                ].filter(Boolean).join(" · ");
                return <span key={combo} className={m.combo} data-combo-slot={combo} data-slot-status={resolvedStatus}
                  onPointerEnter={isReach ? () => readingControl.current?.preview(
                    blocked || filtered ? undefined : inspect(combo)) : undefined}
                  data-effective-reach={effective} data-effective-muted={effective === "effective-zero" && dot || undefined}
                  data-reach-emphasis={dot ? effective === "effective-zero" ? "muted" : "low" : "normal"}
                  data-own-reach={reach ?? undefined}
                  data-raw-strategy={!isReach && allocation ? JSON.stringify(allocation) : undefined}
                  data-line-reach={isReach && p !== null && !blocked ? p : undefined}
                  data-line-reach-status={isReach && shown ? reading?.status ?? "unknown" : undefined}
                  data-heat-intensity={canPaint && isReach ? intensity ?? undefined : undefined}
                  data-reach-band={isReach && canPaint && band >= 0 ? band : undefined}
                  data-slot-height={!isReach ? height : undefined}
                  data-low-dot={dot || undefined}
                  data-range-unknown={resolvedStatus === "unknown" && (ready && (!isReach || !!lineReach)) || undefined}
                  style={paint as CSSProperties | undefined} title={description}>
                  {height > 0 && <span className={m.fill} data-strategy-slot-fill="horizontal" style={{height:height*100+"%"}}>
                    {displayOrder.filter(({index}) => (distribution.values[index] ?? 0) > 0).map(({action,index}) =>
                      <i key={index} data-combo-action={action} data-raw-action-frequency={allocation?.[index]} style={{width:(distribution.values[index]??0)*100+"%",
                        background:highlightAction && highlightAction !== action ? "var(--hu-action-muted)" : actionPaint(action,actions)}}/>)}
                  </span>}
                </span>;
              })}
            </span>)}
          </span>
          {isReach && <span className={m.classValue} data-class-line-status={classStatus}
            data-class-line-reach={classP ?? undefined} title={classP == null ? classTitle : classTitle + " · " + rawProbability(classP)}>
            {!classStatus ? "\u00a0" : compact
              ? <><span className={m.full}>{classText}</span><span className={m.short}>{compact}</span></>
              : classText}
          </span>}
        </button>;
      })}
    </div>
    <div className={m.notes} data-surface="matrix-legend" aria-label={studyText("matrixLegend")}>
      <span>{isReach && lineReachError ? lineReachError : isReach && !lineReach ? studyText("readingLineReach") :
        isReach ? copy("数字为整类到达率，筛选不重算。色块为单组合，悬停或用 ← → 精读。", "Numbers show full class reach, unchanged by filters. Hover a suit block or use ← → for combo reach.") :
          strategyHeight?.mode === "normalized" ? copy("每块一手组合；高度为自身到达率（最高值归一）。", "One combo per block; height is own reach (normalized to the maximum).") :
          strategyHeight?.mode === "range" ? copy("每块一手组合；高度为自身到达率。", "One combo per block; height is own reach.") :
            copy("每块一手组合；宽度为行动频率。", "One combo per block; width is action frequency.")}</span>
      <span>{copy("留空：阻断 / 无范围 / 零 · 微点：低非零 · 虚框：未知", "Blank: blocked / outside / zero · dot: low positive · dashed: unknown")}</span>
    </div>
  </>;
}
