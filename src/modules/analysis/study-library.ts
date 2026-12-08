import { z } from "zod";
import { refSchema } from "./domain.ts";
import { researchHypothesisSchema } from "./research-context.ts";

/** Independent identity: deliberately has no hand, report or Bot fields. */
export const studyRecordSchema = z
  .object({
    id: z.string().min(1),
    version: z.number().int().positive(),
    name: z.string().trim().min(1).max(200),
    workspaceId: z.string().min(1),
    updated: z.string().datetime(),
    input: researchHypothesisSchema,
    copiedFrom: refSchema.optional(),
  })
  .strict();
export type StudyRecord = z.infer<typeof studyRecordSchema>;
