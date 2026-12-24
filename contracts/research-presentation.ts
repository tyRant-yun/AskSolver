import { z } from "zod";

// Model-controlled composition carries references and presentation intent only.
const receiptId = z.string().regex(/^e[1-9][0-9]?$/);
const entryId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
export const presentationBlock = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("evidence"),
    ref: receiptId,
    view: z.enum(["full", "frequency", "ev"]),
  }),
  z.strictObject({
    kind: z.literal("parallel"),
    refs: receiptId.array().length(2),
  }),
  z.strictObject({
    kind: z.literal("knowledge"),
    ids: entryId.array().min(1).max(3),
  }),
  z.strictObject({
    kind: z.literal("missing"),
    code: z.string().regex(/^[A-Z_]{1,48}$/),
  }),
]);
export const presentationPlan = z.strictObject({
  version: z.literal(1),
  blocks: presentationBlock.array().min(1).max(6),
});
export type PresentationPlan = z.infer<typeof presentationPlan>;

export const visualBinding = z.strictObject({
  id: receiptId,
  seq: z.number().int().min(1).max(32),
  receiptSha256: sha,
  visualIndex: z.number().int().min(0).max(5),
});
export type VisualBinding = z.infer<typeof visualBinding>;

export const knowledgeBinding = z.strictObject({
  id: entryId,
  seq: z.number().int().min(1).max(32),
  receiptSha256: sha,
  catalogVersion: z.string().min(1).max(160),
  sourceVersion: z.string().min(1).max(160),
  entrySha256: sha.optional(),
  title: z.string().min(1).max(120),
  url: z.url().refine((url) => {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password;
  }),
});
export type KnowledgeBinding = z.infer<typeof knowledgeBinding>;

// Trusted host output: the plan never contains values, URLs or handlers.
// The existing visual payload is referenced by index, not duplicated.
export const researchPresentation = z.strictObject({
  turn: z.uuid(),
  origin: z.enum(["model", "application"]).optional(),
  plan: presentationPlan,
  visuals: visualBinding.array().max(6),
  knowledge: knowledgeBinding.array().max(6),
});
export type ResearchPresentation = z.infer<typeof researchPresentation>;
