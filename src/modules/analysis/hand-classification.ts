import { z } from "zod";
import type { ResultRow } from "./ResultViews";
import { matchesEquityFilter } from "./workbench-data";
import { actionComposition } from "./workbench-data";

export const madeLabels = [
  "高牌",
  "一对",
  "两对",
  "三条",
  "顺子",
  "同花",
  "葫芦",
  "四条",
  "同花顺",
] as const;
export const madeDetailLabels = [
  "顶对",
  "中底对",
  "口袋超对",
  "口袋中低对",
  "公牌对",
  "明三条",
  "暗三条",
  "公牌三条",
] as const;
export type MadeDetail = (typeof madeDetailLabels)[number];
export const drawLabels = [
  "同花听牌",
  "顺子多出路听牌",
  "卡顺听牌",
  "无直接听牌",
] as const;
export const nodeFilterSchema = z
  .object({
    made: z.array(z.enum(madeLabels)).max(9),
    madeDetail: z.array(z.enum(madeDetailLabels)).max(8).optional(),
    draws: z.array(z.enum(drawLabels)).max(4),
    suits: z.array(z.enum(["c", "d", "h", "s"])).max(4),
    actions: z.array(z.string().max(80)).max(128),
    equity: z.enum([
      "all",
      "0-25",
      "25-50",
      "0-30",
      "30-50",
      "50-75",
      "75-100",
    ]),
  })
  .strict();
export type NodeFilters = z.infer<typeof nodeFilterSchema>;
export const emptyNodeFilters: NodeFilters = {
  made: [],
  draws: [],
  suits: [],
  actions: [],
  equity: "all",
};
const straightHigh = (ranks: Set<number>) => {
  const values = new Set(ranks);
  if (values.has(14)) values.add(1);
  for (let high = 14; high >= 5; high--)
    if (
      Array.from({ length: 5 }, (_, i) => high - i).every((v) => values.has(v))
    )
      return high;
  return null;
};
/** Best five of all public/private cards. Draw tags overlap; board-only hands/draws are included. */
export function classifyCombo(combo: string, board: string[]) {
  const cards = [...(combo.match(/.{2}/g) ?? []), ...board];
  if (
    cards.length < 5 ||
    cards.length > 7 ||
    new Set(cards).size !== cards.length ||
    cards.some((c) => !/^[2-9TJQKA][cdhs]$/.test(c))
  )
    return null;
  const counts = new Map<number, number>(),
    suits = new Map<string, Set<number>>();
  for (const c of cards) {
    const rank = "23456789TJQKA".indexOf(c[0]) + 2;
    counts.set(rank, (counts.get(rank) ?? 0) + 1);
    const suited = suits.get(c[1]) ?? new Set<number>();
    suited.add(rank);
    suits.set(c[1], suited);
  }
  const ranks = new Set(counts.keys());
  const groups = [...counts.values()].sort((a, b) => b - a);
  const flush = [...suits.values()].find((v) => v.size >= 5);
  const made =
    flush && straightHigh(flush)
      ? 8
      : groups[0] === 4
        ? 7
        : groups[0] >= 3 && groups[1] >= 2
          ? 6
          : flush
            ? 5
            : straightHigh(ranks)
              ? 4
              : groups[0] === 3
                ? 3
                : groups[0] === 2 && groups[1] === 2
                  ? 2
                  : groups[0] === 2
                    ? 1
                    : 0;
  const draws: (typeof drawLabels)[number][] = [];
  if (board.length < 5) {
    if (!flush && [...suits.values()].some((v) => v.size === 4))
      draws.push("同花听牌");
    if (!straightHigh(ranks)) {
      const outs = Array.from({ length: 13 }, (_, i) => i + 2).filter(
        (v) => !ranks.has(v) && straightHigh(new Set([...ranks, v])),
      );
      if (outs.length >= 2) draws.push("顺子多出路听牌");
      else if (outs.length === 1) draws.push("卡顺听牌");
    }
  }
  if (!draws.length) draws.push("无直接听牌");
  const holeRanks = [combo[0], combo[2]];
  let detail: MadeDetail | undefined;
  if (made === 1 || made === 3) {
    const repeatedRank = [...counts].find(
      ([, count]) => count === (made === 1 ? 2 : 3),
    )?.[0];
    const symbol =
      repeatedRank === undefined
        ? undefined
        : "23456789TJQKA"[repeatedRank - 2];
    const holeCount = holeRanks.filter((rank) => rank === symbol).length;
    const maxBoardRank = Math.max(
      ...board.map((card) => "23456789TJQKA".indexOf(card[0]) + 2),
    );
    if (made === 3)
      detail =
        holeCount === 2 ? "暗三条" : holeCount === 1 ? "明三条" : "公牌三条";
    else if (!holeCount) detail = "公牌对";
    else if (holeCount === 2)
      detail = repeatedRank! > maxBoardRank ? "口袋超对" : "口袋中低对";
    else detail = repeatedRank === maxBoardRank ? "顶对" : "中底对";
  }
  return { made: madeLabels[made], detail, draws, suits: [combo[1], combo[3]] };
}
/** OR within a dimension, AND across dimensions; selection never changes original row weights/EQ. */
export function filterNodeRows<
  T extends Pick<ResultRow, "combo" | "equity" | "allocation">,
>(rows: T[], board: string[], actions: string[], filters: NodeFilters): T[] {
  return rows.filter((row) => {
    const category = classifyCombo(row.combo, board);
    return (
      ((!filters.made.length && !filters.madeDetail?.length) ||
        (!!category &&
          (filters.made.includes(category.made) ||
            (category.detail !== undefined &&
              filters.madeDetail?.includes(category.detail))))) &&
      (!filters.draws.length ||
        (!!category &&
          category.draws.some((v) => filters.draws.includes(v)))) &&
      (!filters.suits.length ||
        (!!category &&
          category.suits.some((v) => filters.suits.some((s) => s === v)))) &&
      (!filters.actions.length ||
        filters.actions.some((action) => {
          const i = actions.indexOf(action);
          return i >= 0 && (row.allocation?.[i] ?? 0) > 0;
        })) &&
      matchesEquityFilter(row.equity, filters.equity)
    );
  });
}

export function categoryComposition(
  rows: ResultRow[],
  board: string[],
  indices: number[],
) {
  const total = actionComposition(rows, indices);
  return [
    ...madeLabels.map((label) => ({ label, dimension: "made" as const })),
    ...drawLabels.map((label) => ({ label, dimension: "draws" as const })),
  ].map(({ label, dimension }) => {
    const group = rows.filter((row) => {
      const category = classifyCombo(row.combo, board);
      return (
        category &&
        (dimension === "made"
          ? category.made === label
          : category.draws.some((v) => v === label))
      );
    });
    const part = actionComposition(group, indices);
    return {
      label,
      dimension,
      share:
        total.totalMass !== null &&
        total.totalMass > 0 &&
        part.totalMass !== null
          ? part.totalMass / total.totalMass
          : null,
      actionRate:
        part.totalMass !== null &&
        part.totalMass > 0 &&
        part.selectedMass !== null
          ? part.selectedMass / part.totalMass
          : null,
      actionShare:
        total.selectedMass !== null &&
        total.selectedMass > 0 &&
        part.selectedMass !== null
          ? part.selectedMass / total.selectedMass
          : null,
    };
  });
}
