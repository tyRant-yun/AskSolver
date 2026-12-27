import { z } from "zod";
import { studyRaiseFields } from "./raise-sizing.ts";

export const studyDigest = z.string().regex(/^[a-f0-9]{64}$/);
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
export const studyCombo = z
  .string()
  .regex(/^(?:[2-9TJQKA][cdhs]){2}$/)
  .refine((c) => c.slice(0, 2) !== c.slice(2));
const board = card
  .array()
  .min(3)
  .max(5)
  .refine((cards) => new Set(cards).size === cards.length);
const path = z.array(z.union([z.number().int().nonnegative(), card]));
const seat = z.union([z.literal(0), z.literal(1)]);
const value = z.number().nullable();
const mass = z.number().nonnegative();
const fraction = mass.max(1.00001);
const frequencies = fraction.array().nullable();
const audit = z.object({ halfNashConvPctPot: mass });
const lockSummary = z.object({
  mode: z.enum(["response", "equilibrium"]),
  lockedRows: z.number().int().nonnegative().optional(),
  targets: z.array(
    z.object({
      path,
      kind: z.string(),
      action: z.string(),
      reference: fraction,
      target: fraction,
      onReference: fraction.nullable(),
      achieved: fraction.nullable(),
    }),
  ),
  restricted: audit,
  unlocked: audit,
});
const stats = {
  ev: value,
  eq: fraction.nullable(),
  eqr: value,
};
export const studyMeta = z.object({
  analysis: z.enum([
    "riverline-policy-evaluation/1",
    "riverline-policy-evaluation/2",
  ]),
  currency: z.literal("bb"),
  gameId: studyDigest,
  contextId: studyDigest,
  scope: z.enum(["complete-subtree", "complete-tree"]),
  mode: z.enum(["fixed-policy", "response", "equilibrium"]),
  strategyEncoding: z.string().max(96).optional(),
  sourceKind:z.enum(["cpu-physical-average/2","resident-policy/1","locked-river-window/1"]).optional(),
  nodeLock: lockSummary.optional(),
  quality: z.object({ solution: lockSummary.optional() }).optional(),
  units: z.object({
    amount: z.literal("cbb"),
    ev: z.literal("display-bb"),
    quality: z.literal("centred-bb"),
    frequency: z.literal("fraction"),
    equity: z.literal("fraction"),
  }),
  game: z.object({ board, paidBb: z.tuple([mass, mass]) }),
  spec: z.object({
    stack: z.number().int().positive(),
    minBet: z.number().int().positive().optional(),
    ...studyRaiseFields,
  }).optional(),
  provenance: z.object({
    referenceStudyId: studyDigest.optional(),
    referenceGameId:studyDigest.optional(),referenceContextId:studyDigest.optional(),
    referencePolicySha256:studyDigest.optional(),referenceReportSha256:studyDigest.optional(),constraintSha256:studyDigest.optional(),
    policySha256:studyDigest.optional(),
    referencePolicy: z.enum(["exact", "decoded"]).optional(),
    referenceEncoding: z.string().max(96).optional(),
    targetCbb: mass.nullish(),
    halfCbb: mass.nullish(),
    absoluteReach: fraction.optional(),
    referenceRoot: path.optional(),
    referencePath: path.optional(),
    prefix: path.optional(),
    nodes: z.number().int().positive(),
    algorithm: z.string().optional(),
    rounds: z.number().int().nonnegative().optional(),
    inputSha256: studyDigest.optional(),
    solution: studyDigest.optional(),
    manifestSha256: studyDigest.optional(),
  }),
});
export const studyNode = z
  .object({
    gameId: studyDigest,
    path,
    board,
    kind: z.enum(["decision", "chance", "terminal"]),
    actor: seat.nullable(),
    actions: z
      .string()
      .regex(/^(?:fold|call|check|(?:bet|raise)-to:[1-9][0-9]{0,9})$/)
      .array(),
    potBb: mass,
    absoluteReach: fraction,
    frequencies,
    valueStatus: z.enum(["stored-deferred", "deferred", "equity-ready", "ready"]).optional(),
    ev: z.tuple([value, value]),
    eq: z.tuple([stats.eq, stats.eq]),
    eqr: z.tuple([value, value]),
  })
  .refine((n) =>
    n.kind === "decision"
      ? n.actor !== null &&
        n.actions.length > 0 &&
        (n.absoluteReach === 0
          ? n.frequencies === null
          : n.frequencies?.length === n.actions.length)
      : n.actor === null && !n.actions.length && n.frequencies === null,
  );
