import { test } from "node:test";
import assert from "node:assert/strict";
import { actionLineReach } from "../../src/modules/analysis/action-line-reach.ts";
const classes = (aa: number | null, ak: number | null, kq: number | null) => ({
  classes: [
    { hand: "AA", probability: aa },
    { hand: "AKs", probability: ak },
    { hand: "KQs", probability: kq },
  ],
});
test("given class, reach includes all observed choices on the path", () => {
  const root = classes(0.25, 0.75, 0);
  const current = classes(0.5, 0.5, 0);
  const reach = actionLineReach(root, current, [0.5, 0.4]);
  assert.equal(reach.AA, 0.4);
  assert.ok(Math.abs(reach.AKs! - 2 / 15) < 1e-12);
  assert.equal(reach.KQs, null);
  assert.ok(Math.abs(reach.AA! * 0.25 + reach.AKs! * 0.75 - 0.2) < 1e-12);
});
test("empty path is certain; zero and unknown paths are different", () => {
  const root = classes(0.25, 0.75, 0),
    unknown = classes(null, null, null);
  assert.equal(actionLineReach(root, root, []).AA, 1);
  assert.equal(actionLineReach(root, unknown, [0]).AA, 0);
  assert.equal(actionLineReach(root, unknown, [null]).AA, null);
  assert.equal(actionLineReach(root, classes(0.9, 0.1, 0), [0.9]).AA, null);
});
