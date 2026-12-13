import assert from "node:assert/strict";
import { test } from "node:test";
import {
  maxStrategyWeight,
  preferredStrategyHeight,
  strategyHeightView,
  strategyHeightForSubset,
  strategyHeightFraction as height,
} from "../../src/modules/analysis/strategy-range-height";

test("strategy display keeps a rare positive entry rare", () => {
  assert.equal(height("range", 0.0001, 1, true), 0.0001);
  assert.equal(height("range", 1, 1, true), 1);
  assert.equal(height("full", 0.0001, 1, true), 1);
  assert.equal(height("full", 0, 1, true), 0);
  assert.equal(height("full", 1, 1, false), 0);
  assert.equal(height("full", null, 1, true), 1);
});
test("relative divide changes only a fill fraction, conservatively when unknown", () => {
  const maximum = maxStrategyWeight([
    0.0261,
    0.1064,
    0.0001,
    null,
    undefined,
    NaN,
    2,
    -1,
  ]);
  assert.equal(maximum, 0.1064);
  assert.equal(height("normalized", 0.0261, maximum, true), 0.0261 / maximum);
  assert.equal(height("normalized", maximum, maximum, true), 1);
  assert.equal(height("normalized", null, maximum, true), 0);
  assert.equal(height("normalized", 0.0261, 0, true), 0);
});
test("river height uses legal class denominator, leaves blocked rows out, and preserves group anchor", () => {
  const board = ["8h", "7d", "2c", "Qh", "Ac"];
  const rows = [
    { combo: "AhAd", ownReachWeight: 0.9 },
    { combo: "AcAd", ownReachWeight: 1 },
    { combo: "As3d", ownReachWeight: 0.0009 },
  ];
  const view = strategyHeightView("normalized", rows, board);
  assert.equal(view.entry?.AA, 0.3);
  assert.equal(view.comboMaximum, 0.9);
  assert.equal(view.classMaximum, 0.3);
  assert.equal(view.entry?.A3o, 0.0009 / 9);
  const group = strategyHeightForSubset(view, [rows[2]], board);
  assert.equal(group?.entry?.AA, 0);
  assert.equal(group?.entry?.A3o, 0.0009 / 9);
  assert.equal(group?.classMaximum, 0.3);
  assert.equal(
    height("normalized", group?.entry?.A3o, view.classMaximum, true),
    0.0009 / 9 / 0.3,
  );
});
test("missing or duplicated runtime own-reach never pretends to be known", () => {
  const board = ["8h", "7d", "2c"];
  assert.equal(
    strategyHeightView("range", [{ combo: "AsAd" }], board).mode,
    "full",
  );
  assert.equal(
    strategyHeightView(
      "range",
      [
        { combo: "AsAd", ownReachWeight: 0.2 },
        { combo: "AdAs", ownReachWeight: 0.2 },
      ],
      board,
    ).entry,
    undefined,
  );
});

test("fresh and invalid preferences default to normalized; explicit modes win", () => {
  assert.equal(preferredStrategyHeight(null), "normalized");
  assert.equal(preferredStrategyHeight("invalid"), "normalized");
  assert.equal(preferredStrategyHeight("normalized"), "normalized");
  assert.equal(preferredStrategyHeight("range"), "range");
  assert.equal(preferredStrategyHeight("full"), "full");
  const unavailable = strategyHeightView(preferredStrategyHeight(null), [
    { combo: "AsAd" },
  ], ["8h", "7d", "2c"]);
  assert.equal(unavailable.mode, "full");
  assert.equal(unavailable.entry, undefined);
});
