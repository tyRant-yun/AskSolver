import {contributionSheet,matchesSheet} from "./research-contributions.ts";
import {researchGrant} from "./research-grant.ts";
import { productLocales } from "./product-locale.ts";
import { researchLatency } from "./research-latency.ts";
import { z } from "zod";
import { spot } from "./research-solve.ts";
import { researchFocus } from "./research.ts";
import { researchLesson } from "./research-lesson.ts";
import { researchBudgetMode, turnBudgetReceipt } from "./research-budget.ts";
import {
  researchPresentation,
  type ResearchPresentation,
} from "./research-presentation.ts";
import {tokenPrices} from "./research-pricing.ts";
import { reasoningEffort, reasoningValid, outputTokensValid } from "./provider-reasoning.ts";
export const agentConfig = z
  .strictObject({
    profileId: z.uuid().optional(),
    grant: researchGrant.optional(),
    prices: tokenPrices.optional(),
    compatibleStream: z.enum(["events","events-usage"]).optional(),
    provider: z.enum(["openai", "deepseek", "compatible"]),
    model: z.string().trim().min(1).max(128),
    key: z
      .string()
      .trim()
      .regex(/^[!-~]{0,1024}$/),
    endpoint: z.string().trim().max(512).optional(),
    reasoning: reasoningEffort.optional(),
    researchBudget: researchBudgetMode.optional(),
    // Explicit opt-in. Unversioned clients and existing profiles keep their original route.
    researchMode: z.enum(["verified", "classic"]).optional(),
    maxOutputTokens: z.number().int().positive().max(24576).optional(),
    maxModelRequests: z.number().int().min(2).max(24).optional(),
    maxToolRounds: z.number().int().min(0).max(23).optional(),
  })
  .refine((c) => {
    if ((c.profileId && c.key) || !reasoningValid(c) || !outputTokensValid(c)) return false;
    const credentials = !!(c.key || c.profileId);
    if (c.provider !== "compatible") return credentials && !c.endpoint && !c.compatibleStream;
    try {
      const u = new URL(c.endpoint ?? "");
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
      return (
        !u.username &&
        !u.password &&
        !u.hash &&
        !u.search &&
        u.pathname.endsWith("/chat/completions") &&
        (u.protocol === "https:" ||
          (local && u.protocol === "http:" && !!u.port)) &&
        (credentials || local)
      );
    } catch {
      return false;
    }
  });
export function agentEndpoint(config: AgentConfig) {
  const q = agentConfig.parse(config);
  if (q.provider === "compatible" && q.endpoint) return q.endpoint;
  return q.provider === "deepseek"
    ? "https://api.deepseek.com/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
}
export type AgentConfig = z.infer<typeof agentConfig>;
export const exchange = z.strictObject({
  question: z.string().max(2000),
  answer: z.string().max(16000),
  context: z.string().max(3000),
});
export type Exchange = z.infer<typeof exchange>;
const physical = z.string().regex(/^[2-9TJQKA][shdc]$/);
export const cardSelection = z
  .strictObject({
    board: physical.array().min(3).max(5).optional(),
    seat: z.union([z.literal(0), z.literal(1)]),
    combo: z
      .string()
      .regex(/^(?:[2-9TJQKA][shdc]){2}$/)
      .optional(),
  })
  .refine((v) => {
    const all = [...(v.board ?? []), ...(v.combo?.match(/../g) ?? [])];
    return all.length > 0 && all.length === new Set(all).size;
  });
export type CardSelection = z.infer<typeof cardSelection>;
export const askAgent = z.strictObject({
  uiLocale: z.enum(productLocales).optional(),
  config: agentConfig,
  fixedReasoning: z.literal(true).optional(),
  selection: cardSelection.optional(),
  focus: researchFocus.nullable(),
  question: z.string().trim().min(1).max(2000),
  resultJobId: z.uuid().optional(),
  history: z.array(exchange).max(8),
  memory: z.string().max(3000).optional(),
  digest: z.string().max(5500).optional(),
  turn: z.uuid(),
}).refine(
  (q) => !q.fixedReasoning || (!!q.config.reasoning && q.config.reasoning !== "default"),
);
export const proposal = z.object({
  scenario: z.string().max(16).optional(),
  id: z.uuid(),
  kind: z.enum(["solve", "lock", "cancel"]),
  description: z.string(),
  descriptionEn: z.string().optional(),
  plan: z.unknown(),
  cost: z.unknown(),
  decoded: z.boolean(),
  expires: z.number(),
});
export type Proposal = z.infer<typeof proposal>;
const targetNode = researchFocus.pick({ studyId: true, path: true });
const seat = researchFocus.shape.seat;
const base = { ...targetNode.shape, board: physical.array().min(3).max(5) };
const values = z.number().nullable().array().max(32);
// Controlled projection of the local reader's physical children. A menu-only
// receipt has no conditional strategy. Never align two menus by column index.
const probability = z.number().min(0).max(1.00001);
const dealReading = z.object({
  card: physical, probability: probability.nullable(),
  actions: z.array(z.string().regex(/^(?:fold|call|check|(?:bet|raise)-to:[1-9][0-9]{0,9})$/)).max(256).optional(),
  frequencies: probability.array().max(256).nullable().optional(),
  eq: z.tuple([probability.nullable(),probability.nullable()]).optional(),
  ev: z.tuple([z.number().nullable(),z.number().nullable()]).optional(),
}).refine(d => !d.frequencies || (!!d.actions && d.actions.length===d.frequencies.length &&
  new Set(d.actions).size===d.actions.length && Math.abs(d.frequencies.reduce((a,b)=>a+b,0)-1)<1e-6));
