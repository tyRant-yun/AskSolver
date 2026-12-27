import { SelectionEditor, SelectionToggle } from "./RangeSelectionTools";
import { percentageWeight } from "./range-text";
import type { RangeSelection } from "./range-selection";
import { useMemo, useState } from "react";
import { allCombos, handClasses, type RangeWeights } from "../study/domain";
import { RangeBuilderMatrix, type BrushPreview } from "./RangeBuilderMatrix";
import { amount } from "./RangeBuilderControls";
import { describeRange, weightedCombos } from "./range-builder-model";
import { handMorphology } from "./range-studio-calibration";
import { readPercent } from "./studio-presets";
import {
  adjustRange,
  changeSeat,
  compareRanges,
  decisionForHand,
  swapSeats,
  type Side,
} from "./studio-pair";
import { actionText, tr, type SceneStep } from "./studio-scene";
import type { RangeSnapshot } from "./studio-snapshot";
import { lineLabel, tableLabel } from "./RangeScenarioSettings";
import matrix from "./RangeInput.module.css";
import styles from "./RangeScenarios.module.css";

function reason(label: string) {
  const m = handMorphology(label);
  if (["AA", "KK", "QQ", "AKs", "AKo"].includes(label))
    return tr(
      "强牌可以保留跟注。慢打下限只作用于继续部分。",
      "Premium hands can call. The floor only applies to continuing weight.",
    );
  if (m.wheelAce)
    return tr(
      "同花小 A 能阻断强 A，也能跟注做顺子或同花。极化提高其反击倾向。",
      "A suited wheel ace blocks strong aces but can also call for straight and flush potential. Polarization favors raising.",
    );
  if (m.midCall > 0.4)
    return tr(
      "中段牌是跟注候选。极化时，加注会放弃这个选项。",
      "A medium hand can be a call candidate. The polarized prior accounts for giving up that option.",
    );
  if (m.suitedConnection > 0)
    return tr(
      "同花且连通，保留了多种成牌途径。",
      "Suited connectivity gives several ways to improve.",
    );
  if (m.ace)
    return tr(
      "持 A 会减少对手 AA 和 AK 的组合。阻断本身不能决定行动。",
      "An ace removes some opposing AA and AK. Removal alone does not determine an action.",
    );
  if (m.pair)
    return tr(
      "对子强度和实现权益的机会会影响其排序。",
      "Pair rank and the chance to realize equity affect its priority.",
    );
  return tr(
    "排序综合点数、同花、连通性和位置。目标决定边界。",
    "Rank, suitedness, connectivity and position inform the ordering. Targets set the boundary.",
  );
}
function ActionInfo({
  step,
  side,
  label,
}: {
  step: SceneStep;
  side: Side;
  label: string;
}) {
  const { plan } = step;
  if (!plan)
    return (
      <p>
        {tr(
          "只有最终范围，没有逐动作频率。",
          "Final weights only. No action frequencies are available.",
        )}
      </p>
    );
  const d = decisionForHand(plan, side, label);
  const line = plan.spot.line;
  const name =
    d.slot === "open"
      ? line === "limp" || line === "iso"
        ? tr("平跟", "Limp")
        : tr("开池", "Open")
      : d.slot === "finish"
        ? tr("跟 5-bet", "Call 5-bet")
        : d.slot === "last" || d.slot === "five"
          ? line === "limp-reraise"
            ? tr("跟再加注", "Call reraise")
            : tr("跟 4-bet", "Call 4-bet")
          : line === "limp"
            ? tr("过牌", "Check")
            : tr("跟注", "Call");
  return (
    <section className={styles.info}>
      <strong>
        {tr("生成时", "At generation")} · {tr("上游", "Parent")}{" "}
        {amount(d.parent, 3)}%
      </strong>
      {d.selected === undefined ? (
        <p>
          {tr("此手未到达该决策。", "This hand did not reach the decision.")}
        </p>
      ) : (
        <>
          <div className={styles.values}>
            {d.slot === "open" ? (
              <span>
                {name} <b>{amount(d.selected, 3)}%</b>
              </span>
            ) : d.call !== undefined &&
              (line !== "iso" || d.slot === "defend") ? (
              <span>
                {name} <b>{amount(d.call ?? 0, 3)}%</b>
              </span>
            ) : null}
            {d.raise !== undefined &&
              !(line === "iso" && d.slot === "defend") && (
                <span>
                  {line === "iso" || line === "limp"
                    ? tr("隔离", "Iso")
                    : d.slot === "five"
                      ? "5-bet"
                      : tr("再加注", "Raise")}{" "}
                  <b>{amount(d.raise, 3)}%</b>
                </span>
              )}
            <span>
              {tr("其余", "Other")} <b>{amount(d.other ?? 0, 3)}%</b>
            </span>
          </div>
          <p>
            {tr("累计到达", "Cumulative")} {amount(d.reached, 3)}% ·{" "}
            {reason(label)}
          </p>
        </>
      )}
    </section>
  );
}
const groups = [
  ["hand", "整手牌", "Hand"],
  ["combo", "单一花色", "One combo"],
  ["active", "已有权重", "Active combos"],
  ["pairs", "全部对子", "All pairs"],
  ["suited", "全部同花", "All suited"],
  ["offsuit", "全部非同花", "All offsuit"],
  ["all", "全部组合", "All combos"],
] as const;
function keysFor(
  group: string,
  hand: (typeof handClasses)[number],
  w: RangeWeights,
  combo: string,
) {
  switch (group) {
    case "hand":
      return hand.combos;
    case "combo":
      return [combo];
    case "active":
      return allCombos.filter((c) => (w[c] ?? 0) > 0);
    case "all":
      return allCombos;
    default:
      return handClasses
        .filter((h) =>
          group === "pairs"
            ? h.label.length === 2
            : h.label.endsWith(group === "suited" ? "s" : "o"),
        )
        .flatMap((h) => h.combos);
  }
}

