import { z } from "zod";
import { cpuSaveProgressSchema } from "./solver/cpu-save-progress.ts";

export const computeJobPath = "/api/analysis/compute-jobs";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.uuid();
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const board = z.array(z.string().regex(/^[2-9TJQKA][cdhs]$/)).min(3).max(5);
const source = z.object({
  kind: z.literal("gpu"), id, manifest: digest,
}).strict();
const output = z.discriminatedUnion("kind", [
  source,
  z.object({ kind: z.literal("study"), key: digest }).strict(),
]);
export const computeJob = z.object({
  id, engine: z.enum(["cpu", "gpu"]),
  name: z.string().max(120).optional(),
  board: board.optional(),
  pot: count.optional(), stack: count.optional(),
  inputSha256: digest,
  storage: z.enum(["full", "standard", "compact", "rlp", "policy"]),
  source: source.optional(),
  status: z.enum(["running", "saved", "failed", "cancelled", "interrupted", "recovery"]),
  startedAt: count, updatedAt: count,
  phase: z.string().max(64),
  phaseStartedAt: count,
  rounds: count.optional(), limit: count.optional(),
  nodes: count.optional(),
  done: count.optional(), total: count.optional(),
  saveProgress: cpuSaveProgressSchema.optional(),
  canCancel: z.boolean(),
  cancelRequested: z.boolean(),
  reason: z.string().max(500).optional(),
  output: output.optional(),
}).strict().superRefine((job,ctx)=>{
  if(job.status==="saved"&&!job.output || job.status==="running"&&job.output ||
    job.status!=="running"&&job.canCancel || job.updatedAt<job.startedAt || job.phaseStartedAt<job.startedAt) {
    ctx.addIssue({code:"custom",message:"Inconsistent compute job receipt"});
  }
});
export type ComputeJob = z.infer<typeof computeJob>;
export const computeJobsReply = z.object({ jobs: z.array(computeJob).max(12) }).strict();
export const computeJobCommand = z.discriminatedUnion("op", [
  z.object({op:z.literal("list")}).strict(),
  z.object({op:z.literal("cancel"),id}).strict(),
]);
