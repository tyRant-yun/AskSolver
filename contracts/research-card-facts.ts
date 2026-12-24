import { z } from "zod";
import { studyCombo } from "./solver/offline-study.ts";

const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const board = card.array().min(3).max(5);
const completion = z.object({
  cards: card.array().max(13),
  boardCanComplete: z.boolean(),
});
const classification = z.object({
  made: z.string(),
  details: z.string().array(),
  draws: z.string().array(),
  straightDraw: z
    .object({
      kind: z.enum(["gutshot", "open-ended", "double-gutshot", "multi-rank"]),
      completions: completion
        .extend({
          rank: z.string().regex(/^[2-9TJQKA]$/),
        })
        .array()
        .max(13),
    })
    .nullable(),
  flushDraw: completion
    .extend({
      suit: z.enum(["c", "d", "h", "s"]),
    })
    .array()
    .max(4),
  nominalStraightOrFlushCompletionCards: card.array().max(52),
  nominalStraightOrFlushCompletionCount: z.number().int().nonnegative().max(52),
});
export const cardFacts = z.object({
  version: z.literal(1),
  board,
  combo: studyCombo,
  street: z.enum(["flop", "turn", "river"]),
  availability: z.enum([
    "dead",
    "unreachable",
    "not-actor",
    "available",
    "non-decision",
  ]),
  classification: classification.nullable(),
  completionMeaning: z.literal("visible-card-geometry-only"),
});
export type CardFacts = z.infer<typeof cardFacts>;

// Requested explicitly; never attach all 169 classes or infer absent archive rows.
export const handCardFacts = z.object({
  version: z.literal(1),
  hand: z.string().regex(/^[2-9TJQKA]{2}[so]?$/),
  coverage: z.literal("archived-rows-only"),
  rows: cardFacts.array().max(12),
});
export type HandCardFacts = z.infer<typeof handCardFacts>;
