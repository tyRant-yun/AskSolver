import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aggregateFlopSamples,
  type FlopReportSample,
} from "../../runtime/analysis/flop-report-math.ts";

const input = {
  ranges: [{ AsAh: 1, KsKh: 3 }, { QcQd: 2 }] as const,
  actor: 0 as const,
  actions: ["check", "bet-10"],
  contextKey: "same-root",
};
const sample = (
  board: string[],
  value: number | null,
  frequency = 0.4,
): FlopReportSample => ({
  board,
  contextKey: input.contextKey,
  solutionId: board.join(""),
  quality: "budget-exhausted",
  actor: input.actor,
  actions: input.actions,
  frequencies: [frequency, 1 - frequency],
  evBb: value,
  equity: 0.55,
});
test("cross-flop weighting accounts for range blockers, not equal-board averages", () => {
  const a = sample(["As", "Js", "Ts"], 9, 0.8); // only the Kings remain: mass 6
  const b = sample(["Ks", "Js", "Ts"], 1, 0.2); // only the Aces remain: mass 2
  const report = aggregateFlopSamples(input, [a, b]);
  assert.deepEqual(
    report.boards.map((row) => row.mass),
    [6, 2],
  );
  assert.equal(report.rawBoardCount, 22100);
  assert.equal(report.coverage, 1 / 17296);
  assert.equal(report.overall.evBb.average, 7);
  assert.ok(Math.abs(report.overall.frequencies[0].average! - 0.65) < 1e-12);
  assert.equal(report.budgetEndedCount, 2);
});
test("cross-flop aggregate rejects repeats and mismatched trees, and preserves missing metrics", () => {
  const a = sample(["As", "Js", "Ts"], 9);
  const b = sample(["Ks", "Js", "Ts"], null);
  const report = aggregateFlopSamples(input, [a, b]);
  assert.equal(report.overall.evBb.average, null);
  assert.ok(report.overall.evBb.knownCoverage < report.coverage);
  assert.equal(aggregateFlopSamples(input, []).coverage, 0);
  assert.throws(
    () =>
      aggregateFlopSamples(input, [a, { ...a, board: [...a.board].reverse() }]),
    /duplicate/,
  );
  assert.throws(
    () =>
      aggregateFlopSamples(input, [a, { ...b, actions: ["bet-10", "check"] }]),
    /incomparable/,
  );
});
test("overlapping private cards are excluded even if there are no board blockers", () => {
  const a = sample(["2s", "3s", "4s"], 0);
  const report = aggregateFlopSamples(
    { ...input, ranges: [{ AsAh: 2 }, { AsKh: 4, KcKd: 1 }] },
    [a],
  );
  assert.equal(report.boards[0].mass, 2);
});
