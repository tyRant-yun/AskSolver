import {
  parseRange,
  rangeText,
  requireCompatibleRanges,
  studyBoard,
} from "../analysis/range-text";
import { describeRange } from "../analysis/range-builder-model";
import { centibb } from "../analysis/river-tree-draft";
import {
  parseRangeSnapshot,
  practiceRangeSource,
} from "../analysis/studio-snapshot";
import type { PracticeSource } from "./practice";

export type RangeEntry = { text: string; unit: "percent" | "fraction" };
export type PracticeDraft = {
  board: string;
  pot: string;
  stacks: [string, string];
  sizes: [string, string, string];
  ranges: [RangeEntry, RangeEntry];
  snapshot?: string;
};
export const example: PracticeDraft = {
  board: "Jh 9d 2d",
  pot: "5.50",
  stacks: ["97.5", "97.5"],
  sizes: ["50", "66", "75"],
  ranges: [
    { text: "77, 99, AJs:65, KQs:50, T9s:25", unit: "percent" },
    { text: "AA:25, TT, AQs, KJs:75, 98s:40", unit: "percent" },
  ],
};
export function draftFromWeights(weights: Record<string, number>): RangeEntry {
  return { text: rangeText(weights), unit: "percent" };
}
function fractions(values: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(values).map(([c, w]) => [c, w / 10000]),
  );
}
const validateSize = (s: string) => {
  const value = Number(s);
  if (!/^\d+(?:\.\d+)?$/.test(s) || !(value >= 10 && value <= 200))
    throw Error("各街下注比例需为 10% 至 200%");
  return value / 100;
};
function checkStack(cbb: number) {
  if (cbb <= 0 || cbb > 20000) throw Error("后手需在 0.01 至 200 bb 之间");
  return cbb;
}

export function preparePractice(
  draft: PracticeDraft,
  mode: "ranges" | "snapshot",
) {
  const board = studyBoard(draft.board);
  if (board.length < 3)
    throw Error("请填写翻牌、转牌或河牌所需的 3 至 5 张公共牌");
  const [flop, turn, river] = draft.sizes;
  const betPotFractions: [number, number, number] = [
    validateSize(flop),
    validateSize(turn),
    validateSize(river),
  ];
  if (mode === "snapshot") {
    if (!draft.snapshot) throw Error("请打开 Range Studio 的双席快照");
    const snapshot = parseRangeSnapshot(draft.snapshot);
    const source = practiceRangeSource(snapshot, board);
    checkStack(snapshot.stackCbb);
    const request: PracticeSource = {
      kind: "snapshot",
      board,
      snapshot: draft.snapshot,
      betPotFractions,
    };
    return {
      source: request,
      board,
      details: snapshot,
      stacks: source.stacksCbb,
      rows: [
        describeRange(snapshot.oop, board),
        describeRange(snapshot.ip, board),
      ],
    };
  }
  const rows = draft.ranges.map((r) => {
    const raw = parseRange(r.text, r.unit);
    return { rawWeights: raw, ...describeRange(raw, board) };
  });
  requireCompatibleRanges([rows[0], rows[1]]);
  const potCbb = centibb(draft.pot);
  if (potCbb < 1 || potCbb > 2_000_000)
    throw Error("底池需在 0.01 至 20,000 bb 之间");
  const stacksCbb: [number, number] = [
    checkStack(centibb(draft.stacks[0])),
    checkStack(centibb(draft.stacks[1])),
  ];
  const source: PracticeSource = {
    kind: "ranges",
    board,
    potCbb,
    stacksCbb,
    betPotFractions,
    ranges: [fractions(rows[0].rawWeights), fractions(rows[1].rawWeights)],
  };
  return { source, board, rows, stacks: stacksCbb };
}
