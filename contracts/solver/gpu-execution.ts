import { z } from "zod";

export const cudaAlgorithm = "riverline-cuda-exact-v1";
export const gpuExecutionSchema = z
  .object({
    backendId: z.literal("gpu-cuda-dcfr"),
    device: z.string().min(1).max(200),
    precision: z.literal("f32"),
    workerPid: z.number().int().positive(),
    jobContainment: z.enum(["win32-kill-on-close", "posix-worker"]),
  })
  .strict();

export type GpuExecution = z.infer<typeof gpuExecutionSchema>;
