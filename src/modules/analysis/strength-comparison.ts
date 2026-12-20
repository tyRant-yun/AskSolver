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
    if (board.length === 5) continue;
    // Made hands can have no tags. Backdoor and overcard tags can
    // coexist with "无直接听牌" and still need their own groups.
    if (
      group.draws.some(
        (tag) =>
          tag === "同花听牌" || tag === "顺子多出路听牌" || tag === "卡顺听牌",
      )
    )
      add(draws, comparisonDrawLabels[0], row);
    for (const tag of group.draws)
      if (tag !== "无直接听牌") add(draws, tag, row);
  }
  return { made, draws, total: known ? total : null };
}
