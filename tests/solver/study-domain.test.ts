import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";
import {
  classifyCombo,
  emptyNodeFilters,
  filterNodeRows,
} from "../../src/modules/analysis/hand-classification.ts";
import {
  chanceReportMean,
  reportRow,
  type ChanceReportRow,
} from "../../src/modules/analysis/chance-report.ts";

test("range parser: classes and exact suits preserve fractional weights; overlap, reversed duplicate and unsupported syntax fail atomically", () => {
  const range = parseRange("AA:37.125 AKs:0.001 AcKd:99.12345");
  assert.equal(Object.values(range).filter((v) => v === 3712.5).length, 6);
  const restored = parseRange(rangeText(range));
  for (const [combo, value] of Object.entries(range))
    assert(Math.abs(restored[combo] - value) < 1e-9);
  for (const text of [
    "AA,AcAd",
    "AcAd:10 AdAc:20",
    "AcAc",
    "AA+",
    "AA:",
    "AKs:101",
    "AKs:NaN",
    "AA:1e2",
    "AA:1:2",
    "TT-22",
  ])
    assert.throws(() => parseRange(text), /.*/, text);
});
test("fraction imports accept spaced weights and preserve percentage drafts on reload", () => {
  const input = "3h3c: 0.1649, AKs: 0.1, AcAd: 1, QQ, 2s2h: 0";
  const weights = parseRange(input, "fraction");
  const percent = parseRange("3c3h:16.49 AKs:10 AcAd:100 QQ 2s2h:0");
  assert.deepEqual(Object.keys(weights), Object.keys(percent));
  for (const [combo, value] of Object.entries(weights))
    assert(Math.abs(percent[combo] - value) < 1e-9);
  assert.equal(weights["3h3c"], 1649);
  assert.equal(weights.AsKs, 1000);
  assert.equal(weights.AdAc, 10000);
  assert.equal(parseRange(input).AsKs, 10);
  assert.equal(parseRange(input).AdAc, 100);
  const restored = parseRange(rangeText(weights));
  assert.equal(restored.AsKs, 1000);
  assert.equal(restored.AdAc, 10000);
  assert(Math.abs(restored["3h3c"] - 1649) < 1e-9);
  for (const invalid of [
    "AA: 1.01",
    "AA: 100",
    "AA: ",
    "AA: -0.1",
    "AA, AcAd: 0.5",
    "3d3c: 1, 3c3d: 0.1",
  ])
    assert.throws(() => parseRange(invalid, "fraction"), /范围/, invalid);
});
test("classification: best-five, wheel, two trips, blocked cards and overlapping draws are distinct from EQ", () => {
  assert.equal(
    classifyCombo("AcAd", ["Ah", "Kc", "Kd", "Kh", "2c"])?.made,
    "葫芦",
  );
  assert.equal(classifyCombo("Ac5d", ["2c", "3d", "4h"])?.made, "顺子");
  assert.equal(
    classifyCombo("JhTh", ["9h", "8h", "2c"])?.draws.join(),
    "同花听牌,顺子多出路听牌,两张高张",
  );
  assert.equal(classifyCombo("AcAd", ["Ac", "3d", "4h"]), null);
  assert.deepEqual(
    classifyCombo("JhTh", ["9h", "8h", "2c", "3s", "4d"])?.draws,
    [], // No draw tags survive the river, including the unmade-hand filter.
  );
  const rows = [
    { combo: "JhTh", equity: 0.1, allocation: [0.2, 0.8] },
    { combo: "AcAd", equity: 0.9, allocation: [1, 0] },
  ];
  const selected = filterNodeRows(rows, ["9h", "8h", "2c"], ["check", "bet"], {
    ...emptyNodeFilters,
    draws: ["同花听牌", "卡顺听牌"],
    suits: ["h"],
    actions: ["bet"],
    equity: "0-25",
  });
  assert.deepEqual(selected, [rows[0]]);
  assert.equal(
    selected[0],
    rows[0],
    "filter retains original weights and equity",
  );
});
test("chance reports: weighted conditional means require the complete positive-probability domain and never align actions by column", () => {
  const series = [
    {
      label: "OOP",
      rows: [
        {
          combo: "AcAd",
          conditionalProbability: 0.25,
          equity: 0.1,
          evBb: 1,
          allocation: [0.2, 0.8],
        },
        {
          combo: "QcQd",
          conditionalProbability: 0.75,
          equity: 0.9,
          evBb: 3,
          allocation: [0.8, 0.2],
        },
      ],
    },
    {
      label: "IP",
      rows: [
        {
          combo: "KcKd",
          conditionalProbability: 1,
          equity: 0.3,
          evBb: 7,
          allocation: null,
        },
      ],
    },
  ];
  const a = reportRow("2h", 0.2, series, ["check", "bet"], 0);
  assert.equal(a.ev0, 2.5);
  assert(Math.abs(a.actions[0].frequency! - 0.65) < 1e-12);
  const b: ChanceReportRow = { ...a, card: "3h", probability: 0.8, ev0: 5 };
  assert.equal(chanceReportMean([a, b], 2, "ev0"), 4.5);
  assert.equal(chanceReportMean([a], 2, "ev0"), null);
  assert.equal(chanceReportMean([a, { ...b, ev0: null }], 2, "ev0"), null);
  assert.equal(chanceReportMean([a, { ...b, status: "失败" }], 2, "ev0"), null);
});

test("made-hand refinements separate public-board hands and exact pocket contributions", () => {
  const board = ["Qs", "Qh", "Js"];
  assert.equal(classifyCombo("QdKc", board)?.detail, "明三条");
  assert.equal(classifyCombo("AcKd", board)?.detail, "公牌对");
  assert.equal(classifyCombo("QdQh", ["As", "Qh", "Jd"]), null);
  assert.equal(classifyCombo("QdQc", ["As", "Qh", "Jd"])?.detail, "暗三条");
  assert.equal(classifyCombo("AcKd", ["Qs", "Qh", "Qd"])?.detail, "公牌三条");
  assert.equal(classifyCombo("AcAd", ["Js", "8h", "2d"])?.detail, "口袋超对");
  assert.equal(classifyCombo("AcJd", ["Js", "8h", "2d"])?.detail, "顶对");
  const a = { combo: "QdKc", equity: 0.8, allocation: [1] };
  const b = { combo: "AcKd", equity: 0.1, allocation: [1] };
  assert.deepEqual(
    filterNodeRows([a, b], board, ["Check"], {
      ...emptyNodeFilters,
      madeDetail: ["明三条"],
    }),
    [a],
  );
  assert.deepEqual(
    filterNodeRows([a, b], board, ["Check"], {
      ...emptyNodeFilters,
      madeDetail: ["明三条"],
      made: ["一对"],
    }),
    [a, b],
  );
});
