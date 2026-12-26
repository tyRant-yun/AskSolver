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
const review = baseInput
  .extend({ handId, decision, cancellationId: z.string().uuid().optional() })
  .strict();
export const practiceSchemas = {
  game_practice_studies: baseInput
    .extend({
      offset: z.number().int().nonnegative().default(0),
      limit: z.number().int().min(1).max(100).default(25),
    })
    .strict(),
  game_practice_preview: baseInput.extend({ studyId: digest }).strict(),
  game_practice_snapshot: baseInput.extend({ handId }).strict(),
  game_practice_repeat: write
    .extend({
      handId,
      mode: z.enum(["decision", "fresh"]),
      decision: decision.optional(),
    })
    .strict()
    .refine(
      (input) => (input.mode === "decision") === (input.decision !== undefined),
      "从本人决定开始时必须指定序号，随机发牌时不指定序号",
    ),
  game_practice_progress: baseInput.strict(),
  game_practice_grade: review.required({
    requestId: true,
    expectedRevision: true,
  }),
  game_practice_reset: write
    .extend({ confirmation: z.literal("reset-practice-progress/1") })
    .strict(),
  game_practice_review: review,
  game_practice_teaching: review,
  game_practice_cancel: baseInput
    .extend({ handId, cancellationId: z.string().uuid() })
    .strict(),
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
  game_practice_studies:
    "分页查看本地已有研究。候选仍须逐档预检，作答中拒绝读取",
  game_practice_preview:
    "只读核对双席实体范围、筹码、档案身份与质量，禁止代填缺失条件",
  game_practice_snapshot:
    "读取已完局的 practice-snapshot/1，含双席物理组合、逐步价格与结算，不导出牌堆或种子",
  game_practice_repeat:
    "从本人某步带提示重练同手，或同范围重新随机发牌，原手只读保留",
  game_practice_progress:
    "查看本机本人可核对决策的样本与练习重点，仅完局后可用",
  game_practice_grade:
    "按原记录复盘本人的一步，合格且未重复的本地决定计入学习进度。不可指定评分",
  game_practice_reset:
    "经用户明确确认后清除本工作区全部练习进度，保留牌局、研究和复盘能力",
  game_practice_review:
    "完局后查看 practice-review/1 指定一步的物理行动、频率与可核对的 EV",
  game_practice_teaching:
    "仅按明确选择讲解本人已完成的决定，不返回其他人底牌或未来牌",
  game_practice_cancel: "仅取消同一手牌和取消令牌的按需复盘，不改变牌局",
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
export type PracticeStudyPage = {
  offset: number;
  total: number;
  entries: {
    studyId: string;
    title: string;
    board: string[];
    gameId: string;
    supported: boolean;
  }[];
};
export type PracticeStudyPreview = {
  root: PracticeRoot;
  rootHash: string;
  quality: PracticeQuality;
};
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
