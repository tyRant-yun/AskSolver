import { z } from "zod";
import { handClass, presentationPanel } from "./research-harness.ts";
import { lockLimitDetail } from "./solver/lock-budget.ts";
import { matchesPolicyLimit, policyLimitDetail } from "./solver/policy-evaluation.ts";
import { rangeAnalyzeQuery,rangeContrastQuery } from "./research-matrix.ts";
import { lineageQuery } from "./research-lineage.ts";
import {equityQuery} from "./research-numeric.ts";
import {actionResponseQuery} from "./research-action-response.ts";
import { knowledgeSearch, theoryTopic } from "./research-knowledge.ts";
export type { TheoryTopic } from "./research-knowledge.ts";
import { spot, solvePlan } from "./research-solve.ts";
import { experimentPlan, type ExperimentPlan } from "./research-opponent.ts";
import { pairedRequest, validatePaired } from "./research-paired.ts";

export const researchVersion = "riverline-research/1";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().uuid();
const seat = z.union([z.literal(0), z.literal(1)]);
const combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const path = z
  .array(
    z.union([
      z.number().int().min(0).max(255),
      z.string().regex(/^[2-9TJQKA][cdhs]$/),
    ]),
  )
  .max(96);
const node = { studyId: digest, path };
export const researchFocus = z.strictObject({
  ...node,
  seat,
  panel: z.string().regex(/^[a-zA-Z-]{1,32}$/),
  combo: combo.optional(),
  hand: z
    .string()
    .regex(/^[2-9TJQKA]{2}[so]?$/)
    .optional(),
});
export type ResearchFocus = z.infer<typeof researchFocus>;
const delta = {
  action: z.string().min(1).max(32),
  deltaPp: z.number().min(-100).max(100),
};
export const lockRule = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("manual"),
      rows: z.record(
        combo,
        z.record(z.string().min(1).max(32), z.number().min(0).max(1)),
      ),
    })
    .strict(),
  z
    .object({
      kind: z.literal("ev"),
      ...delta,
      temperature: z.number().positive().max(100),
    })
    .strict(),
  z.object({ kind: z.literal("aggregate"), ...delta }).strict(),
]);
export const lockPlan = z
  .object({
    ...node,
    root: path,
    referencePolicy: z.literal("decoded").optional(),
    rule: lockRule,
    mode: z.enum(["response", "equilibrium"]),
    rounds: z.number().int().min(1).max(4096),
    paired: pairedRequest.optional(),
  })
  .strict()
  .superRefine(validatePaired);
export type LockPlan = z.infer<typeof lockPlan>;

// The original lock plan remains the contract for a derived window and node-lock/2.
// Opponent studies are self-contained experiment receipts and never create a Study.
export const constraintPlan = z.union([lockPlan, experimentPlan]);
export type ConstraintPlan = z.infer<typeof constraintPlan>;
export function isExperiment(plan: ConstraintPlan): plan is ExperimentPlan {
  return plan.rule.kind === "opponent";
}

