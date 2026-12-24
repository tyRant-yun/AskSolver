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
  "中对",
  "底对",
  "A高",
  "K高",
] as const;
export type MadeDetail = (typeof madeDetailLabels)[number];
export const displayDrawFilter = (label: string) =>
  label === "无直接听牌" ? "未成牌 · 无直接听牌" : label;
export const flopOnlyDrawLabels = ["双手牌后门同花", "单手牌后门同花", "后门顺"] as const;
export const drawLabels = [
  "同花听牌",
  "顺子多出路听牌",
  "卡顺听牌",
  ...flopOnlyDrawLabels,
  "一张高张",
  "两张高张",
  "带顶对听牌",
  "带中对听牌",
  "带底对听牌",
  "带对子听牌",
  "无直接听牌",
] as const;
export const nodeFilterSchema = z
  .object({
    made: z.array(z.enum(madeLabels)).max(9),
    madeDetail: z.array(z.enum(madeDetailLabels)).max(madeDetailLabels.length).optional(),
    draws: z.array(z.enum(drawLabels)).max(drawLabels.length),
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
      "50-60",
      "60-70",
      "70-80",
      "80-90",
      "90-100",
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
export function classifyCombo(combo: string, board: string[], includeCompletions = false) {
  if (!/^(?:[2-9TJQKA][cdhs]){2}$/.test(combo)) return null;
  if (board.length < 3 || board.length > 5) return null;
  const hole = [combo.slice(0, 2), combo.slice(2)];
  const cards = [...hole, ...board];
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
  const madeStraight = straightHigh(ranks);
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
            : madeStraight
              ? 4
              : groups[0] === 3
                ? 3
                : groups[0] === 2 && groups[1] === 2
                  ? 2
                  : groups[0] === 2
                    ? 1
                    : 0;
  const draws: (typeof drawLabels)[number][] = [];
  const rankOf = (c: string) => "23456789TJQKA".indexOf(c[0]) + 2;
  const publicRanks = new Set(board.map(rankOf));
  const privateRanks = hole.map(rankOf);
  const highCard = Math.max(...ranks);
  const topOfBoard = Math.max(...publicRanks);
  const directStraightOuts = board.length === 5 || madeStraight ? [] :
    Array.from({ length: 13 }, (_, i) => i + 2).filter(
      (v) => !ranks.has(v) && straightHigh(new Set([...ranks, v])),
    );
  // Distinct missing ranks that complete a straight are already computed above.
  // Two ranks are open-ended only when they are the ends of a four-rank run;
  // otherwise the two completions are a double gutshot. Ace can be low or high.
  const rankSymbol = (rank: number) => "23456789TJQKA"[rank - 2];
  const openEnded = includeCompletions && directStraightOuts.length >= 2 && Array.from({ length: 9 }, (_, i) => i + 2).some((low) =>
    [low, low + 1, low + 2, low + 3].every((r) => ranks.has(r)) &&
    directStraightOuts.includes(low === 2 ? 14 : low - 1) &&
    directStraightOuts.includes(low + 4),
  );
  const straightDraw = includeCompletions && directStraightOuts.length
    ? {
        kind: directStraightOuts.length === 1 ? "gutshot" as const :
          directStraightOuts.length === 2 ? (openEnded ? "open-ended" as const : "double-gutshot" as const) :
          "multi-rank" as const,
        completions: directStraightOuts.map((rank) => ({
          rank: rankSymbol(rank),
          cards: [..."cdhs"].map((suit) => rankSymbol(rank) + suit),
          boardCanComplete: !!straightHigh(new Set([...publicRanks, rank])),
        })),
      }
    : null;
  const flushDraw = includeCompletions && board.length < 5 && !flush
    ? [...suits].filter(([, values]) => values.size === 4).map(([suit, values]) => ({
        suit,
        cards: Array.from({ length: 13 }, (_, i) => i + 2)
          .filter((r) => !values.has(r)).map((r) => rankSymbol(r) + suit),
        boardCanComplete: board.filter((c) => c[1] === suit).length === 4,
      }))
    : [];
  if (board.length < 5) {
    if (!flush && [...suits.values()].some((v) => v.size === 4))
      draws.push("同花听牌");
    if (!madeStraight) {
      const outs = directStraightOuts;
      if (outs.length >= 2) draws.push("顺子多出路听牌");
      else if (outs.length === 1) draws.push("卡顺听牌");
    }
  }
  if (!draws.length && made === 0 && board.length < 5) draws.push("无直接听牌");
  if (board.length === 3) {
    if (!flush && !draws.includes("同花听牌")) {
      for (const [suit, values] of suits) {
        if (values.size !== 3) continue;
        const privateContribution = hole.filter((c) => c[1] === suit).length;
        if (privateContribution === 2) draws.push("双手牌后门同花");
        if (privateContribution === 1) draws.push("单手牌后门同花");
      }
    }
    if (!madeStraight && directStraightOuts.length === 0) {
      // All 10 five-rank windows; the highest-rank 5 window alone uses Ace low.
      const hasBackdoor = Array.from({ length: 10 }, (_, i) => i + 5).some(high => {
        const window = Array.from({ length: 5 }, (_, i) => (high - i === 1 ? 14 : high - i));
        return window.filter(rank => ranks.has(rank)).length === 3 &&
          privateRanks.some(rank => window.includes(rank) && !publicRanks.has(rank));
      });
      if (hasBackdoor) draws.push("后门顺");
    }
  }
  if (board.length < 5 && privateRanks[0] !== privateRanks[1]) {
    const n = privateRanks.filter((r) => r > topOfBoard).length;
    if (n === 1) draws.push("一张高张");
    if (n === 2) draws.push("两张高张");
  }
  const holeRanks = [combo[0], combo[2]];
  let detail: MadeDetail | undefined;
  let pairTier: MadeDetail | undefined;
  if (made === 0 && privateRanks.includes(highCard) && !publicRanks.has(highCard)) {
    if (highCard === 14) detail = "A高";
    if (highCard === 13) detail = "K高";
  }
  if (made === 1 || made === 3) {
    const repeatedRank = [...counts].find(
      ([, count]) => count === (made === 1 ? 2 : 3),
    )?.[0];
    const symbol =
      repeatedRank === undefined
        ? undefined
        : "23456789TJQKA"[repeatedRank - 2];
    const holeCount = holeRanks.filter((rank) => rank === symbol).length;
    const maxBoardRank = topOfBoard;
    if (made === 3)
      detail =
        holeCount === 2 ? "暗三条" : holeCount === 1 ? "明三条" : "公牌三条";
    else if (!holeCount) detail = "公牌对";
    else if (holeCount === 2)
      detail = repeatedRank! > maxBoardRank ? "口袋超对" : "口袋中低对";
    else {
      detail = repeatedRank === maxBoardRank ? "顶对" : "中底对";
      if (detail === "中底对")
        pairTier = repeatedRank === Math.min(...publicRanks) ? "底对" : "中对";
    }
  }
  if (made === 1 && detail !== undefined && detail !== "公牌对" &&
      (directStraightOuts.length > 0 || draws.includes("同花听牌"))) {
    draws.push(detail === "顶对" ? "带顶对听牌" :
      pairTier === "中对" ? "带中对听牌" : pairTier === "底对" ? "带底对听牌" : "带对子听牌");
  }
  const details = [detail, pairTier].filter((v): v is MadeDetail => v !== undefined);
  return {
    made: madeLabels[made], detail, details, draws, suits: [combo[1], combo[3]],
    ...(includeCompletions ? { straightDraw, flushDraw } : {}),
  };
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
            category.details.some((detail) => filters.madeDetail?.includes(detail))))) &&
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
