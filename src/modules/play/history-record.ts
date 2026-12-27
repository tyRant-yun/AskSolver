import { z } from "zod";
import { tableSeats } from "../analysis/preflop-table-context.ts";
import { baseInput } from "../analysis/domain.ts";

const seat = z.int().min(0).max(8);
const cbb = z.int().min(0).max(10_000_000);
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/),
  combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const index = z.int().min(0).max(159);
export const historyMove = z.strictObject({
  seat,
  street: z.int().min(0).max(3),
  kind: z.enum(["check", "fold", "call", "raise"]),
  toCbb: cbb.optional(),
  paidCbb: cbb.optional(),
  raiseCbb: cbb.optional(),
  bet: z.boolean().optional(),
  allIn: z.boolean().optional(),
});
export const historyRecord = z
  .strictObject({
    version: z.literal("finished-hand/1"),
    format: z.enum(["stars", "gg", "manual"]),
    bigBlind: z
      .string()
      .max(14)
      .regex(/^\d{1,8}(?:\.\d{1,4})?$/)
      .refine((v) => Number(v) > 0),
    sbCbb: cbb.positive().max(100),
    stacksCbb: z.array(cbb.positive()).min(2).max(9),
    hero: seat,
    cards: z.array(combo.nullable()).min(2).max(9),
    board: z.array(card).max(5),
    actions: z.array(historyMove).min(1).max(160),
    potCbb: cbb.positive(),
    rakeCbb: cbb,
    awardsCbb: z.array(cbb).min(2).max(9),
    refund: z.strictObject({ seat, cbb: cbb.positive() }).optional(),
  })
  .refine(
    (h) =>
      h.stacksCbb.length === h.cards.length &&
      h.cards.length === h.awardsCbb.length &&
      !!h.cards[h.hero] &&
      [0, 3, 4, 5].includes(h.board.length),
    "牌面、本人或座位数量不一致",
  );
export type HistoryRecord = z.infer<typeof historyRecord>;
export type HistoryMove = z.infer<typeof historyMove>;
export function seatNames(n: number) {
  if (n === 2) return ["BB", "BTN/SB"];
  const beforeButton =
    n >= 7
      ? [...tableSeats["9max"].slice(0, n - 6), "LJ", "HJ", "CO"]
      : tableSeats["6max"].slice(6 - n, 3);
  return ["SB", "BB", ...beforeButton, "BTN"];
}
export type HistoryFrame = {
  seats: number[];
  stacksCbb: number[];
  potCbb: number;
  first: number;
};
export type HistoryStep = {
  index: number;
  street: number;
  hero: number;
  seat: number;
  kind: HistoryMove["kind"];
  board: string[];
  initial: HistoryFrame;
  potCbb: number;
  betsCbb: number[];
  stacksCbb: number[];
  live: number[];
  owedCbb: number;
  callCbb: number;
  contestablePotCbb: number;
  toCbb: number;
  paidCbb: number;
};
export type HistoryReview = {
  steps: HistoryStep[];
  refund: { seat: number; cbb: number } | null;
  netCbb: number[];
  key: number[];
  showdown: "verified" | "unknown" | "fold";
};
export type HistoryItem = {
  id: string;
  record: HistoryRecord;
  review: HistoryReview;
  digest: string;
};
export type HistoryRow = {
  id: string;
  players: number;
  format: HistoryRecord["format"];
  hero: number;
  board: string[];
  netCbb: number;
  steps: number;
};
export type HistorySeed = {
  version: "history-draft/1";
  id: string;
  decision: number;
  digest: string;
  board: string[];
  stacksCbb: [number, number];
  potCbb: number;
  seats: [number, number];
  hero: 0 | 1;
  line: { actor: 0 | 1; kind: HistoryMove["kind"]; toCbb: number }[];
  assumption: "preflop" | "public-prefix" | "multiway-prefix";
  ranges: [Record<string, number>, Record<string, number>];
};
const write = baseInput.required({ requestId: true, expectedRevision: true });
const id = z.uuid();
const at = baseInput.extend({ id, decision: index }).strict();
export const historySchemas = {
  game_history_list: baseInput
    .extend({ offset: z.int().nonnegative().max(1e7).default(0) })
    .strict(),
  game_history_save: write
    .extend({
      record: historyRecord,
      confirmation: z.literal("finished-off-table/1"),
    })
    .strict(),
  game_history_get: baseInput.extend({ id }).strict(),
  game_history_draft: at,
  game_history_teaching: at,
};
export const historyTools: Record<keyof typeof historySchemas, string> = {
  game_history_list: "列出已完局的本机脱敏离桌牌谱，按导入顺序分页",
  game_history_save:
    "明确确认已经完局后，按完整行动与结算核对离桌牌谱并去重保存，不接受原文和昵称",
  game_history_get: "仅离桌回看已保存、可核对的完局牌谱",
  game_history_draft:
    "从离桌记录中的翻后双人街生成待预检的研究假设，保留金额并单列估算范围",
  game_history_teaching:
    "读取已完局的本人决定，仅返回决定前公开信息、本人选择与计算边界",
};
