import { allCombos } from "../study/domain";
import type { ResultRow } from "./ResultViews";
import { classifyCombo, drawLabels, madeLabels } from "./hand-classification";
import { groupActionShare, massOf } from "./strategy-group-data";

function groupKey(combo: string, board: string[]) {
  const info = classifyCombo(combo, board);
  if (!info) return;
  const direct = info.draws.includes(drawLabels[1]) || info.draws.includes(drawLabels[2]);
  return String(madeLabels.indexOf(info.made)) + (direct ? "+" : "-");
}

// Geometry only. Legal holes absent from the archive have no observed weight.
export function legalGroupCounts(board: string[]) {
  const counts = new Map<string, number>();
  for (const combo of allCombos) {
    const key = groupKey(combo, board);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// Group by current made hand and direct straight draw. The denominator
// is the sum of joint conditional weights in this displayed subset.
export function groupReadings(rows: ResultRow[], board: string[], width: number) {
  const bins = new Map<string, ResultRow[]>();
  for (const row of rows) {
    if (!(Number(row.conditionalProbability) > 0)) continue;
    const key = groupKey(row.combo, board);
    if (
      !key ||
      row.availability !== "available" ||
      !width ||
      row.allocation?.length !== width ||
      !row.allocation.every((p) => Number.isFinite(p) && p >= 0 && p <= 1.0000001) ||
      Math.abs(row.allocation.reduce((s, p) => s + p, 0) - 1) > 1e-7
    )
      return [];
    const group = bins.get(key) ?? [];
    group.push(row);
    bins.set(key, group);
  }
  return Array.from(bins, ([key, group]) => {
    const mass = massOf(group);
    const average = (field: "evBb" | "equity") =>
      group.every(
        (row) =>
          Number.isFinite(row[field]) && (field !== "equity" || (row[field]! >= 0 && row[field]! <= 1)),
      )
        ? group.reduce((sum, row) => sum + row.conditionalProbability! * row[field]!, 0) / mass
        : null;
    return {
      key,
      made: madeLabels[Number(key[0])],
      direct: key.endsWith("+"),
      count: group.length,
      ev: average("evBb"),
      eq: average("equity"),
      frequencies: groupActionShare(group, width),
    };
  }).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
