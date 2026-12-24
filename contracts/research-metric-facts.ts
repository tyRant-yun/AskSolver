import { z } from "zod";
import { studyNode } from "./solver/offline-study.ts";
const value = z.number().nullable();
const amount = z.number().nonnegative().nullable();

const menuAction = z.object({
  index: z.number().int().nonnegative(),
  action: z.string(),
  amountBasis: z.enum(["street-total-to", "not-encoded"]),
  toCbb: amount,
  toBb: amount,
  rangeFrequency: value,
});
const lockTarget = z.object({
  path: studyNode.shape.path,
  kind: z.string(),
  action: z.string(),
  reference: z.number(),
  target: z.number(),
  onReference: value,
  achieved: value,
  targetDeltaPp: z.number(),
  targetErrorPp: value,
  strategyDeltaPp: value,
  reweightingDeltaPp: value,
  actualDeltaPp: value,
});
export const nodeMetricFacts = z.object({
  version: z.literal(1),
  actions: menuAction.array(),
  quality: z.object({
    scope: z.enum(["complete-tree", "complete-subtree"]),
    mode: z.enum(["fixed-policy", "response", "equilibrium"]),
    rootPotBb: amount,
    scoreBasis: z.enum(["physical", "training", "unknown"]),
    archiveAudited: z.boolean().nullable(),
    targetMet: z.boolean().nullable(),
    targetCbb: amount,
    halfNashConvCbb: amount,
    halfNashConvBb: amount,
    halfNashConvPctRootPot: amount,
    meaning: z.literal("model-scope-not-local-ev-error-bound"),
    lock: z
      .object({
        targetCount: z.number().int().nonnegative(),
        targets: lockTarget.array().max(16),
        restrictedPctRootPot: z.number().nonnegative(),
        unlockedPctRootPot: z.number().nonnegative(),
        unlockedMeaning: z.literal(
          "same-derived-strategy-reevaluated-without-constraint",
        ),
      })
      .nullable(),
  }),
});
export const comboMetricFacts = z.object({
  version: z.literal(1),
  kind: z.enum(["pure", "mixed"]),
  scope: z.literal(
    "stored-strategy-fixed-continuations-not-global-best-response",
  ),
  encoding: z.string(),
  positiveSupportIndices: z.number().int().nonnegative().array(),
  supportedActionEvSpreadBb: value,
  // Additive to V1 receipts: a measured spread carries no causal attribution.
  supportedActionEvSpreadCause: z.literal("not-identified").optional(),
  pureSwitchBasis: z
    .literal("fixed-incoming-combo-reach-not-resolved-range")
    .optional(),
  currentComboEvBb: value,
  actions: menuAction
    .extend({
      comboFrequency: z.number(),
      actionEvBb: value,
      evBelowStoredBestBb: value,
      fixedPolicyDeltaFromCurrentBb: value,
      // Percentage points of this combo's incoming contribution, not range %.
      fixedIncomingShareDeltaPpIfForced: z.number().nonnegative().optional(),
      fixedIncomingShareDeltaPpIfExcluded: z.number().nonpositive().optional(),
    })
    .array(),
});
