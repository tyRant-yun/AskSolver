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

test("physical combo values survive canonicalization and class weighting unchanged", async () => {
  const { postflopActionLineReachDetail, postflopLineReachFromInputs } = await import("../../src/modules/analysis/postflop-line-reach.ts");
  const detail = postflopActionLineReachDetail([our,opp],flop,
    [h("AhAs",.15,.15),h("AcAd",.45,.45)],turn,0);
  assert.equal(detail.combos.AhAs.status,"available");
  assert.equal(detail.combos.AcAd.status,"available");
  assert.ok(Math.abs(detail.combos.AhAs.probability!-.3)<1e-12);
  assert.ok(Math.abs(detail.combos.AcAd.probability!-(.45/.7))<1e-12);
  assert.ok(Math.abs(detail.classes.AA!-.5)<1e-12);
  const source=postflopLineReachFromInputs([
    {combo:"KsQh", numerator:.01, denominator:.1},
    {combo:"KhQs", numerator:0, denominator:.9},
    {combo:"KdQc", numerator:2, denominator:1},
    {combo:"KcQd", numerator:0, denominator:0}
  ]);
  assert.ok(Math.abs(source.combos.KsQh.probability!-.1)<1e-12 || Math.abs(source.combos.QhKs.probability!-.1)<1e-12);
  assert.equal(source.combos.KhQs.status,"available");
  assert.equal(source.combos.KhQs.probability,0);
  assert.equal(source.combos.KdQc.status,"unknown");
  assert.equal(source.combos.KcQd.status,"no-denominator");
  assert.equal(source.classes.KQo,null);
  assert.throws(()=>postflopLineReachFromInputs([{combo:"KsQh",numerator:.1,denominator:1},{combo:"QhKs",numerator:.1,denominator:1}]),/duplicate/);
});
