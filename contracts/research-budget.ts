import { z } from "zod";
export const researchBudgetMode = z.enum(["quick", "standard", "deep", "auto"]);
export type ResearchBudgetMode = z.infer<typeof researchBudgetMode>;
export const researchBudgetLimits = {
  legacy: { requests: 12, semantic: 24, local: 256, elapsed: 480000 },
  quick: { requests: 3, semantic: 4, local: 32, elapsed: 150000 },
  standard: { requests: 6, semantic: 12, local: 96, elapsed: 300000 },
  deep: { requests: 12, semantic: 24, local: 256, elapsed: 480000 },
} as const;
export const turnBudgetReceipt = z.strictObject({
  profile: z.enum(["legacy", "quick", "standard", "deep", "auto"]),
  effective: z.enum(["legacy", "quick", "standard", "deep"]),
  configuredEffort: z.string().max(16),
  effectiveEffort: z.string().max(16),
  limitRequests: z.number().int().min(1).max(12),
  limitSemanticCalls: z.number().int().nonnegative().max(24),
  limitLocalReads: z.number().int().nonnegative().max(256),
  limitElapsedMs: z.number().int().positive(),
  limitCompletionTokens: z.number().int().positive(),
  providerRequests: z.number().int().nonnegative(),
  semanticCalls: z.number().int().nonnegative(),
  localReads: z.number().int().nonnegative(),
  reusedReads: z.number().int().nonnegative(),
  omittedReceipts: z.number().int().nonnegative(),
  // Attempts excluded by the semantic limit or forbidden final/review mode.
  rejectedToolAttempts: z.number().int().nonnegative().optional(),
  elapsedMs: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative().nullable(),
  completionTokens: z.number().int().nonnegative().nullable(),
  reasoningTokens: z.number().int().nonnegative().nullable(),
  chargedCompletionUpperBound: z.number().int().nonnegative(),
  synthesis: z.boolean(),
  status: z.enum(["complete", "partial"]),
  stop: z.enum([
    "answer",
    "request-limit",
    "semantic-limit",
    "local-limit",
    "time-limit",
    "completion-limit",
    "no-progress",
    "provider-incomplete",
    "provider-error",
  ]),
});
export type TurnBudgetReceipt = z.infer<typeof turnBudgetReceipt>;
