import { useState } from "react";
import type { RangeWeights } from "../study/domain";
import { tr } from "./studio-scene";
import {
  rectangle,
  selectionKeys,
  selectedMass,
  decimalValue,
  displayMass,
  percentageFromMass,
  writeSelection,
  type SelectionControl,
  type RangeSelection,
} from "./range-selection";
import s from "./RangeSelectionTools.module.css";

type Active = SelectionControl & { value: RangeSelection };
type Input = { unit: "percent" | "mass"; raw: string };
export function SelectionToggle({
  selection,
  index,
  disabled,
}: {
  selection: SelectionControl;
  index: number;
  disabled?: boolean;
}) {
  const { value, update } = selection;
  const action = tr("框选", "Box select");
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={!!value}
      aria-label={action}
      title={tr(
        "拖动框选 · Ctrl 增减 · Shift 延伸 · Esc 退出",
        "Drag a rectangle · Ctrl toggles · Shift extends · Esc exits",
      )}
      onClick={() => update(value ? undefined : rectangle(index, index))}
    >
      {action}
      {value ? " " + value.cells.size : ""}
    </button>
  );
}

export function SelectionFilter({
  selection,
  blocked,
}: {
  selection: Active;
  blocked: ReadonlySet<string>;
}) {
  const { value, update } = selection;
  return (
    <div className={s.filters}>
      <select
        aria-label={tr("筛选花色", "Suit filter")}
        value={value.suit}
        onChange={(e) =>
          update({ ...value, suit: e.target.value as RangeSelection["suit"] })
        }
      >
        <option value="">{tr("全部花色", "All suits")}</option>
        {Object.entries({ s: "♠", h: "♥", d: "♦", c: "♣" }).map(
          ([k, v]) => (
            <option key={k} value={k}>
              {tr("含 ", "Has ") + v}
            </option>
          ),
        )}
      </select>
      <button type="button" onClick={() => update(rectangle(0, 168, value))}>
        {tr("全选", "All")}
      </button>
      <button type="button" onClick={() => update(undefined)}>
        {tr("退出框选", "Exit")}
      </button>
      {!!blocked.size && (
        <label>
          <input
            type="checkbox"
            checked={!!value.live}
            onChange={(e) => update({ ...value, live: e.target.checked })}
          />
          {tr("跳过公牌阻断", "Skip board blockers")}
        </label>
      )}
    </div>
  );
}

export function SelectionEditor({
  selection,
  weights,
  blocked,
  limit,
  commit,
  disabled,
}: {
  selection: Active;
  weights: RangeWeights;
  blocked: ReadonlySet<string>;
  limit?: RangeWeights;
  commit: (weights: RangeWeights, keys: string[]) => void;
  disabled?: boolean;
}) {
  const [target, set] = useState<Input>({ unit: "percent", raw: "100" });
  const [delta, step] = useState("5");
  const keys = selectionKeys(selection.value, blocked);
  const basis = selectedMass(keys, limit);
  const now = selectedMass(keys, weights);
  const pct =
    target.unit === "percent"
      ? target.raw
      : percentageFromMass(target.raw, basis);
  const p = decimalValue(pct),
    d = decimalValue(delta);
  const invalid = p === undefined || p > 100;
  const total =
    target.unit === "mass"
      ? target.raw
      : invalid
        ? ""
        : displayMass((p * basis) / 100);
  const brief = (n: number) => displayMass(Number(n.toPrecision(6)));
  const count = keys.filter((c) => blocked.has(c)).length;
  const canEdit = basis > 0 && !disabled;
  const apply = (mode: "set" | "shift", n: number) =>
    commit(writeSelection(weights, keys, mode, n, limit), keys);
  const field = (
    title: string,
    raw: string,
    change: (s: string) => void,
    bad: boolean,
  ) => (
    <label>
      {title}
      <input
        aria-label={title}
        aria-invalid={bad}
        inputMode="decimal"
        value={raw}
        onFocus={(e) => e.target.select()}
        maxLength={32}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
  return (
    <section
      className={s.panel}
      aria-label={tr("编辑选区", "Edit selection")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          selection.update(undefined);
        }
      }}
    >
      <b>
        {selection.value.cells.size} {tr("类", "classes")} · {keys.length}{" "}
        {tr("组合", "combos")}
        {count ? tr(" · 阻断 ", " · Blocked ") + count : ""}
      </b>
      <SelectionFilter selection={selection} blocked={blocked} />
      <small title={displayMass(now, true) + " / " + displayMass(basis, true)}>
        {tr("已用", "Used")} {brief(now)} / {brief(basis)} {tr("组", "combos")}
      </small>
      <div className={s.fields}>
        {field(
          tr("选区权重 %", "Selection weight %"),
          pct,
          (raw) => set({ unit: "percent", raw }),
          invalid,
        )}
        {field(
          tr("选区组合数", "Selection combos"),
          total,
          (raw) => set({ unit: "mass", raw }),
          invalid,
        )}
      </div>
      <div className={s.buttons}>
        <button
          type="button"
          disabled={!canEdit || invalid}
          onClick={() => p !== undefined && apply("set", p)}
        >
          {tr("赋予选区", "Set selection")}
        </button>
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => apply("set", 0)}
        >
          {tr("清零", "Clear")}
        </button>
      </div>
      <div className={s.step}>
        {field(tr("增减百分点", "Step in pp"), delta, step, !d || d > 100)}
        {[-1, 1].map((n) => (
          <button
            type="button"
            key={n}
            aria-label={
              n > 0
                ? tr("增加选区权重", "Increase selection")
                : tr("减少选区权重", "Decrease selection")
            }
            disabled={!canEdit || !d || d > 100}
            onClick={() => d && apply("shift", d * n)}
          >
            {n > 0 ? "+" : "−"}
          </button>
        ))}
      </div>
      <small>
        {!basis
          ? tr("筛选后没有可用组合。", "No available combos in this selection.")
          : invalid
            ? tr("目标超出选区容量。", "Target exceeds selection capacity.")
            : limit
              ? tr(
                  "按各组合的剩余容量等比例赋权。增减时逐手限幅。",
                  "Apply the same fraction of each combo’s free capacity. Steps stop at each cap.",
                )
              : tr(
                  "按阻断前权重赋值。增减时按各自上限和下限截取。",
                  "Set raw weights before blockers. Steps respect each combo’s limits.",
                )}
      </small>
      <small>
        {tr(
          "Ctrl 增减 · Shift 延伸 · Esc 退出",
          "Ctrl toggles · Shift extends · Esc exits",
        )}
      </small>
    </section>
  );
}
