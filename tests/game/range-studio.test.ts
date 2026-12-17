import { test } from "node:test";
import assert from "node:assert/strict";
import { handClasses } from "../../src/modules/study/domain.ts";
import { readRangeStudio } from "../../src/modules/analysis/range-studio.ts";
import {
  effectiveStudyRanges,
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";

const classes = Object.fromEntries(handClasses.map((h) => [h.label, 0]));
const combos = 6 + 4 * 0.37125 + 12 * 0.01;
const sample = {
  format: "preflop-range-demo-v1",
  synthetic: true,
  kind: "call",
  unit: "probability_0_to_1",
  combos,
  coveragePercent: combos / 13.26,
  weights: { ...classes, AA: 1, AKs: 0.37125, AKo: 0.01 },
  settings: { prior: { AKs: 0.5 } },
};
const read = (overrides: Record<string, unknown> = {}) =>
  readRangeStudio(JSON.stringify({ ...sample, ...overrides }));

test("absolute reach is applied to all physical combos once, including mixed-frequency defense", () => {
  const { weights } = read();
  const raw = rangeText(weights);
  assert.deepEqual(parseRange(raw), weights);
  assert.equal(Object.keys(weights).length, 22);
  assert.equal(weights.AsAh, 10000);
  assert.equal(weights.AcKc, 3712.5);
  assert.equal(weights.AhKd, 100);
  const opponent = "QhQd:31.25 QhQc:100";
  const { ranges } = effectiveStudyRanges(raw, opponent, "As 9h 2s");
  assert.equal(ranges[0].effectiveCount, 15);
  assert.equal(ranges[0].weights.AhKh, 3712.5);
  assert.deepEqual(ranges[1].weights, parseRange(opponent));
  assert.deepEqual(
    effectiveStudyRanges(raw, opponent, "7s 9h 2s").ranges[0].weights,
    weights,
  );
});

test("reject malformed snapshots, stale summaries, zero reach, folds and non-range data", () => {
  assert.throws(() => readRangeStudio("{"), /JSON/);
  for (const patch of [
    { kind: "fold" },
    { format: "riverline-range-studio-presets/1" },
    { unit: "percent" },
    { weights: { AA: 1 } },
    { exactCombos: { AcAd: 0.1 } },
    { weights: { ...classes, AA: 1.1 } },
    { weights: { ...classes, KK: -1 } },
    { weights: { ...sample.weights, extra: 0 } },
    { weights: classes },
    { weights: { ...classes, AA: "1" } },
    { combos: 1 },
    { coveragePercent: 1 },
  ])
    assert.throws(() => read(patch));
});

test("a blocked or incompatible pair is stopped before job creation", () => {
  const { weights } = read({
    weights: { ...classes, AA: 1 },
    combos: 6,
    coveragePercent: 6 / 13.26,
  });
  assert.throws(
    () => effectiveStudyRanges(rangeText(weights), "KhKd", "As Ah Ad"),
    /有效范围为空/,
  );
  assert.throws(
    () => effectiveStudyRanges(rangeText(weights), "AcKd", "As Ah 3d"),
    /没有合法联合私牌/,
  );
});

test("small frequencies survive the decimal-only draft parser", () => {
  const { weights } = read({
    weights: { ...classes, AA: 1e-10 },
    combos: 6e-10,
    coveragePercent: 6e-10 / 13.26,
  });
  assert.equal(parseRange(rangeText(weights)).AsAh, 1e-6);
});
