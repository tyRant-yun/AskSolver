import { z } from "zod";

const ms = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const id = z.number().int().positive().max(512);
const state = z.enum(["ok", "error", "cancelled"]);
const tokenCount = ms.nullable();
export const latencyUsage = z.strictObject({
  input: tokenCount,
  completion: tokenCount,
  reasoning: tokenCount,
  cacheHit: tokenCount,
  cacheMiss: tokenCount,
});
const phase = z.enum([
  "profile",
  "context",
  "knowledge",
  "comparisonPrefetch",
  "payload",
  "local",
  "tool",
  "displayAck",
  "finalize",
]);
const span = z.strictObject({
  id,
  phase,
  operation: z
    .string()
    .regex(/^[a-zA-Z.]+$/)
    .max(40)
    .optional(),
  requestId: id.optional(),
  displayId: z.uuid().optional(),
  startMs: ms,
  endMs: ms,
  status: state,
});
const provider = z.strictObject({
  id,
  phase: z.enum(["model", "synthesis"]),
  startMs: ms,
  headersMs: ms.optional(),
  firstFrameMs: ms.optional(),
  firstPublicTextMs: ms.optional(),
  firstDraftMs: ms.optional(),
  endMs: ms,
  status: state,
  transport: z.enum(["sse", "json"]).optional(),
  usage: latencyUsage,
});
// Client and server clocks each have their own zero. Never subtract their absolute timestamps.
export const clientLatency = z.strictObject({
  headersMs: ms.optional(),
  firstDraftReceivedMs: ms.optional(),
  firstDraftCommittedMs: ms.optional(),
  doneReceivedMs: ms,
  finalCommittedMs: ms.optional(),
  serverSerializationMs: ms.optional(),
  displays: z
    .strictObject({
      id: z.uuid(),
      receivedMs: ms,
      confirmedMs: ms,
      ackCompletedMs: ms,
      shown: z.boolean(),
    })
    .array()
    .max(24)
    .optional(),
});
export type ClientLatency = z.infer<typeof clientLatency>;
export const researchLatency = z.strictObject({
  version: z.literal(1),
  elapsedMs: ms,
  // Spans can be nested (tool/local/display ACK); only provider requests are disjoint.
  phases: span.array().max(192),
  requests: provider.array().max(12),
  omittedPhases: ms,
  client: clientLatency.optional(),
});
export type ResearchLatency = z.infer<typeof researchLatency>;
export type LatencyPhase = z.infer<typeof phase>;
export type LatencyStatus = z.infer<typeof state>;
