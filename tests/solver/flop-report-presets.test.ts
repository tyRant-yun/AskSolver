import assert from "node:assert/strict";
import { test } from "node:test";
import { selectFlopPreset } from "../../src/modules/analysis/flop-report-presets.ts";
const a = { solution: { id: "a" }, board: ["Ac", "5d", "7s"], coverage: 0.12 };
const b = { solution: { id: "b" }, board: ["As", "8d", "Jc"], coverage: 0.11 };
const c = { solution: { id: "c" }, board: ["8h", "8s", "4s"], coverage: 0.05 };
const d = { solution: { id: "d" }, board: ["4c", "4s", "4d"], coverage: 0.01 };
const sources = [
  d,
  a,
  b,
  c,
  { ...a, solution: { id: "duplicate" }, coverage: 0.1 },
];
test("flop presets never choose unavailable cards, use coverage or diversify by texture", () => {
  assert.deepEqual(selectFlopPreset(sources, "coverage", 3, a.board), [
    "a",
    "b",
    "c",
  ]);
  assert.deepEqual(selectFlopPreset(sources, "texture", 3, a.board), [
    "a",
    "c",
    "d",
  ]);
  assert.deepEqual(selectFlopPreset(sources, "similar", 2, b.board), [
    "b",
    "a",
  ]);
  assert.deepEqual(selectFlopPreset(sources, "similar", 0, b.board), []);
});
