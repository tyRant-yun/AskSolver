import { z } from "zod";
import { studyCombo } from "./solver/offline-study.ts";
import { harnessNodeIdentity } from "./research-harness.ts";
const ranks = "AKQJT98765432";
const hand = z
  .string()
  .regex(/^[2-9TJQKA]{2}[so]?$/)
  .refine((h) =>
    h[0] === h[1]
      ? h.length === 2
      : h.length === 3 && ranks.indexOf(h[0]) < ranks.indexOf(h[1]),
  );
export const lineagePath = z
  .array(
    z.union([
      z.number().int().min(0).max(255),
      z.string().regex(/^[2-9TJQKA][cdhs]$/),
    ]),
  )
  .max(24);
const seat = z.union([z.literal(0), z.literal(1)]);
const studyId = z.string().regex(/^[a-f0-9]{64}$/);
const target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("combo"), combo: studyCombo }),
  z.strictObject({ kind: z.literal("hand"), hand }),
  z.strictObject({ kind: z.literal("range") }),
]);
export const lineageQuery = z.strictObject({
  studyId,
  path: lineagePath,
  seat,
  target,
  // Explicit reached equity intent: legacy stored values or capability-bound
  // dedicated current-prefix equity. Never authorize full subtree EV.
  includeValues: z.boolean().optional(),
  includeActionReach: z.boolean().optional(),
});
const mass = z.number().nonnegative().nullable();
const count = z.number().int().nonnegative();
const incoming = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("own-action"),
    actor: seat,
    action: z.string(),
    selectedJointWeightedFrequency: mass,
    recordedRangeActionFrequency: z
      .number()
      .min(0)
      .max(1)
      .nullable()
      .optional(),
  }),
  z.strictObject({
    kind: z.literal("opponent-action"),
    actor: seat,
    action: z.string(),
    recordedRangeActionFrequency: z
      .number()
      .min(0)
      .max(1)
      .nullable()
      .optional(),
  }),
  z.strictObject({ kind: z.literal("chance"), card: z.string() }),
]);
export const lineageResult = z.strictObject({
  version: z.literal(1),
  studyId,
  path: lineagePath,
  seat,
  target,
  includeValues: z.boolean().optional(),
  includeActionReach: z.boolean().optional(),
  actionLine: z.discriminatedUnion("state", [
    z.strictObject({
      state: z.literal("ready"),
      numerator: z.number().nonnegative(),
      denominator: z.number().positive(),
      probability: z.number().min(0).max(1),
    }),
    z.strictObject({
      state: z.literal("unavailable"),
      reason: z.enum(["partial", "no-support", "missing", "budget", "unsupported"]),
    }),
  ]).optional(),
  gameId: studyId,
  status: z.enum(["complete", "partial"]),
  stop: z
    .enum(["archive-unavailable", "time-budget", "read-budget"])
    .nullable(),
  rootStreet: z.enum(["flop", "turn", "river"]),
  rootBasis: z.literal("study-root-only"),
  scope: z.enum(["complete-tree", "complete-subtree"]),
  encoding: z.string(),
  referenceStudyId: studyId.optional(),
  referenceRoot: lineagePath.optional(),
  reads: z.number().int().nonnegative().max(52),
  harnessIdentity: harnessNodeIdentity.optional(),
  positiveAtLast: z
    .array(z.strictObject({ label: z.string().max(8), jointMass: mass }))
    .max(12),
  steps: z
    .array(
      z.strictObject({
        path: lineagePath,
        board: z.array(z.string()).min(3).max(5),
        absoluteReach: mass,
        incoming: incoming.nullable(),
        reach: mass,
        opponentMass: mass,
        jointMass: mass,
        rangeJointMass: mass,
        jointShare: mass,
        observedJointMass: mass,
        matching: count,
        missing: count,
        boardBlocked: count,
        positiveSupport: count,
        zeroOwnRoot: count,
        zeroOwnAction: count,
        zeroOpponentMass: count,
        otherZero: count,
        // Additive observed data. Omitted compatibility rows are never imputed.
        rangeEquity: z.number().min(0).max(1).nullable().optional(),
        equityEvaluation:z.strictObject({method:z.literal("fixed-reached-equity-native/1"),archiveSha256:studyId,evaluatorSha256:studyId,cacheHit:z.boolean(),estimatedBytes:z.number().int().nonnegative()}).optional(),
        equityReadError:z.enum(["unsupported","time-budget","read-budget","unavailable"]).optional(),
        observedRangeCoverage: z.number().min(0).max(1).nullable().optional(),
        foldComposition: z
          .strictObject({
            recordedFrequency: z.number().min(0).max(1).nullable(),
            observedNodeContribution: z.number().nonnegative().nullable(),
            knownCoverage: z.number().min(0).max(1).nullable(),
            matchesRecorded: z.boolean(),
            classes: z
              .array(
                z.strictObject({
                  hand: z.string().max(8),
                  nodeContribution: z.number().nonnegative(),
                  withinClassFrequency: z.number().min(0).max(1).nullable(),
                }),
              )
              .max(6),
          })
          .optional(),
        leadingClasses: z
          .array(
            z.strictObject({
              hand: z.string().max(8),
              jointShare: z.number().nonnegative(),
              equity: z.number().min(0).max(1).nullable(),
            }),
          )
          .max(6)
          .optional(),
      }),
    )
    .min(1)
    .max(25),
  note: z.string(),
});
export type LineageQuery = z.infer<typeof lineageQuery>;
export type LineageResult = z.infer<typeof lineageResult>;
