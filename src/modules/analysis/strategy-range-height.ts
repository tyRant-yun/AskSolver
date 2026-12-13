import { handClasses } from "../study/domain";
import type { ActionLineReach } from "./action-line-reach";

export type StrategyHeightMode = "range" | "normalized" | "full";

export const strategyHeightPreferenceKey = "riverline.strategy-height.v1";

export function preferredStrategyHeight(value: string | null): StrategyHeightMode {
  return value === "range" || value === "full" ? value : "normalized";
}
export type StrategyHeightView = {
  mode: StrategyHeightMode;
  entry?: ActionLineReach;
  classMaximum: number;
  comboMaximum: number;
};

export function maxStrategyWeight(values: Iterable<number | null | undefined>) {
  let highest = 0;
  for (const value of values)
    if (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value > highest &&
      value <= 1
    )
      highest = value;
  return highest;
}

/** Visual only; never transform the underlying weight or action probabilities. */
export function strategyHeightFraction(
  mode: StrategyHeightMode,
  weight: number | null | undefined,
  anchor: number,
  hasPaint: boolean,
) {
  if (!hasPaint || weight === 0) return 0;
  if (mode === "full") return 1;
  if (
    typeof weight !== "number" ||
    !Number.isFinite(weight) ||
    weight < 0 ||
    weight > 1
  )
    return 0;
  if (mode === "normalized")
    return anchor > 0 ? Math.min(1, weight / anchor) : 0;
  return weight;
}

type ReachRow = { combo: string; ownReachWeight?: number };
const card = /^[2-9TJQKA][cdhs]$/;
const key = (combo: string) =>
  [combo.slice(0, 2), combo.slice(2)].sort().join("");

/** Average the selected own-reach mass over all physically legal combos of each class. */
function classOwnReach(rows: readonly ReachRow[], board: readonly string[]) {
  const publicCards = new Set(board);
  if (
    !rows.length ||
    board.length < 3 ||
    board.length > 5 ||
    publicCards.size !== board.length ||
    board.some((c) => !card.test(c))
  )
    return undefined;
  const byCombo = new Map<string, number>();
  for (const { combo, ownReachWeight } of rows) {
    const a = combo.slice(0, 2),
      b = combo.slice(2);
    if (!card.test(a) || !card.test(b) || a === b) return undefined;
    if (publicCards.has(a) || publicCards.has(b)) continue;
    const id = key(combo);
    if (
      ownReachWeight === undefined ||
      !Number.isFinite(ownReachWeight) ||
      ownReachWeight < 0 ||
      ownReachWeight > 1 ||
      byCombo.has(id)
    )
      return undefined;
    byCombo.set(id, ownReachWeight);
  }
  const entry: ActionLineReach = Object.fromEntries(
    handClasses.map((h) => {
      const legal = h.combos.filter(
        (c) => !publicCards.has(c.slice(0, 2)) && !publicCards.has(c.slice(2)),
      );
      const total = legal.reduce(
        (sum, c) => sum + (byCombo.get(key(c)) ?? 0),
        0,
      );
      return [h.label, legal.length ? total / legal.length : null];
    }),
  );
  return { entry, comboMaximum: maxStrategyWeight(byCombo.values()) };
}

export function strategyHeightView(
  mode: StrategyHeightMode,
  rows: readonly ReachRow[],
  board: readonly string[],
): StrategyHeightView {
  const weights = classOwnReach(rows, board);
  if (!weights) return { mode: "full", classMaximum: 0, comboMaximum: 0 };
  return {
    mode,
    ...weights,
    classMaximum: maxStrategyWeight(Object.values(weights.entry)),
  };
}

/** Subset height uses the same legal class denominator and normalizes against the entire node. */
export function strategyHeightForSubset(
  view: StrategyHeightView | undefined,
  rows: readonly ReachRow[],
  board: readonly string[],
): StrategyHeightView | undefined {
  if (!view?.entry || !rows.length) return view;
  const weights = classOwnReach(rows, board);
  return weights
    ? { ...view, entry: weights.entry }
    : { mode: "full", classMaximum: 0, comboMaximum: 0 };
}

export function formatEntryReach(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "—";
  const percent = value * 100;
  return percent > 0 && percent < 0.01
    ? "<0.01%"
    : percent.toFixed(2).replace(/\.00$/, "") + "%";
}
