import { z } from "zod";

export const cpuSavePhases = [
  "prepare-frozen", "evaluate-bank", "encode-bank", "wait-encode", "write-bank",
  "quantize-policy", "replay-quantized", "encode-residual", "compress-policy",
  "root-check", "flush-manifest",
] as const;

const count = z.number().int().nonnegative().max(50);
const seconds = z.number().finite().nonnegative();
export const cpuSaveProgressSchema = z.object({
  phase: z.enum(cpuSavePhases),
  group: count.max(49).nullable(),
  completedGroups: count,
  totalGroups: count.min(1).nullable(),
  encoderWorkers: z.number().int().min(1).max(8),
  elapsedSeconds: seconds,
  estimatedRemainingSeconds: seconds.nullable(),
}).strict().superRefine((p, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: "custom", message });
  if (p.phase === "prepare-frozen") {
    if (p.totalGroups !== null || p.group !== null || p.completedGroups !== 0)
      invalid("Preparation does not know group totals");
  } else {
    if (p.totalGroups === null || p.completedGroups > p.totalGroups ||
        (p.group !== null && p.group >= p.totalGroups)) invalid("Invalid S3 group counts");
    if (["root-check", "flush-manifest"].includes(p.phase) &&
        (p.group !== null || p.completedGroups !== p.totalGroups))
      invalid("Finalization cannot precede committed groups");
  }
  if (p.completedGroups < 3 && p.estimatedRemainingSeconds !== null)
    invalid("Insufficient completed groups for an estimate");
});
export type CpuSaveProgress = z.infer<typeof cpuSaveProgressSchema>;

// The optional event describes the actual writer, not training iterations or success.
// Ignore malformed or stale telemetry instead of treating it as an archive failure.
export function acceptCpuSaveProgress(input: unknown, previous?: CpuSaveProgress): CpuSaveProgress | undefined {
  const parsed = cpuSaveProgressSchema.safeParse(input);
  if (!parsed.success) return;
  const next = parsed.data;
  if (previous && (next.completedGroups < previous.completedGroups ||
      (previous.totalGroups !== null && next.totalGroups !== previous.totalGroups))) return;
  return next;
}

export const cpuSaveResourcesSchema = z.object({
  encoderWorkers: z.number().int().min(1).max(8),
  encoderFallback: z.literal("memory-headroom").optional(),
}).strict().superRefine((p, ctx) => {
  if (p.encoderFallback && p.encoderWorkers !== 1)
    ctx.addIssue({ code: "custom", message: "Fallback must use one worker" });
});
export type CpuSaveResources = z.infer<typeof cpuSaveResourcesSchema>;
