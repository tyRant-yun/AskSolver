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
export const knowledgeChapter = z.enum(["A", "B", "C", "D", "E", "F", "G"]);
const entryId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const catalogVersion = z
  .string()
  .regex(/^asksolver-theory\/\d+$/)
  .max(40);
const entrySha256 = z.string().regex(/^[0-9a-f]{64}$/);
export const knowledgeIdentity = z.strictObject({
  id: entryId,
  catalogVersion,
  entrySha256: entrySha256.optional(),
});
export const knowledgeSearch = z
  .strictObject({
    query: z.string().trim().min(1).max(100).optional(),
    intent: z.string().trim().min(1).max(250).optional(),
    chapter: knowledgeChapter.optional(),
    reference: knowledgeIdentity.optional(),
    topic: theoryTopic.optional(),
    limit: z.number().int().min(1).max(6).optional(),
  })
  .refine(
    (q) =>
      q.reference
        ? !q.query && !q.topic && !q.intent && !q.chapter
        : !(q.query && q.intent) &&
          !!(q.query || q.intent || q.topic || q.chapter),
    "use query/topic or one exact versioned reference",
  );
export const knowledgeEntry = z.strictObject({
  id: entryId,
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
  // Optional without defaults: older published catalogue hashes remain exact.
  details: z
    .strictObject({
      chapter: knowledgeChapter,
      titleEn: z.string().min(1).max(160),
      counterexample: z.string().min(1).max(1600),
      requires: entryId.array().max(12),
      citations: z
        .strictObject({
          id: entryId,
          kind: z.enum([
            "external-theory",
            "product-contract",
            "historical-case",
          ]),
          url: z.url().refine((url) => url.startsWith("https://")),
          version: z.string().min(1).max(160),
          locator: z.string().min(1).max(400),
          reviewStatus: z.string().min(1).max(160),
        })
        .array()
        .min(1)
        .max(12),
      caseRefs: z
        .strictObject({
          id: entryId,
          registrySourceId: entryId,
          sourceId: entryId,
          status: z.enum([
            "published-summary-not-new-live",
            "historical-combo-receipt-not-new-live",
          ]),
          limits: z.string().min(1).max(600),
        })
        .array()
        .max(8),
      pendingCaseRefs: entryId.array().max(8),
    })
    .optional(),
});
export type KnowledgeEntry = z.infer<typeof knowledgeEntry>;
export const knowledgeReference = knowledgeEntry.extend({
  kind: z.literal("teaching-reference"),
  catalogVersion: z.string(),
  entrySha256: entrySha256.optional(), // older recorded receipts remain readable
});
export const knowledgeMatches = z.strictObject({
  kind: z.literal("teaching-reference-search"),
  catalogVersion: z.string(),
  status: z.enum(["found", "not-found"]),
  results: knowledgeReference.array().max(6),
});
