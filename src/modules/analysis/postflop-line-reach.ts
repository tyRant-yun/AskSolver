import { comboHand, comboKey } from "./workbench-data";
import type { RangeDistributionRow } from "./range-distribution";
import type { ActionLineReach, ActionLineReachDetail, ComboLineReach } from "./action-line-reach";

type MassRow = Pick<
  RangeDistributionRow,
  "combo" | "ownReachWeight" | "compatibleMass"
>;
const positive = (p: number | undefined): p is number =>
  typeof p === "number" && Number.isFinite(p) && p >= 0;
const cards = (combo: string) =>
  comboKey(combo).match(/[AKQJT2-9][shdc]/g) ?? [];
function weights(rows: MassRow[], board: string[]) {
  const blocked = new Set(board),
    byCard = new Map<string, number>(),
    byCombo = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    const [a, b] = cards(row.combo);
    if (!a || !b || a === b || !positive(row.ownReachWeight))
      throw Error("起点组合权重不完整");
    if (blocked.has(a) || blocked.has(b) || row.ownReachWeight === 0) continue;
    const value = row.ownReachWeight;
    byCombo.set(comboKey(row.combo), value);
    total += value;
    for (const card of [a, b])
      byCard.set(card, (byCard.get(card) ?? 0) + value);
  }
  return (combo: string) => {
    const [a, b] = cards(combo);
    if (!a || !b || !total || blocked.has(a) || blocked.has(b)) return 0;
    const remaining =
      total -
      (byCard.get(a) ?? 0) -
      (byCard.get(b) ?? 0) +
      (byCombo.get(comboKey(combo)) ?? 0);
    // Match Core's _opponents cancellation check. This selects a direct sum,
    // never a cutoff: even one tiny compatible opponent defines the ratio.
    if (remaining > total * 1e-5) return remaining;
    let compatible = 0;
    for (const [hand, value] of byCombo)
      if (!hand.includes(a) && !hand.includes(b)) compatible += value;
    return compatible;
  };
}

/** Computes P(action sequence | hand class, observed board), starting at the saved solution's root. */
export function postflopActionLineReachDetail(
  root: [MassRow[], MassRow[]],
  rootBoard: string[],
  current: MassRow[],
  board: string[],
  player: 0 | 1,
): ActionLineReachDetail {
  if (
    !rootBoard.length ||
    board.length > 5 ||
    rootBoard.some((card, i) => board[i] !== card)
  )
    throw Error("牌面与固定解起点不一致");
  const ours = root[player],
    opponent = root[player === 0 ? 1 : 0];
  const rootOppMass = weights(opponent, rootBoard);
  const laterOppMass = board.length > rootBoard.length ? weights(opponent, board) : undefined;
  const currentMass = new Map<string, number | undefined>();
  for (const row of current) {
    const key = comboKey(row.combo);
    if (currentMass.has(key)) throw Error("Duplicate current combo");
    currentMass.set(key, row.compatibleMass);
  }
  const combos: Record<string, ComboLineReach> = {};
  const classes = new Map<
    string,
    { numerator: number; denominator: number; unavailable: boolean }
  >();
  for (const row of ours) {
    if (!positive(row.ownReachWeight) || !positive(row.compatibleMass))
      throw Error("固定解缺少根节点联合权重");
    const base = row.ownReachWeight * rootOppMass(row.combo);
    if (Math.abs(base - row.compatibleMass) > 1e-8 + 5e-6 * base)
      throw Error("固定解的根节点联合权重未通过校验");
    const denominator = laterOppMass ? row.ownReachWeight * laterOppMass(row.combo) : base;
    const key = comboKey(row.combo);
    if (Object.hasOwn(combos, key)) throw Error("Duplicate root combo");
    if (denominator <= 0) {
      combos[key] = { probability: null, status: "no-denominator", denominator };
      continue;
    }
    const hand = comboHand(row.combo);
    const g = classes.get(hand) ?? {
      numerator: 0,
      denominator: 0,
      unavailable: false,
    };
    const observed = currentMass.get(key);
    g.denominator += denominator;
    if (!positive(observed) || observed > denominator * (1 + 3e-5) + 1e-10) {
      g.unavailable = true;
      combos[key] = { probability: null, status: "unknown", denominator };
    } else {
      g.numerator += observed;
      combos[key] = { probability: Math.min(1, observed / denominator), status: "available", numerator: observed, denominator };
    }
    classes.set(hand, g);
  }
  return { classes: Object.fromEntries(
    [...classes].map(([hand, g]) => [
      hand,
      g.unavailable ? null : Math.min(1, g.numerator / g.denominator),
    ]),
  ), combos };
}

/** Retained for class-only reports and regression comparisons. */
export function postflopActionLineReach(
  ...args: Parameters<typeof postflopActionLineReachDetail>
): ActionLineReach {
  return postflopActionLineReachDetail(...args).classes;
}

/** The offline source already exports numerator/denominator per physical combo. */
export function postflopLineReachFromInputs(
  entries: readonly { combo: string; numerator: number; denominator: number }[],
): ActionLineReachDetail {
  const combos: Record<string, ComboLineReach> = {};
  const sums = new Map<string, { numerator: number; denominator: number; unknown: boolean }>();
  for (const { combo, numerator, denominator } of entries) {
    const key = comboKey(combo), hand = comboHand(key), [a, b] = cards(key);
    if (!a || !b || a === b || !hand || Object.hasOwn(combos, key)) throw Error("Invalid or duplicate line-reach combo");
    if (!positive(denominator) || denominator <= 0) {
      combos[key] = { probability: null, status: denominator === 0 ? "no-denominator" : "unknown" };
      if (denominator !== 0) {
        const g = sums.get(hand) ?? { numerator: 0, denominator: 0, unknown: false };
        g.unknown = true;
        sums.set(hand, g);
      }
      continue;
    }
    const g = sums.get(hand) ?? { numerator: 0, denominator: 0, unknown: false };
    g.denominator += denominator;
    if (!positive(numerator) || numerator > denominator * (1 + 3e-5) + 1e-10) {
      g.unknown = true;
      combos[key] = { probability: null, status: "unknown", denominator };
    } else {
      g.numerator += numerator;
      combos[key] = { probability: Math.min(1, numerator / denominator), status: "available", numerator, denominator };
    }
    sums.set(hand, g);
  }
  return { combos, classes: Object.fromEntries([...sums].map(([hand, g]) => [hand, g.unknown ? null : Math.min(1, g.numerator / g.denominator)])) };
}
