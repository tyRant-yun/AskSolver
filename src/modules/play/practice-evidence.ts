import { z } from "zod";
import { experimentRef, deviationReadout } from "./practice-experiment.ts";
import { practiceBoard, practiceStudy, type PracticeSeat } from "./practice.ts";
import type { GameAction } from "./domain.ts";
import { contestablePot } from "./practice-price.ts";

const cbb = z.number().int().nonnegative();
const seat = z.union([z.literal(0), z.literal(1)]);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const price = z.strictObject({
  actor: seat,
  street: z.number().int().min(1).max(3),
  kind: z.enum(["check", "fold", "call", "raise"]),
  toCbb: cbb,
  addedCbb: cbb,
  callCbb: cbb,
  contestablePotCbb: cbb,
  uncallableCbb: cbb,
});
export const practiceActionSchema = price;
export type PracticeAction = z.infer<typeof price>;

export function practiceSeat(index: number): PracticeSeat {
  if (index !== 0 && index !== 1) throw Error("局面只支持两席");
  return index;
}
export function actionPrice(
  state: {
    bets: readonly number[];
    stacks: readonly number[];
    pot: number;
    street: number;
  },
  action: GameAction,
): PracticeAction {
  const actor = practiceSeat(action.actor),
    opponent = 1 - actor;
  const own = state.bets[actor],
    facing = state.bets[opponent];
  const callCbb = Math.min(Math.max(0, facing - own), state.stacks[actor]);
  const addedCbb =
    action.kind === "raise"
      ? (action.amount ?? NaN) - own
      : action.kind === "call"
        ? callCbb
        : 0;
  const toCbb = own + addedCbb;
  const contestablePotCbb = contestablePot(state.pot, own, facing, callCbb);
  if (
    !Number.isSafeInteger(addedCbb) ||
    addedCbb < 0 ||
    addedCbb > state.stacks[actor] ||
    (action.kind === "raise" &&
      (addedCbb <= callCbb || state.stacks[opponent] === 0)) ||
    (action.kind === "check" && callCbb !== 0) ||
    ((action.kind === "call" || action.kind === "fold") && callCbb === 0)
  )
    throw Error("行动与当前有效筹码不符");
  return {
    actor,
    street: state.street,
    kind: action.kind,
    toCbb,
    addedCbb,
    callCbb,
    contestablePotCbb,
    uncallableCbb: Math.max(
      state.pot - contestablePotCbb,
      toCbb - facing - state.stacks[opponent],
    ),
  };
}

export function actionLabel(
  a: Pick<PracticeAction, "kind" | "callCbb" | "toCbb">,
) {
  return a.kind === "raise"
    ? (a.callCbb > 0 ? "raise-to:" : "bet-to:") + a.toCbb
    : a.kind;
}

