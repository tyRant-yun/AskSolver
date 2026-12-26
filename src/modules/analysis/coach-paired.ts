import { z } from "zod";
import { taskState } from "../../../contracts/research-agent.ts";
import {
  action,
  hand,
  path,
  seat,
} from "../../../contracts/research-paired.ts";
import { pairedResult } from "../../../contracts/research-paired-report.ts";

const side = z.strictObject({
  evBb: z.number(),
  rounds: z.number().int().positive(),
  stop: pairedResult.shape.baseline.shape.stop,
  targetMet: z.boolean().nullable(),
  restrictedPct: z.number().nonnegative(),
  unlockedPct: z.number().nonnegative(),
  trainingMs: z.number().nonnegative(),
  convergenceMs: z.number().nonnegative(),
});
const point = z.strictObject({
  path,
  actor: seat,
  board: pairedResult.shape.board,
  callCbb: z.number().int().nonnegative(),
  potCbb: z.number().int().positive(),
  reach: z.number().nonnegative(),
  count: z.number().int().positive(),
  sample: z
    .array(
      z.strictObject({
        combo: hand,
        action,
        from: z.number(),
        to: z.number(),
        jointMass: z.number().positive(),
      }),
    )
    .max(4),
});

// Only a bounded view of an authenticated job crosses the coach boundary.
// The full experiment and all the physical rows remain in the research store.
export const pairedBrief = pairedResult
  .pick({
    version: true,
    jobId: true,
    evidenceSha256: true,
    engineCommit: true,
    referenceStudyId: true,
    referenceRoot: true,
    referencePath: true,
    qualityBasis: true,
    rootBoard: true,
    rootPotCbb: true,
    actor: true,
    responder: true,
    mode: true,
    targetPctPot: true,
    deltaBb: true,
    bothMet: true,
    deltaBoundsBb: true,
    units: true,
  })
  .extend({
    sourceBb: z.number(),
    fixedBb: z.number(),
    adaptationBb: z.number().optional(),
    baseline: side,
    locked: side,
    points: z.array(point).min(1).max(8),
  })
  .refine(
    (p) =>
      p.responder !== p.actor &&
      p.points.every((n) => n.actor === p.actor) &&
      Math.abs(p.locked.evBb - p.baseline.evBb - p.deltaBb) < 1e-8 &&
      (p.mode === "response"
        ? !p.deltaBoundsBb &&
          p.bothMet === null &&
          p.baseline.stop === "exact-response" &&
          p.locked.stop === "exact-response"
        : !!p.deltaBoundsBb &&
          p.deltaBoundsBb[0] <= p.deltaBoundsBb[1] &&
          p.bothMet === (p.baseline.targetMet && p.locked.targetMet)),
  );
export type PairedBrief = z.infer<typeof pairedBrief>;
export const coachTask = taskState
  .extend({ paired: pairedBrief.optional() })
  .refine(
    (t) =>
      !t.paired ||
      (t.status === "succeeded" && !t.studyId && t.jobId === t.paired.jobId),
  );
export type CoachTask = z.infer<typeof coachTask>;

export function effectLabel(deltaBb: number, bounds?: [number, number]) {
  if (bounds && bounds[0] <= 0 && bounds[1] >= 0)
    return "差异未确定，收益差区间包含零";
  if (Math.abs(deltaBb) < 0.001) return "差异小于 0.001 bb，不据此判错";
  return deltaBb > 0 ? "该窗口内收益增加" : "该窗口内收益减少";
}
