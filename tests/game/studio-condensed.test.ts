import test from "node:test";
import assert from "node:assert/strict";
import {
  allCombos,
  handByCombo,
  handClasses,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import {
  automaticDecision,
  profileAllocation,
  commitReactionSplit,
  condensedFront,
  type AutomaticTarget,
  type ProfileContext,
} from "../../src/modules/analysis/range-studio-profile.ts";
import {
  blankStudio,
  parseStudio,
  studioFileText,
  readStudioFile,
} from "../../src/modules/analysis/studio-session.ts";
import { rememberTargets } from "../../src/modules/analysis/studio-automatic.ts";
import {
  automaticSchema,
  studioModelContext,
  profilePreferenceKey,
} from "../../src/modules/analysis/studio-profile-settings.ts";
import { priceForNode } from "../../src/modules/analysis/studio-generator.ts";
import { jointStage } from "../../src/modules/analysis/studio-joint-model.ts";
import { responseTerms } from "../../src/modules/analysis/studio-response-price.ts";
import { capacity } from "../../src/modules/analysis/studio-line.ts";
import {
  condensedBudget,
  isFrontHand,
  totalPercent,
  type CondensedSource,
} from "../../src/modules/analysis/studio-condensed.ts";

const context: ProfileContext = {
  pair: ["BTN", "BB"],
  slot: "call",
  sizes: { stack: "100", open: "2.5", three: "10", four: "24" },
};
const deck: RangeWeights = Object.fromEntries(allCombos.map((c) => [c, 10000]));
const suited = (label: string) =>
  handClasses.find((h) => h.label === label)!.combos;
const [a, b, d] = suited("AA");
const [j, k] = suited("JJ");
const raise: AutomaticTarget = { shape: "polar", basis: "deck", percent: 10 };
test("HU pricing keeps BB first postflop, excludes folded blinds and never selects a trained six-seat menu", () => {
  const hu: ProfileContext = { ...context, pair: undefined };
  const ring: ProfileContext = { ...context, pair: ["SB", "BB"] };
  const price = (c: ProfileContext) =>
    priceForNode(studioModelContext(c, true), c);
  const huCall = price(hu);
  assert.deepEqual(huCall, {
    invested: 100,
    callTo: 250,
    minimum: 400,
    raiseTo: 1000,
    dead: 0,
    stack: 10000,
    oop: true,
  });
  assert.equal(responseTerms(huCall).odds, 1.5 / 5);
  assert.equal(responseTerms(price(context)).odds, 1.5 / 5.5);
  assert.equal(price(ring).oop, false);
  assert.equal(price({ ...hu, slot: "defend" }).oop, false);
  assert.equal(price({ ...ring, slot: "defend" }).oop, true);
  assert.equal(responseTerms(price({ ...hu, slot: "defend" })).odds, 7.5 / 20);
  assert.notEqual(
    profilePreferenceKey(hu, "condensed"),
    profilePreferenceKey(ring, "condensed"),
  );
  assert.equal(jointStage(studioModelContext(hu, true)), undefined);
  assert.equal(jointStage(studioModelContext(context, true)), "facing-open");
  const sizes = { ...context.sizes, open: "3", three: "9", four: "20.7" };
  assert.equal(
    jointStage(studioModelContext({ ...hu, sizes }, true)),
    undefined,
  );
  assert.equal(
    jointStage(studioModelContext({ ...ring, sizes }, true)),
    "facing-open",
  );
  assert.equal(
    jointStage(
      studioModelContext({ ...ring, sizes: { ...sizes, stack: "99" } }, true),
    ),
    undefined,
  );
  assert.throws(
    () => studioModelContext({ ...context, table: "hu" }),
    /context/,
  );
});
function target(
  s: CondensedSource,
  frontPct: number,
  backCombos: number,
  frontByHand?: Record<string, number>,
): AutomaticTarget {
  const budget = condensedBudget(s, { frontPct, frontByHand });
  const percent = totalPercent(backCombos, budget, budget.budget.parentMass);
  return {
    shape: "condensed",
    basis: "parent",
    frontPct,
    frontByHand,
    backCombos,
    percent,
  };
}
function group(weights: RangeWeights, front: boolean) {
  return Object.fromEntries(
    Object.entries(weights).filter(
      ([c]) => isFrontHand(handByCombo[c]) === front,
    ),
  );
}
function close(x: number, y: number) {
  assert.ok(
    Math.abs(x - y) <= 1e-10 * Math.max(Math.abs(x), Math.abs(y)),
    String(x) + " vs " + y,
  );
}

test("short stacks seed more flats against a 3-bet without changing single opens or explicit shares", () => {
  const settings = { shape: "condensed" };
  const short = { ...context, sizes: { ...context.sizes, stack: "45" } };
  assert.equal(condensedFront(settings, short), 5);
  assert.equal(condensedFront(settings, { ...short, slot: "defend" }), 18);
  assert.equal(
    condensedFront({ ...settings, frontPct: 1 }, { ...short, slot: "defend" }),
    1,
  );
  assert.equal(
    condensedFront(
      { ...settings, continuing: true },
      { ...short, slot: "defend" },
    ),
    undefined,
  );
});

test("condensed: moving either end preserves every physical weight at the other end, even linked", () => {
  for (const linkedRaise of [undefined, raise, { ...raise, percent: 0.2 }]) {
    const s = { parent: deck, capacity: deck, linkedRaise };
    function flat(
      front: number,
      back: number,
      single?: Record<string, number>,
    ) {
      const call = target(s, front, back, single);
      if (!linkedRaise)
        return profileAllocation({ ...call, ...s, parentMass: 1326, context })
          .weights;
      const split = automaticDecision(deck, context, {
        call,
        raise: linkedRaise,
      });
      close(split.raiseMass, 13.26 * linkedRaise.percent);
      for (const c of allCombos)
        assert.ok((split.call[c] ?? 0) + (split.raise[c] ?? 0) <= 10000);
      return split.call;
    }
    const base = flat(5, 320);
    close(weightedCombos(base), 321.7);
    for (const share of [0, 1e-10, 12, 18, 100]) {
      const changed = flat(share, 320, { KK: 8.5 });
      assert.deepEqual(group(changed, false), group(base, false));
      close(changed[a] ?? 0, 100 * share);
      assert.equal(changed[suited("KK")[0]], 850);
    }
    for (const back of [0, 100, 576, 1100])
      assert.deepEqual(group(flat(5, back), true), group(base, true));
  }
});

test("fractional suit reach, locked folds and per-hand fixed shares use original reach before a manual sibling", () => {
  const parent = { [a]: 2400, [b]: 310.4, [d]: 1e-12, [j]: 9832, [k]: 9100 };
  const sibling = { [a]: 1100, [b]: 100, [j]: 600, [k]: 9100 };
  const s: CondensedSource = {
    parent,
    capacity: capacity(
      { ...blankStudio().ranges, open: parent, four: sibling },
      "defend",
    ),
    locks: { [k]: [0, 100], [b]: [40, 10000 / 310.4] },
  };
  const result = profileAllocation({
    ...target(s, 5, 0.25, { AA: 10 }),
    ...s,
    context: { ...context, slot: "defend" },
    parentMass: weightedCombos(parent),
  });
  assert.equal(result.weights[a], 240);
  close(result.weights[d], 1e-13);
  close(result.weights[b], 124.16);
  close(result.weights[j], 2500);
  assert.ok(!result.weights[k]);
  assert.equal(sibling[a], 1100);
  assert.throws(
    () =>
      profileAllocation({
        ...target(s, 90, 0.1),
        ...s,
        context,
        parentMass: weightedCombos(parent),
      }),
    /front-sibling/,
  );
});

test("caps reject conflicts, keep an unmodelled remainder, preserve very small tails at positive onsets", () => {
  const parent = { [a]: 4000, [j]: 1234.5678 };
  const s = { parent, capacity: parent };
  const budget = condensedBudget(s, { frontPct: 5 });
  close(budget.unassigned, 0.38);
  const run = (back: number) =>
    profileAllocation({
      ...target(s, 5, back),
      ...s,
      context,
      parentMass: weightedCombos(parent),
    });
  for (const x of [1e-25, 1e-16, 1e-8, budget.maximumBack])
    close(run(x).weights[j], 10000 * x);
  assert.throws(() => run(budget.maximumBack + 1e-8), /front-capacity/);
  const small = { ...raise, basis: "parent" as const, percent: 0.001 };
  const split = automaticDecision(parent, context, {
    call: target(s, 5, 0.1),
    raise: small,
  });
  close(split.call[a], 200);
  assert.ok(split.raise[a] < 1);
  assert.ok(
    !automaticSchema.safeParse({
      call: {
        scenario: "test",
        call: { ...target(s, 5, 0.1), frontByHand: { TT: 45 } },
      },
    }).success,
  );
});

test("premium-only parents never need a fabricated tail or an automatic raise to close the budget", () => {
  const parent = { [a]: 2400, [b]: 4500 };
  const s = { parent, capacity: parent };
  const parentMass = weightedCombos(parent);
  const t = target(s, 12, 0, { AA: 5 });
  const bgt = condensedBudget(s, { frontPct: 12, frontByHand: { AA: 5 } });
  close(bgt.unassigned, 0.6555);
  assert.equal(bgt.maximumBack, 0);
  const single = profileAllocation({ ...t, ...s, parentMass, context });
  assert.deepEqual(single.weights, { [a]: 120, [b]: 225 });
  assert.throws(
    () =>
      profileAllocation({ ...target(s, 5, 1e-20), ...s, parentMass, context }),
    /front-capacity/,
  );
  const response = { ...raise, basis: "parent" as const, percent: 0 };
  const noRaise = automaticDecision(parent, context, {
    call: t,
    raise: response,
  });
  assert.deepEqual(noRaise.call, single.weights);
  assert.deepEqual(noRaise.raise, {});
  const partial = automaticDecision(parent, context, {
    call: t,
    raise: { ...response, percent: 20 },
  });
  assert.deepEqual(partial.call, single.weights);
  close(partial.raise[a], 480);
  close(partial.raise[b], 900);
  const locked = {
    ...s,
    locks: {
      [a]: [0, 0] as [number, number],
      [b]: [70, 30] as [number, number],
    },
  };
  const explicit = automaticDecision(
    parent,
    context,
    {
      call: target(locked, 5, 0),
      raise: { ...response, percent: (100 * 0.135) / parentMass },
    },
    {},
    locked.locks,
  );
  assert.deepEqual(explicit.call, { [b]: 3150 });
  assert.deepEqual(explicit.raise, { [b]: 1350 });
});

test("linked orders, explicit locks, legacy and new snapshots survive a JSON and Studio file round trip", () => {
  const locks: Record<string, [number, number]> = {
    [a]: [73, 27],
    [j]: [0, 0],
  };
  const s = { parent: deck, capacity: deck, linkedRaise: raise, locks };
  const call = target(s, 5, 301.501, { KK: 7 });
  const req = { call, raise, locks };
  const split = automaticDecision(deck, context, req, {}, locks);
  assert.deepEqual(
    automaticDecision(deck, { ...context, slot: "three" }, req, {}, locks),
    split,
  );
  assert.equal(split.call[a], 7300);
  assert.equal(split.raise[a], 2700);
  assert.ok(!split.call[j] && !split.raise[j]);
  const original = {
    ...blankStudio(["BTN", "BB"]),
    sizes: context.sizes,
    slot: context.slot,
  };
  const data = rememberTargets(
    original,
    commitReactionSplit(original.ranges, "call", split, false),
    req,
  );
  for (const restored of [
    parseStudio(JSON.stringify(data)),
    readStudioFile(studioFileText(data))[0],
  ]) {
    assert.deepEqual(restored.ranges, data.ranges);
    assert.deepEqual(restored.automatic?.call?.call, call);
    assert.deepEqual(restored.automatic?.call?.locks, locks);
  }
  const old = {
    shape: "condensed",
    basis: "deck",
    frontPct: 5,
    percent: 23,
  } as const;
  const legacy = profileAllocation({
    ...old,
    capacity: deck,
    context,
    parentMass: 1326,
  });
  const legacyData = rememberTargets(
    original,
    { ...original.ranges, call: legacy.weights },
    { call: old },
  );
  const restored = parseStudio(JSON.stringify(legacyData));
  assert.deepEqual(restored.automatic?.call?.call, old);
  assert.deepEqual(restored.ranges.call, legacy.weights);
});

test("tiny tails survive a large linked raise even at fractional parent reach", () => {
  const raise: AutomaticTarget = {
    shape: "polar",
    basis: "parent",
    percent: 86,
  };
  for (const scale of [1, 1e-10, 1e-20]) {
    const parent = Object.fromEntries(
      allCombos.map((c, i) => [c, scale * (315 + ((i * 73) % 8500))]),
    );
    const s = { parent, capacity: parent, linkedRaise: raise };
    for (const ratio of [0.0023, 1e-12, 1e-24]) {
      const amount = ratio * weightedCombos(parent);
      const call = target(s, 0, amount);
      const split = automaticDecision(
        parent,
        { ...context, slot: "defend" },
        { call, raise },
      );
      close(split.callMass, amount);
      close(split.raiseMass, 0.86 * weightedCombos(parent));
      for (const c of allCombos)
        assert.ok((split.call[c] ?? 0) + (split.raise[c] ?? 0) <= parent[c]);
    }
  }
});