const coverage = z.enum([
  "exact",
  "off-tree",
  "unreachable",
  "unavailable",
  "mismatch",
  "approximate",
]);
const quality = z.union([
  z.strictObject({ state: z.literal("unknown") }),
  z
    .strictObject({
      state: z.enum(["met", "unmet"]),
      actualPct: z.number().nonnegative(),
      targetPct: z.number().positive(),
      basis: z.enum(["training", "physical"]),
      stop: z.enum(["time", "rounds", "target", "unknown"]),
    })
    .refine((q) => q.actualPct <= q.targetPct === (q.state === "met")),
]);
const prob = z.number().min(0).max(1);
const mass = z.number().nonnegative().nullable();
const actionValue = z.strictObject({
  label: z.string().regex(/^(?:check|fold|call|(?:bet|raise)-to:[1-9]\d*)$/),
  frequency: prob,
  evBb: z.number().nullable(),
});
const evidence = z.strictObject({
  version: z.literal("practice-review/1"),
  handId: z.string().uuid(),
  revision: cbb,
  decision: cbb.max(299),
  rootHash: digest,
  seat,
  hero: seat,
  combo: z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/),
  board: practiceBoard,
  potCbb: cbb.positive(),
  stacksCbb: z.tuple([cbb, cbb]),
  betsCbb: z.tuple([cbb, cbb]),
  prefix: z.array(price).max(299),
  offline: z
    .strictObject({
      kind: z.literal("finished-hand/1"),
      players: cbb.min(2).max(9),
      oop: cbb.max(8),
      ip: cbb.max(8),
      sbCbb: cbb.positive().max(100),
      earlier: z
        .array(price.extend({ actor: cbb.max(8), street: cbb.max(3) }))
        .min(1)
        .max(159),
    })
    .optional(),
  actual: price,
  study: practiceStudy.nullable(),
  evaluatorSha256: digest.optional(),
  valueIssue: z
    .enum([
      "deferred",
      "resource-limit",
      "timeout",
      "busy",
      "cancelled",
      "unavailable",
      "verification",
    ])
    .optional(),
  path: z
    .array(z.union([cbb, z.string().regex(/^[2-9TJQKA][cdhs]$/)]))
    .max(24)
    .nullable(),
  indexPath: z
    .string()
    .regex(/^(?:\d+(?:\.\d+)*)?$/)
    .max(200)
    .nullable(),
  coverage,
  quality,
  reach: mass,
  nodeReach: prob.optional(),
  jointMass: mass,
  share: prob.nullable(),
  actions: z.array(actionValue).max(128),
  selectedIndex: cbb.nullable(),
  guided: z.boolean(),
  experiment: experimentRef.optional(),
  deviation: deviationReadout.optional(),
  terminalProof: z
    .strictObject({
      rule: z.literal("all-in-river/1"),
      outcome: z.enum(["win", "lose"]),
      compatible: z.number().int().positive().max(990),
    })
    .optional(),
});
export type PracticeEvidence = z.infer<typeof evidence>;
export type PracticeCoverage = PracticeEvidence["coverage"];
const results = z.strictObject({
  verdict: z.enum(["unrated", "close", "in-mix", "best", "loss"]),
  gapBb: mass,
  lossBb: mass,
  reason: z.enum([
    "off-tree",
    "unreachable",
    "unavailable",
    "mismatch",
    "approximate",
    "no-values",
    "quality-unknown",
    "unconverged",
    "target-too-loose",
    "low-reach",
    "guided",
    "experiment",
    "residual",
    "resolved",
  ]),
});
type Assessment = z.infer<typeof results>;

/** A one-step model gap is useful even when a study does not qualify for grading.
 * Never add these counterfactual gaps across a hand. Mixed support is not a mistake. */
function assessment(e: PracticeEvidence): Assessment {
  const ungraded = (
    reason: Assessment["reason"],
    gapBb: number | null = null,
  ): Assessment => ({ verdict: "unrated", reason, gapBb, lossBb: null });
  if (e.coverage !== "exact") return ungraded(e.coverage);
  if (e.experiment) return ungraded("experiment");
  if (
    e.selectedIndex === null ||
    !e.actions[e.selectedIndex] ||
    e.actions.some((a) => a.evBb === null)
  )
    return ungraded("no-values");
  const selected = e.actions[e.selectedIndex],
    best = Math.max(...e.actions.map((a) => a.evBb!));
  const gapBb = best - selected.evBb!;
  if (e.guided) return ungraded("guided", gapBb);
  if (e.quality.state === "unknown") return ungraded("quality-unknown", gapBb);
  if (e.quality.state !== "met") return ungraded("unconverged", gapBb);
  if (e.quality.actualPct > 0.1) return ungraded("target-too-loose", gapBb);
  // A rare line may have a single remaining combo with 100% share.
  if (
    (e.share ?? 0) < 1e-5 ||
    (e.reach ?? 0) < 1e-5 ||
    (e.nodeReach !== undefined && e.nodeReach < 1e-5)
  )
    return ungraded("low-reach", gapBb);
  const resolved = { gapBb, reason: "resolved" as const };
  if (gapBb === 0) return { ...resolved, verdict: "best", lossBb: 0 };
  if (gapBb <= Math.max(0.001, (e.actual.contestablePotCbb / 100) * 0.00001))
    return { ...resolved, verdict: "close", lossBb: null };
  // A nonzero average can also be training residue. Only an independently
  // verified all-in showdown against every possible original holding can
  // disprove indifference in that case. Small frequencies alone never do.
  if (selected.frequency > 0 && !e.terminalProof)
    return { ...resolved, verdict: "in-mix", lossBb: null };
  // A global solver target is not a confidence interval for this physical combo.
  const residual = e.actions.reduce(
    (s, a) => s + a.frequency * (best - a.evBb!),
    0,
  );
  if (residual > 0.01) return ungraded("residual", gapBb);
  return { ...resolved, verdict: "loss", lossBb: gapBb };
}

