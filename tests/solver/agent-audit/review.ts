// Re-read already recorded turns. Never contact a provider or use the
// assistant's prose to determine expected amounts, frequencies or scope.
import { isDeepStrictEqual as same } from "node:util";
import { z } from "zod";
import {
  traceEvent,
  visuals,
  type Visual,
} from "../../../contracts/research-agent.ts";
import { evidenceErrors, sameRef } from "./claims.ts";
import { exercises, type Exercise, type Position } from "./public-cases.ts";
import { pins } from "./public-inputs.ts";
import { script } from "./replay.ts";
import { qaPath, type PublicAudit } from "./numeric.ts";
import type { Decision } from "./river-math.ts";

export function subject({ id, at }: Exercise): Position | null {
  if (!at) return null;
  switch (id) {
    case "history":
      return { tag: "A", path: [], seat: 0, combo: "7d7h" };
    case "chance":
      return { ...at, path: [0, 0, "Ac"] };
    case "seat":
      return { ...at, seat: 0 };
    case "suit":
      return { ...at, combo: "7h7s" };
    case "blocked":
      return { ...at, combo: "2c6c" };
    case "price":
    case "offtree":
      return { tag: at.tag, path: at.path, seat: at.seat };
    default:
      return at;
  }
}

function decision(
  { tag, path }: Position,
  a: PublicAudit,
): { d?: Decision; board: string[]; actions: string[]; pot: number } {
  if (tag === "A" && path.length === 3)
    return {
      board: [...a.A.root.board, "Ac"],
      actions: ["check", "bet-to:1508"],
      pot: 22.5,
    };
  if (tag === "A" && !path.length)
    return {
      d: a.A.root,
      board: a.A.root.board,
      actions: ["check", "bet-to:743", "bet-to:1688"],
      pot: 22.5,
    };
  if (tag === "C" && path.length === 2)
    return {
      d: a.C.oop,
      board: a.C.oop.board,
      actions: ["fold", "call"],
      pot: 128.38,
    };
  const d = a[tag].ip;
  return tag === "A" || tag === "B" || tag === "C"
    ? {
        d,
        board: d.board,
        actions: ["fold", "call", "raise-to:8900"],
        pot: 39.38,
      }
    : { d, board: d.board, actions: ["check", "bet-to:100"], pot: 2 };
}

// Check all visible strategies, including fallback charts without a
// presentation block. A receipt digest alone cannot attest to chart values.
export function checkCharts(ex: Exercise, a: PublicAudit, charts: Visual[]) {
  const issues: string[] = [];
  let checked = 0,
    actionEvs = 0;
  const target = subject(ex);
  const numeric = [
    "pair",
    "switch",
    "call",
    "river",
    "pure",
    "selected",
    "retry",
  ].includes(ex.id);
  if (numeric && !charts.length) issues.push("missing-numeric-chart");
  for (const v of charts) {
    if (
      !target ||
      v.kind !== "strategy" ||
      ["seat", "zero", "blocked", "offseat"].includes(ex.id)
    ) {
      issues.push("unexpected-chart");
      continue;
    }
    const { tag, path, seat, combo } = target;
    const { d, board, actions, pot } = decision(target, a);
    if (
      !sameRef(v, { studyId: pins[tag].id, path, seat, combo }) ||
      !same(v.board, board)
    )
      issues.push("chart-scope");
    if (!same(v.actions, actions)) issues.push("chart-menu");
    const tolerance = tag === "Q" || tag === "A" ? 1e-5 : 1e-9;
    const check = (
      name: string,
      actual: number | null | undefined,
      want: number | null | undefined,
      eps = 1e-9,
    ) => {
      if (
        actual == null ||
        want == null ||
        !Number.isFinite(actual) ||
        !Number.isFinite(want) ||
        Math.abs(actual - want) > eps
      )
        issues.push(name);
      else checked++;
    };
    check("pot", v.potBb, pot);
    if (!d) {
      // The deal menu is independently cross-read via chance.report, but
      // post-deal strategy is not among the reconstructed planes.
      if (
        !v.frequencies ||
        v.frequencies.length !== actions.length ||
        v.frequencies.some((n) => n == null || n < 0 || n > 1) ||
        Math.abs(v.frequencies.reduce<number>((s, n) => s + (n ?? 0), 0) - 1) >
          1e-9
      )
        issues.push("deal-frequencies");
      if (
        v.ev != null ||
        v.seatEv != null ||
        v.eq != null ||
        v.actionEv != null ||
        v.strategy != null
      )
        issues.push("unsupported-deal-value");
      continue;
    }
    if (v.frequencies?.length !== actions.length) issues.push("range-length");
    actions.forEach((action, i) =>
      check("range:" + action, v.frequencies?.[i], d.frequencies[i]),
    );
    if (v.seatEv != null) check("seat-ev", v.seatEv, d.ev, tolerance);
    if (v.lockTarget) {
      if (tag !== "B" || v.lockTarget.action !== "fold")
        issues.push("lock-scope");
      else {
        check("lock-reference", v.lockTarget.target, a.B.target.onReference);
        check("lock-actual", v.lockTarget.achieved, a.B.target.achieved);
      }
    }
    if (!combo) {
      if (
        v.strategy != null ||
        v.actionEv != null ||
        v.ev != null ||
        v.eq != null
      )
        issues.push("unrequested-combo");
      continue;
    }
    const row = d.rows.find((r) => r.combo === combo);
    if (
      !row?.jointMass ||
      !row.strategy ||
      v.strategy?.length !== actions.length
    ) {
      issues.push("combo-support");
      continue;
    }
    actions.forEach((action, i) =>
      check("strategy:" + action, v.strategy?.[i], row.strategy?.[i]),
    );
    if (numeric || v.actionEv != null) {
      if (v.actionEv?.length !== actions.length) issues.push("action-length");
      actions.forEach((action, i) => {
        check(
          "action-ev:" + action,
          v.actionEv?.[i],
          row.actionEv?.[i],
          tolerance,
        );
        actionEvs++;
      });
    }
    if (numeric || v.ev != null) check("combo-ev", v.ev, row.ev, tolerance);
    if (ex.id === "selected" || v.eq != null)
      check("combo-eq", v.eq, row.eq, tolerance);
  }
  return { issues, checked, actionEvs };
}

