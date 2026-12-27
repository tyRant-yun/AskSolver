import { z } from "zod";
import { sensitivityCard } from "../../../contracts/research-sensitivity.ts";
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

const probability = z
  .number()
  .min(0)
  .max(1 + 1e-8);
const observation = z
  .strictObject({
    path,
    board: pairedResult.shape.board,
    action: z.literal("call"),
    potCbb: z.number().int().positive(),
    callCbb: z.number().int().nonnegative(),
    sourceReach: probability,
    baselineReach: probability,
    lockedReach: probability,
    source: probability.nullable(),
    baseline: probability.nullable(),
    locked: probability.nullable(),
    baselineOnSource: probability.nullable(),
    lockedOnSource: probability.nullable(),
  })
  .refine(
    (n) =>
      n.sourceReach > 0 === (n.source !== null) &&
      n.baselineReach > 0 === (n.baseline !== null) &&
      n.lockedReach > 0 === (n.locked !== null) &&
      (!n.baselineReach ? n.baselineOnSource === null : true) &&
      (!n.lockedReach ? n.lockedOnSource === null : true),
  );

const opening = z
  .array(
    z.strictObject({
      action,
      source: probability,
      baseline: probability,
      locked: probability,
    }),
  )
  .min(2)
  .max(256)
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.action)).size === rows.length &&
      (["source", "baseline", "locked"] as const).every(
        (k) => Math.abs(rows.reduce((sum, row) => sum + row[k], 0) - 1) < 1e-8,
      ),
  );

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
    opening: opening.optional(),
    observations: observation.array().max(8).optional(),
    points: z.array(point).min(1).max(8),
  })
  .refine(
    (p) =>
      p.responder !== p.actor &&
      (!p.opening ||
        (p.mode === "response" &&
          !p.referenceRoot.length &&
          p.rootBoard.length === 4 &&
          !!p.observations?.length)) &&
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
// A displayed 0% is insufficient: require exact zero at the first decision,
// plus the same checked prefix and zero actual reach at every observed call.
export function bypassesCheck(p: PairedBrief) {
  const rows = p.opening;
  if (!rows || !p.observations?.length) return false;
  const i = rows.findIndex((row) => row.action === "check");
  return (
    i >= 0 &&
    rows[i].baseline === 0 &&
    rows[i].locked === 0 &&
    p.points.every((n) => n.path[0] === i && n.reach === 0) &&
    p.observations.every(
      (n) => n.path[0] === i && !n.baselineReach && !n.lockedReach,
    )
  );
}

export function bypassExplanation(text: (zh: string, en: string) => string) {
  return text(
    "所有调整都在过牌之后。两套最佳回应在起点都不过牌，所以都没有走到调整处。",
    "All changes follow a check. Neither best response checks at the start, so neither reaches those changes.",
  );
}

export const coachTask = taskState
  .extend({
    paired: pairedBrief.optional(),
    sensitivity: sensitivityCard.optional(),
  })
  .refine(
    (t) =>
      !t.sensitivity ||
      (!t.paired &&
        !t.studyId &&
        t.status === "succeeded" &&
        t.sensitivity.jobId === t.jobId),
  )
  .refine(
    (t) =>
      !t.paired ||
      (t.status === "succeeded" && !t.studyId && t.jobId === t.paired.jobId),
  );
export type CoachTask = z.infer<typeof coachTask>;

export function experimentQuality(
  basis: PairedBrief["qualityBasis"],
  text: (zh: string, en: string) => string,
) {
  return basis === "gpu-checkpoint-not-evaluated"
    ? text(
        "原 GPU 检查点未做全局评估。本次只核对所选窗口。",
        "The source GPU checkpoint lacks a global evaluation. These results cover the selected window.",
      )
    : text(
        "本次只核对所选窗口。请另查原档是否收敛。",
        "These results cover the selected window. Check the source study separately for convergence.",
      );
}

export function observationWindow(
  root: PairedBrief["referenceRoot"],
  text: (zh: string, en: string) => string,
) {
  return root.length
    ? text("起点路径 ", "Starting path ") + JSON.stringify(root)
    : text("原档起点", "Study start");
}

export function effectLabel(
  deltaBb: number,
  bounds?: [number, number],
  en = false,
) {
  if (bounds && bounds[0] <= 0 && bounds[1] >= 0)
    return en
      ? "Inconclusive because the interval includes zero"
      : "差异未确定，收益差区间包含零";
  if (Math.abs(deltaBb) < 0.001)
    return en
      ? "Below 0.001 bb, insufficient to mark an error"
      : "差异小于 0.001 bb，不据此判错";
  if (en)
    return deltaBb > 0
      ? "Payoff increased in this window"
      : "Payoff decreased in this window";
  return deltaBb > 0 ? "该窗口内收益增加" : "该窗口内收益减少";
}
