import { z } from "zod";
import { generalPostflopInputSchema } from "./general-postflop.ts";

/** Opt-in transport mode, not a promise that native execution or Win11 installation passed. */
export const independentTurnReviewCapability = "independent-turn-review/1" as const;
/** Optional independent-only turn/river caps. Omitted on archived no-raise jobs. */
const raiseCap = z.number().int().min(1).max(4);
export const independentTurnInputSchema = generalPostflopInputSchema.extend({
  independentRaiseCaps: z.object({
    flop: raiseCap.optional(),
    turn: raiseCap.optional(),
    river: raiseCap.optional(),
  }).strict().optional(),
}).strict();
