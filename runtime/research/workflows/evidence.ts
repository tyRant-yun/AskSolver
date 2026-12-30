import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { askAgent } from "../../../contracts/research-agent.ts";
import { researchOpAllowed } from "../../../contracts/research-grant.ts";
import { type HarnessNodeIdentity, handClass } from "../../../contracts/research-harness.ts";
import { ledgerFacts } from "../../../contracts/research-ledger.ts";
import { operations } from "../../../contracts/research.ts";
import {
  studyCombo,
  studyMeta,
  studyNode,
  studyRange,
} from "../../../contracts/solver/offline-study.ts";
import { comboHand, comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { hash } from "../../store.ts";
import { currentNumericPlan } from "../numeric-coach.ts";
import { position } from "../small-model-position.ts";
import { sameImmutable } from "../turn-recovery.ts";
import { valuePolicy, type ValuePolicy } from "../coach-value-policy.ts";
import type { Analysis, Fact, WorkflowContext, WorkflowPlan } from "./protocol.ts";

export type ReadOp =
  | "combo.inspect"
  | "range.analyze"
  | "range.lineage"
  | "action.response"
  | "range.equity"
  | "chance.report"
  | "combo.contributions"
  | "range.report";
export type Origin = Pick<Fact["source"], "op" | "ref" | "quality">;
export type Target =
  | { kind: "combo"; combo: string }
  | { kind: "hand"; hand: string }
  | { kind: "range" };
export const label = (t: Target) =>
  t.kind === "combo" ? t.combo : t.kind === "hand" ? t.hand : "range";
export const equal = isDeepStrictEqual;
export const near = (a: number, b: number) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(1e-14, Math.abs(b) * 1e-7);
export const rowSchema = studyRange.shape.rows.element;
const rule = z.object({
  access: z.enum(["on-demand", "existing", "none"]),
  show: z.boolean(),
  eager: z.boolean(),
});
const policySchema = z.object({ ev: rule, eq: rule, frequencyOnly: z.boolean() });
const metadata = studyNode.and(
  z.object({
    ledgerFacts: ledgerFacts.optional(),
    studyId: z.string(),
    contextId: z.string(),
    scope: studyMeta.shape.scope,
    units: studyMeta.shape.units,
    mode: studyMeta.shape.mode,
    weighting: z.literal("compatible-joint-reach"),
    reachBasis: z.literal("study-root"),
    lockReference: z.object({
      sourcePolicySha256: z.string().optional(),
      encoding: z.string(),
    }),
    policyLayout: z.string().optional(),
    evaluation: z.unknown().optional(),
    assessment: z.unknown(),
    quality: z.unknown(),
    harnessSourceQuality: z.string().optional(),
    reportCapabilities: z.object({ contributions: z.boolean(), chance: z.boolean() }).optional(),
  }),
);
const snapshot = z.object({
  revision: z.uuid(),
  node: metadata,
  facts: z.object({
    board: z.string().array(),
    actor: z.number().nullable(),
    actions: z.string().array(),
    potBb: z.number(),
    absoluteReach: z.number(),
    frequencies: z.number().array().nullable(),
    combo: rowSchema.optional(),
    observedRangeMass: z.number().positive().optional(),
    selectedShare: z.number().positive().max(1).optional(),
  }),
});
export const canonicalCards = (s: string) =>
  s
    .normalize("NFKC")
    .replace(
      /([2-9TJQKA])([♥♣♦♠])\uFE0F?/giu,
      (_, rank, suit) => rank + "hcds"["♥♣♦♠".indexOf(suit)],
    )
    .replace(/([2-9TJQKA])([CDHS])/gi, (_, r, s) => r.toUpperCase() + s.toLowerCase());

export class Issue extends Error {
  constructor(
    readonly metric: string,
    readonly reason: string,
    readonly stale = false,
  ) {
    super(reason);
  }
}
export function verify(ok: unknown): asserts ok {
  if (!ok) throw new Issue("scope", "EVIDENCE_MISMATCH", true);
}
// Only detach this question. The host owns any in-flight evaluator and its
// other consumers. Attach both handlers even if the subscription aborts.
function subscribed<T>(ctx: WorkflowContext, start: () => Promise<T>): Promise<T> {
  const { signal } = ctx;
  if (!signal) return start();
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(new Issue("scope", "CANCELLED", true));
    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener("abort", cancel, { once: true });
    try {
      start()
        .then(resolve, reject)
        .finally(() => signal.removeEventListener("abort", cancel));
    } catch (e) {
      signal.removeEventListener("abort", cancel);
      reject(e);
    }
  });
}
export async function check(ctx: WorkflowContext) {
  if (ctx.signal?.aborted) throw new Issue("scope", "CANCELLED", true);
  let current = false;
  try {
    current = await subscribed(ctx, () => ctx.isCurrent());
  } catch {
    /* failed authorization is never current */
  }
  if (ctx.signal?.aborted) throw new Issue("scope", "CANCELLED", true);
  if (current !== true) throw new Issue("scope", "POSITION_CHANGED", true);
}

