import { z } from "zod";
import {
  canonicalNodeTarget,
  harnessNodeIdentity,
  harnessVersion,
  fraction,
  mass,
  metricNumber,
  sha,
} from "./research-harness.ts";
import { lineageQuery } from "./research-lineage.ts";
import { studyNode, studyRange } from "./solver/offline-study.ts";

// Dedicated reached-equity endpoint: no subtree EV, no action EV, and no
// strategy readiness promotion. The adapter must bind the actual Core receipt.
export const equityEvaluation = z.strictObject({
  method: z.literal("fixed-reached-equity-native/1"),
  archiveSha256: sha,
  evaluatorSha256: sha,
  cacheHit: z.boolean(),
  estimatedBytes: z.number().int().nonnegative(),
});
export const equityRangeWire = studyRange
  .extend({
    node: z.object({
      ...studyNode.shape,
      valueStatus: z.literal("equity-ready"),
    }),
    evaluation: equityEvaluation,
  })
  .refine(
    (r) =>
      [...r.node.ev, ...r.node.eqr].every((x) => x === null) &&
      r.rows.every((x) =>
        [
          x.ev,
          x.eqr,
          x.actionEv,
          x.bestEvBb,
          x.actionLossBb,
          x.strategyLossBb,
        ].every((v) => v === null),
      ) &&
      Object.values(r.classes).every((x) => x.ev === null && x.eqr === null),
    "Separate equity lane cannot claim EV",
  );
export type EquityRangeWire = z.infer<typeof equityRangeWire>;
export const equityQuery = canonicalNodeTarget.extend({
  target: lineageQuery.shape.target,
  includeDistribution: z.boolean().optional(),
});
export type EquityQuery = z.infer<typeof equityQuery>;
export const equityResult = z
  .strictObject({
    version: z.literal(harnessVersion),
    kind: z.literal("reached-equity-only"),
    query: equityQuery,
    identity: harnessNodeIdentity,
    evaluation: equityEvaluation,
    coverage: z.strictObject({
      targetLegalRows: z.number().int().nonnegative().max(1326),
      targetAbsentLegalRows: z.number().int().nonnegative().max(1326),
      targetArchivedRows: z.number().int().nonnegative().max(1326),
      positiveRows: z.number().int().nonnegative().max(1326),
      jointMass: mass,
      observedRangeJointMass: mass,
      knownJointMass: mass,
    }),
    equity: metricNumber.refine(
      (v) => v.state !== "ready" || fraction.safeParse(v.value).success,
    ),
    distribution: z.strictObject({
      // 10 equal-width EQ intervals, weighted by compatible joint reach.
      decileShares: z.array(fraction).length(10),
      // Y values on the workbench EQ staircase at ascending range percentiles.
      equityAtRangePercentile: z.strictObject({
        p10:fraction, p25:fraction, p50:fraction, p75:fraction, p90:fraction,
      }).refine(q=>q.p10<=q.p25 && q.p25<=q.p50 && q.p50<=q.p75 && q.p75<=q.p90).optional(),
      hands: z.array(z.strictObject({
        combo: z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/),
        equity: fraction,
        higherShare: fraction,
        tiedShare: fraction,
      })).max(12),
    }).optional(),
    note: z.string().max(600),
  })
  .superRefine((r, c) => {
    const bad = (message: string) => c.addIssue({ code: "custom", message });
    const i = r.identity,
      q = r.query;
    if (r.distribution && (!q.includeDistribution ||
      Math.abs(r.distribution.decileShares.reduce((a,b)=>a+b,0)-1)>1e-7 ||
      r.distribution.hands.some(h=>h.higherShare+h.tiedShare>1+1e-7) ||
      (q.target.kind==="range" ? r.distribution.hands.length!==0 :
        r.distribution.hands.length!==r.coverage.positiveRows)))
      bad("Equity distribution coverage mismatch");
    if (
      i.archiveKind !== "policy-lossless-1" ||
      i.valueAvailability !== "deferred" ||
      i.studyId !== q.studyId ||
      i.seat !== q.seat ||
      JSON.stringify(i.path) !== JSON.stringify(q.path) ||
      r.evaluation.archiveSha256 !== q.studyId
    )
      bad("Equity identity mismatch");
    if (
      r.coverage.jointMass > r.coverage.observedRangeJointMass + 1e-8 ||
      r.coverage.knownJointMass > r.coverage.jointMass + 1e-8 ||
      r.coverage.positiveRows > r.coverage.targetArchivedRows ||
      r.coverage.targetLegalRows !==
        r.coverage.targetArchivedRows + r.coverage.targetAbsentLegalRows ||
      (r.equity.state === "ready" &&
        (!(r.coverage.jointMass > 0) ||
          r.coverage.knownJointMass !== r.coverage.jointMass))
    )
      bad("Equity denominator mismatch");
  });
export type EquityResult = z.infer<typeof equityResult>;
