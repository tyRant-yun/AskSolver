import { z } from "zod";
import { workflows, type Analysis, type RunAnalysis } from "./protocol.ts";
import { namesLaterStreet } from "../numeric-coach.ts";
import { check, Issue, open, type Session } from "./evidence.ts";
import { compare } from "./compare.ts";
import { distribution } from "./equity.ts";
import { explainLine } from "./line.ts";
import { chance, contributions } from "./reports.ts";

const names = z.string().trim().min(1).max(80).array().max(16);
const planSchema = z.strictObject({
  intent: z.enum(workflows),
  subjects: names.optional(),
  action: z.string().max(80).optional(),
  street: z.string().max(40).optional(),
  metrics: names.optional(),
  show: names.optional(),
  followUp: z.boolean().optional(),
  clarification: z.string().max(2000).optional(),
});

async function analyze(s: Session) {
  const { plan, id } = s;
  const street = plan.street?.toLowerCase();
  if (street && street !== "current") {
    const n = ({ flop: 3, turn: 4, river: 5, 翻牌: 3, 转牌: 4, 河牌: 5 } as Record<string, number>)[
      street
    ];
    if (n !== id.board.length + (plan.intent === "chance.compare" ? 1 : 0))
      throw new Issue("street", "DIFFERENT_STREET");
  }
  if (
    !s.requestedValues &&
    plan.intent !== "chance.compare" &&
    plan.intent !== "counterfactual.preview" &&
    namesLaterStreet(s.ask.question, id.board.length)
  )
    throw new Issue("street", "DIFFERENT_STREET");
  switch (plan.intent) {
    case "strategy.compare":
    case "values.compare":
      return compare(s);
    case "line.explain":
      return explainLine(s);
    case "equity.distribution":
      return distribution(s);
    case "chance.compare":
      return chance(s);
    case "ev.contributions":
      return contributions(s);
    case "counterfactual.preview":
      // A comparison requires an authenticated paired solution. No submission,
      // changed-strategy EV or claimed payoff is possible through this seam.
      throw new Issue("counterfactual", "PAIRED_SOLUTION_REQUIRED");
    default:
      throw new Issue("intent", "CLARIFICATION_REQUIRED");
  }
}

export const runAnalysis: RunAnalysis = async (raw, ctx) => {
  const { scopeKey } = ctx;
  let s: Session | undefined;
  const empty = (issue: Issue): Analysis => ({
    scopeKey,
    status: issue.stale ? "stale" : "unavailable",
    facts: [],
    displays: [],
    gaps: [{ metric: issue.metric, reason: issue.reason }],
  });
  try {
    const plan = planSchema.safeParse(raw).data;
    if (!plan) return empty(new Issue("plan", "INVALID_PLAN"));
    await check(ctx);
    s = open(ctx, plan);
    await analyze(s);
  } catch (e) {
    if (!(e instanceof Issue)) return empty(new Issue("evidence", "INVALID_EVIDENCE"));
    if (e.stale || !s) return empty(e);
    s.gap(e.metric, e.reason);
  }
  try {
    await check(ctx);
    s.sameScope(true);
  } catch (e) {
    return empty(e instanceof Issue ? e : new Issue("scope", "POSITION_CHANGED", true));
  }
  if (ctx.scopeKey !== scopeKey) return empty(new Issue("scope", "POSITION_CHANGED", true));
  const { facts, gaps, displays } = s;
  if (facts.length) {
    s.fact(s.initial, "focus.seat", "node", "seat", s.id.seat === 0 ? "OOP" : "IP", "seat");
    s.fact(s.initial, "node.board", "node", "board", s.id.board.join(" "), "cards");
    s.fact(s.initial, "node.potBb", "node", "potBb", s.node.potBb, "bb", "current-pot");
  }
  return {
    scopeKey,
    status: facts.length ? (gaps.length ? "partial" : "ok") : "unavailable",
    facts,
    gaps,
    displays,
  };
};
