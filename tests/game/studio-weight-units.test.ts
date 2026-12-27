import assert from "node:assert/strict";
import test from "node:test";
import { allCombos } from "../../src/modules/study/domain.ts";
import {
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";

test("both input scales name the same exact physical weights without a second rounding step", () => {
  const p = parseRange("As5s:37.125 KhKd:0.0000001 76s:0.7");
  const f = parseRange("5sAs:.37125 KdKh:.000000001 76s:.007", "fraction");
  assert.deepEqual(f, p);
  assert.equal(f.As5s, 3712.5);
  assert.equal(f.KhKd, 0.00001);
  assert.equal(f["7s6s"], 70);
  assert.equal(parseRange("AA:1").AsAh, 100);
  assert.equal(parseRange("AA:1", "fraction").AsAh, 10000);
});

test("back and forth through displayed percentages keeps exact doubles and the smallest reach", () => {
  const raw = Object.fromEntries(
    allCombos.map((key, i) => [key, (i + 1) * Math.PI * 2]),
  );
  raw.AsAh = Number.MIN_VALUE;
  raw.AdAc = 1.23e-38;
  raw.KsKh = 10000;
  const text = rangeText(raw);
  assert.ok(!text.includes("e-"));
  const restored = parseRange(text);
  for (const key of allCombos) assert.equal(restored[key], raw[key], key);
  assert.throws(() => parseRange("AA:0." + "0".repeat(380) + "1"), /范围/);
});
