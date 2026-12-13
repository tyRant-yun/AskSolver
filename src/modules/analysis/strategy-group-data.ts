import type { ResultRow } from "./ResultViews";
import { classifyCombo, madeLabels, drawLabels, displayDrawFilter } from "./hand-classification";
import { strategyGroups } from "./hu-action-facets";

export type GroupDimension = "made" | "draw" | "equity" | "fine" | "combos";
export const massOf = (rows: readonly ResultRow[]) =>
  rows.reduce((mass, row) => mass + (row.conditionalProbability ?? 0), 0);

export function buildGroupStudy(
  input: ResultRow[],
  actions: number,
  board: string[],
  dimension: GroupDimension,
) {
  const clustered = strategyGroups(input, actions);
  const byCombo = new Map(input.map((row) => [row.combo, row]));
  const groups = clustered.groups
    .map((g) => ({
      ...g,
      rows: g.combos.map((combo) => byCombo.get(combo)!),
    }))
    .sort((a, b) => b.mass - a.mass || a.id - b.id);
  const rows = groups.flatMap((group) => group.rows);
  const equityComplete =
    rows.length > 0 &&
    rows.every(
      (row) =>
        row.equity !== null &&
        Number.isFinite(row.equity) &&
        row.equity >= 0 &&
        row.equity <= 1,
    );
  function tags(row: ResultRow): string[] {
    if (dimension === "combos") return [row.combo];
    if (dimension === "made" || dimension === "draw") {
      const info = classifyCombo(row.combo, board);
      if (!info) return [];
      if (dimension === "made") return [info.made];
      const labels = info.draws.map(displayDrawFilter);
      const realDraws = info.draws.filter(label =>
        label !== "无直接听牌" && label !== "一张高张" && label !== "两张高张" && !label.startsWith("带"),
      );
      return realDraws.length > 1 ? ["复合听牌", ...labels] : labels;
    }
    if (!equityComplete) return [];
    const eq = row.equity! * 100;
    const boundaries =
      dimension === "equity"
        ? [0, 30, 50, 75, 100]
        : [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    const i = boundaries.findIndex(
      (x, i) => i > 0 && (eq < x || (x === 100 && eq === 100)),
    );
    return [`${boundaries[i - 1]}–${boundaries[i]}%`];
  }
  const byType = new Map<string, ResultRow[]>();
  for (const row of rows)
    for (const type of tags(row)) {
      const items = byType.get(type) ?? [];
      items.push(row);
      byType.set(type, items);
    }
  const columns =
    dimension === "made"
      ? [...madeLabels].reverse()
      : dimension === "draw"
        ? ["复合听牌", ...drawLabels.map(displayDrawFilter)]
        : [...byType.keys()].sort((a, b) => parseInt(b) - parseInt(a));
  return {
    ...clustered,
    rows,
    groups,
    equityComplete,
    columns: columns.filter((col) => byType.has(col)),
    byType,
  };
}

export function groupActionShare(rows: readonly ResultRow[], actions: number) {
  const mass = massOf(rows);
  return Array.from({ length: actions }, (_, i) =>
    mass > 0
      ? rows.reduce(
          (sum, r) => sum + r.conditionalProbability! * r.allocation![i],
          0,
        ) / mass
      : null,
  );
}