const saved = z
  .object({
    id: z.string(),
    history: z.number().int().nonnegative(),
    providerBytes: z.number().int().positive().array(),
    status: z.string(),
    missing: z.string().array().optional(),
    errors: z.string().array(),
    events: traceEvent
      .pick({
        seq: true,
        operation: true,
        status: true,
        references: true,
        receiptSha256: true,
      })
      .array(),
    presentation: z
      .object({
        seq: z.number().int().positive(),
        receiptSha256: z.string().regex(/^[a-f0-9]{64}$/),
        visualIndex: z.number().int().nonnegative(),
      })
      .array()
      .optional(),
    visuals: visuals.optional(),
  })
  .array();
export function reviewSaved(raw: unknown, a: PublicAudit) {
  const records = saved.parse(raw);
  const expected = exercises.filter((e) => e.id !== "history");
  if (
    !same(
      records.map((r) => r.id),
      expected.map((e) => e.id),
    )
  )
    throw Error("Missing, extra or reordered public turns");
  const previous = new Map<string, number>();
  return records.map((r, i) => {
    const ex = expected[i],
      gate = script(ex).gate;
    const errors = evidenceErrors(
      {
        events: r.events,
        budget: { status: r.status, missingEvidence: r.missing },
        presentation: { visuals: r.presentation ?? [] },
        visuals: r.visuals,
      },
      gate,
    );
    if (!r.providerBytes.length) errors.push("provider-not-reached");
    const depth = ex.follow ? (previous.get(ex.follow) ?? -2) + 1 : 0;
    if (depth !== r.history) errors.push("history-depth");
    previous.set(ex.id, depth);
    const { issues, checked, actionEvs } = checkCharts(ex, a, r.visuals ?? []);
    const references = r.events
      .filter((e) => e.status === "ok" && e.receiptSha256)
      .flatMap((e) => e.references);
    // A current-policy chart can answer "is it 30%?" alone. A claim about
    // change from the original requires its own separate baseline receipt.
    const baseline =
      ex.id === "aggregate" || ex.id === "manual"
        ? references.some(
            (ref) => ref.studyId === pins.Q.id && same(ref.path, qaPath),
          )
        : undefined;
    return {
      id: r.id,
      errors: [...new Set([...r.errors, ...errors, ...issues])],
      checked,
      actionEvs,
      charts: r.visuals?.length ?? 0,
      linkedCharts: r.presentation?.length ?? 0,
      originalInTurn: baseline,
    };
  });
}
