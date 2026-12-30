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

// Both readings use the same board, with different probability spaces.
// Only the original range.lineage target is allowed to offer navigation.
// Opponent responses refer to a child decision and are always inline-only.
export function projections(data: Analysis, p: Pick<Position, "id" | "focus">) {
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
      response.push(
        reading(
          f,
          prefix + (overall ? "面对整体下注" : who(f.subject) + " 下注时") + " · " + verb(f.action!),
          "frequency",
        ),
      );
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