export const studyChance = z.object({
  node: studyNode,
  cards: z.object({ card, probability: fraction.nullable() }).array().max(49),
});
export const studyChanceMenu = z.object({
  schema: z.literal("chance-menu/1"),
  gameId: studyDigest,
  path,
  board: board.refine((cards) => cards.length < 5),
  absoluteReach: fraction,
  probabilityStatus: z.enum(["known", "unreachable"]),
  cards: z.object({card, probability: fraction.nullable()}).strict().array().min(48).max(49),
}).strict().superRefine((r, ctx) => {
  const legal = [..."23456789TJQKA"]
    .flatMap(rank => [..."cdhs"].map(suit => rank + suit))
    .filter(c => !r.board.includes(c));
  const known = r.probabilityStatus === "known";
  if (r.cards.length !== legal.length ||
      r.cards.some((c, i) => c.card !== legal[i] || (c.probability !== null) !== known) ||
      (!known && r.absoluteReach !== 0) ||
      (known && Math.abs(r.cards.reduce((sum,c)=>sum+(c.probability ?? 0),0)-1) > 1e-7))
    ctx.addIssue({code:"custom", message:"Invalid chance menu"});
});
export type StudyChanceMenu = z.infer<typeof studyChanceMenu>;
export function legacyChanceMenu(report: z.infer<typeof studyChance>): StudyChanceMenu {
  if (report.node.kind !== "chance") throw Error("Expected chance node");
  const {gameId,path,board,absoluteReach} = report.node;
  return studyChanceMenu.parse({schema:"chance-menu/1",gameId,path,board,absoluteReach,
    probabilityStatus:absoluteReach ? "known" : "unreachable",cards:report.cards});
}
const row = z.object({
  combo: studyCombo,
  handClass: z.string(),
  blocked: z.boolean(),
  reach: mass,
  opponentMass: mass,
  jointMass: mass,
  ...stats,
  strategy: frequencies,
  actionEv: value.array().nullable(),
  bestEvBb: value,
  actionLossBb: mass.array().nullable(),
  strategyLossBb: mass.nullable(),
});
export const studyRange = z.object({
  node: studyNode,
  seat,
  jointMass: mass,
  rows: row.array().min(1).max(1326),
  classes: z.record(
    z.string(),
    z.object({
      ...stats,
      combos: studyCombo.array(),
      jointMass: mass,
      share: fraction.nullable(),
      frequencies,
    }),
  ),
});
/** Existing archived value data is intentionally not read on strategy navigation. */
export const storedStrategyNode=studyNode.refine(n=>n.valueStatus==="stored-deferred"&&
  [...n.ev,...n.eq,...n.eqr].every(x=>x===null),"Stored value metrics must remain null until requested");
export const storedStrategyRange=studyRange.extend({node:storedStrategyNode}).refine(r=>
  r.rows.every(x=>[x.ev,x.eq,x.eqr,x.actionEv,x.bestEvBb,x.actionLossBb,x.strategyLossBb].every(v=>v===null))&&
  Object.values(r.classes).every(x=>[x.ev,x.eq,x.eqr].every(v=>v===null)),
  "Stored strategy-only range cannot carry unverified values");

export type StudyMeta = z.infer<typeof studyMeta>;
export type StudyNode = z.infer<typeof studyNode>;

export function lockReference(
  meta: Pick<StudyMeta, "scope" | "strategyEncoding">,
  managed: boolean,
):{readonly policy:"unsupported"|"exact"|"decoded";readonly encoding:string;readonly requiresOptIn:boolean;readonly sourcePolicySha256?:string} {
  const encoding =
    meta.strategyEncoding ??
    (meta.scope === "complete-subtree" ? "explicit" : "unknown");
  const decoded =
    encoding === "river-positive-simplex/1" ||
    encoding === "river-positive-simplex/2";
  const exact =
    encoding === "raw-average-fp32" ||
    (!meta.strategyEncoding && meta.scope === "complete-subtree");
  const policy = !managed
    ? "unsupported"
    : decoded
      ? "decoded"
      : exact
        ? "exact"
        : "unsupported";
  return { policy, encoding, requiresOptIn: policy === "decoded" } as const;
}
export function managedLockReference(meta:Pick<StudyMeta,"scope"|"strategyEncoding"|"sourceKind"|"provenance">,
  managed:boolean,board:readonly string[],policyLock:boolean,legacyLock:boolean) {
  if(meta.sourceKind==="locked-river-window/1")return lockReference(meta,false);
  if(meta.sourceKind==="cpu-physical-average/2"||meta.sourceKind==="resident-policy/1")
    return {...lockReference(meta,managed&&policyLock&&board.length===5&&!!meta.provenance.policySha256),sourcePolicySha256:meta.provenance.policySha256};
  return lockReference(meta,managed&&legacyLock);
}
export type StudyRow = z.infer<typeof row>;
