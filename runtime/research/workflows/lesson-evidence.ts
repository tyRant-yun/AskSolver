import type { LessonDetail } from "../../../contracts/research-lesson.ts";
import { z } from "zod";
import {
  actionId,
  handClass,
  harnessNodeIdentity,
  physicalBoard,
  physicalCard,
  positionSeat,
} from "../../../contracts/research-harness.ts";
import { cardSelection } from "../../../contracts/research-agent.ts";
import { ledgerFacts } from "../../../contracts/research-ledger.ts";
import { operations, researchFocus } from "../../../contracts/research.ts";
import { actionSizeNumbers } from "../../../src/modules/analysis/action-label.ts";
import { classifyCombo } from "../../../src/modules/analysis/hand-classification.ts";
import { valuePolicy } from "../coach-value-policy.ts";
import type { Analysis, Fact, WorkflowContext } from "./protocol.ts";

export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export function object(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
export const key = (s: string) => s.toLowerCase().replace(/[\s_./:-]/gu, "");
export const comboKey = (s: unknown) =>
  typeof s === "string" && /^(?:[2-9TJQKA][cdhs]){2}$/u.test(s)
    ? s.match(/../gu)?.sort().join("")
    : undefined;
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const fraction = (v: unknown): v is number => finite(v) && v >= 0 && v <= 1;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-10;
import { decimal, percent } from "../../../contracts/research-lesson.ts";
export { decimal, percent };

function permissions(ctx: WorkflowContext) {
  const computed = ctx.interpretation ? undefined : valuePolicy(ctx.question);
  const policy = object(ctx.policy);
  const restricted = policy.frequencyOnly !== false || !!computed?.frequencyOnly;
  function access(k: "ev" | "eq") {
    const rule = object(policy[k]);
    if (
      restricted ||
      rule.show !== true ||
      (computed && (!computed[k].show || computed[k].access === "none"))
    )
      return "none";
    if (rule.access === "existing" || rule.access === "on-demand") {
      return rule.access === "on-demand" && (!computed || computed[k].access === "on-demand")
        ? "on-demand"
        : "existing";
    }
    return "none";
  }
  return {
    ev: access("ev"),
    eq: access("eq"),
    frequencyOnly: restricted,
  } as const;
}

export function position(ctx: WorkflowContext) {
  const view = object(ctx.view),
    node = object(view.node),
    facts = object(view.facts);
  const focus = researchFocus.safeParse(view.focus).data;
  const requested = object(ctx.ask).focus;
  const selection = object(ctx.ask).selection;
  const picked = cardSelection.safeParse(selection).data;
  const raw =
    object(view.proof).identity ?? view.harnessIdentity ?? node.harnessIdentity;
  const identity = harnessNodeIdentity.safeParse(raw).data;
  const board = physicalBoard.safeParse(
    node.board ?? facts.board ?? identity?.board,
  ).data;
  const actions = actionId
    .array()
    .max(256)
    .safeParse(node.actions ?? facts.actions ?? identity?.actions).data;
  const actor =
    node.actor !== undefined
      ? node.actor
      : facts.actor !== undefined
        ? facts.actor
        : identity?.actor;
  if (
    !ctx.scopeKey ||
    !focus ||
    !board ||
    !actions ||
    new Set(actions).size !== actions.length ||
    (actor !== null && actor !== 0 && actor !== 1) ||
    (actor === null) !== (actions.length === 0) ||
    (raw !== undefined && !identity) ||
    (requested != null && !same(researchFocus.safeParse(requested).data, focus))
  )
    return;
  if (
    selection != null &&
    (!picked ||
      picked.seat !== focus.seat ||
      (picked.board && !same(picked.board, board)) ||
      (picked.combo && comboKey(picked.combo) !== comboKey(focus.combo)))
  )
    return;
  for (const record of [node, facts, identity]) {
    if (!record) continue;
    for (const [name, value] of Object.entries({
      studyId: focus.studyId,
      path: focus.path,
      board,
      actions,
      actor,
    })) {
      const actual = object(record)[name];
      if (actual !== undefined && !same(actual, value)) return;
    }
  }
  if (
    identity &&
    (identity.seat !== focus.seat ||
      ["gameId", "contextId"].some(
        (k) => node[k] !== undefined && node[k] !== object(identity)[k],
      ))
  )
    return;
  const selected = object(facts.combo);
  if (
    selected.combo !== undefined &&
    (!comboKey(selected.combo) ||
      comboKey(selected.combo) !== comboKey(focus.combo))
  )
    return;
  if (
    node.absoluteReach !== undefined &&
    facts.absoluteReach !== undefined &&
    node.absoluteReach !== facts.absoluteReach
  )
    return;
  if (
    node.potBb !== undefined &&
    facts.potBb !== undefined &&
    node.potBb !== facts.potBb
  )
    return;
  if (
    node.frequencies &&
    facts.frequencies &&
    !same(node.frequencies, facts.frequencies)
  )
    return;
  const reach = node.absoluteReach ?? facts.absoluteReach;
  const ledger = ledgerFacts.safeParse(
    node.ledgerFacts ?? facts.ledgerFacts,
  ).data;
  const pot = node.potBb ?? facts.potBb ?? ledger?.potBb;
  const assessed = object(node.assessment);
  const quality =
    node.harnessSourceQuality === "not-evaluated"
      ? "unscored"
      : assessed.audited === true &&
          assessed.scoreSource !== "training" &&
          assessed.targetMet === false
        ? "missed"
        : "unknown";
  return {
    focus,
    board,
    actor: positionSeat.nullable().parse(actor),
    actions,
    identity,
    quality,
    revision: view.revision,
    selected,
    reach: fraction(reach) ? reach : undefined,
    pot: finite(pot) && pot > 0 ? pot : undefined,
    ledger:
      ledger?.status === "verified" &&
      ledger.actor === actor &&
      ledger.potBb === pot
        ? ledger
        : undefined,
    rates: node.frequencies ?? facts.frequencies,
    policy: permissions(ctx),
  };
}
export type Position = NonNullable<ReturnType<typeof position>>;

// The raw action is a street total in hundredths of a big blind. No pot
// fraction for a raise without a verified, matching per-street ledger.
export function actionText(p: Position, action: string) {
  if (action === "check") return "过牌";
  if (action === "call") return "跟注";
  if (action === "fold") return "弃牌";
  const raise = action.startsWith("raise-to:");
  const to = Number(action.split(":")[1]) / 100;
  const label = (raise ? "加注到 " : "下注 ") + decimal(to) + " bb";
  if (!p.pot) return label;
  const ledger = p.ledger;
  if (!ledger)
    return raise ? label : label + "（底池的 " + percent(to / p.pot) + "）";
  const row = ledger.actions[p.actions.indexOf(action)];
  const sizes =
    ledger.streetCommitmentsBb &&
    actionSizeNumbers(to, {
      actor: p.actor,
      potBb: p.pot,
      investedBb: ledger.streetCommitmentsBb,
    });
  if (
    !sizes ||
    !row ||
    row.action !== action ||
    row.toBb !== to ||
    row.relativePotBasis !== sizes.relativePotBasis ||
    row.relativePotFraction === null ||
    !near(row.relativePotFraction, sizes.relativePotFraction) ||
    raise !== (sizes.relativePotBasis === "pot-after-call")
  )
    return label;
  return (
    label +
    (raise ? "（加额为跟注后底池的 " : "（底池的 ") +
    percent(sizes.relativePotFraction) +
    "）"
  );
}

const suitNames: Record<string, string> = {
  s: "黑桃",
  d: "方片",
  h: "红桃",
  c: "梅花",
};
export function geometry(combo: string, board: string[]) {
  const hand = classifyCombo(combo, board, true);
  if (!hand) return;
  const made = hand.details.at(-1) ?? hand.made;
  const cards = [combo.slice(0, 2), combo.slice(2), ...board];
  const flush =
    hand.flushDraw
      ?.filter((draw) => hand.suits.includes(draw.suit))
      .map((draw) => suitNames[draw.suit] + "同花听牌") ?? [];
  if (hand.draws.some((d) => d.includes("后门同花"))) {
    for (const s of new Set(hand.suits))
      if (cards.filter((c) => c[1] === s).length === 3)
        flush.push("后门" + suitNames[s] + "同花");
  }
  const straight = hand.draws.filter(
    (x) => x === "后门顺" || x === "卡顺听牌" || x === "顺子多出路听牌",
  );
  return {
    made,
    flush,
    description:
      combo +
      " 在 " +
      board.join(" ") +
      " 上是" +
      made +
      (flush.length || straight.length
        ? "，还带" + [...flush, ...straight].join("和")
        : ""),
  };
}

export type Measure =
  | "frequency"
  | "ev"
  | "actionEv"
  | "equity"
  | "quantile"
  | "reach"
  | "share"
  | "input"
  | "deal"
  | "contribution";
export type Reading = {
  id: string;
  measure: Measure;
  subject: string;
  value: number;
  raw: number;
  unit: string;
  action?: string;
  percentile?: number;
  outcome?: string;
  detail?: LessonDetail;
  source: Fact["source"];
  label: string;
  display: string;
};
const allowedOps = new Set([
  "view.current",
  "node.inspect",
  "combo.inspect",
  "range.report",
  "range.lineage",
  "range.equity",
  "range.analyze",
  "range.contrast",
  "chance.report",
  "combo.contributions",
]);
const rowSchema = z.object({
  id: z.string().min(1).max(160),
  metric: z.string().min(1).max(96),
  subject: z.string().max(128),
  action: z.string().max(64).optional(),
  value: z.number().finite(),
  unit: z.enum(["pct", "fraction", "bb"]),
  denominator: z.string().max(192).optional(),
  scopeKey: z.string(),
  source: z.object({
    op: z.string(),
    path: z.string().min(1).max(512),
    ref: z.string().max(160).optional(),
    quality: z.string().max(96).optional(),
  }),
});
function canonicalSubject(f: Fact, p: Position) {
  const name = f.subject
    .trim()
    .replace(/^(?:combo|hand|card|deal|牌组|组合)[: /]/iu, "");
  if (
    /^(?:range|all|overall|seat|actor|node|全范围|范围|整体|当前节点|节点|全体)$/iu.test(
      name,
    )
  )
    return "范围";
  if (name === (p.focus.seat ? "IP" : "OOP") || name === "seat:" + p.focus.seat)
    return "范围";
  if (/^(?:combo|selected|这手|当前组合)$/iu.test(name) && p.focus.combo)
    return geometry(p.focus.combo, p.board) ? p.focus.combo : undefined;
  if (handClass.safeParse(name).success) return name;
  if (geometry(name, p.board))
    return p.focus.combo && comboKey(name) === comboKey(p.focus.combo)
      ? p.focus.combo
      : name;
  if (
    f.source.op === "chance.report" &&
    physicalCard.safeParse(name).success &&
    !p.board.includes(name) &&
    p.board.length < 5
  )
    return name;
}
const aliases: Record<Measure, string[]> = {
  frequency: [
    "frequency",
    "freq",
    "strategy",
    "strategyfrequency",
    "actionfrequency",
    "actionfreq",
    "rangefrequency",
    "rangeactionfrequency",
    "rangefreq",
    "combofrequency",
    "combofreq",
    "comboactionfrequency",
    "combostrategy",
    "handfrequency",
    "handfreq",
    "groupfrequency",
    "betfrequency",
    "actionprobability",
  ],
  ev: ["ev", "rangeev", "comboev", "nodeev", "handev", "expectedvalue"],
  actionEv: [
    "actionev",
    "comboactionev",
    "evbyaction",
    "actionvalue",
    "actionevfixed",
  ],
  equity: [
    "eq",
    "equity",
    "comboeq",
    "comboequity",
    "rangeeq",
    "rangeequity",
    "meaneq",
    "meanequity",
    "equitymean",
  ],
  quantile: [
    "quantile",
    "equityquantile",
    "eqquantile",
    "percentile",
    "equitypercentile",
    "equityatrangepercentile",
  ],
  reach: ["absolutereach", "nodeabsolutereach", "reachfromroot"],
  share: [
    "nodeshare",
    "rangeshare",
    "comboshare",
    "handshare",
    "massshare",
    "share",
    "jointshare",
  ],
  input: ["inputweight", "startingweight", "inputrangeweight"],
  deal: [
    "chance",
    "deal",
    "probability",
    "chanceprobability",
    "dealprobability",
    "cardprobability",
  ],
  contribution: [
    "evcontribution",
    "contribution",
    "contributionev",
    "partev",
    "outcomeev",
    "weightedev",
  ],
};
export function metricKind(name: string): Measure | undefined {
  const norm = key(name).replace(/(?:pct|fraction|bb)$/u, "");
  if (
    /^(?:(?:range)?(?:eq|equity)(?:quantile|atrangepercentile)?)?p(?:100|\d{1,2})$/u.test(
      norm,
    )
  )
    return "quantile";
  if (/^(?:ev)?contribution(?:opponentfold|fold|showdown)$/u.test(norm))
    return "contribution";
  return (Object.keys(aliases) as Measure[]).find((k) =>
    aliases[k].includes(norm),
  );
}
function compatibleAction(action: string | undefined, p: Position) {
  if (!action) return;
  if (p.actions.includes(action)) return action;
  if (action === "bet" || action === "raise") {
    const sizes = p.actions.filter((a) => a.startsWith(action + "-to:"));
    if (sizes.length === 1) return sizes[0];
  }
}
function checkedReading(
  f: z.infer<typeof rowSchema>,
  p: Position,
): Reading | undefined {
  if (
    !allowedOps.has(f.source.op) ||
    !Object.hasOwn(operations, f.source.op) ||
    /unavailable|unreachable|stale|absent|failed|invalid|denied|blocked|^error$|sampled|incomplete|zero-reach/iu.test(
      f.source.quality ?? "",
    )
  )
    return;
  const subject = canonicalSubject(f, p);
  let measure = metricKind(f.metric);
  if (!subject || !measure) return;
  if (
    (/^.*pct$/iu.test(f.metric) && f.unit !== "pct") ||
    (/fraction$/iu.test(f.metric) && f.unit !== "fraction")
  )
    return;
  if (measure === "ev" && f.action) measure = "actionEv";
  const bb =
    measure === "ev" || measure === "actionEv" || measure === "contribution";
  const eq = measure === "equity" || measure === "quantile";
  if (
    bb !== (f.unit === "bb") ||
    (bb && p.policy.ev === "none") ||
    (eq && p.policy.eq === "none")
  )
    return;
  const value = f.unit === "pct" ? f.value / 100 : f.value;
  if (!bb && !fraction(value)) return;
  const combo = geometry(subject, p.board);
  const isSelected = combo && p.focus.combo === subject;
  const action = compatibleAction(f.action, p);
  if (
    !!f.action !== !!action ||
    !!action !== ["frequency", "actionEv", "contribution"].includes(measure)
  )
    return;
  if (action && p.focus.seat !== p.actor) return;
  if (
    measure === "frequency" &&
    !(
      f.source.op === "range.analyze" &&
      /^groups\[\d+\]\.actions\[\d+\]\.conditionalFrequency\.value$/.test(
        f.source.path,
      ) &&
      f.source.path.includes(".actions[" + p.actions.indexOf(action!) + "].") &&
      /^[a-f0-9]{64}$/.test(f.source.ref ?? "")
    ) &&
    /(?:opponent|response|jointshare|absoluteReach|conditional|contribution|equity|actionEv)/iu.test(
      f.source.path,
    )
  )
    return;
  if (
    action &&
    /(?:^|[. _-])(?:input|amount|pot|root|joint.mass|reach.from.root)(?:[. _-]|$)/iu.test(
      f.denominator ?? "",
    )
  )
    return;
  if (
    (action && p.reach === 0) ||
    (isSelected && (p.selected.blocked === true || p.selected.jointMass === 0))
  )
    return;
  if (f.source.op === "combo.contributions" && measure !== "contribution")
    return;
  if (
    f.source.op === "range.lineage" &&
    !["reach", "share", "input"].includes(measure)
  )
    return;
  if (
    f.source.op === "chance.report" &&
    measure !== "deal" &&
    measure !== "equity" &&
    measure !== "ev"
  )
    return;
  if (
    f.source.op === "chance.report" &&
    (p.actor !== null ||
      (p.identity && p.identity.kind !== "chance") ||
      !physicalCard.safeParse(subject).success)
  )
    return;
  if (f.source.op === "range.equity" && !eq) return;
  if ((measure === "share" || measure === "input") && subject === "范围")
    return;
  if (
    measure === "input" &&
    /frequency|jointshare|steps\[[1-9]/iu.test(f.source.path)
  )
    return;
  if (measure === "input" && f.source.op !== "range.lineage") return;
  if (measure === "deal" && f.source.op !== "chance.report") return;
  if (
    measure === "reach" &&
    (subject !== "范围" || (p.reach !== undefined && !near(p.reach, value)))
  )
    return;
  if (measure === "actionEv" && !combo) return;
  if (measure === "frequency") {
    const metric = key(f.metric);
    if (
      (metric.startsWith("combo") && !combo) ||
      (metric.startsWith("range") && subject !== "范围") ||
      (metric.startsWith("bet") && !action?.startsWith("bet-to:"))
    )
      return;
  }
  const index = action ? p.actions.indexOf(action) : -1;
  const known =
    measure === "frequency"
      ? subject === "范围"
        ? p.rates
        : isSelected
          ? p.selected.strategy
          : undefined
      : measure === "actionEv" && isSelected
        ? p.selected.actionEv
        : undefined;
  if (
    known !== undefined &&
    known !== null &&
    (!Array.isArray(known) ||
      known.length !== p.actions.length ||
      !finite(known[index]) ||
      (measure === "frequency" &&
        ((known[index] === 0) !== (value === 0) ||
          (known[index] === 1) !== (value === 1))) ||
      !near(known[index], value))
  )
    return;
  if (isSelected && (measure === "equity" || measure === "ev")) {
    const v = p.selected[measure === "equity" ? "eq" : "ev"];
    if (finite(v) && !near(v, value)) return;
  }
  const a = action ? actionText(p, action) : "";
  const who =
    subject === "范围"
      ? "当前范围"
      : f.source.op === "chance.report"
        ? "发到 " + subject + " 后本席"
        : subject;
  let percentile: number | undefined, outcome: string | undefined;
  let label: string;
  switch (measure) {
    case "frequency":
      label = who + " 的" + a + "频率";
      break;
    case "actionEv":
      label = who + " 走" + a + "的 EV";
      break;
    case "ev":
      label = who + " 的 EV";
      break;
    case "equity":
      label = who + " 的权益";
      break;
    case "reach":
      label = "从研究根节点到这里的概率（含发牌）";
      break;
    case "input":
      label = who + " 在输入范围里的权重";
      break;
    case "share":
      label = who + " 在此节点的权重占比";
      break;
    case "deal":
      label = "发到 " + subject + " 的概率";
      break;
    case "quantile": {
      if (f.source.op !== "range.equity" || subject !== "范围") return;
      const m =
        /(?:^|[.\s:_-]|eq|equity)p(100|\d{1,2})(?:$|[.\s:_-])/iu.exec(
          f.metric,
        ) ?? /(?:^|[.])p(100|\d{1,2})$/iu.exec(f.source.path);
      if (!m) return;
      percentile = Number(m[1]);
      const origin = /(?:^|[.])p(100|\d{1,2})$/iu.exec(f.source.path);
      if (
        ![10, 25, 50, 75, 90].includes(percentile) ||
        (origin && Number(origin[1]) !== percentile) ||
        /bucket|decile|massshare|highershare|histogram/iu.test(f.source.path)
      )
        return;
      label = "当前范围权益的第 " + percentile + " 百分位";
      break;
    }
    case "contribution": {
      const group =
        subject === "范围" &&
        f.source.op === "range.report" &&
        /^contributions\.parts\[\d+\]\.ev$/.test(f.source.path) &&
        /^[a-f0-9]{64}$/.test(f.source.ref ?? "") &&
        f.denominator?.startsWith("compatible-joint-reach=");
      if (
        (!group && (f.source.op !== "combo.contributions" || !combo)) ||
        p.board.length < 4
      )
        return;
      const m =
        /(?:^|[.\s:_/-])(opponentFold|fold|showdown)$/iu.exec(f.metric) ??
        /(?:^|[.\s:_/-])(opponentFold|fold|showdown)$/iu.exec(f.source.path);
      if (!m) return;
      outcome = m[1].toLowerCase();
      const event = /(?:^|[.\s:_/-])(opponentFold|fold|showdown)$/iu.exec(
        f.source.path,
      );
      if (event && event[1].toLowerCase() !== outcome) return;
      label =
        who +
        " " +
        a +
        "分支中" +
        (outcome === "opponentfold"
          ? "对手弃牌"
          : outcome === "showdown"
            ? "摊牌"
            : "自己弃牌") +
        "的 EV 贡献";
      break;
    }
  }
  return {
    id: f.id,
    measure,
    subject,
    action,
    percentile,
    outcome,
    value,
    raw: f.value,
    unit: f.unit,
    source: f.source,
    label,
    display: bb ? decimal(value, 5) + " bb" : percent(value),
  };
}

// Duplicate IDs or inconsistent observations cannot become two different
// claims about the same quantity. Never average them or pick by input order.
export function readings(data: Analysis, p: Position) {
  const counts = new Map<string, number>();
  for (const f of data.facts) counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
  const groups = new Map<string, Reading[]>();
  for (const f of data.facts) {
    const row = rowSchema.safeParse(f).data;
    if (!row || row.scopeKey !== data.scopeKey || counts.get(row.id) !== 1)
      continue;
    const r = checkedReading(row, p);
    if (!r) continue;
    const name = JSON.stringify([
      r.measure,
      r.subject,
      r.action,
      r.percentile,
      r.outcome,
    ]);
    const list = groups.get(name) ?? [];
    list.push(r);
    groups.set(name, list);
  }
  const items = [...groups.values()].flatMap((g) =>
    g.every((x) => x.value === g[0].value) ? g : [],
  );
  const points = items
    .filter((r) => r.measure === "quantile")
    .sort((a, b) => a.percentile! - b.percentile!);
  const inconsistent = points.some(
    (v, i) => i > 0 && points[i - 1].value > v.value,
  );
  const deals = new Map(
    items.filter((r) => r.measure === "deal").map((r) => [r.subject, r.value]),
  );
  const invalidDeals = [...deals.values()].reduce((a, b) => a + b, 0) > 1.00001;
  const invalid = new Set<string>();
  for (const subject of new Set(
    items.filter((r) => r.measure === "frequency").map((r) => r.subject),
  )) {
    const actions = new Map(
      items
        .filter((r) => r.subject === subject && r.measure === "frequency")
        .map((r) => [r.action, r.value]),
    );
    const sum = [...actions.values()].reduce((a, b) => a + b, 0);
    if (sum > 1.00001 || (actions.size === p.actions.length && sum < 0.99999))
      invalid.add(subject);
  }
  return items.filter(
    (r) =>
      !(invalidDeals && r.source.op === "chance.report") &&
      !(r.measure === "quantile" && inconsistent) &&
      !(r.measure === "frequency" && invalid.has(r.subject)),
  );
}
