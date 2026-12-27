import { z } from "zod";
import { lockLimitDetail } from "./solver/lock-budget.ts";
import { card, digest, hand, seat } from "./research-paired.ts";
import { experimentPlan, experimentVersion, physicalAction, physicalPath, role } from "./research-opponent.ts";

const count = z.number().int().nonnegative().safe();
const pos = count.positive();
const ms = z.number().nonnegative();
const prob = z.number().min(0).max(1 + 1e-10);
const fraction = prob.nullable();
const observation = z.number().nullable();
const mix = z.array(prob).min(1).max(256);
const actions = z.array(physicalAction).min(1).max(256);
const values = z.array(z.number()).min(1).max(256);
const pair = z.tuple([z.number(), z.number()]);
const board = z.array(card).min(3).max(5);
const page = <T extends z.ZodType>(schema: T) => z.array(schema).max(24);
const series = <T extends z.ZodType>(schema: T) => z.array(schema).min(1).max(25);
const cost = z.strictObject({
  nodes: pos, pairCells: pos.max(20000000), terminalCells: pos, actionCells: z.tuple([count, count]),
  maxDepth: count.max(96), work: pos.max(250000000), estimatedBytes: pos, estimatedReaderBytes: pos,
  estimatedArchiveBytes: pos.max(1024 ** 2), backend: z.literal("cpu-fp64"), rounds: pos.max(4096), vramBytes: z.literal(0),
});
const site = z.strictObject({
  path: physicalPath, actions, board, sizes: z.array(ms).min(1).max(256),
  potCbb: pos, callCbb: count, referenceReach: prob.positive(), affected: count, mass: prob, clipped: count, composed: count,
});
const selection = z.strictObject({
  nodes: pos, skippedUnreachable: count, coverage: z.record(z.string(), pos),
  siteOffset: count, sites: page(site.extend({modelReach:prob})).min(1),
  scenarios: series(z.strictObject({affected:count, clipped:count, composed:count, unreachableRows:count})),
});
// The top-level "centered-bb" applies to whole-window returns, BR and risk.
// Hand EVs here and in hero.rows are measured from the decision, as in the
// original archive. A null value is never zero. To compare a *hand* with
// node-lock/2, deduct the matched pot at this node divided by two, once.
// potCbb already includes this street's commitments and any outstanding bet.
export function decisionBaseBb(point: { potCbb:number; callCbb:number }) {
  return (point.potCbb-point.callCbb)/200;
}
const opponentHand = z.strictObject({
  combo: hand, blocked: z.boolean(), locked: z.boolean(), share: prob, roles: z.array(role), rules: z.array(z.string()).max(65),
  before: mix, after: mix, equity: fraction, currentEquity: fraction, improvement: fraction, vulnerability: fraction,
  calledEquity: fraction, continueEquity: fraction, blockerEdge: observation, foldChance: fraction,
  evBb: observation, actionEvBb: values.nullable(),
});
const inspection = site.extend({
  before: mix, after: mix, rows: page(opponentHand).min(1), offset: count, total: pos.max(1326), actionIndex: count,
});
export const opponentHeader = z.strictObject({
  version: z.literal(experimentVersion), referenceStudyId: digest, referencePolicySha256: digest,
  referenceRoot: physicalPath, referencePath: physicalPath, observe: physicalPath.nullable(),
  gameId: digest, contextId: digest, sourceKind: z.enum(["cpu-physical-average/2", "resident-policy/1"]),
  inputSha256: digest.nullable(), topologySha256: digest.nullable(), sourceRounds: count.nullable(), effectiveStackCbb: pos,
  units: z.literal("centered-bb"), algorithm: z.enum(["exact-best-response/1", "alternating-linear-cfr-plus/1"]),
  actor: seat, rootBoard: board, rootPotCbb: pos, referenceReach: prob.positive(),
  qualityBasis: z.enum(["training-source", "gpu-checkpoint-not-evaluated"]),
  mode: z.enum(["response","equilibrium"]), rounds: pos.max(4096), targetPctPot: z.number().positive().max(100),
  cost, modelSha256: digest, planSha256: digest, selection, inspection: inspection.nullable(),
  constraintSha256: digest, reportSha256: digest, buildMs: ms, classifyMs: ms, openMs: ms, workerMs: ms,
});

