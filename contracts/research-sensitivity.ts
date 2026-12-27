import { z } from "zod";
import { action, card, digest, hand, path, seat } from "./research-paired.ts";
import { pairedHeader } from "./research-paired-report.ts";
import { bet } from "./research-study-note.ts";

// A coach projection, not an alternate solver protocol. B verifies the
// complete job. Keep only the two selected sizes and one observed response.
export const sensitivityVersion = "asksolver.experiment-plan/1";
const p = z
  .number()
  .min(0)
  .max(1 + 1e-9);
const num = z.number(),
  count = num.int().nonnegative();
const two = <T extends z.ZodType>(v: T) => z.tuple([v, v]);
const choices = hand.array().min(1).max(12);
const board = card.array().min(4).max(5);
const mix = p
  .array()
  .min(2)
  .max(256)
  .refine((v) => Math.abs(v.reduce((a, b) => a + b, 0) - 1) < 1e-8);
const observation = z
  .object({ reach: p, frequencies: mix.nullable() })
  .refine((x) => x.reach > 0 === (x.frequencies !== null));
const variant = z.object({
  scale: p,
  heroEvBb: num,
  deltaBb: num,
  frozenHeroEvBb: num,
  exploitBb: num,
  observe: observation,
});
const strategy = z.object({
  returnsBb: two(num),
  meanBb: num,
  worstBb: num,
  maxRegretBb: num.nonnegative(),
  worstGainBb: num,
});
export const scenarioRisk = z.object({
  basis: z.literal("realized-opponent-policies"),
  lightShare: z.literal(0.25),
  weights: two(p),
  payoffsBb: two(two(num)),
  worstMistakeBb: num.min(-1e-8),
  source: strategy,
  mean: strategy,
  light: strategy,
  robust: strategy,
  certificate: z.object({
    lowerBb: num,
    upperBb: num,
    gapBb: num.nonnegative(),
    protectedSource: z.literal(true),
  }),
});
export const sensitivityEvidence = z
  .object({
    version: z.literal(sensitivityVersion),
    qualityBasis: pairedHeader.shape.qualityBasis,
    jobId: z.uuid(),
    referenceStudyId: digest,
    referenceRoot: path,
    referencePolicySha256: digest,
    engineCommit: z.string().regex(/^[a-f0-9]{40}$/),
    evidenceSha256: digest,
    rootBoard: card.array().length(4),
    rootPotCbb: count.positive(),
    actor: seat,
    baseBb: num,
    sourceBb: num,
    changes: two(z.object({ board, path, action: bet, hands: choices })),
    hero: z.object({
      path,
      board,
      actor: seat,
      actions: action.array().min(2).max(256),
      callCbb: count.positive(),
      potCbb: count.positive(),
      total: count.max(1326),
    }),
    variants: two(variant),
    risk: scenarioRisk,
  })
  .refine(
    (s) =>
      s.hero.actor !== s.actor &&
      s.hero.actions.includes("call") &&
      s.variants[1].scale > s.variants[0].scale &&
      s.variants.every(
        (v, i) =>
          (v.observe.frequencies === null ||
            v.observe.frequencies.length === s.hero.actions.length) &&
          Math.abs(v.heroEvBb - s.baseBb - v.deltaBb) < 1e-8 &&
          Math.abs(v.heroEvBb - v.frozenHeroEvBb - v.exploitBb) < 1e-8 &&
          Math.abs(v.heroEvBb - s.risk.payoffsBb[i][i]) < 1e-8 &&
          s.risk.weights[i] === 0.5,
      ),
  );
export const sensitivityRow = z.object({
  combo: hand,
  reach: two(p),
  scenarios: two(mix.nullable()),
  actionEvBb: two(num.array().min(2).max(256).nullable()),
});
export const sensitivityCard = sensitivityEvidence
  .safeExtend({ rows: sensitivityRow.array().max(24) })
  .refine(
    (v) =>
      v.rows.length <= v.hero.total &&
      new Set(v.rows.map((r) => r.combo)).size === v.rows.length &&
      v.rows.every((r) =>
        r.reach.every((mass, i) =>
          mass > 0
            ? mass <= v.variants[i].observe.reach + 1e-8 &&
              v.variants[i].observe.reach > 0 &&
              r.scenarios[i]?.length === v.hero.actions.length &&
              r.actionEvBb[i]?.length === v.hero.actions.length
            : r.scenarios[i] === null && r.actionEvBb[i] === null,
        ),
      ),
  );
export type SensitivityEvidence = z.infer<typeof sensitivityEvidence>;
export type SensitivityCard = z.infer<typeof sensitivityCard>;
