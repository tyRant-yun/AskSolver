import { confirmedCoachEvidence } from "../../../contracts/research-coach";
import { harnessDenominatorValues } from "../../../contracts/research-harness";
import {
  archiveByteLimit,
  type ReadingArchive,
  type RecheckHint,
} from "../../../contracts/research-recall";
import type { Turn } from "./agent-history";

// Only terminal, covered receipts can become historical readings. Neither
// the surrounding attempt nor a serialized transport event can be replayed.
export function archiveReadings(t: Turn): ReadingArchive | undefined {
  if (t.archive) return t.archive;
  const a = t.attempt;
  if (
    !t.outcome ||
    !a ||
    !["complete", "partial"].includes(a.state) ||
    ["revoked", "stale-context", "cancelled", "provider-auth"].includes(
      a.failure,
    )
  )
    return;
  const r: ReadingArchive = {
    version: "coach-sources/1",
    units: harnessDenominatorValues,
    missing: a.coverage.missing,
    facts: [],
    groups: [],
    omitted: 0,
  };
  const seen = new Set<string>();
  const encoder = new TextEncoder();
  let remaining =
    archiveByteLimit - encoder.encode(JSON.stringify(r)).byteLength - 8;
  function store<
    T extends
      | ReadingArchive["facts"][number]
      | ReadingArchive["groups"][number],
  >(rows: T[], item: T) {
    const key = item.ref.receiptSha256;
    if (seen.has(key)) return;
    seen.add(key);
    const size = encoder.encode(JSON.stringify(item)).byteLength + 1;
    if (remaining < size || rows.length === 6) {
      r.omitted++;
      return;
    }
    remaining -= size;
    rows.unshift(item);
  }
  for (const step of (t.verifiedSteps ?? []).slice(-6).reverse()) {
    const { type: _, turn, attempt, ...reading } = step;
    if (
      turn !== a.turn ||
      a.attempt !== attempt ||
      !a.coverage.verified.includes(step.ref.receiptSha256) ||
      !a.evidence.some(
        (ref) => JSON.stringify(ref) === JSON.stringify(step.ref),
      )
    )
      continue;
    store(r.facts, reading);
  }
  for (const { ref, data } of confirmedCoachEvidence(
    t.coachEvidence ?? [],
    a,
  ).reverse())
    store(r.groups, { ref, data });
  return seen.size || r.missing.length ? r : undefined;
}

export function recheckIndex(
  archive: ReadingArchive | undefined,
): RecheckHint | undefined {
  if (!archive) return;
  return {
    receipts: [...archive.facts, ...archive.groups]
      .map((r) => r.ref.receiptSha256)
      .slice(-3),
    pending: archive.missing.slice(0, 4),
  };
}
