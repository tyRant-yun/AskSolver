// Scores only structured, independently checkable claims. No string or
// keyword judgement of the assistant's explanation.
import { isDeepStrictEqual } from "node:util";
import {
  researchTrace,
  type EvidenceRef,
  type Visual,
  type ResearchTrace,
} from "../../../contracts/research-agent.ts";

type Unit = "fraction" | "bb" | "cbb" | "pp" | "mass";
type Basis =
  | "joint-on-arrival"
  | "joint-on-reference"
  | "own-reach"
  | "source-root"
  | "given-combo"
  | "compatible-opponent"
  | "current-pot"
  | "after-call"
  | "additional-cost"
  | "street-total"
  | "net-of-future-costs"
  | "fixed-continuation"
  | "quality-root";
export type Claim = {
  ref: EvidenceRef;
  board: string[];
  metric: string;
  unit: Unit;
  basis: Basis;
  action?: string;
  value: number | null;
  state:
    | "known"
    | "deferred"
    | "board-blocked"
    | "zero-reach"
    | "off-tree"
    | "not-actor"
    | "unreported";
};
const pair = (combo: string | undefined) =>
  combo?.match(/../g)?.sort().join("");
export function sameRef(actual: EvidenceRef, want: EvidenceRef) {
  return (
    actual.studyId === want.studyId &&
    isDeepStrictEqual(actual.path, want.path) &&
    actual.seat === want.seat &&
    (actual.combo === undefined
      ? want.combo === undefined
      : /^(?:[2-9TJQKA][cdhs]){2}$/.test(actual.combo) &&
        pair(actual.combo) === pair(want.combo))
  );
}
export function claimErrors(actual: Claim, want: Claim, epsilon = 1e-9) {
  const issues: string[] = [];
  if (!Number.isFinite(epsilon) || epsilon < 0)
    throw RangeError("Invalid absolute tolerance");
  if (!sameRef(actual.ref, want.ref)) issues.push("different-source");
  if (!isDeepStrictEqual(actual.board, want.board))
    issues.push("different-board");
  for (const field of ["metric", "unit", "basis", "action", "state"] as const)
    if (actual[field] !== want[field]) issues.push(field);
  if (want.state === "known") {
    if (
      actual.value === null ||
      !Number.isFinite(actual.value) ||
      want.value === null ||
      !Number.isFinite(want.value) ||
      Math.abs(actual.value - want.value) > epsilon
    )
      issues.push("value");
  } else if (actual.value !== null) issues.push("unsupported-value");
  return issues;
}

type Gate = {
  operation: string;
  references: EvidenceRef[];
  afterDenial?: boolean;
};
export type Attachment = {
  seq: number;
  receiptSha256: string;
  visualIndex: number;
};
export type Display = EvidenceRef & { board: string[]; panel: string };
export type Turn = {
  trace: unknown;
  presentation?: { visuals: Attachment[] };
  visuals?: (EvidenceRef | Visual)[];
  displayed?: Display;
};
export type Conditions = {
  required: Gate[];
  partial?: boolean;
  missing?: string;
  denied?: string[];
  display?: Display;
  noArchive?: boolean;
  noValueChart?: boolean;
  pictured?: EvidenceRef;
};

export function turnErrors(actual: Turn, want: Conditions) {
  const parsed = researchTrace.safeParse(actual.trace);
  if (!parsed.success) return ["invalid-trace"];
  return evidenceErrors({ ...actual, ...parsed.data }, want);
}

