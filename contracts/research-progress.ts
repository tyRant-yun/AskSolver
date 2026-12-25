import { z } from "zod";
import { operations } from "./research";

const localOperation = z
  .string()
  .max(40)
  .refine((name) => Object.hasOwn(operations, name));

export const researchActivity = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("preparing") }),
  z.strictObject({ phase: z.literal("local"), operation: localOperation }),
  z.strictObject({ phase: z.literal("model"), progress:z.enum(["waiting","receiving","public-text"]).optional(), request:z.number().int().min(1).max(24).optional() }),
  z.strictObject({ phase: z.literal("synthesis"), progress:z.enum(["waiting","receiving","public-text"]).optional(), request:z.number().int().min(1).max(24).optional() }),
  z.strictObject({ phase: z.literal("verifying") }),
]);
export type ResearchActivity = z.infer<typeof researchActivity>;

export const researchDraftEvent = z.strictObject({
  type: z.literal("draft"),
  turn: z.uuid(),
  seq: z.number().int().positive(),
  text: z.string().max(16000),
});

export const researchActivityEvent = z.strictObject({
  type: z.literal("activity"),
  turn: z.uuid(),
  seq: z.number().int().positive(),
  activity: researchActivity,
});
