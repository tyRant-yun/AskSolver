import {
  confirmedCoachEvidence,
  groupSourceKey,
  hasGroupFrequencies,
  type CoachGroupReading,
} from "../../../contracts/research-coach";
import type { Turn } from "./agent-history";

export const rangeGap = "RANGE_EVIDENCE_INCOMPLETE";

// Describe the scope of checked frequencies only. This cannot upgrade a turn,
// authorize a read, validate the model's prose or confirm a presentation.
function observedFrequencies(turn: Turn, readings: CoachGroupReading[]) {
  const { attempt, outcome, archive, error } = turn;
  const trace = outcome?.trace,
    budget = trace?.budget;
  if (
    !trace ||
    !budget ||
    error ||
    !outcome?.answer.trim() ||
    outcome.unverified ||
    budget.stop !== "answer" ||
    budget.omittedReceipts ||
    budget.rejectedToolAttempts ||
    budget.missingEvidence?.some((code) => code !== rangeGap) ||
    (attempt
      ? attempt.state !== "partial" ||
        attempt.failure !== "tool-failure" ||
        attempt.recovery !== "none" ||
        attempt.turn !== trace.turn
      : !archive || archive.omitted)
  )
    return false;

  // The same gap code is used for failed paired range.report reads. Never
  // treat one range, a sample, or a different node as the missing evidence.
  const events = trace.events.filter((e) =>
    ["range.analyze", "range.contrast"].includes(e.operation),
  );
  if (
    !readings.length ||
    trace.events.some((e) => e.operation === "range.report") ||
    events.some(
      (e) =>
        e.status !== "ok" ||
        !readings.some((r) => r.ref.receiptSha256 === e.receiptSha256),
    ) ||
    !readings.some((r) => r.data.proof.projection === "incomplete")
  )
    return false;
  const identity = groupSourceKey(readings[0]);
  return readings.every(
    (r) =>
      events.some(
        (e) =>
          e.operation === r.ref.operation &&
          e.receiptSha256 === r.ref.receiptSha256,
      ) &&
      groupSourceKey(r) === identity &&
      hasGroupFrequencies(r),
  );
}

export function coachCoverage(turn: Turn) {
  const { attempt, archive } = turn;
  const readings = attempt
    ? confirmedCoachEvidence(turn.coachEvidence ?? [], attempt)
    : (archive?.groups ?? []);
  const missing = attempt ? attempt.coverage.missing : (archive?.missing ?? []);
  const state =
    attempt?.coverage.state ?? (missing.length ? "partial" : "complete");
  const observed =
    missing.length === 1 &&
    missing[0] === rangeGap &&
    observedFrequencies(turn, readings);
  return {
    readings,
    facts: archive?.facts,
    missing,
    observed,
    state,
    visible: attempt?.state !== "running" && state !== "complete",
    canContinue: attempt?.recovery === "explicit-continue",
  };
}
export type CoachCoverage = ReturnType<typeof coachCoverage>;
