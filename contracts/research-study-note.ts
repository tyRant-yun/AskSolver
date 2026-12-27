import { z } from "zod";
import { researchFocus } from "./research.ts";
import {
  actionId,
  physicalCard,
  positionSeat,
  sha,
} from "./research-harness.ts";
import { handClass } from "./research-matrix.ts";
import { hand } from "./research-paired.ts";
export const bet = actionId.refine((a) => a.startsWith("bet-to:"));
export const options = z.strictObject({
  opponent: positionSeat,
  turn: physicalCard.optional(),
  river: physicalCard.optional(),
  turnAction: bet.optional(),
  riverAction: bet.optional(),
  turnHand: handClass.optional(),
  riverHand: handClass.optional(),
});

const selected = hand
  .array()
  .min(1)
  .max(12)
  .refine((items) => new Set(items).size === items.length);

export const lineAdjustment = z.strictObject({
  options,
  receipt: sha,
  choice: z.strictObject({ turn: selected, river: selected }),
  reduction: z.number().int().min(1).max(80),
  fromStudyRoot: z.literal(true).optional(),
  contrast: z
    .strictObject({
      peer: z.number().int().min(1).max(80),
      observe: z.enum(["turn", "river"]),
    })
    .optional(),
});
// A two-level experiment observes the original (conditional) window only.
export function validWindow(q: z.infer<typeof lineAdjustment>) {
  return !(q.fromStudyRoot && q.contrast);
}
// Opted-in conversation storage only. No preview, intent, scope, plan, solver
// output or model configuration. The next preview must re-read the source.
export const lineNote = lineAdjustment
  .extend({
    version: z.literal("coach-underbluff/1"),
    focus: researchFocus,
  })
  .refine(validWindow);
export type LineNote = z.infer<typeof lineNote>;
