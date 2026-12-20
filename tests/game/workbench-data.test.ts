import { equityStrategyBuckets } from "../../src/modules/analysis/equity-strategy-buckets.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionComposition,
  comboHand,
  equityBucket,
  filterEquityRows,
  matchesEquityFilter,
  handComboDetails,
  rangeClasses,
  rangeResultRows,
  rangeSelectionStats,
} from "../../src/modules/analysis/workbench-data.ts";
import type { ResultRow } from "../../src/modules/analysis/ResultViews.tsx";

const row = (overrides: Partial<ResultRow> = {}): ResultRow => ({
  combo: "AcAd",
  hand: "AA",
  conditionalProbability: 0.9,
  equity: 0.1,
  allocation: [0.2, 0.3, 0.5],
  evBb: 1,
  actionEvBb: [0, 1, 2],
  availability: "available",
  ...overrides,
});
const close = (actual: number | null, expected: number) => {
  assert.notEqual(actual, null);
  assert(Math.abs(actual! - expected) < 1e-12, `${actual} != ${expected}`);
};

test("action composition uses conditional mass and distinguishes both conditional directions", () => {
  const result = actionComposition(
    [
      row(),
      row({
        combo: "KsKh",
        hand: "KK",
        conditionalProbability: 0.1,
        equity: 0.9,
        allocation: [0.8, 0.1, 0.1],
      }),
    ],
    [0],
  );
  close(result.totalMass, 1);
  close(result.selectedMass, 0.26);
  close(result.buckets[0].rangeShare, 0.9);
  close(result.buckets[0].actionProbability, 0.2);
  close(result.buckets[0].selectedShare, 0.18 / 0.26);
  close(result.buckets[3].rangeShare, 0.1);
  close(result.buckets[3].actionProbability, 0.8);
  close(result.buckets[3].selectedShare, 0.08 / 0.26);
});

test("multiple selected actions combine once per combo, including nonnormalized reaches", () => {
  const result = actionComposition(
    [
      row({ conditionalProbability: 9 }),
      row({
        conditionalProbability: 1,
        equity: 0.8,
        allocation: [0.8, 0.1, 0.1],
      }),
    ],
    [0, 1, 1],
  );
  close(result.totalMass, 10);
  close(result.selectedMass, 5.4);
  close(result.buckets[0].actionProbability, 0.5);
  close(result.buckets[0].selectedShare, 4.5 / 5.4);
  close(result.buckets[3].selectedShare, 0.9 / 5.4);
});

test("unknown equity has its own bucket without losing selected action mass", () => {
  const result = actionComposition([row({ equity: null })], [0]);
  close(result.buckets[4].rangeShare, 1);
  close(result.buckets[4].actionProbability, 0.2);
  close(result.buckets[4].selectedShare, 1);
  close(
    result.buckets.reduce((sum, bucket) => sum + (bucket.rangeShare ?? 0), 0),
    1,
  );
});

test("missing allocation propagates unknown denominators without overwriting known bucket frequencies", () => {
  const result = actionComposition(
    [
      row(),
      row({ conditionalProbability: 0.1, equity: 0.8, allocation: null }),
    ],
    [0],
  );
  assert.equal(result.selectedMass, null);
  close(result.buckets[0].actionProbability, 0.2);
  assert.equal(result.buckets[0].selectedShare, null);
  assert.equal(result.buckets[3].actionProbability, null);
  for (const allocation of [[NaN], [-1], [1.1], []]) {
    assert.equal(
      actionComposition([row({ allocation })], [0]).selectedMass,
      null,
    );
  }
  assert.equal(
    actionComposition([row({ allocation: [0.8, 0.8] })], [0, 1]).selectedMass,
    null,
  );
});

test("zero reach and zero selected action mass preserve undefined conditional ratios", () => {
  const zeroReach = actionComposition(
    [row({ conditionalProbability: 0, allocation: null })],
    [0],
  );
  assert.equal(zeroReach.totalMass, 0);
  assert.equal(zeroReach.selectedMass, 0);
  assert(
    zeroReach.buckets.every(
      (bucket) =>
        bucket.rangeShare === null &&
        bucket.actionProbability === null &&
        bucket.selectedShare === null,
    ),
  );
  const neverChosen = actionComposition([row({ allocation: [0, 1] })], [0]);
  assert.equal(neverChosen.selectedMass, 0);
  assert.equal(neverChosen.buckets[0].actionProbability, 0);
  assert.equal(neverChosen.buckets[0].selectedShare, null);
  assert.equal(actionComposition([row()], []).selectedMass, null);
});

test("missing or invalid conditional probability never masquerades as zero mass", () => {
  for (const conditionalProbability of [null, NaN, -0.1, Infinity]) {
    const result = actionComposition([row({ conditionalProbability })], [0]);
    assert.equal(result.totalMass, null);
    assert.equal(result.selectedMass, null);
    assert.equal(result.buckets[0].rangeShare, null);
    assert.equal(
      rangeSelectionStats([row({ conditionalProbability })]).mass,
      null,
    );
  }
});

test("equity intervals are disjoint with 100 percent included and unknown retained by all", () => {
  assert.deepEqual(
    [0, 0.2499, 0.25, 0.5, 0.75, 1, NaN, -0.1, 1.01].map(equityBucket),
    [
      "0-25",
      "0-25",
      "25-50",
      "50-75",
      "75-100",
      "75-100",
      "unknown",
      "unknown",
      "unknown",
    ],
  );
  const rows = [
    row(),
    row({ conditionalProbability: 0.1, equity: 0.9 }),
    row({ conditionalProbability: 0, equity: null }),
  ];
  const snapshot = structuredClone(rows);
  const filtered = filterEquityRows(rows, "75-100");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].conditionalProbability, 0.1);
  assert.equal(rangeSelectionStats(filtered).mass, 0.1);
  assert.equal(filterEquityRows(rows, "all"), rows);
  assert.deepEqual(rows, snapshot);
});

