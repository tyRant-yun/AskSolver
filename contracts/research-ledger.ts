import { z } from "zod";
const chips = z.number().nonnegative();
const amount = chips.nullable();
const seats = z.tuple([chips, chips]).nullable();
const seat = z.union([z.literal(0), z.literal(1)]);
export const ledgerFacts = z.object({
  version: z.literal(1),
  status: z.enum(["verified", "unavailable"]),
  potBb: chips,
  actor: seat.nullable(),
  streetCommitmentsBb: seats,
  cumulativeStudyCommitmentsBb: seats,
  remainingStacksBb: seats,
  effectiveRemainingBb: amount,
  currentRemainingStackToPot: amount,
  streetStartSpr: amount,
  outstandingBb: amount,
  callCostBb: amount,
  history: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("action"),
          actor: seat,
          action: z.string(),
          index: z.number().int().nonnegative(),
        }),
        z.object({
          kind: z.literal("deal"),
          card: z.string().regex(/^[2-9TJQKA][cdhs]$/),
        }),
      ]),
    )
    .max(96),
  actions: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      action: z.string(),
      toBb: amount,
      addedBb: amount,
      increaseAboveCallBb: amount,
      relativePotFraction: amount,
      relativePotBasis: z.enum(["current-pot", "pot-after-call"]).nullable(),
      allIn: z.boolean().nullable(),
    }),
  ),
  basis: z.literal(
    "study-relative-commitments; actual-node-menu; no-new-solve",
  ),
});
export type LedgerFacts = z.infer<typeof ledgerFacts>;