const equalPrice = (a: PracticeAction, b: PracticeAction) =>
  a.actor === b.actor &&
  a.kind === b.kind &&
  a.street === b.street &&
  a.toCbb === b.toCbb &&
  a.addedCbb === b.addedCbb &&
  a.callCbb === b.callCbb &&
  a.contestablePotCbb === b.contestablePotCbb &&
  a.uncallableCbb === b.uncallableCbb;
function validPrefix(e: PracticeEvidence) {
  if (
    e.decision !== e.prefix.length + (e.offline?.earlier.length ?? 0) ||
    e.seat !== e.actual.actor ||
    e.board.length !== e.actual.street + 2 ||
    new Set([...e.board, e.combo.slice(0, 2), e.combo.slice(2)]).size !==
      e.board.length + 2
  )
    return false;
  const stacks = [...e.stacksCbb],
    bets = [0, 0];
  let pot = e.potCbb;
  for (const a of e.prefix) {
    pot -= a.addedCbb;
    stacks[a.actor] += a.addedCbb;
  }
  if (pot <= 0 || stacks.some((n) => n > 20000)) return false;
  let seat = 0,
    street = e.prefix[0]?.street ?? e.actual.street,
    checked = false;
  for (const a of [...e.prefix, e.actual]) {
    if (street !== a.street || seat !== a.actor || stacks[seat] <= 0)
      return false;
    let price: PracticeAction;
    try {
      price = actionPrice(
        { bets, stacks, pot, street },
        {
          actor: seat,
          kind: a.kind,
          ...(a.kind === "raise" ? { amount: a.toCbb } : {}),
        },
      );
    } catch {
      return false;
    }
    if (!equalPrice(price, a)) return false;
    if (a === e.actual) return e.betsCbb.every((n, i) => n === bets[i]);
    if (a.kind === "fold") return false;
    stacks[seat] -= a.addedCbb;
    pot += a.addedCbb;
    bets[seat] = a.toCbb;
    if (a.kind === "call" || (a.kind === "check" && checked)) {
      if (stacks.some((n) => n <= 0)) return false;
      bets.fill(0);
      seat = 0;
      street++;
      checked = false;
    } else {
      seat = 1 - seat;
      checked = a.kind === "check";
    }
  }
  return false;
}
export function terminalValueMatches(
  proof: NonNullable<PracticeEvidence["terminalProof"]>,
  actual: PracticeAction,
  actions: PracticeEvidence["actions"],
) {
  const call = actions.find((a) => a.label === "call")?.evBb,
    fold = actions.find((a) => a.label === "fold")?.evBb;
  if (
    actions.length !== 2 ||
    call == null ||
    fold == null ||
    actual.street !== 3 ||
    actual.callCbb <= 0
  )
    return false;
  const delta =
    (proof.outcome === "lose" ? -actual.callCbb : actual.contestablePotCbb) /
    100;
  return Math.abs(call - fold - delta) <= 0.0001;
}
function validSource(e: PracticeEvidence) {
  if (e.experiment) {
    const d = e.deviation;
    if (
      !e.study ||
      e.experiment.actor === e.hero ||
      e.offline ||
      e.terminalProof ||
      e.evaluatorSha256 ||
      e.actions.some((a) => a.evBb !== null) ||
      !!d !== (e.coverage === "exact")
    )
      return false;
    if (
      d?.kind === "response" &&
      (e.seat !== e.hero ||
        d.beforeBb.length !== e.actions.length ||
        d.afterBb.length !== e.actions.length)
    )
      return false;
    if (
      d?.kind === "frequency" &&
      (e.seat === e.hero || d.frequencies.length !== e.actions.length)
    )
      return false;
    if (d?.kind === "unchanged" && e.seat === e.hero) return false;
  } else if (e.deviation) return false;
  if (e.offline) {
    const { players, oop, ip, earlier } = e.offline;
    if (
      e.study ||
      e.actions.length ||
      e.coverage !== "approximate" ||
      e.path !== null ||
      e.terminalProof ||
      e.seat !== e.hero ||
      e.guided ||
      e.reach !== null ||
      e.share !== null ||
      e.jointMass !== null ||
      e.nodeReach !== undefined ||
      oop >= ip ||
      ip >= players ||
      earlier.some(
        (a, i) =>
          a.actor >= players ||
          a.street >= (e.prefix[0]?.street ?? e.actual.street) ||
          (i > 0 && a.street < earlier[i - 1].street),
      )
    )
      return false;
  }
  if (
    e.terminalProof &&
    (e.coverage !== "exact" ||
      e.board.length !== 5 ||
      (e.stacksCbb[1 - e.seat] !== 0 &&
        e.stacksCbb[e.seat] !== e.actual.callCbb) ||
      !terminalValueMatches(e.terminalProof, e.actual, e.actions))
  )
    return false;
  if (
    e.valueIssue &&
    (e.coverage !== "exact" ||
      e.evaluatorSha256 ||
      e.actions.some((a) => a.evBb !== null))
  )
    return false;
  if (e.evaluatorSha256 && (!e.study || e.path === null)) return false;
  if (e.actions.some((a) => a.evBb !== null) && !e.evaluatorSha256)
    return false;
  if (e.path === null && e.indexPath !== null) return false;
  if (e.path) {
    if (
      !e.study ||
      e.path.filter((n) => typeof n === "number").length !== e.decision
    )
      return false;
    const rootStreet = e.prefix[0]?.street ?? e.actual.street;
    let index = 0;
    for (const [i, a] of e.prefix.entries()) {
      if (typeof e.path[index++] !== "number") return false;
      if (
        (e.prefix[i + 1] ?? e.actual).street > a.street &&
        e.path[index++] !== e.board[a.street + 2]
      )
        return false;
    }
    if (
      index !== e.path.length ||
      e.path.length !== e.decision + e.actual.street - rootStreet
    )
      return false;
    const cards = e.path.filter((n) => typeof n === "string");
    if (
      cards.length > e.board.length - 3 ||
      cards.some((c, i) => e.board[e.board.length - cards.length + i] !== c)
    )
      return false;
    if (e.indexPath !== null) {
      const indices =
        e.indexPath === "" ? [] : e.indexPath.split(".").map(Number);
      if (
        e.path.length !== indices.length ||
        e.path.some((n, i) => typeof n === "number" && indices[i] !== n)
      )
        return false;
    }
  }
  if (e.coverage === "approximate" && e.actions.length) return false;
  if (
    !e.study &&
    (e.quality.state !== "unknown" || e.coverage !== "approximate")
  )
    return false;
  if (e.coverage !== "exact" && e.selectedIndex !== null) return false;
  if (e.actions.length) {
    if (
      !e.study ||
      e.path === null ||
      !["exact", "off-tree"].includes(e.coverage)
    )
      return false;
    if (
      new Set(e.actions.map((a) => a.label)).size !== e.actions.length ||
      Math.abs(e.actions.reduce((s, a) => s + a.frequency, 0) - 1) > 1e-6
    )
      return false;
  }
  if (e.coverage === "exact")
    return (
      !!e.study &&
      e.path !== null &&
      e.selectedIndex !== null &&
      e.actions[e.selectedIndex]?.label === actionLabel(e.actual) &&
      (e.reach ?? 0) > 0 &&
      (e.nodeReach === undefined || e.nodeReach > 0) &&
      (e.jointMass ?? 0) > 0 &&
      (e.share ?? 0) > 0
    );
  return true;
}

export const practiceReviewSchema = evidence
  .extend(results.shape)
  .refine(validPrefix, "公开行动、价格、组合或公共牌不一致")
  .refine(validSource, "研究来源与行动不一致")
  .refine((e) => {
    const a = assessment(e);
    return (
      a.verdict === e.verdict &&
      a.reason === e.reason &&
      a.gapBb === e.gapBb &&
      a.lossBb === e.lossBb
    );
  }, "手牌判读与原始数值不一致");
export const practiceTeachingSchema = practiceReviewSchema.refine(
  (e) => e.seat === e.hero,
  "只能讲解本人的已完成决定",
);
export type PracticeReview = z.infer<typeof practiceReviewSchema>;
export function assessPractice(e: PracticeEvidence): PracticeReview {
  return practiceReviewSchema.parse({ ...e, ...assessment(e) });
}
