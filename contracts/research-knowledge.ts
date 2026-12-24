import { z } from "zod";

export const theoryTopic = z.enum([
  "ev",
  "mixing",
  "pot-odds",
  "defense",
  "blockers",
  "realization",
  "sizing",
  "reach",
  "node-lock",
]);
export type TheoryTopic = z.infer<typeof theoryTopic>;
export const knowledgeSearch = z
  .strictObject({
    query: z.string().trim().min(1).max(100).optional(),
    topic: theoryTopic.optional(),
    limit: z.number().int().min(1).max(6).optional(),
  })
  .refine((q) => !!(q.query || q.topic), "query or topic is required");
export const knowledgeEntry = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  topic: theoryTopic,
  title: z.string().min(1).max(120),
  concept: z.string().min(1).max(1600),
  applicability: z.string().min(1).max(800),
  check: z.string().min(1).max(1600),
  limit: z.string().min(1).max(1600),
  source: z.strictObject({
    url: z.url().refine((url) => url.startsWith("https://")),
    version: z.string().min(1).max(160),
  }),
  keywords: z.string().min(1).max(80).array().min(1).max(24),
  related: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,63}$/)
    .array()
    .max(8),
  furtherReading: z.url().optional(),
});
export type KnowledgeEntry = z.infer<typeof knowledgeEntry>;
export const knowledgeReference = knowledgeEntry.extend({
  kind: z.literal("teaching-reference"),
  catalogVersion: z.string(),
});
export const knowledgeMatches = z.strictObject({
  kind: z.literal("teaching-reference-search"),
  catalogVersion: z.string(),
  status: z.enum(["found", "not-found"]),
  results: knowledgeReference.array().max(6),
});
