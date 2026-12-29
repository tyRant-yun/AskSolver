import { z } from "zod";
import { studyDraftSchema } from "./study-draft";

// Only an input snapshot may cross the navigation boundary. In particular,
// no preflight receipt, job id or solver result can enable the next run.
export const cpuSettings = z
  .object({
    bits: z.union([z.literal(8), z.literal(16), z.literal(32)]),
    threads: z.number().int().positive(),
    byteAudit: z.boolean(),
    adaptive: z.boolean(),
    preferNative: z.boolean(),
  })
  .strict();
export type CpuSettings = z.infer<typeof cpuSettings>;

const input = z
  .object({
    studyId: z.string().regex(/^[a-f0-9]{64}$/),
    draft: studyDraftSchema,
    settings: cpuSettings,
  })
  .strict();
export type SavedCpuInput = z.infer<typeof input>;

export function copyCpuInput(value: unknown, studyId: string | undefined) {
  if (!studyId) return;
  const parsed = input.safeParse(value);
  if (!parsed.success || parsed.data.studyId !== studyId) return;
  return { studioDraft: parsed.data.draft, cpuSettings: parsed.data.settings };
}
