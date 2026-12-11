import { classifyCombo, drawLabels } from "./hand-classification";
import { rangeResultRows } from "./workbench-data";
import type { RangeDistributionRow } from "./range-distribution";

export const comparisonDrawLabels = [
  "任意直接听牌",
  ...drawLabels.filter((label) => label !== "无直接听牌"),
];

export function strengthComparisonGroups(
  data: RangeDistributionRow[],
  board: string[],
) {
  const rows = rangeResultRows(data);
  const made = new Map<string, typeof rows>();
  const draws = new Map<string, typeof rows>();
  const add = (
    groups: typeof made,
    label: string,
    row: (typeof rows)[number],
  ) => {
    let group = groups.get(label);
    if (!group) groups.set(label, (group = []));
    group.push(row);
  };
  let total = 0;
  let known = true;
  for (const row of rows) {
    const weight = row.conditionalProbability;
    if (weight === null || !Number.isFinite(weight) || weight < 0) {
      known = false;
      continue;
    }
    if (weight === 0) continue;
    const group = classifyCombo(row.combo, board);
    if (!group) {
      known = false;
      continue;
    }
    total += weight;
    add(made, group.made, row);
    if (board.length === 5 || group.draws.includes("无直接听牌")) continue;
    add(draws, comparisonDrawLabels[0], row);
    for (const tag of group.draws) add(draws, tag, row);
  }
  return { made, draws, total: known ? total : null };
}
