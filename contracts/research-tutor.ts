import { z } from "zod";
import { domainAssumptions } from "./research-assumptions.ts";
import { cardFacts, handCardFacts } from "./research-card-facts.ts";
const frequencies = z.array(z.number()).nullable();
const value = z.number().nullable();
export const tutorReply = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(false), message: z.string() }),
  z.object({
    ok: z.literal(true),
    answer: z.string().optional(),
    facts: z.object({
      board: z.array(z.string()),
      actor: z.union([z.literal(0), z.literal(1)]).nullable(),
      potBb: z.number(),
      actions: z.array(z.string()),
      frequencies,
      hand: z.object({ frequencies, jointMass: z.number() }).nullish(),
      combo: z
        .object({
          strategy: frequencies,
          actionEv: z.array(value).nullable(),
          eq: value,
          ev: value,
          jointMass: z.number(),
          blocked: z.boolean(),
        })
        .optional(),
      cardFacts: cardFacts.optional(),
      handCardFacts: handCardFacts.optional(),
      line: z.array(z.string()),
      quality: z.string(),
      assumptions: domainAssumptions.optional(),
    }),
  }),
]);