export function RangeScenarioHands({
  step,
  side,
  choose,
  board,
  onChange,
  compare,
  clearCompare,
  locked,
}: {
  step: SceneStep;
  side: Side;
  choose: (side: Side) => void;
  board: string[];
  onChange: (step: SceneStep) => void;
  compare?: { snapshot: RangeSnapshot; name: string };
  clearCompare: () => void;
  locked: boolean;
}) {
  const { snapshot: s, plan, baseline } = step,
    spot = plan?.spot ?? s,
    weights = s[side];
  const [selected, setSelected] = useState(0),
    [suit, setSuit] = useState(""),
    [group, setGroup] = useState("hand");
  const [target, setTarget] = useState("100"),
    [delta, setDelta] = useState("5");
  const [paint, setPaint] = useState(false),
    [showMix, setShowMix] = useState(false);
  const [stroke, setStroke] = useState<BrushPreview>();
  const [selection, setSelection] = useState<RangeSelection>();
  const pick = {
    value: selection,
    update: (v?: RangeSelection) => {
      setSelection(v);
      setPaint(false);
    },
  };
  const [versus, setVersus] = useState("basis");
  const hand = handClasses[selected];
  const combo = hand.combos.find((x) => x === suit) ?? hand.combos[0];
  const keys = keysFor(group, hand, weights, combo);
  const positive = stagePercent(delta),
    value = stagePercent(target);
  const blocked = useMemo(
    () =>
      new Set(
        allCombos.filter(
          (c) => board.includes(c.slice(0, 2)) || board.includes(c.slice(2)),
        ),
      ),
    [board],
  );
  const info = useMemo(
    () => ({
      oop: describeRange(s.oop, board),
      ip: describeRange(s.ip, board),
    }),
    [s, board],
  );
  const other = side === "oop" ? "ip" : "oop";
  const before =
    compare?.snapshot[side] ?? (versus === "other" ? s[other] : baseline[side]);
  const diff = useMemo(() => compareRanges(before, weights), [before, weights]);
  const generated = useMemo(
    () => weightedCombos(baseline[side]),
    [baseline, side],
  );
  const report = plan && decisionForHand(plan, side, hand.label);
  const mix =
    plan && report && plan.spot.line !== "iso" && plan.spot.line !== "limp"
      ? report.slot === "call" || report.slot === "three"
        ? {
            call: plan.branches.call,
            raise: plan.branches.three,
            partial: true,
          }
        : report.slot === "defend" || report.slot === "four"
          ? {
              call: plan.branches.defend,
              raise: plan.branches.four,
              base: plan.branches.open,
              partial: true,
            }
          : report.slot === "five"
            ? {
                call: plan.branches.last,
                raise: plan.late.five,
                base: plan.branches.three,
              }
            : undefined
      : undefined;
  const mixed = !!mix && showMix;
  const mean =
    hand.combos.reduce((n, c) => n + (weights[c] ?? 0), 0) /
    (100 * hand.combos.length);
  const manual = hand.combos.some((c) => s.overrides[side].includes(c));
  const adjust = (mode: "shift" | "set", n: number) => {
    const next = adjustRange(weights, keys, mode, n);
    onChange({ ...step, snapshot: changeSeat(s, side, next, keys) });
    setShowMix(false);
  };
  const isBusy = locked || !!stroke;
  const current = info[side];
  const small = Object.values(current.weights).filter((w) => w > 0 && w < 100);
  return (
    <>
      <div className={styles.canvas}>
        <div className={styles.seats}>
          {(["oop", "ip"] as const).map((k) => (
            <button
              key={k}
              aria-pressed={side === k}
              type="button"
              disabled={isBusy}
              onClick={() => {
                setPaint(false);
                setSelection(undefined);
                choose(k);
              }}
            >
              <strong>
                {k.toUpperCase()} · {s.seats[k]}
              </strong>
              <span>
                {amount(info[k].coverage, 2)}% · {amount(info[k].raw, 3)}{" "}
                {tr("组", "combos")}
              </span>
            </button>
          ))}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setSelection(undefined);
              setShowMix(false);
              onChange({ ...step, snapshot: swapSeats(s) });
            }}
          >
            {tr("交换范围", "Swap")}
          </button>
        </div>
        <div className={styles.row}>
          <div className={styles.switcher}>
            <button
              type="button"
              aria-pressed={!mixed}
              onClick={() => setShowMix(false)}
            >
              {tr("最终范围", "Final")}
            </button>
            <button
              type="button"
              disabled={!mix || isBusy}
              aria-pressed={mixed}
              onClick={() => {
                setSelection(undefined);
                setShowMix(true);
                setPaint(false);
              }}
            >
              {tr("生成时动作", "Source actions")}
            </button>
          </div>
          {mixed ? (
            <small className={styles.legend}>
              {tr(
                "红 加注 · 绿 跟注 · 蓝 其余",
                "Red raise · Green call · Blue other",
              )}
            </small>
          ) : (
            <>
              <SelectionToggle
                selection={pick}
                index={selected}
                disabled={isBusy}
              />
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={paint}
                  disabled={isBusy || value === undefined}
                  onChange={(e) => {
                    setSelection(undefined);
                    setPaint(e.target.checked);
                  }}
                />
                {tr("画笔", "Paint")} {target}%
              </label>
            </>
          )}
        </div>
        <div
          className={matrix.editor + " " + styles.matrix}
          aria-label={tr("范围预览", "Range preview")}
        >
          <div className={matrix.dialog} aria-label={tr("具体手牌", "Hands")}>
            <RangeBuilderMatrix
              label={side.toUpperCase()}
              weights={stroke?.weights ?? weights}
              mix={mixed ? mix : undefined}
              blocked={blocked}
              selected={selected}
              selection={!mixed && !locked && !paint ? pick : undefined}
              onSelect={setSelected}
              brush={
                paint && !locked && !mixed && value !== undefined
                  ? percentageWeight(value)
                  : undefined
              }
              preview={stroke}
              onPreview={setStroke}
              onCommit={(w, touched) => {
                const explicit = handClasses
                  .filter((h) => touched.has(h.label))
                  .flatMap((h) => h.combos);
                onChange({
                  ...step,
                  snapshot: changeSeat(s, side, w, explicit),
                });
              }}
            />
          </div>
        </div>
        <div className={styles.row}>
          <small>
            {tr("输入", "Input")} {current.inputCount} · {tr("阻断", "Blocked")}{" "}
            {current.excluded.length} · {tr("有效", "Live")}{" "}
            {current.effectiveCount}
            {small.length > 0 && (
              <span
                title={tr(
                  "点线表示牌类的原始均重低于 1%。这里统计未被阻断的实体组合。",
                  "Dotted labels mark a class mean below 1%. Counts here are unblocked combos.",
                )}
              >
                {tr(" · 低于 1% ", " · Below 1% ")}
                {small.length} (
                {amount(small.reduce((sum, w) => sum + w, 0) / 10000, 3)}{" "}
                {tr("组", "combos")})
              </span>
            )}
          </small>
          <strong>
            {tr("有效加权", "Live mass")} {amount(current.live, 3)}
          </strong>
        </div>
        <div className={styles.history}>
          <strong>
            {tableLabel(s.table)} · {lineLabel(spot.line)}
          </strong>
          <p>
            {spot.history.length
              ? spot.history.map(actionText).join(" → ")
              : tr(
                  "自定义翻后输入，未提供翻前历史。",
                  "Custom postflop input without a preflop history.",
                )}
          </p>
        </div>
      </div>
      <aside className={styles.right}>
        {selection ? (
          <SelectionEditor
            selection={{ ...pick, value: selection }}
            weights={weights}
            blocked={blocked}
            disabled={isBusy}
            commit={(w, keys) =>
              onChange({ ...step, snapshot: changeSeat(s, side, w, keys) })
            }
          />
        ) : (
          <>
            <div className={styles.row}>
              <h3>{hand.label}</h3>
              <strong>
                {tr("最终均重", "Final mean")} {amount(mean, 3)}%
              </strong>
            </div>
            <p>
              {hand.combos.length} {tr("种花色组合", "combos")} ·{" "}
              {tr("阻断", "Blocked")}{" "}
              {hand.combos.filter((c) => blocked.has(c)).length}
              {manual && <b> · {tr("已覆写", "Overridden")}</b>}
            </p>
            {plan && s.overrides[side].length > 0 && (
              <p>
                {tr("全牌组覆盖率", "Deck coverage")} ·{" "}
                {tr("生成时", "Generated")}{" "}
                {amount((generated / allCombos.length) * 100, 3)}% →{" "}
                {tr("最终", "Final")} <b>{amount(info[side].coverage, 3)}%</b>
                <br />
                {s.overrides[side].length === allCombos.length
                  ? tr(
                      "整席覆写包含零权重。取消保留手调后可重新生成。",
                      "This entire seat, including zeros, is fixed. Turn off Keep overrides to regenerate.",
                    )
                  : tr(
                      "保留手调可能改变最终覆盖率。",
                      "Overrides can change final coverage.",
                    )}
              </p>
            )}
            <ActionInfo step={step} side={side} label={hand.label} />
            <section>
              <div className={styles.row}>
                <strong>{tr("微调最终范围", "Edit final weights")}</strong>
                <small>
                  {keys.length} {tr("组合", "combos")}
                </small>
              </div>
              <div className={styles.row}>
                <select
                  value={group}
                  aria-label={tr("微调范围", "Edit group")}
                  onChange={(e) => setGroup(e.target.value)}
                >
                  {groups.map(([key, zh, en]) => (
                    <option key={key} value={key}>
                      {tr(zh, en)}
                    </option>
                  ))}
                </select>
                {group === "combo" && (
                  <select
                    aria-label={tr("花色组合", "Suit combo")}
                    value={combo}
                    onChange={(e) => setSuit(e.target.value)}
                  >
                    {hand.combos.map((c) => (
                      <option key={c} value={c}>
                        {c} · {amount((weights[c] ?? 0) / 100, 3)}%
                        {blocked.has(c) ? " ×" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className={styles.row}>
                <label className={styles.editInput}>
                  <input
                    aria-label={tr("赋权 %", "Weight %")}
                    maxLength={16}
                    inputMode="decimal"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  />
                  %
                </label>
                <button
                  type="button"
                  disabled={isBusy || !keys.length || value === undefined}
                  onClick={() => value !== undefined && adjust("set", value)}
                >
                  {tr("赋权", "Set")}
                </button>
                <button
                  type="button"
                  disabled={isBusy || !keys.length}
                  onClick={() => adjust("set", 0)}
                >
                  {tr("清零", "Zero")}
                </button>
              </div>
              <div className={styles.row}>
                <label className={styles.editInput}>
                  <input
                    aria-label={tr("微调百分点", "Step in pp")}
                    value={delta}
                    inputMode="decimal"
                    maxLength={12}
                    onChange={(e) => setDelta(e.target.value)}
                  />
                  pp
                </label>
                {[-1, 1].map((n) => (
                  <button
                    type="button"
                    key={n}
                    aria-label={
                      n < 0
                        ? tr("减少权重", "Decrease")
                        : tr("增加权重", "Increase")
                    }
                    disabled={isBusy || !keys.length || !positive}
                    onClick={() => positive && adjust("shift", positive * n)}
                  >
                    {n < 0 ? "−" : "+"}
                  </button>
                ))}
              </div>
              <p>
                {tr(
                  "按百分点增减，限 0–100%。改的是阻断前权重，不反推行动。",
                  "Steps use percentage points, capped at 0–100%. Edits affect raw weights, not earlier actions.",
                )}
              </p>
            </section>
          </>
        )}
        <section>
          <div className={styles.row}>
            <strong>{tr("范围对比", "Compare")}</strong>
            {compare ? (
              <button type="button" onClick={clearCompare}>
                {tr("结束对比", "Clear")}
              </button>
            ) : (
              <select
                value={versus}
                aria-label={tr("对比基准", "Compare to")}
                onChange={(e) => setVersus(e.target.value)}
              >
                <option value="basis">{tr("调整前", "Initial")}</option>
                <option value="other">{tr("另一席", "Other seat")}</option>
              </select>
            )}
          </div>
          {compare && (
            <p>
              {compare.name} · {side.toUpperCase()}
            </p>
          )}
          <p>
            {tr("原始组合", "Raw combos")}{" "}
            <b>
              +{amount(diff.added, 3)} / −{amount(diff.removed, 3)}
            </b>
          </p>
          <div className={styles.changes}>
            {diff.hands.slice(0, 5).map((h) => (
              <button
                type="button"
                key={h.label}
                onClick={() => setSelected(h.index)}
              >
                {h.label} +{amount(h.plus, 2)} / −{amount(h.minus, 2)}
              </button>
            ))}
          </div>
        </section>
      </aside>
    </>
  );
}
function stagePercent(text: string) {
  try {
    return readPercent(text);
  } catch {
    return undefined;
  }
}
