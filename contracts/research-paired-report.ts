import { z } from "zod";
import { lockLimitDetail } from "./solver/lock-budget.ts";
import { lockPlan } from "./research.ts";
import { action, card, digest, hand, pairedVersion, path, seat } from "./research-paired.ts";

const count = z.number().int().nonnegative();
const pos = count.positive();
const prob = z.number().min(0).max(1 + 1e-10);
const mix = z.array(prob).min(1).max(256);
const ms = z.number().nonnegative();
const values = z.tuple([z.number(), z.number()]);
const info = z.strictObject({
  path, board: z.array(card).min(3).max(5), actor: seat.nullable(),
  kind: z.enum(["decision", "chance", "showdown", "fold"]),
  actions: z.array(action).max(256), paidCbb: z.tuple([count, count]), callCbb: count, potCbb: pos,
});
const target = info.extend({
  kind: z.literal("decision"), actor: seat, referenceReach: prob.positive(), affectedMass: prob.positive(),
  rows: z.array(z.strictObject({
    combo: hand, reference: mix, fixed: mix, uniformRemainder: z.boolean(),
    referenceJointMass: z.number().positive(),
  })).min(1).max(1326),
});
export const traversalVersion = "physical-window-work/1";
export const maxPairedWork = 250_000_000;
const width = pos.max(1326);
const cost = z.strictObject({
  nodes: pos, pairCells: pos.max(20_000_000), terminalCells: pos, actionCells: z.tuple([count, count]),
  maxDepth: count, work: pos.max(maxPairedWork), estimatedBytes: pos.safe(),
  estimatedReaderBytes: pos.safe(), estimatedArchiveBytes: pos.max(1024 ** 2),
  backend: z.literal("cpu-fp64"), rounds: pos.max(4096), vramBytes: z.literal(0),
  traversal: z.strictObject({
    protocol: z.literal(traversalVersion), widths: z.tuple([width, width]), work: pos.max(maxPairedWork),
  }).optional(),
}).refine(c => {
  // Historical jobs predate traversal accounting and keep their old limit.
  if (!c.traversal) return c.nodes <= 20_000;
  const { widths: [a, b], work } = c.traversal;
  const [x, y] = c.actionCells;
  return work === c.nodes * (1024 + a + b) && c.maxDepth <= 96 &&
    c.pairCells === c.nodes * a * b && c.terminalCells <= c.pairCells &&
    c.terminalCells % (a * b) === 0 && x % a === 0 && y % b === 0 &&
    c.work === work + (c.terminalCells + x + y) * (2 * c.rounds + 10);
}, "窗口物理规模或配对工作量不一致");

export const pairedHeader = z.strictObject({
  version: z.literal(pairedVersion), referenceStudyId: digest, referenceRoot: path, referencePath: path,
  referencePolicySha256: digest, gameId: digest, contextId: digest, actor: seat,
  inputSha256: digest.nullable(), topologySha256: digest.nullable(), referenceReach: prob.positive(),
  qualityBasis: z.enum(["training-source", "gpu-checkpoint-not-evaluated"]),
  sourceRounds: count.nullable(), effectiveStackCbb: pos,
  rootBoard: info.shape.board, board: info.shape.board, actions: z.array(action).min(2).max(256),
  rootPotCbb: pos, sourceKind: z.enum(["cpu-physical-average/2", "resident-policy/1"]),
  mode: lockPlan.shape.mode, rounds: pos.max(4096), cost, constraints: z.array(target).min(1).max(8),
  targetPctPot: z.number().positive().max(100), constraintSha256: digest, reportSha256: digest,
  openMs: ms, workerMs: ms,
});

const row = z.strictObject({
  combo: hand, blocked: z.boolean(), status: z.enum(["board-blocked", "zero-reach", "no-opponent", "live"]),
  reach: z.number().nonnegative(), jointMass: z.number().nonnegative(), share: prob.nullable(),
  evBb: z.number().nullable(), strategy: mix.nullable(),
  actionEvBb: z.array(z.number()).min(1).max(256).nullable(),
});
const side = z.array(row).min(1).max(1326);
const distribution = z.strictObject({
  reach: prob, deals: z.record(card, prob.nullable()).nullable(),
  frequencies: mix.nullable(), onReference: mix.nullable(),
  evBb: z.tuple([z.number().nullable(), z.number().nullable()]), rows: z.tuple([side, side]),
});
const detail = info.extend({
  source: distribution, fixed: distribution, baseline: distribution, locked: distribution,
});
const audit = z.strictObject({
  evBb: values, brBb: values, gainBb: values,
  nashConvBb: z.number().nonnegative(), halfNashConvBb: z.number().nonnegative(),
  halfNashConvPctPot: z.number().nonnegative(),
});
const summary = z.strictObject({
  rounds: pos, restricted: audit, unlocked: audit, evBb: values, targetMet: z.boolean().nullable(),
  checkpoints: z.array(z.strictObject({ rounds: pos, halfNashConvPctPot: z.number().nonnegative() })).optional(),
  stop: z.enum(["exact-response", "target", "round-limit"]), trainingMs: ms, convergenceMs: ms,
  policySha256: digest,
});
export const pairedReport = pairedHeader.extend({
  responder: seat, source: audit, fixed: z.strictObject({ evBb: values }),
  baseline: summary, locked: summary, deltaBb: z.number(), bothMet: z.boolean().nullable(),
  nodes: z.array(detail).min(1).max(17), algorithm: z.enum(["exact-best-response/1", "alternating-linear-cfr-plus/1"]),
  units: z.literal("centered-bb"), buildMs: ms, reportMs: ms,
  responseComparison: z.strictObject({
    seat, beforeBb: z.number(), afterBb: z.number(), deltaBb: z.number(), adaptationBb: z.number(),
  }).optional(),
  deltaBoundsBb: values.optional(),
});

const binding = { plan: lockPlan, engineCommit: z.string().regex(/^[a-f0-9]{40}$/), previewId: digest };
const id = z.string().uuid();
export const pairedPreview = pairedHeader.extend({ ...binding, intentId: id });
export const pairedResult = pairedReport.extend({ ...binding, jobId: id, evidenceSha256: digest });
export const pairedStatus = z.enum(["queued", "running", "cancelling", "cancelled", "failed", "interrupted", "succeeded"]);
export const pairedJob = z.object({ jobId: id, status: pairedStatus, message: z.string().optional(), limitDetail: lockLimitDetail.optional(), result: pairedResult.optional() });
export const pairedHistory = z.array(z.object({
  jobId: id, status: pairedStatus, version: z.string().optional(), referenceStudyId: digest.optional(),
  referencePath: path.optional(),
}));
export type PairedHeader = z.infer<typeof pairedHeader>;
export type PairedPreview = z.infer<typeof pairedPreview>;
export type PairedReport = z.infer<typeof pairedReport>;
export type PairedResult = z.infer<typeof pairedResult>;
export type PairedJob = z.infer<typeof pairedJob>;
export type PairedNode = z.infer<typeof detail>;
