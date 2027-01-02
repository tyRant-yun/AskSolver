import { z } from "zod";
import { visual } from "../../../contracts/research-agent.ts";
import {
  closeReportEv,
  contributionSheet,
  matchesSheet,
} from "../../../contracts/research-contributions.ts";
import { studyChanceMenu } from "../../../contracts/solver/offline-study.ts";
import { comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { requestedNumeric } from "../numeric-coach.ts";
import { evidenceIdentity } from "../turn-recovery.ts";
import { canonicalCards, equal, Issue, label, near, verify, type Session } from "./evidence.ts";

export async function contributions(s: Session) {
  if (s.id.kind !== "decision" || s.id.actor !== s.id.seat)
    throw new Issue("ev.contributions", "NOT_ACTING_SEAT");
  if (s.id.board.length < 4) throw new Issue("ev.contributions", "TURN_OR_RIVER_REQUIRED");
  if (s.node.reportCapabilities?.contributions === false)
    throw new Issue("ev.contributions", "REPORT_UNAVAILABLE");
  if (
    s.rules.frequencyOnly ||
    !s.rules.ev.show ||
    !s.rules.ev.eager ||
    s.rules.ev.access !== "on-demand" ||
    s.rules.eq.access !== "on-demand" ||
    !(s.requestedValues?.ev ?? (requestedNumeric(s.ask.question)?.metric === "ev"))
  )
    throw new Issue("ev.contributions", "VALUE_REPORT_NOT_AUTHORIZED");
  const targets = s.targets(s.current ? ["current"] : ["range"]);
  const t = targets[0];
  if (targets.length !== 1 || t.kind === "hand")
    throw new Issue("ev.contributions", "ONE_COMBO_OR_RANGE_REQUIRED");
  const combo = t.kind === "combo" ? t.combo : undefined;
  const { raw, source } = combo
    ? await s.read("combo.contributions", { ...s.at, combo })
    : await s.read("range.report", { ...s.at, includeValues: false, includeContributions: true });
  const id = evidenceIdentity(raw, s.id.seat);
  const r = z
    .object({
      node: z.unknown(),
      seat: z.number(),
      jointMass: z.number().positive(),
      combo: z.string().optional(),
      strategy: z.number().array().nullable().optional(),
      ev: z.number().nullable().optional(),
      result: contributionSheet.optional(),
      contributions: contributionSheet.optional(),
    })
    .safeParse(raw).data;
  verify(r && id && r.seat === s.id.seat);
  s.match(id);
  s.matchNode(r.node);
  const sheet = combo ? r.result : r.contributions;
  verify(
    sheet &&
      matchesSheet(sheet, { ...s.at, combo }, s.id.board) &&
      equal(sheet.actions, s.id.actions) &&
      equal(sheet.weights, combo ? r.strategy : s.node.frequencies) &&
      sheet.fixed === (s.id.archiveKind !== "legacy-valued"),
  );
  if (combo) {
    verify(
      r.combo && comboKey(r.combo) === combo && (r.ev == null || closeReportEv(r.ev, sheet.nodeEv)),
    );
    if (s.active && comboKey(s.active.combo) === combo)
      verify(
        near(r.jointMass, s.active.jointMass) &&
          equal(s.active.strategy, sheet.weights) &&
          (s.active.ev === null || closeReportEv(s.active.ev, sheet.nodeEv)),
      );
  } else if (s.node.ev[s.id.seat] !== null) verify(closeReportEv(s.node.ev[s.id.seat]!, sheet.nodeEv));
  const base = combo ? "result." : "contributions.",
    subject = label(t);
  const den = "compatible-joint-reach=" + r.jointMass;
  s.fact(source, base + "nodeEv", subject, "evBb", sheet.nodeEv, "bb", den);
  s.fact(source, base + "totalEv", subject, "totalContributionBb", sheet.totalEv, "bb", den);
  // Per-outcome EV already includes its branch weight. Never multiply by
  // probability again, or interpret a zero-frequency branch as zero EV.
  for (const [i, p] of sheet.parts.entries()) {
    const a = sheet.actions[p.action],
      path = base + "parts[" + i + "].";
    s.fact(
      source,
      path + "probability",
      subject,
      "outcome." + p.outcome + "Pct",
      100 * p.probability,
      "pct",
      den,
      a,
    );
    s.fact(source, path + "ev", subject, "contribution." + p.outcome + "Bb", p.ev, "bb", den, a);
  }
  for (const [i, a] of sheet.actions.entries()) {
    const indexes = sheet.parts.flatMap((p, j) => (p.action === i ? [j] : []));
    const w = sheet.weights[i];
    s.fact(source, base + "weights[" + i + "]", subject, "frequencyPct", 100 * w, "pct", den, a);
    if (!indexes.length || !w) continue;
    const sum = indexes.reduce((x, j) => x + sheet.parts[j].ev, 0);
    s.fact(
      source,
      indexes.map((j) => base + "parts[" + j + "].ev").join(" + "),
      subject,
      "actionContributionBb",
      sum,
      "bb",
      den,
      a,
    );
  }
  s.display("ev", t);
}

const report = z.object({
  node: z.unknown(),
  result: z.object({
    key: z.string(),
    path: z.string(),
    coverage: z.literal("physical-deals").optional(),
    cards: z.unknown().array(),
    probabilityStatus: z.string().optional(),
  }),
});
export async function chance(s: Session) {
  if (s.id.kind !== "chance" || s.id.board.length >= 5)
    throw new Issue("chance", "CHANCE_NODE_REQUIRED");
  if (s.ask.selection?.combo || s.current) throw new Issue("chance", "REPORT_IS_RANGE_CONDITIONED");
  if (
    s.id.archiveKind === "legacy-valued" &&
    (s.rules.ev.access !== "on-demand" || s.rules.eq.access !== "on-demand")
  )
    throw new Issue("chance", "VALUE_REPORT_NOT_AUTHORIZED");
  const requested = [...new Set((s.plan.subjects ?? []).map((x) => canonicalCards(x.trim())))];
  if (
    requested.length > 6 ||
    requested.some((x) => !/^([2-9TJQKA][cdhs])$/.test(x) || s.id.board.includes(x))
  )
    throw new Issue("chance", "INVALID_DEAL_SELECTION");
  const { studyId, path, board } = s.id;
  const { raw, source } = await s.read("chance.report", { studyId, path });
  const r = report.safeParse(raw).data;
  verify(r && r.result.key === "study-" + studyId);
  // A chance receipt has no acting seat or harness identity. The service
  // authenticates the archive's numeric path. Independently compare the
  // physical path, source, menu, board and all public deal probabilities.
  s.matchNode(r.node);
  const indices = r.result.path ? r.result.path.split(".") : [];
  verify(
    indices.length === path.length &&
      indices.every((x, i) => /^\d+$/.test(x) && (typeof path[i] === "string" || Number(x) === path[i])),
  );
  const v = visual.safeParse({
    kind: "chance",
    studyId,
    path,
    board,
    cards: r.result.cards,
    coverage: r.result.coverage,
  }).data;
  verify(
    v?.kind === "chance" && (!r.result.probabilityStatus || r.result.probabilityStatus === "known"),
  );
  const cards = v.cards;
  const menu = studyChanceMenu.safeParse({
    schema: "chance-menu/1",
    gameId: s.id.gameId,
    board,
    path,
    absoluteReach: s.node.absoluteReach,
    probabilityStatus: "known",
    cards: cards.map(({ card, probability }) => ({ card, probability })),
  });
  verify(menu.success && cards.every((c) => c.probability !== null && c.probability <= 1));
  s.fact(source, "result.cards", "deals", "legalDeals", cards.length, "count", "52 minus board cards");
  const active = cards.flatMap((c, i) => (c.probability! > 0 ? [i] : []));
  const selected = requested.map((x) => cards.findIndex((c) => c.card === x));
  verify(selected.every((i) => i >= 0));
  const compareAction = !s.plan.metrics?.includes("probability") ||
    s.plan.metrics.includes("frequency") || !!s.plan.action;
  const q = s.plan.action?.toLowerCase();
  const action = !q || q === "下注" ? "bet" : q === "过牌" ? "check" : q;
  const rates = cards.map((c) => {
    if (v.coverage === "physical-deals" || !c.actions || !c.frequencies || !c.probability) return null;
    const matches = c.actions.flatMap((a, i) =>
      a === action || (action === "bet" && a.startsWith("bet-to:")) ? [i] : [],
    );
    return matches.length ? matches.reduce((n, i) => n + c.frequencies![i], 0) : null;
  });
  const den = "physical-deal-probability; observed child acting range";
  const complete = active.every((i) => rates[i] !== null);
  if (compareAction && complete) {
    const weighted = active.reduce((n, i) => n + cards[i].probability! * rates[i]!, 0);
    s.fact(
      source,
      "result.cards[*].probability * frequencies",
      "deals",
      "weightedFrequencyPct",
      100 * weighted,
      "pct",
      den,
      action,
    );
    if (!selected.length) {
      const order = [...active].sort((a, b) => rates[b]! - rates[a]! || a - b);
      selected.push(...new Set([order[0], order.at(-1)!]));
    }
  } else if (compareAction)
    s.gap(
      "weightedFrequencyPct",
      v.coverage === "physical-deals" ? "DEAL_PROBABILITIES_ONLY" : "INCOMPLETE_CHILD_MENU",
    );
  if (!selected.length) {
    const order = [...active].sort((a, b) => cards[b].probability! - cards[a].probability! || a - b);
    selected.push(...new Set([order[0], order.at(-1)!]));
  }
  const numeric = s.requestedValues ? undefined : requestedNumeric(s.ask.question);
  for (const i of selected) {
    const c = cards[i],
      base = "result.cards[" + i + "].";
    s.fact(
      source,
      base + "probability",
      c.card,
      "dealProbabilityPct",
      100 * c.probability!,
      "pct",
      "current chance node",
    );
    if (!c.probability) {
      s.gap(c.card, "ZERO_DEAL_PROBABILITY");
      continue;
    }
    if (compareAction) {
      if (rates[i] !== null)
        s.fact(source, base + "frequencies", c.card, "frequencyPct", rates[i] * 100, "pct", den, action);
      else s.gap(c.card + ".frequencyPct", "CONDITIONAL_ACTION_UNAVAILABLE");
    }
    for (const k of ["ev", "eq"] as const) {
      const lane = s.rules[k];
      if (
        !lane.show ||
        !lane.eager ||
        lane.access === "none" ||
        !(s.requestedValues?.[k] ?? (k === "ev" ? numeric?.metric === "ev" : numeric?.needsEq))
      )
        continue;
      const n = c[k]?.[s.id.seat];
      if (n == null || v.coverage === "physical-deals")
        s.gap(c.card + "." + k, "CHILD_VALUE_UNAVAILABLE");
      else
        s.fact(
          source,
          base + k + "[" + s.id.seat + "]",
          c.card,
          k === "ev" ? "evBb" : "eqPct",
          k === "ev" ? n : 100 * n,
          k === "ev" ? "bb" : "pct",
          "conditional seat=" + s.id.seat,
        );
    }
  }
  if (compareAction && selected.length >= 2) {
    const [a, b] = selected;
    if (rates[a] != null && rates[b] != null)
      s.fact(
        source,
        "result.cards[" + a + "].frequencies - result.cards[" + b + "].frequencies",
        cards[a].card + " - " + cards[b].card,
        "frequencyDeltaPp",
        (rates[a] - rates[b]) * 100,
        "pp",
        den,
        action,
      );
  }
  if (v.coverage !== "physical-deals") s.display("report");
}
