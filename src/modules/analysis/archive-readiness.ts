import type { ArchivedStudyView, OfflineTurnView } from "../../../contracts/solver/offline-turn-source";
import { closeReportEv, type ContributionSheet } from "../../../contracts/research-contributions";
import {
  archiveRevision,
  completePolicyEquity,
  completePolicyValues,
  equalArchiveStrategy,
  lazyMetricCacheKey,
  metricRequestKey,
  readArchive,
  readNodeMetric,
} from "./archive-query";
import { buildOfflineRangeDetails } from "./offline-range-details";
import { groupReadings } from "./archive-groups";
import { readBreakdown } from "./archive-breakdown";
import { agentActionLabel } from "./agent-action-label";
import { getProductLocale } from "../../i18n/product-locale";
import { comboKey } from "./workbench-data";
import type { ArchiveWork } from "./archive-work";
import type { readContribution } from "./agent-client";

export type CheckName =
  | "root"
  | "target"
  | "oop"
  | "ip"
  | "groups"
  | "breakdown"
  | "parts"
  | `combo-${number}`;
export type Check = { state: "running" | "verified" | "unsupported" | "failed"; detail?: string };
type Update = (name: CheckName, result: Check) => void;
const invalid = () => {
  throw Error("ARCHIVE_READINESS_MISMATCH");
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function requestedCombos(text: string) {
  const cards = text
    .trim()
    .replace(/[♠♥♦♣]/g, (s) => "shdc"["♠♥♦♣".indexOf(s)])
    .split(/[\s,，]+/);
  if (cards.length > 8 || cards.some((s) => !/^(?:[2-9TJQKA][cdhs]){2}$/i.test(s))) return;
  const keys = cards.map(comboKey);
  if (new Set(keys).size !== keys.length || keys.some((k) => k.slice(0, 2) === k.slice(2))) return;
  return keys;
}

function decision(view: OfflineTurnView): asserts view is ArchivedStudyView & { player: 0 | 1 } {
  if (
    view.nonterminalEv !== "ARCHIVED" ||
    view.kind !== "decision" ||
    view.actor == null ||
    view.player == null ||
    !view.rows?.length ||
    !view.study.actions.length ||
    !(view.study.absoluteReach > 0) ||
    view.study.units.ev !== "display-bb" ||
    view.study.units.frequency !== "fraction" ||
    view.study.units.equity !== "fraction" ||
    view.study.path.length !== view.path.length ||
    view.steps.length !== view.path.length ||
    view.study.path.some((step, i) =>
      typeof step === "string"
        ? step !== view.steps[i].card
        : view.steps[i].card != null || view.path[i] !== step,
    )
  )
    invalid();
}

function seatReading(view: ArchivedStudyView, seat: 0 | 1, en: boolean) {
  const rows = view.rows!.filter((row) => Number(row.conditionalProbability) > 0);
  const ev = rows.reduce((sum, row) => sum + row.conditionalProbability! * row.evBb!, 0);
  const eq = rows.reduce((sum, row) => sum + row.conditionalProbability! * row.equity!, 0);
  if (
    !closeReportEv(ev, view.study.evBb[seat]!) ||
    !Number.isFinite(eq) ||
    (view.study.equity[seat] != null && Math.abs(eq - view.study.equity[seat]!) > 2e-7)
  )
    invalid();
  return (
    "EV " +
    ev.toFixed(3) +
    " bb · EQ " +
    (eq * 100).toFixed(2) +
    "% · " +
    rows.length +
    (en ? " combos" : " 个组合")
  );
}

async function pair(first: ArchivedStudyView, signal: AbortSignal) {
  decision(first);
  const second = await readArchive(
    { study: first.key, profile: "solutions", path: first.path.join(".") },
    signal,
    first,
  );
  decision(second);
  if (
    !same(second.study.actions, first.study.actions) ||
    !same(first.steps, second.steps) ||
    !same(first.stacksBb, second.stacksBb) ||
    !same(first.investedBb, second.investedBb)
  )
    invalid();
  const sides = first.player === 0 ? ([first, second] as const) : ([second, first] as const);
  if (!(buildOfflineRangeDetails(sides).jointMass > 0)) invalid();
  return sides;
}

export function checkedCombo(view: ArchivedStudyView, combo: string) {
  const row = view.rows?.find((r) => comboKey(r.combo) === comboKey(combo));
  if (
    !row ||
    row.availability !== "available" ||
    !(Number(row.conditionalProbability) > 0) ||
    !Number.isFinite(row.evBb) ||
    row.equity == null ||
    !Number.isFinite(row.equity) ||
    row.equity < 0 ||
    row.equity > 1 ||
    row.allocation?.length !== view.study.actions.length ||
    row.actionEvBb?.length !== row.allocation.length ||
    !row.actionEvBb.every(Number.isFinite) ||
    !row.allocation.every((p) => Number.isFinite(p) && p >= 0 && p <= 1.0000001) ||
    Math.abs(row.allocation.reduce((s, p) => s + p, 0) - 1) > 1e-7 ||
    !closeReportEv(
      row.allocation.reduce((s, p, i) => s + p * row.actionEvBb![i], 0),
      row.evBb!,
    )
  )
    throw Error("ARCHIVE_COMBO_UNAVAILABLE");
  return row;
}

export function checkParts(view: ArchivedStudyView, combo: string, sheet: ContributionSheet) {
  const row = checkedCombo(view, combo);
  if (
    sheet.key !== view.key ||
    sheet.path !== view.path.join(".") ||
    sheet.seat !== view.player ||
    !same(sheet.physicalPath, view.study.path) ||
    !same(sheet.board, view.publicBoard) ||
    !sheet.combo ||
    comboKey(sheet.combo) !== comboKey(combo) ||
    !same(sheet.actions, view.study.actions) ||
    sheet.fixed !== (view.study.profile === "fixed-policy-lazy/1") ||
    !closeReportEv(sheet.totalEv, row.evBb!) ||
    sheet.weights.length !== row.allocation!.length ||
    sheet.weights.some(
      (p, i) =>
        Math.abs(row.allocation![i] - p) > 1e-7 ||
        !closeReportEv(
          sheet.parts.filter((part) => part.action === i).reduce((s, part) => s + part.ev, 0),
          p * row.actionEvBb![i],
        ),
    )
  )
    invalid();
  return sheet;
}

// Only the current decision is evaluated. Root strategy and both marginal
// weights are independently reread; never start or resume a root bank here.
export async function prepareArchive(
  work: ArchiveWork,
  source: ArchivedStudyView,
  combos: string[],
  signal: AbortSignal,
  update: Update,
  contribution: typeof readContribution,
) {
  if (!combos.length || !requestedCombos(combos.join(" "))) invalid();
  const profile = "solutions",
    study = source.key;
  const en = getProductLocale() === "en";
  const outcomes = {
    showdown: en ? "Showdown" : "摊牌",
    fold: en ? "Our fold" : "本方弃牌",
    opponentFold: en ? "Opponent fold" : "对手弃牌",
  };
  const deps = new Map<string, unknown>();
  const retain = (view: ArchivedStudyView, mode: string, value: unknown) => {
    deps.set(metricRequestKey(view, profile, mode), value);
  };
  async function step<T>(name: CheckName, run: () => Promise<T>, detail?: (result: T) => string) {
    signal.throwIfAborted();
    update(name, { state: "running" });
    try {
      const value = await run();
      signal.throwIfAborted();
      const description = detail?.(value);
      update(name, { state: "verified", detail: description });
      return value;
    } catch (error) {
      if (!signal.aborted)
        update(name, { state: "failed", detail: error instanceof Error ? error.message : undefined });
      throw error;
    }
  }
  await step(
    "root",
    async () => {
      const root = await readArchive({ study, profile, path: "" }, signal);
      decision(root);
      const deals = source.study.path.filter((v) => typeof v === "string");
      if (
        archiveRevision(source) !== archiveRevision(root) ||
        root.study.path.length ||
        !same([...root.publicBoard, ...deals], source.publicBoard)
      )
        invalid();
      return pair(root, signal);
    },
    (sides) => sides[0].publicBoard.join(" "),
  );
  async function readTarget() {
    const first = await readArchive({ study, profile, path: source.path.join(".") }, signal);
    decision(first);
    if (
      first.actor !== first.player ||
      lazyMetricCacheKey(first) !== lazyMetricCacheKey(source) ||
      !same(first.steps, source.steps) ||
      !equalArchiveStrategy(first, source)
    )
      invalid();
    return first;
  }
  const sides = await step(
    "target",
    async () => pair(await readTarget(), signal),
    (pair) => pair[0].publicBoard.join(" ") + " · " + pair[0].potBb + " bb",
  );
  const evaluated: ArchivedStudyView[] = [];
  for (const seat of [0, 1] as const) {
    const base = sides[seat];
    evaluated.push(
      await step(
        seat === 0 ? "oop" : "ip",
        async () => {
          const full = base.study.profile
            ? await readNodeMetric(work, base, profile, signal, "values", false)
            : base;
          if (base.study.profile) retain(base, "values", full);
          if (!completePolicyValues(full)) throw Error("POLICY_EV_INCOMPLETE");
          if (completePolicyEquity(full)) return full;
          if (base.study.policyEvaluationProtocol !== "fixed-policy-hybrid/1")
            throw Error("POLICY_EQUITY_INCOMPLETE");
          const equity = await readNodeMetric(work, base, profile, signal, "equity", false);
          retain(base, "equity", equity);
          const byCombo = new Map(equity.rows?.map((row) => [comboKey(row.combo), row.equity]));
          const merged = {
            ...full,
            study: { ...full.study, equity: equity.study.equity },
            rows: full.rows?.map((row) => ({ ...row, equity: byCombo.get(comboKey(row.combo)) ?? null })),
          };
          if (!completePolicyEquity(merged)) throw Error("POLICY_EQUITY_INCOMPLETE");
          return merged;
        },
        (value) => seatReading(value, seat, en),
      ),
    );
  }
  const actor = evaluated[source.actor!];
  await step(
    "groups",
    async () => {
      const details = buildOfflineRangeDetails([evaluated[0], evaluated[1]]);
      if (!details.evAvailable || !details.seats.every((s) => s.equityStatus === "ready")) invalid();
      const groups = groupReadings(actor.rows!, actor.publicBoard, actor.study.actions.length);
      if (
        !groups.length ||
        groups.some(
          (group) =>
            !Number.isFinite(group.ev) ||
            !Number.isFinite(group.eq) ||
            group.frequencies.some((freq) => !Number.isFinite(freq)),
        ) ||
        groups.reduce((n, g) => n + g.count, 0) !==
          actor.rows!.filter((row) => Number(row.conditionalProbability) > 0).length
      )
        invalid();
      return groups;
    },
    (groups) => String(groups.length),
  );
  for (const [i, combo] of combos.entries())
    await step(
      `combo-${i}`,
      async () => checkedCombo(actor, combo),
      (row) =>
        "EV " +
        row.evBb!.toFixed(3) +
        " bb · EQ " +
        (row.equity! * 100).toFixed(2) +
        "% · " +
        actor.study.actions
          .map(
            (a, j) =>
              agentActionLabel(a) +
              " " +
              (row.allocation![j] * 100).toFixed(1) +
              "% · " +
              row.actionEvBb![j].toFixed(3) +
              " bb",
          )
          .join(" / "),
    );
  const caps = actor.study.reportCapabilities;
  const eligible = actor.publicBoard.length >= 4 && actor.study.scope === "complete-tree";
  const canReport = eligible && (caps?.evBreakdown ?? actor.study.reports);
  const canAttribute = eligible && (caps?.contributions ?? actor.study.reports);
  if (!canReport) update("breakdown", { state: "unsupported" });
  if (!canAttribute) update("parts", { state: "unsupported" });
  if (canReport)
    await step(
      "breakdown",
      async () => {
        const report = await readBreakdown(work, actor, signal, false);
        retain(actor, "ev-breakdown", report);
        return report;
      },
      (report) => String(report.rows.length),
    );
  if (!canAttribute) return;
  const combo = checkedCombo(actor, combos[0]).combo;
  await step(
    "parts",
    async () => {
      const q = {
        action: "read-contributions",
        focus: { studyId: actor.identity, path: actor.study.path, seat: actor.player!, panel: "ev", combo },
        board: actor.publicBoard,
        subject: "combo",
      } as const;
      const sheet = await work.read(
        metricRequestKey(actor, profile, "contributions/" + comboKey(combo)),
        signal,
        (shared) => contribution(q, shared),
        false,
        false,
      );
      checkParts(actor, combo, sheet);
      // Reports carry no reader lease. Confirm the same archive is still open
      // after the last report and before issuing the local readiness result.
      await readTarget();
      return sheet;
    },
    (sheet) =>
      sheet.parts
        .map(
          (p) =>
            agentActionLabel(sheet.actions[p.action]) +
            " · " +
            outcomes[p.outcome] +
            " " +
            p.ev.toFixed(5) +
            " bb",
        )
        .join(" / "),
  );
  signal.throwIfAborted();
  if (!canReport) return;
  return () => [...deps].every(([key, value]) => work.peek(key) === value);
}
