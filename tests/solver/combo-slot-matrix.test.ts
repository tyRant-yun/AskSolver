import { test } from "node:test";
import assert from "node:assert/strict";
import { handClasses } from "../../src/modules/study/domain.ts";
import {
  comboMap,
  comboMatrixSlots,
  sharedComboPaint,
} from "../../src/modules/analysis/combo-slot-matrix.ts";
import type { ResultRow } from "../../src/modules/analysis/ResultViews.tsx";

const byHand = (hand: string) =>
  handClasses.find((h) => h.label === hand)!.combos;
const row = (
  combo: string,
  ownReachWeight: number,
  options: Partial<ResultRow> = {},
): ResultRow => ({
  combo,
  hand: "A8s",
  ownReachWeight,
  conditionalProbability: 0.004,
  allocation: [0.32, 0.68],
  availability: "available",
  equity: null,
  evBb: null,
  actionEvBb: null,
  ...options,
});

test("one board card blocks exactly three out of six pair slots without reflow", () => {
  const pairs = byHand("88");
  const rows = comboMap(pairs.map((combo) => row(combo, 0.9)));
  const slots = comboMatrixSlots(
    pairs,
    new Set(["8h"]),
    rows,
    new Set(rows.keys()),
    2,
    true,
  );
  assert.equal(slots.length, 6);
  assert.deepEqual(
    slots.map((s) => s.combo),
    pairs,
  );
  assert.equal(slots.filter((s) => s.status === "blocked").length, 3);
  assert.equal(slots.filter((s) => s.status === "strategy").length, 3);
  assert.equal(byHand("A8o").length, 12);
});

test("suited width order never changes; reach is raw own weight, not conditional share", () => {
  const combos = byHand("A8s");
  const rows = comboMap([
    row("8sAs", 0.25),
    row("Ah8h", 0.6),
    row("Ad8d", 0),
    row("Ac8c", 0.8),
  ]);
  const slots = comboMatrixSlots(
    combos,
    new Set(["8h"]),
    rows,
    new Set(["8sAs", "8dAd"]),
    2,
    true,
  );
  assert.deepEqual(
    slots.map((s) => s.combo),
    ["As8s", "Ah8h", "Ad8d", "Ac8c"],
  );
  assert.deepEqual(
    slots.map((s) => s.status),
    ["strategy", "blocked", "zero", "filtered"],
  );
  assert.equal(slots[0].reach, 0.25);
  assert.deepEqual(slots[0].allocation, [0.32, 0.68]);
  assert.equal(slots[1].reach, null);
  assert.equal(slots[3].allocation, null);
});

test("threshold merges near-identical paint, preserves data and respects action and reach differences", () => {
  const ready = (reach: number, allocation: number[]) => ({
    combo: "",
    status: "strategy" as const,
    reach,
    allocation,
  });
  const a = ready(0.5, [0.52, 0.48]),
    b = ready(0.54, [0.56, 0.44]);
  const shared = sharedComboPaint(
    [a, b, { combo: "", status: "blocked", reach: null, allocation: null }],
    0.05,
  )!;
  assert.equal(shared.reach, 0.52);
  assert.ok(
    Math.abs(shared.allocation[0] * 1.04 - (0.5 * 0.52 + 0.54 * 0.56)) < 1e-10,
  );
  assert.equal(a.reach, 0.5);
  assert.equal(sharedComboPaint([a, b], 0), undefined);
  assert.equal(sharedComboPaint([a, b], 0.02), undefined);
  assert.equal(
    sharedComboPaint([a, ready(0.5, [0.65, 0.35])], 0.05),
    undefined,
  );
});

test("unknown weights, unavailable strategies and missing rows do not turn into colored full slots", () => {
  const combos = byHand("A8s");
  const rows = comboMap([
    row(combos[0], NaN),
    row(combos[1], 0.16, { allocation: [0.4, 0.4] }),
    row(combos[2], 0.9, { availability: "unreachable" }),
  ]);
  const v = new Set(rows.keys());
  assert.deepEqual(
    comboMatrixSlots(combos, new Set(), rows, v, 2, true).map((s) => s.status),
    ["unknown", "no-strategy", "unreachable", "outside"],
  );
  assert.deepEqual(
    comboMatrixSlots(combos, new Set(), rows, v, 2, false).map((s) => s.status),
    ["unknown", "unknown", "unknown", "unknown"],
  );
});

test("unordered suit grouping covers exactly 1326 physical combos without rank-assignment duplicates", async () => {
  const { groupPhysicalComboSlots, physicalSuitPairs } = await import("../../src/modules/analysis/combo-slot-matrix.ts");
  const { handClasses } = await import("../../src/modules/study/domain.ts");
  const { comboKey } = await import("../../src/modules/analysis/workbench-data.ts");
  const all = handClasses.flatMap(({label, combos}) => {
    const groups = groupPhysicalComboSlots(label, combos.map(combo => ({combo})));
    assert.equal(groups.length, label.endsWith("s") ? 4 : 6);
    assert.equal(groups.flatMap(g => g.slots).length, combos.length);
    if (label === "KQo") {
      assert.deepEqual(groups[0].slots.map(x=>x.combo),["KsQh","KhQs"]);
      assert.notEqual(comboKey("KsQh"),comboKey("KhQs"));
      assert.equal(comboKey("KsQh"),comboKey("QhKs"));
      assert.deepEqual(groups.map(g=>g.id), physicalSuitPairs.map(([a,b])=>"p-"+a+b));
    }
    return groups.flatMap(g => g.slots.map(s => comboKey(s.combo)));
  });
  assert.equal(all.length,1326);
  assert.equal(new Set(all).size,1326);
});