export const visual = z.discriminatedUnion("kind", [
  z.object({
    ...base,
    kind: z.literal("strategy"),
    seat,
    combo: researchFocus.shape.combo,
    // Hash of the verified common source window, never inferred from visible labels.
    comparisonWindow: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    seatEv: z.number().nullable().optional(),
    contributionsAvailable: z.boolean().optional(),
    contributions:contributionSheet.optional(),
    lockTarget: z
      .strictObject({
        action: z.string(),
        target: z.number().min(0).max(1),
        achieved: z.number().min(0).max(1),
      })
      .optional(),
    potBb: z.number(),
    actions: z.string().max(60).array().min(1).max(32),
    frequencies: values.nullable(),
    strategy: values.nullable(),
    actionEv: values.nullable(),
    ev: z.number().nullable(),
    eq: z.number().nullable(),
    parts: z
      .object({
        action: z.number().int().nonnegative(),
        outcome: z.enum(["fold", "opponentFold", "showdown"]),
        probability: z.number(),
        ev: z.number(),
      })
      .array()
      .max(96)
      .optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("chance"),
    coverage: z.literal("physical-deals").optional(),
    cards: dealReading.array().min(1).max(49),
  }),
  z.object({
    ...base,
    kind: z.literal("range"),
    seat,
    matrixAvailable: z.boolean().optional(),
    contributions:contributionSheet.optional(),
    classes: z.record(
      z.string().regex(/^[AKQJT2-9]{2}[so]?$/),
      z.object({
        share: z.number().nullable(),
        eq: z.number().nullable().optional(),
        ev: z.number().nullable().optional(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("preview"),
    board: physical.array().min(3).max(5),
    sides: z
      .object({
        inputWeightedCombos: z.number(),
        effectiveWeightedCombos: z.number(),
      })
      .array()
      .length(2),
  }),
]).refine(v=>{
  if(v.kind!=="range"&&v.kind!=="strategy"||!v.contributions)return true;
  const c=v.contributions;
  return matchesSheet(c,{studyId:v.studyId,path:v.path,seat:v.seat,combo:v.kind==="strategy"?v.combo:null},v.board)&&
    (v.kind==="range"||!!v.combo&&JSON.stringify(c.actions)===JSON.stringify(v.actions)&&
      JSON.stringify(c.weights)===JSON.stringify(v.strategy)&&!v.parts);
});
export type Visual = z.infer<typeof visual>;
export const visuals = visual.array().max(6);
// Local receipt references; no model text or private range payload is persisted.
export const evidenceRef = researchFocus
  .pick({ studyId: true, path: true, seat: true, combo: true })
  .partial({ seat: true });
export const traceEvent = z.strictObject({
  seq: z.number().int().positive(),
  operation: z
    .string()
    .regex(/^[a-zA-Z.]+$/)
    .max(40),
  status: z.enum(["ok", "denied", "error"]),
  code: z
    .string()
    .regex(/^[A-Z_]+$/)
    .max(48)
    .optional(),
  durationMs: z.number().int().nonnegative(),
  references: evidenceRef.array().max(2),
  knowledgeRefs: z
    .strictObject({
      id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
      catalogVersion: z.string().min(1).max(160),
      sourceVersion: z.string().min(1).max(160),
      entrySha256: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
    })
    .array()
    .max(6)
    .optional(),
  revision: z.uuid().optional(),
  jobId: z.uuid().optional(),
  receiptSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
export const researchTrace = z.strictObject({
  version: z.literal(1),
  turn: z.uuid(),
  events: traceEvent.array().max(32),
  budget: turnBudgetReceipt.optional(),
  latency: researchLatency.optional(),
  layoutDecision: z
    .strictObject({
      model: z.enum([
        "absent",
        "invalid-schema",
        "rejected-reference",
        "accepted",
        "suppressed",
      ]),
      selected: z.enum(["model", "application", "none"]),
    })
    .optional(),
});
export type EvidenceRef = z.infer<typeof evidenceRef>;
export type ResearchTrace = z.infer<typeof researchTrace>;

// Recheck references when a saved result is restored or sent to the UI.
export function validPresentation(
  p: ResearchPresentation,
  trace: ResearchTrace | undefined,
  visuals: Visual[] = [],
) {
  if (!trace || p.turn !== trace.turn) return false;
  const event = (seq: number) => trace.events.find((e) => e.seq === seq);
  const pair = (value?: string) => value?.match(/../g)?.sort().join("");
  const ids = new Set<string>();
  for (const b of p.visuals) {
    const e = event(b.seq),
      v = visuals[b.visualIndex];
    if (
      ids.has(b.id) ||
      b.id !== "e" + b.seq ||
      !v ||
      e?.status !== "ok" ||
      e.receiptSha256 !== b.receiptSha256
    )
      return false;
    ids.add(b.id);
    const compatible = {
      strategy: [
        "view.current",
        "node.inspect",
        "combo.inspect",
        "combo.contributions",
      ],
      range: ["range.report"],
      chance: ["chance.report"],
      preview: ["solve.preview", "range.preview"],
    };
    if (!compatible[v.kind].includes(e.operation)) return false;
    if (v.kind === "preview") {
      if (!["solve.preview", "range.preview"].includes(e.operation))
        return false;
    } else if (
      !e.references.some(
        (r) =>
          r.studyId === v.studyId &&
          JSON.stringify(r.path) === JSON.stringify(v.path) &&
          (v.kind === "chance" || r.seat === undefined || r.seat === v.seat) &&
          (v.kind !== "strategy" || pair(r.combo) === pair(v.combo)),
      )
    )
      return false;
  }
  const knowledgeIds = new Set<string>();
  for (const b of p.knowledge) {
    const e = event(b.seq);
    if (
      knowledgeIds.has(b.id) ||
      e?.status !== "ok" ||
      e.receiptSha256 !== b.receiptSha256 ||
      !e.knowledgeRefs?.some(
        (r) =>
          r.id === b.id &&
          r.catalogVersion === b.catalogVersion &&
          r.sourceVersion === b.sourceVersion &&
          r.entrySha256 === b.entrySha256,
      )
    )
      return false;
    knowledgeIds.add(b.id);
  }
  const used = new Set<string>();
  const getVisual = (id: string) =>
    visuals[p.visuals.find((v) => v.id === id)?.visualIndex ?? -1];
  for (const block of p.plan.blocks) {
    if (block.kind === "evidence") {
      const v = getVisual(block.ref);
      if (!v || used.has(block.ref + ":" + block.view)) return false;
      used.add(block.ref + ":" + block.view);
      if (block.view === "frequency" && v.kind !== "strategy") return false;
      if (
        block.view === "ev" &&
        (v.kind !== "strategy" ||
          !v.combo ||
          !v.actionEv?.some((x) => x !== null))
      )
        return false;
    } else if (block.kind === "parallel") {
      const [a, b] = block.refs.map(getVisual);
      if (
        !a ||
        !b ||
        a === b ||
        a.kind !== "strategy" ||
        b.kind !== "strategy" ||
        a.seat !== b.seat ||
        !!a.combo !== !!b.combo ||
        a.potBb !== b.potBb ||
        JSON.stringify(a.board) !== JSON.stringify(b.board) ||
        JSON.stringify(a.actions) !== JSON.stringify(b.actions)
      )
        return false;
      const key = block.refs.slice().sort().join(":");
      if (used.has(key)) return false;
      used.add(key);
    } else if (block.kind === "knowledge") {
      for (const id of block.ids) {
        if (!knowledgeIds.has(id) || used.has("k:" + id)) return false;
        used.add("k:" + id);
      }
    } else {
      const e = trace.events.find(
        (e) => e.status !== "ok" && e.code === block.code,
      );
      if (!e || used.has("error:" + block.code)) return false;
      used.add("error:" + block.code);
    }
  }
  return true;
}

export const outcome = z.object({
  lesson: researchLesson.optional(),
  presentation: researchPresentation.optional(),
  trace: researchTrace.optional(),
  answer: z.string(),
  context: z.string(),
  proposal: proposal.optional(),
  visuals: visuals.optional(),
  explanation: z.string().max(16000).optional(),
  unverified: z.string().max(16000).optional(),
});
export type Outcome = z.infer<typeof outcome>;
export const taskState = z.object({
  hero: spot.shape.hero,
  jobId: z.string(),
  status: z.string(),
  detail: z.string(),
  studyId: z.string().optional(),
});
export type TaskState = z.infer<typeof taskState>;
