import { z } from "zod";
import {estimatedCost} from "./research-pricing.ts";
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
  limitRequests: z.number().int().min(1).max(24),
  // Additive: old persisted receipts have no manual/effective generation fields.
  configuredOutputTokens: z.number().int().positive().max(24576).optional(),
  configuredModelRequests: z.number().int().min(2).max(24).optional(),
  configuredToolRounds: z.number().int().min(0).max(23).optional(),
  limitOutputTokens: z.number().int().positive().max(24576).optional(),
  finalOutputTokens: z.number().int().positive().max(24576).optional(),
  limitToolRounds: z.number().int().min(0).max(23).optional(),
  toolRounds: z.number().int().min(0).max(23).optional(),
  providerFinishes: z.array(z.enum(["stop", "completed", "tool_calls", "length", "incomplete", "empty", "protocol", "network", "rate-limit", "auth", "server", "cancelled", "other"])).max(24).optional(),
  providerStops: z.array(z.enum(["stop","completed","tool_calls","length","incomplete","content_filter","error","unknown","other"])).max(24).optional(),
  // Bounded diagnostic codes only; no provider text, prompts or tool arguments.
  missingEvidence: z.array(z.string().regex(/^[A-Z_]{1,48}$/)).max(16).optional(),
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
  cacheHitTokens: z.number().int().nonnegative().nullable().optional(),
  cacheMissTokens: z.number().int().nonnegative().nullable().optional(),
  usageReports:z.number().int().min(0).max(24).optional(),
  estimatedCost:estimatedCost.nullable().optional(),
  chargedCompletionUpperBound: z.number().int().nonnegative(),
  synthesis: z.boolean(),
  status: z.enum(["complete", "partial"]),
  stop: z.enum([
    "answer",
    "request-limit",
    "semantic-limit",
    "tool-round-limit",
    "input-limit",
    "public-text-limit",
    "local-limit",
    "time-limit",
    "completion-limit",
    "no-progress",
    "provider-incomplete",
    "provider-error",
  ]),
});
export type TurnBudgetReceipt = z.infer<typeof turnBudgetReceipt>;
