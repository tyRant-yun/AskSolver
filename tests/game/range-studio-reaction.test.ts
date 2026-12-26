import assert from "node:assert/strict";
import test from "node:test";
import {
  allCombos,
  handClasses,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import {
  commitReactionSplit,
  continuingRange,
  emptyLine,
  profileAllocation,
  reactionAllocation,
} from "../../src/modules/analysis/range-studio-profile.ts";
const sizes = { stack: "100", open: "2.5", three: "10", four: "24" };
const context = { slot: "defend" as const, sizes };
const deck = Object.fromEntries(allCombos.map((c) => [c, 10000]));
const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8, a + " != " + b);
function check(source: RangeWeights, call: RangeWeights, raise: RangeWeights) {
  for (const c of allCombos) {
    const cap = source[c] ?? 0,
      a = call[c] ?? 0,
      b = raise[c] ?? 0;
    assert.ok(a >= 0 && b >= 0 && a <= cap && b <= cap);
    close(a + b, cap);
  }
  close(weightedCombos(source), weightedCombos(call) + weightedCombos(raise));
}
function model(
  source: RangeWeights,
  pct: number,
  shape: "linear" | "polar" = "polar",
  basis: "source" | "deck" = "deck",
  slowplay = 20,
) {
  return reactionAllocation({
    source,
    context,
    shape,
    basis,
    percent: pct,
    premiumSlowplayPct: slowplay,
  });
}
test("AA path separates incoming, continue, raise, call and fold without inventing a frequency", () => {
  const r = emptyLine();
  r.open = { AsAh: 8000 };
  r.defend = { AsAh: 4000 };
  const source = continuingRange(r, "defend")!;
  assert.equal(source.AsAh, 4000);
  const split = model(source, 75, "linear", "source");
  const next = commitReactionSplit(r, "defend", split, false);
  close(next.four.AsAh, 3000);
  close(next.defend.AsAh, 1000);
  close(next.open.AsAh - next.defend.AsAh - next.four.AsAh, 4000);
  const alternate = commitReactionSplit(
    next,
    "four",
    model(source, 25, "polar", "source"),
    false,
  );
  close(alternate.defend.AsAh, 3000);
  close(alternate.four.AsAh, 1000);
  close(
    alternate.open.AsAh - alternate.defend.AsAh - alternate.four.AsAh,
    4000,
  );
  assert.deepEqual(continuingRange(alternate, "defend"), source);
});
test("12% continuing range splits 1% or 2% deck reaction with many simultaneous frequency changes", () => {
  const source = profileAllocation({
    shape: "linear",
    context,
    capacity: deck,
    parentMass: 1326,
    basis: "deck",
    percent: 12,
  }).weights;
  close(weightedCombos(source), 159.12);
  const one = model(source, 1, "linear"),
    two = model(source, 2, "polar");
  close(one.raiseMass, 13.26);
  close(one.callMass, 145.86);
  close(two.raiseMass, 26.52);
  close(two.callMass, 132.6);
  for (const split of [one, two]) {
    check(source, split.call, split.raise);
    assert.deepEqual(
      Object.keys(split.call).sort(),
      Object.keys(source).sort(),
    );
    assert.ok(Object.keys(split.raise).length > 100);
    assert.ok(split.call.AsAh >= source.AsAh * 0.2);
  }
  const tight = profileAllocation({
    shape: "linear",
    context,
    capacity: deck,
    parentMass: 1326,
    basis: "deck",
    percent: 1,
  }).weights;
  const cut = model(tight, 0.2, "linear");
  close(cut.callMass, 10.608);
  close(cut.raiseMass, 2.652);
  assert.deepEqual(Object.keys(cut.call).sort(), Object.keys(tight).sort());
});
test("polar reaction prioritizes suitable blockers over medium hands, slowplay and suit override remain explicit", () => {
  const source = {
    AsAh: 8000,
    AdAc: 2500,
    As5s: 7500,
    Ad5d: 2000,
    AsJo: 5000,
  } as RangeWeights;
  // Canonical combos are specific suit IDs; build valid AJo from domain.
  delete source.AsJo;
  for (const c of handClasses.find((h) => h.label === "AJo")!.combos)
    source[c] = 2500;
  const polar = model(source, 33, "polar", "source");
  const linear = model(source, 33, "linear", "source");
  assert.ok(
    polar.raise.As5s / source.As5s >
      polar.raise[handClasses.find((h) => h.label === "AJo")!.combos[0]] / 2500,
  );
  assert.ok(polar.raise.As5s / source.As5s > linear.raise.As5s / source.As5s);
  close(polar.raise.AsAh / source.AsAh, polar.raise.AdAc / source.AdAc);
  close(polar.call.As5s / source.As5s, polar.call.Ad5d / source.Ad5d);
  const customized = reactionAllocation({
    source,
    context,
    shape: "polar",
    basis: "source",
    percent: 33,
    premiumSlowplayPct: 20,
    overrides: { A5s: { onset: 80, width: 20 } },
    individualSlowplay: { AA: 100 },
  });
  assert.equal(customized.raise.AsAh, undefined);
  assert.equal(customized.call.AsAh, source.AsAh);
  assert.ok(customized.raise.As5s < polar.raise.As5s);
  check(source, customized.call, customized.raise);
});
test("fixed source complements are monotone, stable, and fail closed on capacity", () => {
  const source = Object.fromEntries(
    allCombos.map((c, i) => [c, (i * 7919) % 10001]).filter(([, w]) => w !== 0),
  ) as RangeWeights;
  for (const shape of ["linear", "polar"] as const) {
    let prev = model(source, 0, shape, "source");
    assert.deepEqual(prev.call, source);
    for (const pct of [0.01, 0.2, 1, 2, 11, 12, 25, 50, 75]) {
      const next = model(source, pct, shape, "source");
      check(source, next.call, next.raise);
      close(next.raiseMass, (weightedCombos(source) * pct) / 100);
      for (const c of Object.keys(source)) {
        assert.ok((next.raise[c] ?? 0) >= (prev.raise[c] ?? 0) - 1e-9);
        assert.ok((next.call[c] ?? 0) <= (prev.call[c] ?? 0) + 1e-9);
      }
      assert.deepEqual(next, model(source, pct, shape, "source"));
      prev = next;
    }
    assert.throws(() => model(source, 100, shape, "source"), /capacity/);
    const all = model(source, 100, shape, "source", 0);
    assert.deepEqual(all.raise, source);
    assert.deepEqual(all.call, {});
  }
  const r = emptyLine();
  r.open = { AsAh: 4000 };
  assert.throws(() =>
    commitReactionSplit(
      r,
      "defend",
      model({ AsAh: 5000 }, 10, "linear", "source"),
      false,
    ),
  );
});
test("call and 3bet split updates downstream own reach once, absolute versus conditional", () => {
  const r = emptyLine();
  r.call = { AsAh: 4000 };
  r.three = { AsAh: 4000 };
  r.last = { AsAh: 2000 };
  const source = continuingRange(r, "call")!;
  const split = model(source, 25, "linear", "source");
  const absolute = commitReactionSplit(r, "call", split, false);
  const conditional = commitReactionSplit(r, "call", split, true);
  close(absolute.three.AsAh, 2000);
  close(absolute.call.AsAh, 6000);
  close(absolute.last.AsAh, 2000);
  close(conditional.last.AsAh, 1000);
  assert.deepEqual(continuingRange(conditional, "call"), source);
});
