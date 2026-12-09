import assert from "node:assert/strict";
import { test } from "node:test";
import { attributeFixedAction } from "../../src/modules/analysis/hu-action-attribution.ts";
import type { HuAttribution } from "../../src/modules/analysis/HuAttributionView.tsx";
import type { ResultRow } from "../../src/modules/analysis/ResultViews.tsx";

const solution = { id: "fixed", contentHash: "hash" };
const hero = {
  combo: "AcAd",
  hand: "AA",
  conditionalProbability: 0.5,
  allocation: [0.8, 0.2],
  actionEvBb: [2, 4],
  equity: 1,
  evBb: 2.4,
  availability: "available",
} satisfies ResultRow;
const child: HuAttribution = {
  solution,
  player: 0,
  visitedNodes: 3,
  limit: 16,
  unit: "bb",
  rows: [
    {
      combo: "AdAc",
      coverage: "available",
      totalEv: 5,
      nodeEv: 5,
      probabilities: [0, 0.5, 0, 0.5, 0, 0],
      contributions: [0, 1.5, 0, 3.5, 0, 0],
    },
  ],
};
test("conditional bet reclassifies downstream showdown and subtracts stake once", () => {
  const result = attributeFixedAction({
    rootRows: [hero],
    action: "Bet(100)",
    actionIndex: 1,
    p: 0,
    solution,
    limit: 16,
    child,
    terminal: false,
    committedBb: 1,
  });
  assert.deepEqual(result.conditional, {
    action: "Bet(100)",
    reachByCombo: { AcAd: 0.1 },
  });
  assert.deepEqual(result.rows[0], {
    combo: "AcAd",
    coverage: "available",
    probabilities: [0, 0.5, 0, 0, 0, 0.5],
    contributions: [0, 1, 0, 0, 0, 3],
    totalEv: 4,
    nodeEv: 4,
  });
  assert.throws(
    () =>
      attributeFixedAction({
        rootRows: [hero],
        action: "Bet(100)",
        actionIndex: 1,
        p: 0,
        solution,
        limit: 16,
        child,
        terminal: false,
        committedBb: 2,
      }),
    /守恒/,
  );
});
test("confirmed terminal call is a single passive showdown, zero mixes are not counted", () => {
  const result = attributeFixedAction({
    rootRows: [hero, { ...hero, combo: "KdKc", allocation: [1, 0] }],
    action: "Call",
    actionIndex: 1,
    p: 0,
    solution,
    limit: 16,
    terminal: true,
    committedBb: 0,
  });
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.rows[0].probabilities, [0, 0, 0, 0, 1, 0]);
});
