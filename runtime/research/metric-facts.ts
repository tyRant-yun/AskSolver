import { z } from "zod";
import {
  nodeMetricFacts,
  comboMetricFacts,
} from "../../contracts/research-metric-facts.ts";
import type {
  StudyMeta,
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import { studyActionMenuEntry } from "../analysis/offline-study.ts";
import { validVector } from "../../src/modules/analysis/hu-action-facets.ts";

function actions(node: StudyNode) {
  return node.actions.map((action, index) => {
    const { sizeCbb, frequency } = studyActionMenuEntry(action, index, node);
    return {
      index,
      action,
      amountBasis:
        sizeCbb >= 0 ? ("street-total-to" as const) : ("not-encoded" as const),
      toCbb: sizeCbb >= 0 ? sizeCbb : null,
      toBb: sizeCbb >= 0 ? sizeCbb / 100 : null,
      rangeFrequency: frequency ?? null,
    };
  });
}
type Target = {
  reference: number;
  target: number;
  onReference: number | null;
  achieved: number | null;
};
export function lockTargetDeltas(t: Target) {
  return {
    targetDeltaPp: (t.target - t.reference) * 100,
    targetErrorPp:
      t.onReference === null ? null : (t.onReference - t.target) * 100,
    strategyDeltaPp:
      t.onReference === null ? null : (t.onReference - t.reference) * 100,
    reweightingDeltaPp:
      t.achieved === null || t.onReference === null
        ? null
        : (t.achieved - t.onReference) * 100,
    actualDeltaPp:
      t.achieved === null ? null : (t.achieved - t.reference) * 100,
  };
}
const assessment = z.object({
  scoreSource: z.enum(["physical", "training"]).nullish(),
  audited: z.boolean().optional(),
  targetMet: z.boolean().nullish(),
  targetCbb: z.number().nonnegative().nullish(),
  halfCbb: z.number().nonnegative().nullish(),
});
export function nodeMetricsEvidence(
  node: StudyNode,
  meta: StudyMeta,
  rawAssessment: unknown,
  suppliedRootPotBb: number | undefined,
) {
  const a = assessment.safeParse(rawAssessment).data;
  const rootPotBb =
    suppliedRootPotBb ?? (node.path.length === 0 ? node.potBb : null);
  const score = a?.halfCbb ?? null;
  const lock = meta.nodeLock ?? meta.quality?.solution;
  return nodeMetricFacts.parse({
    version: 1,
    actions: actions(node),
    quality: {
      scope: meta.scope,
      mode: meta.mode,
      rootPotBb,
      scoreBasis: a?.scoreSource ?? "unknown",
      archiveAudited: a?.audited ?? null,
      targetMet: a?.targetMet ?? null,
      targetCbb: a?.targetCbb ?? null,
      halfNashConvCbb: score,
      halfNashConvBb: score === null ? null : score / 100,
      // cbb / root pot in bb = percent of root pot. Never current-node pot.
      halfNashConvPctRootPot:
        score === null || rootPotBb === null || rootPotBb <= 0
          ? null
          : score / rootPotBb,
      meaning: "model-scope-not-local-ev-error-bound",
      lock: lock
        ? {
            targetCount: lock.targets.length,
            targets: lock.targets
              .slice(0, 16)
              .map((t) => ({ ...t, ...lockTargetDeltas(t) })),
            restrictedPctRootPot: lock.restricted.halfNashConvPctPot,
            unlockedPctRootPot: lock.unlocked.halfNashConvPctPot,
            unlockedMeaning:
              "same-derived-strategy-reevaluated-without-constraint",
          }
        : null,
    },
  });
}
export function comboMetricsEvidence(
  node: StudyNode,
  seat: 0 | 1,
  row: StudyRow,
  encoding: string,
) {
  if (
    node.kind !== "decision" ||
    node.actor !== seat ||
    row.blocked ||
    !row.jointMass ||
    !validVector(row.strategy, node.actions.length)
  )
    return null;
  const strategy = row.strategy;
  // validVector allows a small decode tolerance over 1. Do not pretend that
  // an out-of-domain stored probability is an exact counterfactual share.
  const validShares = strategy.every((p) => p <= 1);
  const support = strategy.flatMap((p, i) => (p > 0 ? [i] : []));
  const values = row.actionEv;
  const complete =
    values?.length === node.actions.length &&
    values.every((v) => v !== null && Number.isFinite(v));
  const evs = complete ? (values as number[]) : null;
  const best = evs ? Math.max(...evs) : null;
  const supportEvs = evs ? support.map((i) => evs[i]) : null;
  return comboMetricFacts.parse({
    version: 1,
    kind: support.length === 1 ? "pure" : "mixed",
    scope: "stored-strategy-fixed-continuations-not-global-best-response",
    encoding,
    positiveSupportIndices: support,
    currentComboEvBb: row.ev,
    ...(supportEvs ? { supportedActionEvSpreadCause: "not-identified" } : {}),
    ...(validShares
      ? {
          pureSwitchBasis: "fixed-incoming-combo-reach-not-resolved-range",
        }
      : {}),
    supportedActionEvSpreadBb: supportEvs
      ? Math.max(...supportEvs) - Math.min(...supportEvs)
      : null,
    actions: actions(node).map((a, i) => ({
      ...a,
      comboFrequency: strategy[i],
      actionEvBb: evs?.[i] ?? null,
      evBelowStoredBestBb: evs && best !== null ? best - evs[i] : null,
      fixedPolicyDeltaFromCurrentBb:
        evs && row.ev !== null ? evs[i] - row.ev : null,
      ...(validShares
        ? {
            fixedIncomingShareDeltaPpIfForced: 100 * (1 - strategy[i]),
            fixedIncomingShareDeltaPpIfExcluded: -100 * strategy[i],
          }
        : {}),
    })),
  });
}
