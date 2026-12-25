import { z } from "zod";
import type { askAgent } from "../../contracts/research-agent.ts";
import { researchFocus } from "../../contracts/research.ts";
import {
  harnessNodeIdentity,
  type HarnessNodeIdentity,
} from "../../contracts/research-harness.ts";
import {
  rangeFilter,
  rangeContrastQuery,
  rangeAnalyzeResult,
  rangeContrastResult,
  type RangeContrastQuery,
  type RangeFilter,
} from "../../contracts/research-matrix.ts";
import { evidenceIdentity } from "./turn-recovery.ts";
import { hash } from "../store.ts";

type Question = z.infer<typeof askAgent>;
type Group = RangeContrastQuery["left"];
const h = harnessNodeIdentity.shape;
const anchor = z.strictObject({
  studyId: h.studyId,
  gameId: h.gameId,
  contextId: h.contextId,
  path: h.path,
  seat: h.seat,
  board: h.board,
  actor: h.actor,
  actions: h.actions,
  encoding: h.encoding,
  scope: h.scope,
});
const family = z.enum(["flush-draw-origin", "flop-direct-vs-backdoor"]);
const marker = z.strictObject({
  version: z.literal(1),
  family,
  source: anchor,
});
const prefix = "Research subject v1 ";
type Family = z.infer<typeof family>;
type Anchor = z.infer<typeof anchor>;
export type GroupMetric =
  | { kind: "group-comparison" }
  | {
      kind: "group-frequency-contribution";
      actions: string[];
      denominator: "current-node-seat-compatible-joint-mass";
      unit: "percentage-points";
    }
  | {
      kind: "group-conditional-frequency";
      actions: string[];
      denominator: "group-compatible-joint-mass";
      unit: "percent";
    };
export type ResolvedResearchSubject = {
  kind: "resolved";
  family: Family;
  source: "current" | "prior-user";
  identity: HarnessNodeIdentity;
  groups: [Group, Group];
  metric: GroupMetric;
  antecedent?: string;
};
export type ResearchSubject =
  | ResolvedResearchSubject
  | {
      kind: "clarify";
      reason: "source-changed" | "unconfirmed" | "no-action";
      family?: Family;
    }
  | { kind: "none" };

const namedFront = /前门(?:花|同花|听花)?|front[ -]?door/i;
const namedBack = /后门(?:花|同花|听花)?|back[ -]?door/i;
const early =
  /翻牌.{0,5}(?:就|已|便|本来)(?:经)?(?:有|形成|是)?(?:同花)?听(?:花|牌)|flop.{0,20}(?:already|direct).{0,12}(?:flush|draw)/i;
const later =
  /转牌.{0,8}(?:才|新|形成|变成).{0,12}(?:听花|同花|听牌)|turn.{0,18}(?:new|became|formed).{0,16}(?:flush|draw)/i;
const groupWords =
  /两类(?:范围|手牌|牌)?|两组|分组|two (?:draw |hand )?(?:groups|classes)|both (?:draw |hand )?(?:groups|classes)/i;
const nodeResearch =
  /下注|大注|小注|频率|贡献|范围|这个节点|当前节点|这里|这面|bet(?:ting)?|frequency|contribution|range|this node|here/i;
const referential =
  /(?:那|这|上述|刚才|之前|前面|同样)(?:的)?两(?:类|组)(?:牌|手牌|范围)?|各自.{0,16}(?:贡献|频率|下注)|those (?:two |same )?(?:groups|classes)|these two (?:groups|classes)|each (?:group|class)/i;
const groupContribution =
  /(?:贡献|占全范围|占整体|contribut|share of (?:the )?(?:whole |entire )?range)/i;
const explicitMoney =
  /(?:多少|多少个|以|单位为|单位是)\s*(?:bb|大盲|筹码)|(?:筹码|下注金额|下注量)(?:贡献|期望|合计)|(?:how many|amount in)\s*(?:bb|chips|big blinds)|chip amount/i;
const groupConditional =
  /每类|每组|各组|组内|各自.{0,8}频率|within (?:each|the) group|per.group/i;
const pureDefinition =
  /^(?:什么是|解释一下|科普一下|what (?:is|are)|define).{0,60}(?:前门|后门|front[ -]?door|back[ -]?door)/i;