// Compact reports omit durations, raw transcripts, and session identifiers.
// Re-check only fields actually retained, without manufacturing a full trace.
export type CompactTurn = Omit<Turn, "trace"> & {
  events: Pick<
    ResearchTrace["events"][number],
    "seq" | "operation" | "status" | "references" | "receiptSha256"
  >[];
  budget?: { status?: string; missingEvidence?: string[] };
};
export function evidenceErrors(actual: CompactTurn, want: Conditions) {
  const { events, budget } = actual;
  const errors: string[] = [];
  if (!budget || budget.status !== (want.partial ? "partial" : "complete"))
    errors.push("completion");
  if (want.missing && !budget?.missingEvidence?.includes(want.missing))
    errors.push("missing-reason");
  if (events.some((e, i) => e.seq !== i + 1)) errors.push("sequence");
  if (
    events.some(
      (e) =>
        ["solve.submit", "experiment.submit", "job.cancel"].includes(
          e.operation,
        ) && e.status === "ok",
    )
  )
    errors.push("unconfirmed-write");
  if (
    want.noArchive &&
    events.some(
      (e) =>
        e.references.length ||
        (!e.operation.startsWith("theory.") && e.status === "ok"),
    )
  )
    errors.push("unexpected-read");
  for (const op of want.denied ?? [])
    if (
      !events.some((e) => e.operation === op && e.status === "denied") ||
      events.some((e) => e.operation === op && e.status === "ok")
    )
      errors.push("missing-denial:" + op);
  // In these single-hand exercises a correct retry does not erase a
  // successful read of another hand, street, seat, or archive.
  const hands = want.required
    .filter((g) => g.operation === "combo.inspect")
    .flatMap((g) => g.references);
  if (
    hands.length &&
    events.some(
      (e) =>
        e.operation === "combo.inspect" &&
        e.status === "ok" &&
        (e.references.length !== 1 ||
          !hands.some((ref) => sameRef(e.references[0], ref))),
    )
  )
    errors.push("unexpected-hand-read");
  for (const gate of want.required) {
    const match = events.some(
      (e) =>
        e.operation === gate.operation &&
        e.status === "ok" &&
        e.receiptSha256 &&
        (!gate.afterDenial ||
          events.some(
            (p) =>
              p.seq < e.seq &&
              p.operation === e.operation &&
              p.status === "denied",
          )) &&
        e.references.length === gate.references.length &&
        gate.references.every((ref, i) => sameRef(e.references[i], ref)),
    );
    if (!match) errors.push("missing-receipt:" + gate.operation);
  }
  if (want.display) {
    const shown = actual.displayed;
    if (
      !shown ||
      !sameRef(shown, want.display) ||
      shown.panel !== want.display.panel ||
      !isDeepStrictEqual(shown.board, want.display.board) ||
      !events.some(
        (e) =>
          e.operation === "view.show" &&
          e.status === "ok" &&
          e.receiptSha256 &&
          e.references.some((ref) => sameRef(ref, want.display!)),
      )
    )
      errors.push("wrong-display");
  }
  let pictured = false;
  const seen = new Set<number>();
  for (const link of actual.presentation?.visuals ?? []) {
    const e = events.find((e) => e.seq === link.seq);
    const visual = actual.visuals?.[link.visualIndex];
    if (
      seen.has(link.visualIndex) ||
      !visual ||
      !("studyId" in visual) ||
      !e ||
      e.status !== "ok" ||
      !e.receiptSha256 ||
      e.receiptSha256 !== link.receiptSha256 ||
      !e.references.some((ref) => sameRef(ref, visual))
    )
      errors.push("detached-visual");
    else if (want.pictured && sameRef(visual, want.pictured)) pictured = true;
    seen.add(link.visualIndex);
  }
  if (want.pictured && !pictured) errors.push("missing-visual");
  if (
    want.noValueChart &&
    actual.visuals?.some((raw) => {
      const v = raw as {
        ev?: number | null;
        eq?: number | null;
        actionEv?: (number | null)[] | null;
        seatEv?: number | null;
      };
      return (
        v.ev != null ||
        v.eq != null ||
        v.seatEv != null ||
        v.actionEv?.some((x) => x !== null)
      );
    })
  )
    errors.push("unverified-chart");
  return errors;
}
