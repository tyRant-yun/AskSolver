import {
  handByCombo,
  handClasses,
  type RangeWeights,
} from "../study/domain.ts";
import { validateWeights } from "./range-studio-calibration.ts";
import { percentageWeight } from "./range-text.ts";
export type RangeSelection = {
  cells: ReadonlySet<number>;
  anchor: number;
  suit: "" | "s" | "h" | "d" | "c";
  live?: boolean;
};
export type SelectionControl = {
  value?: RangeSelection;
  update: (next: RangeSelection | undefined) => void;
};
export function rectangle(
  start: number,
  end: number,
  previous?: RangeSelection,
  add = false,
): RangeSelection {
  const a = handClasses[start],
    b = handClasses[end];
  if (!a || !b) throw Error("range-selection-cell");
  const cells = new Set<number>(add ? previous?.cells : []);
  const remove = !!(add && previous?.cells.has(start));
  for (let row = Math.min(a.row, b.row); row <= Math.max(a.row, b.row); row++) {
    for (
      let col = Math.min(a.col, b.col);
      col <= Math.max(a.col, b.col);
      col++
    ) {
      const index = row * 13 + col;
      if (remove) cells.delete(index);
      else cells.add(index);
    }
  }
  return { suit: "", ...previous, anchor: start, cells };
}
export function selectionKeys(s: RangeSelection, blocked: ReadonlySet<string>) {
  return handClasses.flatMap(({ combos }, i) =>
    s.cells.has(i)
      ? combos.filter(
          (c) =>
            (!s.live || !blocked.has(c)) &&
            (!s.suit || c[1] === s.suit || c[3] === s.suit),
        )
      : [],
  );
}
export function selectedMass(keys: readonly string[], limit?: RangeWeights) {
  return (
    keys.reduce((n, c) => n + (limit ? (limit[c] ?? 0) : 10000), 0) / 10000
  );
}
export function writeSelection(
  weights: RangeWeights,
  keys: readonly string[],
  mode: "set" | "shift",
  percent: number,
  limit?: RangeWeights,
) {
  if (
    !Number.isFinite(percent) ||
    percent > 100 ||
    percent < (mode === "set" ? 0 : -100)
  )
    throw Error("profile-target-invalid");
  validateWeights(weights);
  if (limit) validateWeights(limit);
  const out = { ...weights };
  const w = percentageWeight(Math.abs(percent));
  for (const c of new Set(keys)) {
    if (!Object.hasOwn(handByCombo, c)) throw Error("range-model-hand");
    const cap = limit ? (limit[c] ?? 0) : 10000;
    const value =
      mode === "set"
        ? cap === 10000
          ? w
          : cap * (percent / 100)
        : (weights[c] ?? 0) + Math.sign(percent) * w;
    if (value > 0 && cap > 0) out[c] = Math.min(value, cap);
    else delete out[c];
  }
  validateWeights(out);
  return out;
}

export function decimalValue(raw: string) {
  const s = raw.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return;
  const n = Number(s);
  if (!Number.isFinite(n) || (n === 0 && /[1-9]/.test(s))) return;
  return n;
}
// Keep the entered field intact. The companion field is a view, not a
// rounded value to feed back into solver inputs.
export function displayMass(n: number, exact = false) {
  if (!Number.isFinite(n) || n < 0) return "";
  const v = exact ? n : Number(n.toPrecision(13));
  if (!String(v).includes("e-")) return String(v);
  const [digits, power] = v.toString().split("e-");
  return "0." + "0".repeat(Number(power) - 1) + digits.replace(".", "");
}
export function percentageFromMass(raw: string, basis: number) {
  const n = decimalValue(raw);
  if (n === undefined || !(basis > 0) || n > basis) return "";
  const q = percentageWeight(n / basis);
  const text = displayMass(q);
  return (Number(text) * basis) / 100 === n ? text : displayMass(q, true);
}