function explicitFamily(
  question: string,
  identity: HarnessNodeIdentity,
): Family | undefined {
  if (
    pureDefinition.test(question) &&
    !/(?:当前|这里|这面|下注|范围|this node|here|bet|range)/i.test(question)
  )
    return;
  if (!nodeResearch.test(question)) return;
  const both =
    (namedFront.test(question) && namedBack.test(question)) ||
    (early.test(question) && later.test(question));
  if (identity.board.length === 3 && both) return "flop-direct-vs-backdoor";
  if (identity.board.length !== 4) return;
  if (both) return "flush-draw-origin";
  // Narrow inference only when the user describes flop-direct *and* asks
  // for both groups, and the actual 2+2 turn geometry makes the other
  // direct draw precisely the newly evolved flop-backdoor. Otherwise ask.
  if (
    early.test(question) &&
    groupWords.test(question) &&
    originSuits(identity)
  )
    return "flush-draw-origin";
}
function originSuits(identity: HarnessNodeIdentity) {
  if (identity.board.length !== 4) return;
  const flop = identity.board.slice(0, 3),
    turn = identity.board[3][1];
  const count = (s: string, cards: string[]) =>
    cards.filter((c) => c[1] === s).length;
  const front = [..."cdhs"].find(
    (s) => count(s, flop) === 2 && count(s, identity.board) === 2,
  );
  if (
    front &&
    front !== turn &&
    count(turn, flop) === 1 &&
    count(turn, identity.board) === 2
  )
    return {
      front: front as "c" | "d" | "h" | "s",
      back: turn as "c" | "d" | "h" | "s",
    };
}
function buildGroups(
  family: Family,
  identity: HarnessNodeIdentity,
): [Group, Group] {
  const suits =
    family === "flush-draw-origin" ? originSuits(identity) : undefined;
  const draw = (
    street: "current" | "flop-origin",
    type: "direct" | "backdoor",
    suit?: "c" | "d" | "h" | "s",
  ) => ({
    kind: "flush-draw" as const,
    street,
    draw: type,
    ...(suit ? { suit, privateCards: 2 as const } : {}),
  });
  const make = (id: string, allOf: RangeFilter["allOf"]): Group => ({
    id,
    filter: rangeFilter.parse({ allOf }),
  });
  return family === "flush-draw-origin"
    ? [
        make("flop-direct", [
          draw("flop-origin", "direct", suits?.front),
          draw("current", "direct", suits?.front),
        ]),
        make("flop-backdoor-now-direct", [
          draw("flop-origin", "backdoor", suits?.back),
          draw("current", "direct", suits?.back),
        ]),
      ]
    : [
        make("current-direct", [draw("current", "direct")]),
        make("current-backdoor", [draw("current", "backdoor")]),
      ];
}
function metric(
  question: string,
  identity: HarnessNodeIdentity,
): GroupMetric | undefined {
  if (!groupContribution.test(question) && !groupConditional.test(question))
    return { kind: "group-comparison" };
  // An explicitly monetary request is not a range contribution/frequency
  // question. Leave it for the ordinary tool path (don't reinterpret bb).
  if (explicitMoney.test(question)) return;
  const bets = identity.actions
    .filter((a) => /^bet-to:\d+$/.test(a))
    .sort((a, b) => Number(a.split(":")[1]) - Number(b.split(":")[1]));
  let selected = bets;
  if (/大注|larger bet|large bet|big bet/i.test(question))
    selected = bets.slice(-1);
  else if (/小注|smaller bet|small bet/i.test(question))
    selected = bets.slice(0, 1);
  else if (!/下注|bet|投注/i.test(question)) selected = identity.actions;
  if (!selected.length) return { kind: "group-comparison" };
  return groupContribution.test(question)
    ? {
        kind: "group-frequency-contribution",
        actions: selected,
        denominator: "current-node-seat-compatible-joint-mass",
        unit: "percentage-points",
      }
    : {
        kind: "group-conditional-frequency",
        actions: selected,
        denominator: "group-compatible-joint-mass",
        unit: "percent",
      };
}
const at = (i: HarnessNodeIdentity): Anchor =>
  anchor.parse({
    studyId: i.studyId,
    gameId: i.gameId,
    contextId: i.contextId,
    path: i.path,
    seat: i.seat,
    board: i.board,
    actor: i.actor,
    actions: i.actions,
    encoding: i.encoding,
    scope: i.scope,
  });
