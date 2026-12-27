import { z } from "zod";
import {
  action,
  card,
  digest,
  hand,
  pairedVersion,
  path,
  seat,
} from "../../../contracts/research-paired.ts";

// Callers name a local, completed job. Strategy rows and values are never inputs.
export const experimentKey = z.strictObject({
  jobId: z.string().uuid(),
  evidenceSha256: digest,
});
export const modelExperimentVersion = "asksolver.experiment-plan/1";
const descriptor = experimentKey.extend({
  actor: seat,
  sites: z.int().min(1).max(8),
  rows: z
    .int()
    .min(1)
    .max(8 * 1326),
});
export const experimentRef = z.discriminatedUnion("version", [
  descriptor.extend({ version: z.literal(pairedVersion) }),
  descriptor.extend({
    version: z.literal(modelExperimentVersion),
    modelSha256: digest,
    scenario: z.int().min(0).max(24),
    scale: z.number().min(0).max(1),
  }),
]);
export type ExperimentRef = z.infer<typeof experimentRef>;
export type ExperimentImpact = {
  path: (number | string)[];
  callCbb: number;
  actions: { label: string; before: number; after: number }[];
};
const cbb = z.int().nonnegative();
const probabilities = z
  .array(z.number().min(0).max(1))
  .min(2)
  .max(256)
  .refine((a) => Math.abs(a.reduce((s, n) => s + n, 0) - 1) <= 1e-6);
const target = z
  .strictObject({
    path,
    board: z.array(card).min(3).max(5),
    actions: z.array(action).min(2).max(256),
    potCbb: cbb.positive(),
    paidCbb: z.tuple([cbb, cbb]),
    rows: z
      .array(
        z.strictObject({
          combo: hand,
          reference: probabilities,
          fixed: probabilities,
        }),
      )
      .min(1)
      .max(1326),
  })
  .refine(
    (site) =>
      new Set(site.actions).size === site.actions.length &&
      new Set(site.rows.map((r) => r.combo)).size === site.rows.length &&
      site.rows.every(
        (r) =>
          r.reference.length === site.actions.length &&
          r.fixed.length === site.actions.length,
      ),
  );

// Private state persists only the opponent's sparse changes. It has no deck,
// response advice or hero rows, and is never part of a live observation.
export const frozenExperiment = z
  .strictObject({ ref: experimentRef, targets: z.array(target).min(1).max(8) })
  .refine(
    ({ ref, targets }) =>
      ref.sites === targets.length &&
      new Set(targets.map((t) => JSON.stringify(t.path))).size ===
        targets.length &&
      targets.reduce((n, t) => n + t.rows.length, 0) === ref.rows,
  );
export type FrozenExperiment = z.infer<typeof frozenExperiment>;

const ev = z.array(z.number()).min(1).max(256);
export const deviationReadout = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("response"), beforeBb: ev, afterBb: ev }),
  z.strictObject({ kind: z.literal("frequency"), frequencies: probabilities }),
  z.strictObject({
    kind: z.enum([
      "unavailable",
      "unchanged",
      "unreachable",
      "not-reported",
      "deferred",
    ]),
  }),
]);
export type DeviationReadout = z.infer<typeof deviationReadout>;
