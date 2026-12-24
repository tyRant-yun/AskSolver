import { z } from "zod";

export const domainAssumptions = z.strictObject({
  game: z.literal("two-player-postflop"),
  studyScope: z.enum(["complete-tree", "complete-subtree"]).nullable(),
  analysisMode: z.enum(["fixed-policy", "response", "equilibrium"]).nullable(),
  actionSpace: z.literal("recorded-actions-only"),
  completeActionMenu: z.literal("not-in-current-receipt"),
  ranges: z.literal("conditional-on-input-ranges"),
  preflopRangeProvenance: z.literal("not-verified"),
  rake: z.literal("not-verified"),
  nodeLock: z.enum(["reported", "not-reported"]),
  precision: z.strictObject({
    scoreBasis: z.enum(["physical", "training", "unknown"]),
    archiveAudited: z.boolean().nullable(),
    targetMet: z.boolean().nullable(),
    lockQuality: z.enum(["restricted-and-unlocked", "not-reported"]),
  }),
});
export type DomainAssumptions = z.infer<typeof domainAssumptions>;