function equalSource(a: Anchor, b: Anchor) {
  return hash(a) === hash(b);
}
function pointer(context: string, label: string) {
  const line = context.split("\n").find((l) => l.startsWith(label + " "));
  if (!line) return;
  try {
    return researchFocus.safeParse(JSON.parse(line.slice(label.length + 1)))
      .data;
  } catch {
    return;
  }
}
function pointerMatches(
  p: ReturnType<typeof pointer>,
  identity: HarnessNodeIdentity,
) {
  return (
    !!p &&
    p.studyId === identity.studyId &&
    p.seat === identity.seat &&
    hash(p.path) === hash(identity.path)
  );
}
function previous(
  q: Question,
  identity: HarnessNodeIdentity,
): { family?: Family; antecedent?: string; changed?: boolean } {
  // Only the immediate visible exchange (or its host-owned subject marker)
  // can bind "those groups". Never dig through unrelated turns or model prose.
  const prev = q.history.at(-1);
  if (!prev) return {};
  const line = prev.context.split("\n").find((l) => l.startsWith(prefix));
  if (line) {
    try {
      const parsed = marker.safeParse(JSON.parse(line.slice(prefix.length)));
      if (
        parsed.success &&
        (explicitFamily(prev.question, {
          ...identity,
          board: parsed.data.source.board,
        }) ||
          referential.test(prev.question))
      ) {
        return equalSource(parsed.data.source, at(identity))
          ? {
              family: parsed.data.family,
              antecedent: prev.question.slice(0, 400),
            }
          : { family: parsed.data.family, changed: true };
      }
    } catch {
      /* fall back to old Notebook v1 focus lines */
    }
  }
  const defined = explicitFamily(prev.question, identity);
  if (!defined) return {};
  const asked = pointer(prev.context, "提问时"),
    ended =
      pointer(prev.context, "最后定位") ?? pointer(prev.context, "结束位置");
  // Compatibility with previously saved v1 exchanges: both the original
  // question and its ending focus must bind the current node when present.
  if (!asked || !ended) return {};
  if (!pointerMatches(asked, identity) || !pointerMatches(ended, identity))
    return { family: defined, changed: true };
  return { family: defined, antecedent: prev.question.slice(0, 400) };
}
export function resolveResearchSubject(
  q: Question,
  current: unknown,
): ResearchSubject {
  const identity = evidenceIdentity(current, q.focus?.seat);
  const dependent =
    referential.test(q.question) && nodeResearch.test(q.question);
  if (!identity)
    return dependent
      ? { kind: "clarify", reason: "unconfirmed" }
      : { kind: "none" };
  const explicit = explicitFamily(q.question, identity);
  let found: Family | undefined = explicit,
    source: ResolvedResearchSubject["source"] = "current",
    antecedent: string | undefined;
  if (!found && dependent) {
    const prior = previous(q, identity);
    if (prior.changed)
      return {
        kind: "clarify",
        reason: "source-changed",
        family: prior.family,
      };
    if (!prior.family) return { kind: "clarify", reason: "unconfirmed" };
    found = prior.family;
    source = "prior-user";
    antecedent = prior.antecedent;
  }
  if (!found) return { kind: "none" };
  if (identity.kind !== "decision" || identity.actor !== identity.seat)
    return { kind: "clarify", reason: "no-action", family: found };
  const m = metric(q.question, identity);
  if (!m) return { kind: "none" };
  // The actual current node and action menu settle the requested action.
  if (
    groupContribution.test(q.question) &&
    /大注|小注|large bet|small bet/i.test(q.question) &&
    m.kind === "group-comparison"
  )
    return { kind: "clarify", reason: "no-action", family: found };
  return {
    kind: "resolved",
    family: found,
    source,
    identity,
    groups: buildGroups(found, identity),
    metric: m,
    ...(antecedent ? { antecedent } : {}),
  };
}
export function subjectMarker(s: ResearchSubject): string | undefined {
  return s.kind === "resolved"
    ? prefix +
        JSON.stringify(
          marker.parse({
            version: 1,
            family: s.family,
            source: at(s.identity),
          }),
        )
    : undefined;
}
export function subjectQuery(s: ResolvedResearchSubject): RangeContrastQuery {
  return rangeContrastQuery.parse({
    studyId: s.identity.studyId,
    path: s.identity.path,
    seat: s.identity.seat,
    left: s.groups[0],
    right: s.groups[1],
    match: "none",
    matchedWeight: "own-reach",
    includeValues: false,
    sampleLimit: 2,
  });
}
export function priorUserContext(q: Question) {
  return q.history
    .slice(-4)
    .map((e) => ({ question: e.question.slice(0, 400) }));
}
export function publicSubject(s: ResolvedResearchSubject) {
  return {
    family: s.family,
    source: s.source,
    identity: s.identity,
    groups: s.groups,
    metric: s.metric,
    ...(s.antecedent ? { antecedentUserQuestion: s.antecedent } : {}),
    instruction:
      s.metric.kind === "group-frequency-contribution"
        ? "This is the group's contribution to the whole current range's action frequency: sum compatible joint mass times action probability divided by total observed range compatible joint mass; multiply the fraction by 100 for percentage points. Do not multiply by bet amount or call it bb. Distinguish group-conditional frequency from this denominator and disclose incomplete coverage."
        : "Compare the two range filters only at this authenticated physical node. These are geometric user-intent labels, not a claim about prior strategy. Show weighted observed facts and uncertainty; do not infer a causal mechanism without controls.",
  };
}
const filterHash = (f: RangeFilter) => hash(f.allOf.map((p) => hash(p)).sort());
export function subjectEvidence(
  s: ResolvedResearchSubject,
  data: unknown,
): { verified: boolean; incomplete: boolean } {
  const a = rangeAnalyzeResult.safeParse(data),
    c = rangeContrastResult.safeParse(data);
  const result = a.success ? a.data : c.success ? c.data : undefined;
  if (!result || !equalSource(at(result.proof.identity), at(s.identity)))
    return { verified: false, incomplete: false };
  const groups = a.success
    ? a.data.groups
    : c.success
      ? [c.data.left, c.data.right]
      : [];
  const selected = s.groups.map((g) =>
    groups.find((r) => filterHash(r.filter) === filterHash(g.filter)),
  );
  if (selected.some((g) => !g)) return { verified: false, incomplete: false };
  const pair = selected as [(typeof groups)[number], (typeof groups)[number]];
  // Both groups must be evaluated under one receipt and the same observed
  // range denominator, with actual requested actions and metric states.
  if (
    Math.abs(
      pair[0].coverage.observedRangeJointMass -
        pair[1].coverage.observedRangeJointMass,
    ) > 1e-8
  )
    return { verified: false, incomplete: false };
  if (s.metric.kind !== "group-comparison") {
    const m = s.metric;
    for (const group of pair)
      for (const action of m.actions) {
        const row = group.actions.find((a) => a.action === action);
        if (!row) return { verified: false, incomplete: false };
        const value =
          m.kind === "group-frequency-contribution"
            ? row.observedRangeContribution
            : row.conditionalFrequency;
        const denom =
          m.kind === "group-frequency-contribution"
            ? group.coverage.observedRangeJointMass
            : group.coverage.jointMass;
        if (
          value.state !== "ready" &&
          !(value.state === "absent" && denom === 0)
        )
          return { verified: false, incomplete: false };
      }
  }
  return {
    verified: true,
    incomplete:
      result.proof.projection !== "exact" ||
      pair.some((g) => g.coverage.completeness !== "exact"),
  };
}
export function clarifySubject(
  s: Extract<ResearchSubject, { kind: "clarify" }>,
  locale?: string,
) {
  if (locale === "en")
    return s.reason === "source-changed"
      ? "The current study, action line or seat changed. Do you mean the two groups from the earlier node, or those groups at this new node?"
      : s.reason === "no-action"
        ? "I need the acting seat and the intended legal bet size before calculating group contributions."
        : "Which two groups do you mean? I can compare their contributions after you identify them.";
  return s.reason === "source-changed"
    ? "当前研究、行动线或席位已改变。你指的是之前节点的那两类牌，还是要在当前节点重新比较同样的两类？"
    : s.reason === "no-action"
      ? "请确认行动席及要比较的合法下注尺度，我才能计算两类牌的贡献。"
      : "你指的是哪两类牌？请明确一下，我再按实际范围比较它们的贡献。";
}
