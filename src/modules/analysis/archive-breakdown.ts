import type { ArchivedStudyView, OfflineEvBreakdown } from "../../../contracts/solver/offline-turn-source";
import { closeReportEv } from "../../../contracts/research-contributions";
import { studyText } from "../../i18n/study-copy";
import { PolicyMetricFailure } from "./policy-metric-issue";
import { comboKey } from "./workbench-data";
import { metricRequestKey } from "./archive-query";
import type { ArchiveWork } from "./archive-work";

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
const sameEv = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && closeReportEv(a, b);
const invalid = (): never => {
  throw Error(studyText("evBreakdownDoesNotMatchTheCurrentNode"));
};

export function checkBreakdown(view: ArchivedStudyView, value: OfflineEvBreakdown) {
  const reached = new Map(
    view.rows?.filter((r) => r.availability === "available").map((r) => [comboKey(r.combo), r]),
  );
  if (!reached.size || !Array.isArray(value.rows) || value.rows.length !== reached.size) invalid();
  let mass = 0,
    total = 0;
  for (const row of value.rows) {
    const key = comboKey(row.combo);
    const source = reached.get(key);
    if (
      !source ||
      !Number.isFinite(row.reach) ||
      !(row.reach > 0) ||
      !(Number(source.conditionalProbability) > 0) ||
      Math.abs(source.conditionalProbability! - row.reach) > 1e-7 ||
      !Array.isArray(row.probabilities) ||
      row.probabilities.length !== 6 ||
      !row.probabilities.every((p) => Number.isFinite(p) && p >= 0 && p <= 1.0000001) ||
      Math.abs(sum(row.probabilities) - 1) > 1e-7 ||
      !Array.isArray(row.contributions) ||
      row.contributions.length !== 6 ||
      !row.contributions.every(Number.isFinite) ||
      !sameEv(sum(row.contributions), row.totalEv) ||
      (source.evBb != null && !sameEv(row.totalEv, source.evBb))
    )
      invalid();
    reached.delete(key);
    mass += row.reach;
    total += row.reach * row.totalEv;
  }
  const reference = view.study.evBb[view.player!];
  if (
    reached.size ||
    Math.abs(mass - 1) > 1e-7 ||
    !sameEv(total, value.nodeEv) ||
    (reference != null && !sameEv(value.nodeEv, reference))
  )
    invalid();
  return value;
}

export async function readBreakdown(
  work: ArchiveWork,
  view: ArchivedStudyView,
  signal: AbortSignal,
  urgent = true,
) {
  const key = metricRequestKey(view, "solutions", "ev-breakdown");
  const value = await work.read(
    key,
    signal,
    async (shared) => {
      const path = view.path.join(".");
      const query = new URLSearchParams({
        profile: "solutions",
        board: view.key,
        path,
        report: "ev-breakdown",
        player: String(view.player),
      });
      const response = await fetch("/api/analysis/offline-turn?" + query, {
        signal: shared,
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok && (data?.code?.startsWith("POLICY_VALUE_") || data?.code === "BUSY"))
        throw new PolicyMetricFailure(data);
      if (!response.ok)
        throw Error(
          data.code === "EV_BREAKDOWN_LIMIT"
            ? studyText("theOutcomeTraversalExceedsTheNodeLimitSelect")
            : studyText("cannotReadEvBreakdownForThisNode"),
        );
      if (data.key !== view.key || data.path !== path || data.seat !== view.player || data.combo !== null)
        invalid();
      return checkBreakdown(view, data);
    },
    urgent,
  );
  signal.throwIfAborted();
  try {
    return checkBreakdown(view, value);
  } catch (error) {
    // A report opened from strategy alone may predate the independent EV.
    work.forget(key, value);
    throw error;
  }
}