const audit = z.strictObject({
  evBb: pair, brBb: pair, gainBb: pair, nashConvBb: ms, halfNashConvBb: ms, halfNashConvPctPot: ms,
});
const summary = z.strictObject({ reach: prob, frequencies: mix.nullable() });
const scenario = z.strictObject({
  scale: prob, weight: z.number().positive(), heroEvBb: z.number(), fixedEvBb: z.number(), frozenHeroEvBb: z.number(),
  brValueBb: z.number(), deltaBb: z.number(), exploitBb: z.number(), lock: summary, observe: summary.nullable(),
  policySha256: digest, restricted: audit, unrestricted: audit, rounds: pos, targetMet: z.boolean().nullable(), elapsedMs: ms,
});
const riskRow = z.strictObject({
  returnsBb: series(z.number()), meanBb: z.number(), worstBb: z.number(), anchorBb: z.number(), worstGainBb: z.number(),
  maxRegretBb: ms, strategySha256: digest,
});
const risk = z.strictObject({
  basis: z.literal("realized-opponent-policies"), lightShare: z.literal(0.25), weights: series(prob),
  payoffsBb: series(series(z.number())), worstMistakeBb: z.number().min(-1e-9),
  certificate: z.strictObject({ lowerBb: ms, upperBb: ms, gapBb: ms, iterations: pos.max(64), protectedSource: z.literal(true) }),
  source: riskRow, light: riskRow, mean: riskRow, robust: riskRow,
});
const heroHand = z.strictObject({
  combo: hand, blocked: z.boolean(), scenarios: series(mix), reach: series(prob), actionEvBb: series(values.nullable()),
  source: mix, light: mix, mean: mix, robust: mix,
});
const hero = z.strictObject({
  path: physicalPath, board, actor: seat, actions, paidCbb: z.tuple([count,count]), callCbb: count, potCbb: pos,
  baseBb: z.number().positive(), street: z.enum(["flop","turn","river"]),
  lines: z.array(z.enum(["checked-to","check-raise","delayed"])), sizes: z.array(ms).min(1).max(256),
  offset: count, total: pos.max(1326), rows: page(heroHand).min(1), switchCount: count, switchOffset: count,
  intervalChanges:z.array(count).max(24).optional(),
  switches: page(z.strictObject({combo: hand, low: prob, high: prob, before: count, after: count})),
});
export const opponentReport = opponentHeader.extend({
  source: audit, baseline: audit.extend({
    policySha256: digest, unrestricted: audit, rounds: pos, targetMet: z.boolean().nullable(),
  }),
  variants: series(scenario), risk, hero: hero.nullable(), baselineMs: ms, scenariosMs: ms, comparisonMs: ms,
  windowBuilds: z.literal(1),
});
const binding = {plan:experimentPlan, engineCommit:z.string().regex(/^[a-f0-9]{40}$/), previewId:digest};
const id = z.string().uuid();
export const opponentPreview = opponentHeader.extend({...binding,intentId:id,pageReused:z.literal(true).optional()});
export const opponentResult = opponentReport.extend({...binding,jobId:id,evidenceSha256:digest});
export const opponentJob = z.object({
  jobId:id, status:z.enum(["queued","running","cancelling","cancelled","failed","interrupted","succeeded"]),
  message:z.string().optional(), limitDetail:lockLimitDetail.optional(), result:opponentResult.optional(),
  experiment:experimentPlan.optional(),
});
export type OpponentHeader = z.infer<typeof opponentHeader>;
export type OpponentReport = z.infer<typeof opponentReport>;
export type OpponentPreview = z.infer<typeof opponentPreview>;
export type OpponentResult = z.infer<typeof opponentResult>;
export type OpponentJob = z.infer<typeof opponentJob>;
export type OpponentHand = z.infer<typeof opponentHand>;
