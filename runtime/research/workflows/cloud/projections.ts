import { currentMade } from "./response.ts";
import { studyCombo } from "../../../../contracts/solver/offline-study.ts";
import { operations } from "../../../../contracts/research.ts";
import { actionId } from "../../../../contracts/research-harness.ts";
import { percent } from "../../../../contracts/research-lesson.ts";
import type { Analysis, Fact } from "../protocol.ts";
import type { Reading } from "../lesson-evidence.ts";
import type { CardOption } from "../presentation.ts";
import type { Position } from "../../small-model-position.ts";
import { WorkflowError } from "../model.ts";

const requireValid = (v: unknown) => {
  if (!v) throw new WorkflowError("stale");
};
const reading = (f: Fact, label: string, measure: Reading["measure"]): Reading => {
  requireValid(
    f.unit === "pct" &&
      typeof f.value === "number" &&
      f.value >= 0 &&
      f.value <= 100.000001 &&
      !!f.source.ref &&
      /^[a-f0-9]{64}$/.test(f.source.ref),
  );
  const value = Math.min(100, Number(f.value));
  return {
    id: f.id,
    measure,
    subject: f.subject,
    value: value / 100,
    raw: value,
    unit: "pct",
    source: f.source,
    label,
    display: percent(value / 100),
  };
};
const who = (s: string) => (s === "range" ? "全范围" : s);
const verb = (action: string) => {
  if (action === "call") return "跟注";
  if (action === "fold") return "弃牌";
  requireValid(actionId.safeParse(action).success && action.startsWith("raise-to:"));
  return "加注到 " + Number(action.split(":")[1]) / 100 + " bb";
};

// Link the actual probability in the same branch of the same signed
// report. A truncated table keeps its scalar EVs and gets no derived chart.
export function annotatePayoffs(data: Analysis, rows: Reading[]) {
  for (const row of rows) {
    if (row.measure !== "contribution" || !row.source.ref || !row.source.path.endsWith(".ev")) continue;
    const original = data.facts.find(
      (f) =>
        f.id === row.id &&
        f.source.ref === row.source.ref &&
        f.source.op === row.source.op &&
        f.source.path === row.source.path,
    );
    if (!original) continue;
    const result = (["opponentFold", "fold", "showdown"] as const).find(
      (k) => original.metric === "contribution." + k + "Bb",
    );
    if (!result || !["combo.contributions", "range.report"].includes(original.source.op)) continue;
    const sibling = data.facts.filter(
      (f) =>
        f.metric === "outcome." + result + "Pct" &&
        f.source.ref === original.source.ref &&
        f.source.op === original.source.op &&
        f.source.path === original.source.path.slice(0, -2) + "probability" &&
        f.subject === original.subject &&
        f.action === original.action &&
        f.denominator === original.denominator,
    );
    if (!sibling.length) continue;
    const probability = sibling[0];
    const percent = Number(probability.value);
    requireValid(
      sibling.length === 1 &&
        probability.unit === "pct" &&
        typeof probability.value === "number" &&
        percent >= 0 &&
        percent <= 100.000001 &&
        row.raw === original.value &&
        original.unit === "bb" &&
        (original.source.op === "range.report"
          ? original.subject === "range"
          : studyCombo.safeParse(original.subject).success),
    );
    row.detail = { kind: "payoff", subject: original.subject, result, percent: Math.min(100, percent) };
  }
}

