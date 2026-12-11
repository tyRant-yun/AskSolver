import assert from "node:assert/strict";
import { test } from "node:test";
import { postflopActionLineReach } from "../../src/modules/analysis/postflop-line-reach.ts";
const flop = ["8h", "7d", "2c"],
  turn = [...flop, "6d"];
const h = (combo: string, ownReachWeight: number, compatibleMass: number) => ({
  combo,
  ownReachWeight,
  compatibleMass,
});
const our = [h("AsAh", 0.5, 0.8), h("AdAc", 0.5, 1)];
const opp = [h("KsKh", 1, 1), h("AsQd", 0.4, 0.2), h("6dJc", 0.6, 0.6)];
test("known future card conditions the denominator, not a chance probability multiplier", () => {
  const result = postflopActionLineReach(
    [our, opp],
    flop,
    [h("AhAs", 0.15, 0.15), h("AcAd", 0.45, 0.45)],
    turn,
    0,
  );
  assert.ok(Math.abs(result.AA! - 0.5) < 1e-12);
});
test("identity, missing combos and impossible mass fail closed", () => {
  assert.equal(postflopActionLineReach([our, opp], flop, our, flop, 0).AA, 1);
  assert.equal(
    postflopActionLineReach([our, opp], flop, [our[0]], flop, 0).AA,
    null,
  );
  assert.equal(
    postflopActionLineReach(
      [our, opp],
      flop,
      [h("AsAh", 0.5, 5), our[1]],
      flop,
      0,
    ).AA,
    null,
  );
  assert.throws(
    () => postflopActionLineReach([our, opp], flop, our, ["9d", ...turn], 0),
    /牌面/,
  );
});
