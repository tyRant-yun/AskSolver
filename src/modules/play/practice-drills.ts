import { z } from "zod";
import { baseInput } from "../analysis/domain.ts";
import { profileTopic } from "./player-profile.ts";

export const drillKind = z.enum([
  "choice",
  "frequency",
  "range",
  "sizing",
  "blocker",
  "adjust",
]);
export type DrillKind = z.infer<typeof drillKind>;
export const drillMode = z.enum([
  ...drillKind.options,
  "mixed",
  "daily",
  "archive",
  "archive-frequency",
  "mistake",
  "retry",
  "due",
]);
export type DrillMode = z.infer<typeof drillMode>;
const count = z.int().nonnegative(),
  cbb = count.max(2_000_000);
const combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const action = z
  .string()
  .regex(/^(?:(?:bet|raise)-to:[1-9]\d{0,6}|check|fold|call)$/);
const percent = z.number().min(0).max(100);
const level = z.int().min(1).max(3);
const date = z.iso.date();
const response = z.union([
  z.strictObject({ choice: action }),
  z.strictObject({ percent }),
  z.strictObject({
    combos: z
      .array(combo)
      .min(1)
      .max(12)
      .refine((v) => new Set(v).size === v.length),
  }),
  z.strictObject({ amountCbb: cbb }),
]);
export type DrillAnswer = z.infer<typeof response>;
export const drillQuestionSchema = z.strictObject({
  version: z.literal("practice-drill/1"),
  id: z.uuid(),
  kind: drillKind,
  level,
  source: z.enum(["math", "archive"]),
  board: z
    .array(z.string().regex(/^[2-9TJQKA][cdhs]$/))
    .min(3)
    .max(5),
  potCbb: cbb,
  callCbb: cbb,
  hero: combo.optional(),
  seat: z.int().min(0).max(1).optional(),
  stacksCbb: z.tuple([cbb, cbb]).optional(),
  betsCbb: z.tuple([cbb, cbb]).optional(),
  history: z
    .array(
      z.strictObject({
        actor: z.int().min(0).max(1),
        street: z.int().min(1).max(3),
        label: action,
      }),
    )
    .max(24)
    .optional(),
  menu: z.array(action).max(128).optional(),
  target: action.optional(),
  tolerancePct: percent.optional(),
  sizePct: z.int().min(10).max(200).optional(),
  reductionPct: percent.optional(),
  candidates: z.array(combo).min(2).max(12).optional(),
  range: z
    .array(
      z.strictObject({
        combo,
        units: z.int().positive().max(100),
        betPct: percent.optional(),
        bluff: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(12)
    .optional(),
});
export type DrillQuestion = z.infer<typeof drillQuestionSchema>;
const ref = z.strictObject({ handId: z.uuid(), decision: count.max(299) });
export const drillResultSchema = z.strictObject({
  id: z.uuid(),
  correct: z.boolean().nullable(),
  expected: response.optional(),
  reason: z.enum([
    "price",
    "weighted",
    "profitable",
    "raise-to",
    "removed",
    "reduced",
    "reference",
    "missing",
    "best",
    "close",
    "in-mix",
    "loss",
    "unrated",
  ]),
  reference: ref.optional(),
  nextDue: date.nullable(),
  breakdown: z
    .array(
      z.strictObject({
        combo,
        share: z.number().min(0).max(1),
        evBb: z.number().optional(),
      }),
    )
    .max(12)
    .optional(),
  policy: z
    .array(
      z.strictObject({
        label: action,
        frequency: z.number().min(0).max(1),
        evBb: z.number().nullable(),
      }),
    )
    .max(128)
    .optional(),
  gapBb: z.number().nonnegative().nullable().optional(),
});
export type DrillResult = z.infer<typeof drillResultSchema>;
export const dailyPlanSchema = z.strictObject({
  version: z.literal("practice-plan/1"),
  day: date,
  today: z.strictObject({
    completed: count,
    correct: count,
    unrated: count,
    goal: count.positive(),
  }),
  dueCount: count,
  retryCount: count,
  archiveCount: count,
  mistakeCount: count,
  focus: z
    .strictObject({
      topic: profileTopic,
      rated: count,
      errors: count,
      meanLossBb: z.number().positive(),
    })
    .nullable(),
  next: z.strictObject({
    mode: drillMode,
    reason: z.enum(["due", "mistake", "focus", "archive", "balance", "retry"]),
    level,
  }),
  skills: z
    .array(
      z.strictObject({
        kind: drillKind,
        level,
        completed: count,
        correct: count,
        due: date.nullable(),
      }),
    )
    .length(drillKind.options.length),
});
export type DailyPlan = z.infer<typeof dailyPlanSchema>;
const write = baseInput.required({ requestId: true, expectedRevision: true });
export const drillSchemas = {
  game_practice_plan: baseInput.strict(),
  game_drill_get: baseInput.strict(),
  game_drill_start: write.extend({ mode: drillMode }).strict(),
  game_drill_answer: write.extend({ id: z.uuid(), answer: response }).strict(),
  game_drill_cancel: write.extend({ id: z.uuid() }).strict(),
};
export const drillTools: Record<keyof typeof drillSchemas, string> = {
  game_practice_plan:
    "读取当日练习安排、复习与题型记录，不含原答案。作答期间不可用",
  game_drill_get: "只读恢复当前未答题，不返回解、对手底牌、题源指针或作答记录",
  game_drill_start: "按本机计划或手选模式开始一道独立训练，不返回答案",
  game_drill_answer:
    "提交当前题的一次作答，按可核对的原档或公开算式反馈，独立于对局评分",
  game_drill_cancel: "放弃当前题并恢复查看权限，取消不计分也不返回答案",
};
