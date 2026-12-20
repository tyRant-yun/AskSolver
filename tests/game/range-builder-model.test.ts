import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateRange,
  describeRange,
  strokeSegment,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model.ts";
import {
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";

test("linear and polar simulations target physical mass with different hands", () => {
  const linear = generateRange("linear", 1, {});
  const polar = generateRange("polar", 1, {});
  assert.equal(linear.AsAh, 10000);
  assert.equal(linear.KsKh, 10000);
  assert.equal(linear.As5s, undefined);
  assert.ok(Math.abs(linear.QsQh - 2100) < 1e-9);
  assert.ok(Math.abs(polar.As5s - 8287.5) < 1e-9);
  for (const shape of ["linear", "polar"] as const) {
    for (const target of [0, 1, 17.125, 99.99, 100]) {
      const proposed = generateRange(shape, target, {});
      const draft = parseRange(rangeText(proposed));
      const summary = describeRange(draft, ["As", "Ah", "Ad"]);
      assert.ok(Math.abs(summary.coverage - target) < 1e-10);
      assert.ok(Object.values(proposed).every((w) => w > 0 && w <= 10000));
      if (target === 100) {
        assert.equal(summary.raw, 1326);
        assert.equal(summary.live, 1176);
      }
    }
  }
});
test("a weighted interval scales both boundary classes and preserves suit ratios, even when blocked", () => {
  const source = parseRange("AsAh:37.125, AdAc:62.875, KsKh, KdKc, QsQh");
  const before = { ...source };
  const proposed = generateRange("band", 62.5, source, 12.5);
  assert.deepEqual(source, before);
  assert.deepEqual(
    proposed,
    parseRange("AsAh:18.5625 AdAc:31.4375 KsKh:75 KdKc:75"),
  );
  const summary = describeRange(proposed, ["As"]);
  assert.equal(summary.live, 1.814375);
  assert.equal(summary.raw, 2);
  assert.equal(summary.inputCount, 4);
  assert.equal(summary.effectiveCount, 3);
  assert.equal(describeRange(proposed, []).live, 2);
  assert.deepEqual(generateRange("band", 100, source), source);
  assert.deepEqual(generateRange("band", 25, source, 25), {});
  assert.throws(() => generateRange("band", 25, {}));
  assert.throws(() => generateRange("band", 10, source, 15));
  assert.throws(() => generateRange("polar", NaN, source));
});
test("a very small suit weight remains distinct from zero", () => {
  const source = parseRange("AdAc:37.125 KsKh:0.00000000001");
  assert.deepEqual(generateRange("band", 100, source), source);
  assert.ok(weightedCombos(source) > 0.37125);
});
test("brush stroke fills skipped cells between consecutive pointer samples", () => {
  assert.deepEqual(
    strokeSegment(0, 0).map((h) => h.label),
    ["AA"],
  );
  assert.deepEqual(
    strokeSegment(0, 3).map((h) => h.label),
    ["AKs", "AQs", "AJs"],
  );
  assert.deepEqual(
    strokeSegment(42, 0).map((h) => h.label),
    ["QQ", "KK", "AA"],
  );
});
