import test from "node:test";
import assert from "node:assert/strict";
import { allCombos } from "../../src/modules/study/domain.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";
import {
  readNotation,
  inspectNotation,
  compactNotation,
  combineRanges,
} from "../../src/modules/analysis/range-notation.ts";

test("ambiguous weights remain unresolved, percent suffixes are absolute, draft grammar is unchanged", () => {
  for (const raw of [
    "(0.5)",
    "KK:1.1.2",
    "AsAs",
    "AcKc,AK",
    "AA:00.1,AhAs:0.2",
    "KTs-A4s",
    "A5s-A2o",
    "QQ-AT",
    "[10]AA[/5]",
    "QQ+:1,KK",
    "99:1e-20",
    "AK:1.0.0",
  ])
    assert.throws(() => readNotation(raw, "percent"));
  const r = inspectNotation("AA:1 76s:0.4 K♣Q♣:25%");
  assert.equal(r.detected, undefined);
  assert.equal(r.percent.AsAh, 100);
  assert.equal(r.fraction!.AsAh, 10000);
  assert.equal(r.fraction!.KcQc, 2500);
  assert.equal(r.fraction!["7s6s"], 4000);
  assert.equal(inspectNotation("AA:10 KK:1").detected, "percent");
  assert.equal(inspectNotation("AA KK").detected, "percent");
  assert.equal(readNotation("AA:1", "fraction").AsAh, 10000);
  assert.equal(parseRange("AA:1").AsAh, 100);
  assert.throws(() => parseRange("AA:1%"));
});
test("classes, both suits, pairs, connectors and bracketed or tabular weights expand without merging duplicates", () => {
  const w = readNotation("QQ+:0.5 A5s-A2s:0.35 J♥10♥:0.125", "fraction");
  assert.equal(Object.keys(w).length, 35);
  assert.equal(w.JhTh, 1250);
  assert.equal(w.AsAh, 5000);
  assert(Math.abs(weightedCombos(w) - 14.725) < 1e-10);
  assert.equal(
    weightedCombos(readNotation("AK, QTs+, 77-22", "percent")),
    16 + 8 + 36,
  );
  assert.equal(weightedCombos(readNotation("76s-T9s", "percent")), 16);
  assert.equal(weightedCombos(readNotation("QJo+:25%", "percent")), 3);
  assert.equal(weightedCombos(readNotation("Axs", "percent")), 48);
  assert.deepEqual(
    readNotation("[37.125]AKs, KK[/37.125] AA(100%)", "percent"),
    parseRange("AKs:37.125,KK:37.125,AA"),
  );
  assert.deepEqual(
    readNotation("hand,weight\nAA,37.125\nAhKc,100", "percent"),
    parseRange("AA:37.125 AhKc:100"),
  );
  assert.equal(readNotation("AsKh\t.75", "fraction").AsKh, 7500);
  assert.equal(weightedCombos(readNotation("88,77", "percent")), 12);
  for (const invalid of [
    "AA:100.00000000000000001",
    "AKo:101%",
    "AA:0.1:0.9",
    "[50]AA:20[/50]",
    "[2]33",
    "AJo-ATs",
    "K9s-76s",
    "AA+ AKs AKs",
    "AsAh:NaN",
    "22-",
    "AA:1%".repeat(20000),
  ])
    assert.throws(() => readNotation(invalid, "percent"));
});
test("distinct physical weights and fractional tails survive compact round-trips and fuzzy set algebra", () => {
  const a = Object.fromEntries(
    allCombos.map((c, i) => [
      c,
      i < 6 ? 3712.5 : i === 6 ? 1e-12 : 10000 / (i + 1),
    ]),
  );
  for (const unit of ["percent", "fraction"] as const) {
    const raw = compactNotation(a, unit);
    assert(raw.startsWith(unit === "percent" ? "AA:37.125%" : "AA:0.37125"));
    assert.deepEqual(readNotation(raw, unit), a);
  }
  const b = { AsAh: 5000, AsAd: 1250, AsAc: 10000 };
  const x = { AsAh: 2000, AsAd: 7500, AhAc: 1e-12 };
  assert.deepEqual(combineRanges(x, b, "union"), {
    AsAh: 5000,
    AsAd: 7500,
    AsAc: 10000,
    AhAc: 1e-12,
  });
  assert.deepEqual(combineRanges(x, b, "intersection"), {
    AsAh: 2000,
    AsAd: 1250,
  });
  assert.deepEqual(combineRanges(x, b, "subtract"), {
    AsAd: 6250,
    AhAc: 1e-12,
  });
  assert.deepEqual(combineRanges(x, b, "replace"), b);
  assert.deepEqual(x, { AsAh: 2000, AsAd: 7500, AhAc: 1e-12 });
  assert.throws(() => combineRanges(x, { AsAh: 12000 }, "union"));
});

test("zero tokens are valid on either scale, percentage headers are unambiguous and malformed inputs fail closed", () => {
  const r = inspectNotation("hand,percent\nAA,0.5\nAKs,1");
  assert.equal(r.detected, "percent");
  assert.equal(r.percent?.AsAh, 50);
  assert.equal(readNotation("combo, %\nAsAh, 0.125", "fraction").AsAh, 12.5);
  assert.deepEqual(readNotation("KhKd:0", "fraction"), { KhKd: 0 });
  assert.equal(inspectNotation("KhKd:0").unweighted, true);
  assert.equal(inspectNotation("TT:0.5,AA:90%").detected, undefined);
  assert.throws(
    () => readNotation("hand,weight\nAK,50\nAsKs,0", "percent"),
    /duplicate/,
  );
  assert.throws(() => readNotation("AA:1000000000%", "fraction"));
});
