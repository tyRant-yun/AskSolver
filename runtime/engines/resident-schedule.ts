import { z } from "zod";
import {
  checkpointStride,
  dcfrMaxRounds,
} from "../../contracts/solver/resident-worker-pin.ts";

export const cfr = "alternating-cfr-plus-linear-f32/1";
export const dcfr = "alternating-dcfr-1.5-0-2-f32/1";
const round = z.number().int().min(1).max(dcfrMaxRounds);
export const target = z.number().positive().max(100);
export const schedule = z.object({
  delay: z.literal(0),
  limit: round,
  targetHalfPct: target.nullable(),
  checkpoints: z.array(round).min(1).max(64),
  curve: z
    .array(z.object({ rounds: round, half_pct: z.number().finite() }))
    .min(1)
    .max(64),
});

export function checkpoints(limit: number, goal?: number) {
  const list: number[] = [];
  if (goal !== undefined) {
    const stride = checkpointStride(limit);
    for (let step = stride; step < limit; step += stride) list.push(step);
  }
  return [...list, limit];
}

type Plan = { rounds: number; algorithm: string; targetHalfPct?: number };
export function trainingArgs(plan: Plan) {
  const args = ["--rounds", String(plan.rounds)];
  if (plan.algorithm === dcfr) args.push("--dcfr");
  if (plan.targetHalfPct !== undefined) {
    const extra = checkpoints(plan.rounds, plan.targetHalfPct).slice(0, -1);
    if (extra.length) args.push("--checkpoints", extra.join(","));
    args.push("--target-half-pct", String(plan.targetHalfPct));
  }
  return args;
}

// A valid stop is the first hit, including a hit at the round limit.
export function verifyTraining(
  r: {
    algorithm: string;
    schedule?: z.infer<typeof schedule>;
    gpu: { rounds: number; half_pct: number };
    stopReason: string;
  },
  plan: Plan,
) {
  const s = r.schedule,
    goal = plan.targetHalfPct;
  const reject = (): never => {
    throw Error("CUDA_SCHEDULE_MISMATCH");
  };
  if (r.algorithm !== plan.algorithm) reject();
  if (!s) {
    if (
      goal !== undefined ||
      plan.algorithm !== cfr ||
      r.gpu.rounds !== plan.rounds ||
      r.stopReason !== "iteration-limit"
    )
      reject();
    return;
  }
  const expected = checkpoints(plan.rounds, goal);
  const last = s.curve.at(-1);
  const hit = s.curve.findIndex(
    (p) => goal !== undefined && p.half_pct >= 0 && p.half_pct <= goal,
  );
  if (
    (goal === undefined && plan.algorithm === cfr) ||
    s.limit !== plan.rounds ||
    s.targetHalfPct !== (goal ?? null) ||
    s.checkpoints.length !== expected.length ||
    s.checkpoints.some((n, i) => n !== expected[i]) ||
    s.curve.some((p, i) => p.rounds !== expected[i]) ||
    !last ||
    last.rounds !== r.gpu.rounds ||
    last.half_pct !== r.gpu.half_pct ||
    (hit < 0
      ? r.stopReason !== "iteration-limit" || last.rounds !== plan.rounds
      : r.stopReason !== "gpu-checkpoint-target" || hit !== s.curve.length - 1)
  )
    reject();
}
