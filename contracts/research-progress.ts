import { z } from "zod";
import { operations } from "./research";

const localOperation = z
  .string()
  .max(40)
  .refine((name) => Object.hasOwn(operations, name));

export const researchActivity = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("preparing") }),
  z.strictObject({ phase: z.literal("local"), operation: localOperation }),
  z.strictObject({ phase: z.literal("model") }),
  z.strictObject({ phase: z.literal("synthesis") }),
  z.strictObject({ phase: z.literal("verifying") }),
]);
export type ResearchActivity = z.infer<typeof researchActivity>;

export const researchActivityEvent = z.strictObject({
  type: z.literal("activity"),
  turn: z.uuid(),
  seq: z.number().int().positive(),
  activity: researchActivity,
});
