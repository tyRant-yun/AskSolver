import { z } from "zod";
export const cpuExecutionSchema = z
  .object({
    backendId: z.enum([
      "upstream-dcfr-cpu-rayon/1",
      "upstream-dcfr-cpu-single/1",
    ]),
    threads: z.number().int().positive(),
    parallelCompiled: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      v.threads > 1 !== (v.backendId === "upstream-dcfr-cpu-rayon/1") ||
      (v.threads > 1 && !v.parallelCompiled)
    )
      ctx.addIssue({
        code: "custom",
        message: "CPU backend and thread capability disagree",
      });
  });
export type CpuExecution = z.infer<typeof cpuExecutionSchema>;
