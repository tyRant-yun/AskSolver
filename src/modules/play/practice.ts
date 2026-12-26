import { z } from "zod";
import { baseInput } from "../analysis/domain.ts";
import type { WorkbenchQuality } from "../../../contracts/study-quality.ts";

const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const combo = z
  .string()
  .regex(/^(?:[2-9TJQKA][cdhs]){2}$/)
  .refine((c) => c.slice(0, 2) !== c.slice(2), "同一张牌不能重复");
const range = z
  .record(combo, z.number().finite().min(0).max(1))
  .refine((r) => Object.keys(r).length <= 1326, "范围组合超过 1326");
const seat = z.union([z.literal(0), z.literal(1)]);
const chips = z.number().int().positive().max(20000);
const fraction = z.number().min(0.1).max(2);
const snapshot = z
  .string()
  .min(1)
  .max(512 * 1024);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const seed = z.string().trim().min(1).max(80);
const decision = z.number().int().min(0).max(299);
const write = baseInput.required({ requestId: true, expectedRevision: true });
const handId = z.string().uuid();

export const practiceBoard = z
  .array(card)
  .min(3)
  .max(5)
  .refine((v) => new Set(v).size === v.length, "公共牌重复");
export const practiceRanges = z.strictObject({
  board: practiceBoard,
  potCbb: z.number().int().positive().max(2_000_000),
  stacksCbb: z.tuple([chips, chips]),
  ranges: z.tuple([range, range]),
  betPotFractions: z.tuple([fraction, fraction, fraction]).optional(),
});
export const practiceStudy = z.strictObject({
  studyId: digest,
  gameId: digest,
  contextId: digest,
  policySha256: digest,
  sourceKind: z.enum(["cpu-physical-average/2", "resident-policy/1"]),
  inputSha256: digest.optional(),
  rounds: z.number().int().nonnegative().optional(),
});
export const practiceRoot = practiceRanges.extend({
  minBetCbb: chips,
  study: practiceStudy.optional(),
  rangeSnapshot: snapshot.optional(),
});
const opponent = z.enum(["balanced", "tight", "aggressive", "policy"]);
export const practiceStart = write
  .extend({
    source: z.discriminatedUnion("kind", [
      practiceRanges.extend({ kind: z.literal("ranges") }),
      z.strictObject({
        kind: z.literal("snapshot"),
        board: practiceBoard,
        snapshot,
        betPotFractions: practiceRanges.shape.betPotFractions,
      }),
      z.strictObject({ kind: z.literal("study"), studyId: digest }),
    ]),
    hero: z.union([seat, z.literal("random")]).default("random"),
    heroCombo: combo.optional(),
    seed: seed.optional(),
    opponent: opponent.optional(),
  })
  .strict();
export const practiceSchemas = {
  game_practice_start: practiceStart,
  game_practice_control: write
    .extend({
      handId,
      handRevision: z.number().int().nonnegative(),
      operation: z.enum(["stop", "resume", "approximate"]),
    })
    .strict(),
};
export const practiceTools: Record<keyof typeof practiceSchemas, string> = {
  game_practice_start:
    "按两个物理组合权重范围或指定研究 SHA 创建翻后单挑，0=OOP、1=IP，100 cbb=1 bb",
  game_practice_control:
    "结束本手并保留原记录，或重试暂停的同档对手、明确改用近似对手",
};

export const practiceSession = z.strictObject({
  version: z.literal("practice-hand/1"),
  root: practiceRoot,
  rootHash: digest,
  hero: seat,
  heroCombo: combo.optional(),
  opponent,
  seed,
  profileHash: digest,
  pause: z
    .enum(["off-tree", "unavailable", "unreachable", "mismatch"])
    .optional(),
  switchedAt: decision.optional(),
  sizesCbb: z.array(chips).max(128).optional(),
  repeat: z.strictObject({ handId, from: decision }).optional(),
});

export type PracticeSeat = z.infer<typeof seat>;
export type PracticeRoot = z.infer<typeof practiceRoot>;
export type PracticeSession = z.infer<typeof practiceSession>;
export type PracticeStart = z.infer<typeof practiceStart>;
export type PracticeOpponent = z.infer<typeof opponent>;
export type PracticeStudy = z.infer<typeof practiceStudy>;
export type PracticeSource = PracticeStart["source"];
export type PracticeQuality = WorkbenchQuality;
export type PracticeView = {
  origin: "study" | "ranges" | "snapshot";
  opponent: PracticeOpponent;
  hero: PracticeSeat;
  rootStreet: number;
  potCbb: number;
  stacksCbb: [number, number];
  minBetCbb: number;
  pause?: PracticeSession["pause"];
  switchedAt?: number;
  sizesCbb?: number[];
  repeatFrom?: number;
};