// Intersect the host restriction with the actual request. A plan cannot opt
// into a disabled or cache-only lane, even when it names an explicit metric.
function restrictions(host: ValuePolicy, question: string): ValuePolicy {
  const text = valuePolicy(question);
  const lane = (k: "ev" | "eq") => {
    const a = host[k],
      b = text[k],
      levels = ["none", "existing", "on-demand"] as const;
    return {
      access: levels[Math.min(levels.indexOf(a.access), levels.indexOf(b.access))],
      eager: a.eager && b.eager,
      show: a.show && b.show,
    };
  };
  return { ev: lane("ev"), eq: lane("eq"), frequencyOnly: host.frequencyOnly || text.frequencyOnly };
}

// Embedded adds display offers after recording the read. Hash the actual
// receipt payload, preserving every other field, including the evaluator.
function receiptData(raw: unknown) {
  if (
    raw === null ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    !Object.hasOwn(raw, "presentationEvidence")
  )
    return raw;
  const copy: Record<string, unknown> = { ...raw };
  delete copy.presentationEvidence;
  return copy;
}
function sourceFor(op: string, data: unknown, quality: string): Origin {
  return { op, ref: hash(data), quality };
}
export function open(ctx: WorkflowContext, plan: WorkflowPlan) {
  const ask = askAgent.safeParse(ctx.ask).data,
    host = policySchema.safeParse(ctx.policy).data;
  if (
    !ask?.focus ||
    !host ||
    !ctx.scopeKey ||
    ask.resultJobId ||
    !researchOpAllowed(ask, "view.current", {})
  )
    throw new Issue("scope", "INFORMATION_RESTRICTED");
  verify(ask.question === ctx.question);
  const rules = ctx.interpretation ? host : restrictions(host, ctx.question);
  const base = snapshot.safeParse(ctx.view).data,
    p = position(ctx.view, rules, ask.focus);
  verify(base && p);
  const { id, view } = p,
    { facts, node } = base,
    { seat, studyId, path } = id;
  const numeric = !ctx.interpretation && plan.intent === "values.compare" ? currentNumericPlan(ask, ctx.view) : undefined;
  const initialScope = ctx.scopeKey;
  const sameScope = (final = false) => {
    const revision = z.object({ revision: z.string() }).safeParse(ctx.view).data?.revision;
    verify(ctx.scopeKey === initialScope && revision === base.revision);
    if (final) verify(hash(receiptData(ctx.view)) === initial.ref);
  };
  const at = { studyId, path, seat },
    choice = ask.selection;
  verify(
    node.scope === id.scope &&
      node.lockReference.encoding === id.encoding &&
      (node.policyLayout ?? "legacy-valued") === id.archiveKind &&
      facts.actor === id.actor &&
      equal(facts.actions, id.actions) &&
      equal(facts.board, id.board) &&
      facts.absoluteReach === node.absoluteReach &&
      facts.potBb === node.potBb &&
      equal(facts.frequencies, node.frequencies),
  );
  if (choice && (choice.seat !== seat || (choice.board && !equal(choice.board, id.board))))
    throw new Issue("scope", "SELECTION_MISMATCH");
  if (!node.absoluteReach) throw new Issue("reach", "ZERO_NODE_REACH");
  const selected = choice?.combo ?? ask.focus.combo;
  const current = selected ? comboKey(selected) : undefined;
  const hand = current ? comboHand(current) : ask.focus.hand;
  const active = facts.combo;
  if (active)
    verify(
      active.handClass === comboHand(active.combo) &&
        !!ask.focus.combo &&
        comboKey(active.combo) === comboKey(ask.focus.combo) &&
        near(active.reach * active.opponentMass, active.jointMass),
    );
  const total=facts.observedRangeMass;
  const selectedShare = ctx.requestedValues && active && total && facts.selectedShare!=null
    ? {total,share:facts.selectedShare} : undefined;
  if (selectedShare && active) verify(active.jointMass>0 && active.jointMass<=selectedShare.total &&
    selectedShare.share===active.jointMass/selectedShare.total);
  const ledger = node.ledgerFacts;
  if (ask.focus.hand && ask.focus.combo) verify(ask.focus.hand === comboHand(ask.focus.combo));

  function targets(defaults: string[]): Target[] {
    const list = plan.subjects?.length ? plan.subjects : defaults;
    const distinct = new Map<string, Target>();
    if (list.length > 16) throw new Issue("subjects", "TOO_MANY_SUBJECTS");
    for (const item of list) {
      let name = canonicalCards(
        item
          .trim()
          .replace(/\s/g, "")
          .replace(/^(?:combo|hand|class):/i, ""),
      );
      if (
        /^(current|selected|currentcombo|selectedcombo|combo|hero|当前|当前组合|当前手牌|选中组合|这手|这手牌|本手)$/iu.test(
          name,
        )
      )
        name = current ?? hand ?? "";
      else if (
        /^(class|hand|handclass|hand-class|sameclass|same-class|同牌类|同手牌类别|牌类|同类)$/iu.test(
          name,
        )
      )
        name = hand ?? "";
      else if (/^(range|all|fullrange|full-range|全范围|范围|整个范围|全部范围)$/iu.test(name))
        name = "range";
      const klass = name.slice(0, 2).toUpperCase() + name.slice(2).toLowerCase();
      const t: Target | undefined =
        name === "range"
          ? { kind: "range" }
          : studyCombo.safeParse(name).success
            ? { kind: "combo", combo: comboKey(name) }
            : handClass.safeParse(klass).success
              ? { kind: "hand", hand: klass }
              : undefined;
      if (!t) throw new Issue("subjects", "AMBIGUOUS_SUBJECT");
      if (t.kind === "combo" && t.combo.match(/../g)?.some((card) => id.board.includes(card)))
        throw new Issue("subjects", "BOARD_BLOCKED");
      if (
        t.kind === "combo" &&
        active &&
        t.combo === comboKey(active.combo) &&
        (active.blocked || !(active.jointMass > 0 && active.reach > 0 && active.opponentMass > 0))
      )
        throw new Issue("subjects", active.blocked ? "BOARD_BLOCKED" : "ZERO_COMBO_REACH");
      distinct.set(label(t), t);
    }
    if (distinct.size > 8) throw new Issue("subjects", "TOO_MANY_SUBJECTS");
    if (choice?.combo && !distinct.has(comboKey(choice.combo)))
      throw new Issue("subjects", "SELECTION_MISMATCH");
    return [...distinct.values()];
  }
  function match(other: HarnessNodeIdentity) {
    verify(
      sameImmutable(id, other) &&
        !(id.evaluatorSha256 && other.evaluatorSha256 && id.evaluatorSha256 !== other.evaluatorSha256),
    );
  }
  function matchNode(raw: unknown) {
    const n = metadata.safeParse(raw).data;
    verify(n);
    for (const k of [
      "studyId",
      "gameId",
      "contextId",
      "scope",
      "units",
      "mode",
      "policyLayout",
      "path",
      "board",
      "actions",
      "kind",
      "actor",
      "potBb",
      "frequencies",
      "absoluteReach",
      "assessment",
      "harnessSourceQuality",
      "quality",
      "lockReference",
    ] as const)
      verify(equal(n[k], node[k]));
    return n;
  }

  const factsOut: Fact[] = [],
    gaps: Analysis["gaps"] = [],
    displays: Analysis["displays"] = [];
  const initial = sourceFor("view.current", receiptData(ctx.view), view.quality);
  function gap(metric: string, reason: string) {
    if (!gaps.some((g) => g.metric === metric && g.reason === reason)) gaps.push({ metric, reason });
  }
  function fact(
    source: Origin,
    path: string,
    subject: string,
    metric: string,
    value: Fact["value"],
    unit: string,
    denominator?: string,
    action?: string,
    removal?: Fact["removal"],
  ) {
    verify(typeof value !== "number" || Number.isFinite(value));
    if (factsOut.length >= 157 && subject !== "node") throw new Issue("facts", "OUTPUT_LIMIT");
    const id =
      "f" +
      hash([
        ctx.scopeKey,
        source.op,
        source.ref,
        path,
        subject,
        metric,
        action,
        unit,
        value,
        denominator,
      ]).slice(0, 16);
    const item: Fact = {
      id,
      scopeKey: ctx.scopeKey,
      subject,
      metric,
      value,
      unit,
      ...(action ? { action } : {}),
      ...(denominator ? { denominator } : {}),
      ...(removal ? { removal } : {}),
      source: { ...source, path },
    };
    if (!factsOut.some((f) => f.id === id)) factsOut.push(item);
    return item;
  }
  function display(kind: "strategy" | "lineage" | "ranges" | "report" | "ev", target?: Target) {
    if (
      !factsOut.length ||
      rules.ev.access !== "on-demand" ||
      rules.eq.access !== "on-demand" ||
      !rules.ev.show ||
      !rules.eq.show
    )
      return;
    if (kind !== "report" && (id.kind !== "decision" || (kind !== "strategy" && id.actor !== id.seat)))
      return;
    const parsed = operations["view.show"].safeParse({
      studyId,
      path,
      panel: kind,
      ...(kind === "report" ? {} : { seat }),
      ...(target?.kind === "combo"
        ? { combo: target.combo }
        : target?.kind === "hand"
          ? { hand: target.hand }
          : {}),
    });
    if (parsed.success) displays.push({ kind, factIds: factsOut.map((f) => f.id), target: parsed.data });
  }

  const reads = new Map<string, unknown>();
  async function read(op: ReadOp, raw: unknown) {
    const input = operations[op].safeParse(raw).data;
    if (!input || !researchOpAllowed(ask!, op, input)) throw new Issue(op, "INFORMATION_RESTRICTED");
    verify(
      input.studyId === studyId &&
        equal(input.path, path) &&
        (!("seat" in input) || input.seat === seat),
    );
    const key = hash([op, input]);
    await check(ctx);
    sameScope();
    if (!reads.has(key)) {
      if (reads.size >= 4) throw new Issue(op, "READ_LIMIT");
      let data;
      try {
        data = await subscribed(ctx, () => ctx.read(op, structuredClone(input)));
      } catch (e) {
        await check(ctx);
        const c = z.object({ code: z.string().regex(/^[A-Z_]{2,64}$/) }).safeParse(e).data?.code;
        if (e instanceof Error && e.name === "AbortError") throw new Issue(op, "CANCELLED", true);
        if (
          c === "INFORMATION_RESTRICTED" ||
          c === "VIEW_UNAVAILABLE" ||
          c === "EVIDENCE_MISMATCH" ||
          c === "POLICY_VALUE_IDENTITY" ||
          c === "POLICY_VALUE_CANCELLED"
        )
          throw new Issue(op, c, true);
        throw new Issue(op, c ?? "READ_UNAVAILABLE");
      }
      await check(ctx);
      sameScope();
      if (data == null) throw new Issue(op, "READ_UNAVAILABLE");
      reads.set(key, receiptData(data));
    }
    const rawReceipt = reads.get(key);
    return { raw: rawReceipt, source: sourceFor(op, rawReceipt, view.quality) };
  }
  // The model names a menu action. A pot percentage must match a verified
  // ledger entry. Do not substitute a nearby wager or the first bet size.
  function requestedActions() {
    const name = plan.action?.trim().toLowerCase();
    if (!name || ["all", "any", "全部", "所有动作"].includes(name)) return [];
    const verb =
      new Map([
        ["过牌", "check"],
        ["跟注", "call"],
        ["弃牌", "fold"],
        ["下注", "bet"],
        ["加注", "raise"],
      ]).get(name) ?? name;
    const pct = /^(bet|raise|下注|加注)?\s*(\d+(?:\.\d+)?)\s*[%％](?:\s*(?:pot|底池))?$/.exec(name);
    const matches = id.actions.filter((action, i) => {
      if (!pct) return action === verb || action.split("-to:")[0] === verb;
      if (pct[1] && !action.startsWith(/^(?:bet|下注)$/.test(pct[1]) ? "bet-to:" : "raise-to:"))
        return false;
      const item = ledger?.actions[i];
      return (
        ledger?.status === "verified" &&
        item?.action === action &&
        item.relativePotFraction != null &&
        near(item.relativePotFraction * 100, Number(pct[2]))
      );
    });
    if (!matches.length) throw new Issue("action", "ACTION_NOT_IN_MENU");
    return matches;
  }
  return {
    id,
    node,
    at,
    ask,
    plan,
    rules,
    view,
    initial,
    current,
    hand,
    active,
    ledger,
    targets,
    match,
    matchNode,
    requestedActions,
    numeric,
    requestedValues: ctx.requestedValues,
    selectedShare,
    sameScope,
    fact,
    gap,
    display,
    read,
    facts: factsOut,
    gaps,
    displays,
  };
}
export type Session = ReturnType<typeof open>;