test("combination detail retains all theoretical suits and identifies reversed card order and board conflicts", () => {
  const details = handComboDetails(
    "AA",
    [row({ combo: "AdAc" })],
    ["As", "2c", "3d"],
  );
  assert.equal(details.length, 6);
  assert.equal(details.filter((item) => item.blocked).length, 3);
  const found = details.find((item) => item.combo === "AdAc")!;
  assert.equal(found.row?.conditionalProbability, 0.9);
  assert.equal(found.reason, null);
  assert(
    details
      .filter((item) => item.blocked)
      .every((item) => item.reason === "与公共牌冲突"),
  );
  assert(details.some((item) => !item.row && item.reason === "不在输入范围中"));
  assert.equal(handComboDetails("AKs", [], []).length, 4);
  assert.equal(handComboDetails("AKo", [], []).length, 12);
});

test("non-acting 76s keeps its reach, equity and EV independently of action availability", () => {
  for (const availability of ["not-actor", "not_actor"]) {
    const ip = row({
      hand: "76s",
      combo: "6s7s",
      availability,
      conditionalProbability: 0.002,
      equity: 0.665,
      evBb: 12.55,
      allocation: null,
      actionEvBb: null,
    });
    const details = handComboDetails("76s", [ip], ["8h", "7d", "2c"]);
    const live = details.filter((item) => item.reachable);
    assert.deepEqual(
      live.map((item) => item.combo),
      ["7s6s"],
    );
    assert.deepEqual(live[0].row, ip);
    assert.equal(details.filter((item) => item.blocked).length, 1);
    assert.equal(
      details.filter((item) => item.reason === "不在输入范围中").length,
      2,
    );
  }
});

test("unknown reach is distinct from zero and explicit path exclusions", () => {
  const status = (overrides: Partial<ResultRow>) =>
    handComboDetails("AA", [row(overrides)], []).find((item) => item.row)!;
  for (const conditionalProbability of [null, NaN, Infinity, -1, 1.2]) {
    const item = status({ availability: "not-actor", conditionalProbability });
    assert.equal(item.reachable, null);
    assert.equal(item.reason, "当前组合数据未知");
  }
  assert.equal(status({ availability: "unknown" }).reachable, null);
  for (const overrides of [
    { availability: "not-actor", conditionalProbability: 0 },
    { availability: "unreachable", conditionalProbability: null },
  ]) {
    const item = status(overrides);
    assert.equal(item.reachable, false);
    assert.equal(item.reason, "当前路径零到达");
  }
});

test("range matrices infer missing hand labels without changing immutable input rows", () => {
  const rows = [
    { combo: "KhAc", conditionalProbability: 0.7, equity: 0.6, evBb: 2 },
  ];
  const snapshot = structuredClone(rows);
  assert.equal(comboHand("KhAc"), "AKo");
  assert.equal(comboHand("KhAh"), "AKs");
  assert.equal(comboHand("AdAc"), "AA");
  const result = rangeResultRows(rows);
  assert.equal(result[0].hand, "AKo");
  assert.equal(result[0].allocation, null);
  assert.equal(result[0].actionEvBb, null);
  assert.equal(
    rangeClasses(rows).find((item) => item.hand === "AKo")!.probability,
    0.7,
  );
  assert.deepEqual(rows, snapshot);
});

test("Fisher equity cuts are disjoint at 30/50/75 and keep legacy saved filters", () => {
  assert.equal(matchesEquityFilter(0.299, "0-30"), true);
  assert.equal(matchesEquityFilter(0.3, "0-30"), false);
  assert.equal(matchesEquityFilter(0.3, "30-50"), true);
  assert.equal(matchesEquityFilter(0.5, "30-50"), false);
  assert.equal(matchesEquityFilter(0.5, "50-75"), true);
  assert.equal(matchesEquityFilter(0.75, "50-75"), false);
  assert.equal(matchesEquityFilter(1, "75-100"), true);
  assert.equal(matchesEquityFilter(0.26, "25-50"), true);
  assert.equal(matchesEquityFilter(null, "0-30"), false);
  assert.equal(matchesEquityFilter(null, "all"), true);
});

test("details buckets include 100%, preserve combo weights, and do not hide unknown mass", () => {
  const row = (combo: string, p: number | null, equity: number | null) => ({
    combo,
    conditionalProbability: p,
    equity,
    evBb: null,
  });
  const rows = [
    row("AcAd", 0.1, 0),
    row("KcKd", 0.4, 0.5),
    row("QcQd", 0.2, 1),
    row("JcJd", 0.3, null),
    row("TcTd", 0, 0.1),
  ];
  const b = equityStrategyBuckets(rows, 4);
  assert.deepEqual(b.groups, [[rows[0]], [], [rows[1]], [rows[2]]]);
  assert.equal(b.total, 1);
  assert.equal(b.known, 0.7);
  assert.equal(
    equityStrategyBuckets([...rows, row("9c9d", null, 0.2)], 4).total,
    null,
  );
  assert.throws(() => equityStrategyBuckets(rows, 0), RangeError);
});
