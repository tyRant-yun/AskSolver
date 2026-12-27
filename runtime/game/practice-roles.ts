import { practicalHandRank } from "../../engines/policy-core/practical.ts";
import { splitCombo } from "./practice-deal.ts";

type RoleRow = {
  combo: string;
  reach: number;
  blocked: boolean;
  strategy: readonly number[] | null;
};

// Conditioning on a specific hero holding needs the opponent's own reach.
// Joint mass would average over our whole range and count card removal twice.
export function riverContext(
  board: readonly string[],
  combo: string,
  rows: readonly RoleRow[],
  edge?: number,
) {
  if (board.length !== 5) return;
  const own = splitCombo(combo),
    rank = practicalHandRank([...own, ...board]);
  let raw = 0,
    total = 0,
    selected = 0,
    compatible = 0,
    win = 0;
  for (const row of rows) {
    if (row.blocked || !row.reach) continue;
    const cards = splitCombo(row.combo);
    if (cards.some((c) => board.includes(c))) return;
    const freq = edge === undefined ? 1 : row.strategy?.[edge];
    if (
      freq === undefined ||
      !Number.isFinite(freq) ||
      freq < 0 ||
      freq > 1 ||
      row.reach < 0 ||
      !Number.isFinite(row.reach)
    )
      return;
    const w = row.reach * freq;
    raw += row.reach;
    selected += w;
    if (cards.some((c) => own.includes(c))) continue;
    total += row.reach;
    if (!w) continue;
    compatible += w;
    const other = practicalHandRank([...cards, ...board]);
    win += w * (rank === other ? 0.5 : rank > other ? 1 : 0);
  }
  if (!compatible) return;
  return {
    equity: win / compatible,
    baseRate: selected / raw,
    blockedRate: compatible / total,
  };
}