export const operations = {
  "theory.lookup":z.strictObject({topic:theoryTopic}),
  "theory.search": knowledgeSearch,
  "capabilities.get": z.strictObject({ studyId: digest.optional() }),
  "study.list": z
    .object({
      offset: z.number().int().nonnegative().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    .strict(),
  "node.inspect": z.strictObject({...node, includeLedger:z.boolean().optional(),includeValues:z.boolean().optional()}),
  "node.locate": z.strictObject(node),
  "view.current": z.strictObject({}),
  "view.show": z.strictObject({
    ...node,
    panel: presentationPanel,
    hand: handClass.optional(),
    seat: seat.optional(),
    combo: combo.optional(),
  }),
  "chance.report": z.strictObject(node),
  "combo.contributions": z.strictObject({ ...node, seat, combo }),
  "combo.inspect": z.object({ ...node, seat, combo,includeValues:z.boolean().optional() }).strict(),
  "range.lineage": lineageQuery,
  "range.equity": equityQuery,
  "action.response": actionResponseQuery,
  "range.analyze": rangeAnalyzeQuery,
  "range.contrast": rangeContrastQuery,
  "range.report": z.object({ ...node, seat,includeValues:z.boolean().optional(), includeContributions:z.boolean().optional(), hand: z.string().regex(/^[2-9TJQKA]{2}[so]?$/).optional() }).strict(),
  "node.compare": z
    .object({
      ...node, otherStudyId: digest, otherPath: path,
      requireRelation: z.literal("direct-derivation").optional(),
      includeValues:z.boolean().optional(),
    })
    .strict(),
  "range.preview": spot,
  "solve.preview": solvePlan,
  "solve.submit": z.strictObject({
    plan: solvePlan,
    previewId: digest,
    intentId: id,
    requestId: id,
  }),
  "constraint.preview": lockPlan,
  "experiment.submit": z
    .object({ plan: lockPlan, previewId: digest, intentId: id, requestId: id })
    .strict(),
  "job.get": z.object({ jobId: id }).strict(),
  "job.cancel": z.object({ jobId: id }).strict(),
  "job.list": z.object({}).strict(),
};
// Bridge consumers must opt in after reviewing the experiment confirmation and
// evidence UI. Existing manual-lock agents cannot describe a multi-rule plan.
export const experimentSubmit = operations["experiment.submit"].extend({plan:experimentPlan});
export const researchOperations = {
  ...operations,
  "constraint.preview": constraintPlan,
  "experiment.submit": z.union([operations["experiment.submit"], experimentSubmit]),
};
export type ResearchOperation = keyof typeof operations;
export const readOperations = new Set<ResearchOperation>([
  "theory.lookup",
  "theory.search",
  "capabilities.get",
  "study.list",
  "node.inspect",
  "node.locate",
  "view.current",
  "view.show",
  "chance.report",
  "combo.contributions",
  "combo.inspect",
  "range.report",
  "range.lineage",
  "range.equity",
  "action.response",
  "range.analyze",
  "range.contrast",
  "range.preview",
  "node.compare",
]);
// Preserve the worker's narrow, non-sensitive classification across MCP.
// Unrecognized native text and path fragments are never a reason code.
export const researchValueReason = z.enum([
  "VALUE_RESOURCE_LIMIT", "VALUE_LIMIT_WORKSPACE", "VALUE_LIMIT_GROUP_CELLS",
  "VALUE_LIMIT_TOTAL_CELLS", "VALUE_LIMIT_FRONTIER", "VALUE_LIMIT_HOST",
  "VALUE_LIMIT_RESULT", "VALUE_ALLOCATION_FAILED", "VALUE_HOST_SAMPLE_FAILED",
  "VALUE_READ_FAILED", "VALUE_LIMIT_ATTRIBUTION_NODES",
]);
// Only the paired / lock service issues limitDetail. A fixed-policy
// reader authenticates a separate quantity, even when both use bytes.
export const researchFailure = z.object({
  ok: z.literal(false),
  code: z.string(),
  message: z.string(),
  reason: researchValueReason.optional(),
  valueLimitDetail: policyLimitDetail.optional(),
  limitDetail: lockLimitDetail.optional(),
}).refine(({code,reason,valueLimitDetail,limitDetail}) => {
  if (limitDetail) return code==="RESOURCE_LIMIT" && !reason && !valueLimitDetail;
  if (!reason) return !valueLimitDetail;
  if (reason==="VALUE_HOST_SAMPLE_FAILED" || reason==="VALUE_READ_FAILED")
    return !valueLimitDetail && (code==="POLICY_VALUE_UNAVAILABLE" || code==="POLICY_EQUITY_UNAVAILABLE");
  return code==="POLICY_VALUE_RESOURCE_LIMIT" &&
    (!valueLimitDetail || matchesPolicyLimit(reason,valueLimitDetail));
});
export type ResearchReply =
  | { ok: true; data: unknown }
  | z.infer<typeof researchFailure>;
