import assert from "node:assert/strict";
import test from "node:test";
import {
  allCombos,
  handClasses,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import {
  generateRange,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model.ts";
import {
  editSlot,
  validateRanges,
} from "../../src/modules/analysis/studio-line.ts";
import {
  sixSeats,
  transfer,
} from "../../src/modules/analysis/studio-session.ts";
import { prepareTuning } from "../../src/modules/analysis/studio-adjustment.ts";
import {
  editConditional,
  emptyLine,
  profileAllocation,
  profileEntries,
  profileExample,
  type ProfileShape,
} from "../../src/modules/analysis/range-studio-profile.ts";

const sizes = { stack: "100", open: "2.5", three: "10", four: "24" };
const context = { slot: "open" as const, sizes };
const deck = Object.fromEntries(allCombos.map((c) => [c, 10000]));
const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-8, a + " != " + b);
const mean = (w: RangeWeights, label: string) => {
  const hand = handClasses.find((h) => h.label === label)!;
  return (
    hand.combos.reduce((s, c) => s + (w[c] ?? 0), 0) /
    hand.combos.length /
    10000
  );
};
function allocate(
  shape: ProfileShape,
  percent: number,
  capacity = deck,
  parentMass = 1326,
  basis: "deck" | "parent" = "deck",
) {
  return profileAllocation({
    shape,
    context,
    capacity,
    parentMass,
    basis,
    percent,
  });
}

test("profile uses independent hand onsets and mixed growth; tight linear retains feasible AA", () => {
  const one = allocate("linear", 1).weights,
    two = allocate("linear", 2).weights;
  assert.equal(mean(one, "AA"), 1);
  assert.ok(mean(one, "KK") > mean(one, "AKs") && mean(one, "KK") < 1);
  assert.ok(mean(two, "JJ") > mean(two, "TT") && mean(two, "TT") > 0);
  const six = allocate("linear", 6).weights;
  assert.notEqual(mean(six, "KQs"), mean(six, "KJs"));
  const a = allocate("linear", 11).weights,
    b = allocate("linear", 12).weights;
  close(weightedCombos(a), 145.86);
  close(weightedCombos(b), 159.12);
  assert.ok(
    handClasses.filter(
      (h) =>
        mean(a, h.label) > 0 &&
        mean(b, h.label) < 1 &&
        mean(b, h.label) > mean(a, h.label),
    ).length >= 5,
  );
  const tuned = prepareTuning(a, deck)(12);
  close(weightedCombos(tuned), 159.12);
  assert.deepEqual(Object.keys(tuned).sort(), Object.keys(a).sort());
  const extreme = allocate("linear", 0.1).weights;
  close(weightedCombos(extreme), 1.326);
  assert.ok(mean(extreme, "AA") < 1);
});

test("polar parameter seeds distinguish value and bluff candidates without a universal tail quota", () => {
  const polar = allocate("polar", 2).weights,
    linear = allocate("linear", 2).weights;
  assert.ok(
    mean(polar, "AA") === 1 && mean(polar, "QQ") > 0 && mean(polar, "AKs") > 0,
  );
  assert.ok(mean(polar, "A5s") > mean(linear, "A5s") && mean(polar, "A5s") < 1);
  assert.ok(mean(polar, "A5s") > mean(polar, "AJo"));
  const defense = allocate("condensed", 12).weights;
  assert.ok(mean(defense, "AA") < mean(allocate("linear", 12).weights, "AA"));
  assert.ok(mean(defense, "KQs") > mean(defense, "AA"));
  const early = profileEntries("polar", { ...context, pair: ["UTG", "BB"] });
  const late = profileEntries("polar", { ...context, pair: ["BTN", "BB"] });
  assert.notEqual(
    early.find((p) => p.hand.label === "A5s")?.onset,
    late.find((p) => p.hand.label === "A5s")?.onset,
  );
  const custom = profileAllocation({
    shape: "linear",
    context,
    capacity: deck,
    parentMass: 1326,
    basis: "deck",
    percent: 2,
    overrides: { QQ: { onset: 0, width: 0.1 } },
  });
  assert.equal(mean(custom.weights, "QQ"), 1);
  close(custom.achieved, 26.52);
});

test("source capacity is solved before allocation and endpoints preserve tiny suit weights", () => {
  const source = Object.fromEntries(
    handClasses
      .filter((h) => ["QQ", "JJ", "TT", "99"].includes(h.label))
      .flatMap((h) => h.combos.map((c) => [c, 10000])),
  );
  const available = weightedCombos(source);
  close(available, 24);
  const res = allocate("linear", 1, source, 24);
  close(res.achieved, 13.26);
  assert.ok(Object.keys(res.weights).every((c) => c in source));
  assert.throws(() => allocate("linear", 2, source, 24), /capacity/);
  close(allocate("linear", 55.25, source, 24, "parent").achieved, 13.26);
  const suit = { AsAh: 123.456, AdAc: 7890.12, KsKh: 0.00001 };
  assert.deepEqual(
    allocate("polar", 100, suit, weightedCombos(suit), "parent").weights,
    suit,
  );
  const half = allocate(
    "polar",
    50,
    suit,
    weightedCombos(suit),
    "parent",
  ).weights;
  close(half.AsAh / suit.AsAh, half.AdAc / suit.AdAc);
  assert.deepEqual(
    allocate("linear", 0, suit, weightedCombos(suit), "parent").weights,
    {},
  );
});

test("continuous monotone bisection, mass conservation, bounds, stable order and weighted crop", () => {
  const cap = Object.fromEntries(
    allCombos.map((c, i) => [c, (i * 7919) % 10001]).filter(([, w]) => w !== 0),
  ) as RangeWeights;
  const parentMass = weightedCombos(cap);
  for (const shape of ["linear", "polar", "condensed"] as const) {
    let prev: RangeWeights = {};
    for (const p of [
      0, 0.001, 0.2, 1, 1.1, 1.5, 2, 11, 12, 25, 25.01, 50, 75, 99.99, 100,
    ]) {
      const { weights, achieved } = allocate(
        shape,
        p,
        cap,
        parentMass,
        "parent",
      );
      close(achieved, (parentMass * p) / 100);
      for (const c of allCombos) {
        assert.ok((weights[c] ?? 0) <= (cap[c] ?? 0));
        assert.ok((weights[c] ?? 0) >= (prev[c] ?? 0) - 1e-8);
      }
      assert.deepEqual(
        weights,
        allocate(shape, p, { ...cap }, parentMass, "parent").weights,
      );
      prev = weights;
    }
    const raw = allocate(shape, 12, cap, parentMass, "parent").weights;
    const crop = generateRange("band", 63, raw, 11);
    close(weightedCombos(crop), weightedCombos(raw) * 0.52);
    for (const c of Object.keys(crop)) assert.ok(crop[c] <= raw[c]);
    assert.deepEqual(generateRange("band", 100, raw, 0), raw);
  }
});

test("conditional edit and absolute edit are different, both preserve sibling caps", () => {
  const r = emptyLine();
  r.open = { AsAh: 5000, AdAc: 3000 };
  r.defend = { AsAh: 2500, AdAc: 2000 };
  r.four = { AsAh: 1000, AdAc: 1000 };
  const desired = { AsAh: 8000, AdAc: 9000, KsKh: 5000 };
  const absolute = editSlot(r, "open", desired);
  const conditional = editConditional(r, "open", desired);
  assert.equal(absolute.defend.AsAh, 2500);
  assert.equal(conditional.defend.AsAh, 4000);
  assert.equal(conditional.four.AsAh, 1600);
  assert.equal(conditional.defend.AdAc, 6000);
  assert.equal(conditional.four.AdAc, 3000);
  assert.equal(conditional.defend.KsKh, undefined);
  validateRanges(conditional);
  const lower = editConditional(conditional, "open", {
    AsAh: 1267,
    AdAc: 4128,
  });
  close(lower.defend.AsAh / 1267, 0.5);
  close(lower.defend.AdAc / 4128, 2 / 3);
});

test("explicit heuristic example closes all current paths with legal 2-player handoff and no stale assumptions", () => {
  const pairs = [
    undefined,
    ...sixSeats.flatMap((a, i) =>
      sixSeats.slice(i + 1).map((b) => [a, b] as [typeof a, typeof b]),
    ),
  ];
  for (const pair of pairs) {
    const ranges = profileExample(pair, sizes);
    validateRanges(ranges);
    for (const end of ["call", "defend", "last"] as const) {
      const draft = transfer(
        { pair, sizes, ranges, anchors: {}, slot: "open" },
        end,
      );
      assert.ok(draft.oop && draft.ip);
      assert.ok(Number(draft.pot) > 0 && Number(draft.stack) > 0);
      assert.equal(
        JSON.parse(draft.preflopTableContext).table,
        pair ? "6max" : "hu",
      );
      assert.equal(JSON.parse(draft.preflopTableContext).seats.length, 2);
    }
  }
  assert.throws(() => profileExample(undefined, { ...sizes, four: "5" }));
});
