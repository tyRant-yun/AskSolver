import assert from "node:assert/strict";
import { test } from "node:test";
import { strengthComparisonGroups } from "../../src/modules/analysis/strength-comparison.ts";
const board = ["8h", "7h", "2c", "3d"];
const rows = [
  { combo: "Th9h", conditionalProbability: 0.2 },
  { combo: "Ah2h", conditionalProbability: 0.3 },
  { combo: "JsJc", conditionalProbability: 0.5 },
].map((r) => ({ ...r, equity: null, evBb: null }));
test("made hands and overlapping draws each use the whole range denominator", () => {
  const g = strengthComparisonGroups(rows, board);
  assert.equal(g.total, 1);
  assert.deepEqual(
    g.made.get("一对")?.map((x) => x.combo),
    ["Ah2h", "JsJc"],
  );
  assert.deepEqual(
    g.draws.get("同花听牌")?.map((x) => x.combo),
    ["Th9h", "Ah2h"],
  );
  assert.deepEqual(
    g.draws.get("顺子多出路听牌")?.map((x) => x.combo),
    ["Th9h"],
  );
  assert.deepEqual(
    g.draws.get("任意直接听牌")?.map((x) => x.combo),
    ["Th9h", "Ah2h"],
  );
});
test("river has no active draws, missing probability does not generate a zero percent denominator", () => {
  assert.equal(strengthComparisonGroups(rows, [...board, "6s"]).draws.size, 0);
  assert.equal(
    strengthComparisonGroups(
      [{ ...rows[0], conditionalProbability: null }],
      board,
    ).total,
    null,
  );
});
test("backdoors and overcards stay visible without inflating the direct draw union", () => {
  const g = strengthComparisonGroups(
    [
      { ...rows[0], combo: "AhKs", conditionalProbability: 0.5 },
      { ...rows[1], combo: "Ts6s", conditionalProbability: 0.5 },
    ],
    board.slice(0, 3),
  );
  assert.deepEqual(
    g.draws.get("单手牌后门同花")?.map((row) => row.combo),
    ["AhKs"],
  );
  assert.deepEqual(
    g.draws.get("两张高张")?.map((row) => row.combo),
    ["AhKs"],
  );
  assert.deepEqual(
    g.draws.get("任意直接听牌")?.map((row) => row.combo),
    ["Ts6s"],
  );
  assert.equal(g.draws.has("无直接听牌"), false);
});
