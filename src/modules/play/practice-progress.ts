import { z } from "zod";
import { practiceReviewSchema } from "./practice-evidence.ts";

export const practiceGradeSchema = z.strictObject({
  review: practiceReviewSchema,
  status: z.enum(["counted", "duplicate", "unrated", "excluded"]),
});
export type PracticeGrade = z.infer<typeof practiceGradeSchema>;
const count = z.number().int().nonnegative();
const group = z
  .strictObject({
    hero: z.union([z.literal(0), z.literal(1)]),
    street: count.min(1).max(3),
    facing: z.enum(["open", "bet", "raise"]),
    opportunities: count.positive(),
    errors: count,
    errorRate: z.number().min(0).max(1),
    meanLossBb: z.number().positive().nullable(),
    priority: z.number().nonnegative(),
    focus: z
      .strictObject({
        handId: z.string().uuid(),
        decision: count.max(299),
        lossBb: z.number().positive(),
      })
      .nullable(),
  })
  .refine(
    (g) =>
      g.errors <= g.opportunities &&
      g.errorRate === g.errors / g.opportunities &&
      (g.errors === 0) === (g.focus === null) &&
      (g.errors === 0) === (g.meanLossBb === null),
  );
export const practiceProgressSchema = z
  .strictObject({
    version: z.literal("practice-progress/1"),
    opportunities: count,
    errors: count,
    groups: z.array(group).max(18),
  })
  .refine(
    (p) =>
      p.groups.reduce((sum, g) => sum + g.opportunities, 0) ===
        p.opportunities &&
      p.groups.reduce((sum, g) => sum + g.errors, 0) === p.errors,
  );
export type PracticeProgress = z.infer<typeof practiceProgressSchema>;