// Both readings use the same board, with different probability spaces.
// Only the original range.lineage target is allowed to offer navigation.
// Opponent responses refer to a child decision and are always inline-only.
export function projections(data: Analysis, p: Pick<Position, "id" | "focus">, showMade = false) {
  const cards: CardOption[] = [],
    line: Reading[] = [],
    response: Reading[] = [];
  const { facts } = data;
  let absolute: number | undefined;
  const conditions = new Set<string>();
  const betRefs = new Map<string, string>();
  for (const f of facts) {
    if (f.source.op === "action.response" && f.metric === "responseBet" && f.source.ref) {
      requireValid(
        f.source.path === "query.action" &&
          f.value === f.action &&
          f.action &&
          p.id.actions.includes(f.action),
      );
      betRefs.set(f.source.ref, f.action!);
    }
  }
  const many = new Set(betRefs.values()).size > 1;
  const groups = new Map<string, number>();
  for (const f of facts) {
    if (
      f.source.op === "range.lineage" &&
      f.metric === "absoluteReachPct" &&
      f.source.path === "steps[" + p.id.path.length + "].absoluteReach"
    ) {
      requireValid(
        f.denominator === "study-root-including-chance" &&
          (absolute == null || Math.abs(Number(f.value) - absolute) < 1e-7),
      );
      if (absolute == null) line.push(reading(f, "全局 · 含发牌的节点到达率", "reach"));
      absolute = Number(f.value);
    }
    if (f.source.op === "range.lineage" && f.metric === "actionLineReachPct") {
      requireValid(
        f.source.path === "actionLine.probability" && f.denominator?.startsWith("conditioned-on-board; "),
      );
      if (!conditions.has(f.subject))
        line.push(reading(f, who(f.subject) + " · 固定公共牌后的行动线到达率", "reach"));
      conditions.add(f.subject);
    }
    if (
      f.source.op === "action.response" &&
      (f.metric === "childResponsePct" || f.metric === "responsePct")
    ) {
      const overall = f.metric === "childResponsePct";
      requireValid(
        f.action &&
          f.source.ref &&
          (overall
            ? /^actualChildRange\.recordedFrequencies\[\d+\]$/.test(f.source.path) && f.subject === "range"
            : /^actualSelectedBet\.actions\[\d+\]\.shareOfExpectedCompatibleMass$/.test(f.source.path) &&
              f.subject !== "range"),
      );
      const key = JSON.stringify([f.source.ref, f.subject]);
      const total = (groups.get(key) ?? 0) + Number(f.value);
      requireValid(total <= 100.00001);
      groups.set(key, total);
      const a = betRefs.get(f.source.ref!);
      const prefix = many && a ? "到 " + Number(a.split(":")[1]) / 100 + " bb · " : "";
      const row = reading(
        f,
        prefix + (overall ? "面对整体下注" : who(f.subject) + " 下注时") + " · 对手" + verb(f.action!),
        "frequency",
      );
      const basis = facts.filter(
        (x) =>
          x.subject === f.subject &&
          x.source.ref === f.source.ref &&
          x.source.op === f.source.op &&
          x.metric === (overall ? "responseJointMass" : "responseOpponentMass"),
      );
      if (basis.length) {
        const source = basis[0];
        requireValid(
          basis.length === 1 &&
            source.unit === "weight" &&
            typeof source.value === "number" &&
            source.value > 0 &&
            Number.isFinite(source.value) &&
            source.action === a &&
            (overall
              ? source.source.path === "actualChildRange.recordedJointMass" &&
                source.denominator === "whole-bet-child-joint-mass"
              : source.source.path === "hero.combos[0].compatibleOpponentMass" &&
                source.denominator === "opponent-reach-compatible-with-combo" &&
                studyCombo.safeParse(f.subject).success),
        );
        const made = overall ? undefined : currentMade(facts, f);
        const compatible = source.removal ? source.removal.live - source.removal.excluded.length : undefined;
        row.detail = {
          kind: "response",
          subject: f.subject,
          mass: Number(source.value),
          ...(made ? { made } : {}),
          ...(made && showMade ? { showMade: true as const } : {}),
          ...(compatible ? { compatible } : {}),
        };
      }
      response.push(row);
    }
  }
  if (line.length) {
    const display = data.displays.find(
      (d) => d.kind === "lineage" && d.factIds.some((id) => line.some((r) => r.id === id)),
    );
    let target = operations["view.show"].safeParse(display?.target).data;
    if (target)
      requireValid(
        target.panel === "lineage" &&
          target.studyId === p.id.studyId &&
          JSON.stringify(target.path) === JSON.stringify(p.id.path) &&
          target.seat === p.id.seat,
      );
    // Opening the range-level metric must not discard the current hand.
    // Pin that selection independently; it does not narrow the range read.
    if (target && !target.combo && !target.hand && p.focus?.combo) {
      target = operations["view.show"].parse({ ...target, combo: p.focus.combo });
    }
    cards.push({ kind: "line", rows: line, ...(target ? { target } : {}) });
  }
  if (response.length && response.length <= 64) cards.push({ kind: "response", rows: response });
  return cards;
}
