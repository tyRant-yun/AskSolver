import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionColor,
  actionPaint,
  actionDisplayOrder,
} from "../../src/modules/analysis/action-colors.ts";
test("wager segments lead; check, limp and call share green without sharing action indices", () => {
  const actions = [
    "Fold",
    "Raise(900)",
    "Limp",
    "Call",
    "Bet(200)",
    "AllIn",
    "Check",
  ];
  assert.deepEqual(
    actionDisplayOrder(actions).map((a) => a.index),
    [4, 1, 5, 2, 6, 3, 0],
  );
  assert.equal(actionColor("Limp", actions), actionColor("Check", actions));
  assert.equal(actionColor("Call", actions), actionColor("Check", actions));
  assert.equal(actionColor("Fold", actions), "#286fad");
  assert.notEqual(actionColor("Fold", actions), actionColor("Check", actions));
  assert.deepEqual(actions, [
    "Fold",
    "Raise(900)",
    "Limp",
    "Call",
    "Bet(200)",
    "AllIn",
    "Check",
  ]);
});

test("semantic paint retains wager tiers, fold and shove without changing action indices", () => {
  const menu = [
    "Check",
    "Limp",
    "Call",
    "Fold",
    "Bet(200)",
    "Bet(500)",
    "Bet(1000)",
    "AllIn(2500)",
  ];
  assert.equal(actionPaint("Limp", menu), actionPaint("Check", menu));
  assert.match(actionPaint("Bet(200)", menu), /^var\(--hu-action-wager-small/);
  assert.match(actionPaint("Bet(500)", menu), /^color-mix\(in oklch,/);
  assert.match(actionPaint("Bet(1000)", menu), /^var\(--hu-action-wager-large/);
  assert.match(actionPaint("AllIn(2500)", menu), /^var\(--hu-action-allin/);
  assert.match(actionPaint("Call", menu), /^var\(--hu-action-call/);
  assert.match(actionPaint("Fold", menu), /^var\(--hu-action-fold/);
  assert.deepEqual(
    actionDisplayOrder(menu).map((x) => x.index),
    [4, 5, 6, 7, 0, 1, 2, 3],
  );
});
