import { comboHand, comboKey } from "./workbench-data";
import type { RangeDistributionRow } from "./range-distribution";
import type { ActionLineReach } from "./action-line-reach";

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
    if (blocked.has(a) || blocked.has(b)) continue;
    const value = row.ownReachWeight;
    byCombo.set(comboKey(row.combo), value);
    total += value;
    for (const card of [a, b])
      byCard.set(card, (byCard.get(card) ?? 0) + value);
  }
  return (combo: string) => {
    const [a, b] = cards(combo);
    if (!a || !b || blocked.has(a) || blocked.has(b)) return 0;
    return Math.max(
      0,
      total -
        (byCard.get(a) ?? 0) -
        (byCard.get(b) ?? 0) +
        (byCombo.get(comboKey(combo)) ?? 0),
    );
  };
}

/** Computes P(action sequence | hand class, observed board), starting at the saved solution's root. */
export function postflopActionLineReach(
  root: [MassRow[], MassRow[]],
  rootBoard: string[],
  current: MassRow[],
  board: string[],
  player: 0 | 1,
): ActionLineReach {
  if (
    !rootBoard.length ||
    board.length > 5 ||
    rootBoard.some((card, i) => board[i] !== card)
  )
    throw Error("牌面与固定解起点不一致");
  const ours = root[player],
    opponent = root[player === 0 ? 1 : 0];
  const rootOppMass = weights(opponent, rootBoard);
  const laterOppMass = weights(opponent, board);
  const currentMass = new Map(
    current.map((row) => [comboKey(row.combo), row.compatibleMass]),
  );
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
    const denominator = row.ownReachWeight * laterOppMass(row.combo);
    if (denominator <= 0) continue;
    const hand = comboHand(row.combo);
    const g = classes.get(hand) ?? {
      numerator: 0,
      denominator: 0,
      unavailable: false,
    };
    const observed = currentMass.get(comboKey(row.combo));
    g.denominator += denominator;
    if (!positive(observed) || observed > denominator * (1 + 3e-5) + 1e-10)
      g.unavailable = true;
    else g.numerator += observed;
    classes.set(hand, g);
  }
  return Object.fromEntries(
    [...classes].map(([hand, g]) => [
      hand,
      g.unavailable ? null : Math.min(1, g.numerator / g.denominator),
    ]),
  );
}
