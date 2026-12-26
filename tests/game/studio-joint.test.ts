import test from "node:test";
import assert from "node:assert/strict";
import {
  handClasses,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import {
  automaticDecision,
  emptyLine,
  type ProfileContext,
} from "../../src/modules/analysis/range-studio-profile.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import { capacity } from "../../src/modules/analysis/studio-line.ts";
import { studioModelContext } from "../../src/modules/analysis/studio-profile-settings.ts";

const context: ProfileContext = {
  pair: ["BTN", "BB"],
  slot: "call",
  sizes: { stack: "100", open: "2.5", three: "10", four: "24" },
};
const parent = capacity(emptyLine(), "call", true);
const targets = {
  call: { shape: "condensed", basis: "parent", percent: 34 },
  raise: { shape: "polar", basis: "parent", percent: 9.6 },
} as const;
const hand = (w: RangeWeights, h: string) =>
  (w[handClasses.find((v) => v.label === h)!.combos[0]] ?? 0) / 10000;
const close = (x: number, y: number) =>
  assert(Math.abs(x - y) < 1e-8, `${x} != ${y}`);

test("minimum re-raise uses integer public amounts throughout the decision", () => {
  const exact: ProfileContext = {
    ...context,
    slot: "four",
    sizes: { stack: "100", open: "2.01", three: "3.14", four: "4.27" },
  };
  assert.equal(studioModelContext(exact, true).offeredRaiseToBb, 4.27);
  assert.throws(
    () =>
      studioModelContext(
        { ...exact, sizes: { ...exact.sizes, four: "4.26" } },
        true,
      ),
    /context/,
  );
});

test("fitted continuation and reraise priors have a narrow declared domain", () => {
  const run = (ctx: ProfileContext) =>
    automaticDecision(parent, ctx, targets).method;
  assert.equal(run(context), "six-max-joint/1");
  assert.equal(run({ ...context, pair: ["UTG", "BB"] }), "profile");
  assert.equal(run({ ...context, pair: ["HJ", "SB"] }), "profile");
  assert.equal(
    run({
      ...context,
      pair: ["CO", "BTN"],
      sizes: { ...context.sizes, three: "7.5" },
    }),
    "profile",
  );
  assert.equal(run({ ...context, pair: ["CO", "SB"] }), "six-max-joint/1");
  assert.equal(
    run({
      ...context,
      pair: ["SB", "BB"],
      sizes: { ...context.sizes, open: "3", three: "9" },
    }),
    "six-max-joint/1",
  );
  assert.equal(run({ ...context, slot: "three" }), "six-max-joint/1");
  assert.equal(
    run({
      ...context,
      slot: "defend",
      sizes: { ...context.sizes, four: "23" },
    }),
    "six-max-joint/1",
  );
  assert.equal(run({ ...context, slot: "defend" }), "profile");
  assert.equal(run({ ...context, pair: undefined }), "profile");
  for (const sizes of [{ stack: "75" }, { open: "2.4" }, { three: "9.5" }]) {
    assert.equal(
      run({ ...context, sizes: { ...context.sizes, ...sizes } }),
      "profile",
    );
  }
  assert.equal(
    automaticDecision(parent, context, {
      ...targets,
      call: { ...targets.call, overrides: { A5s: { onset: 55, width: 20 } } },
    }).method,
    "profile",
  );
  assert.equal(
    automaticDecision(parent, context, {
      ...targets,
      raise: { ...targets.raise, percent: 0 },
    }).method,
    "direct",
  );
});

test("joint response protects locks and partial parent reach without forcing mixtures", () => {
  const partial = { ...parent, AsAh: 3712.5, AdAc: 6000, AsKs: 0 };
  const prefs = {
    premiumSlowplay: 0,
    individualSlowplay: { AA: 100 },
    reactionOverrides: { KQs: { score: -100, width: 1 } },
  };
  const result = automaticDecision(partial, context, targets, prefs);
  const reverse = automaticDecision(
    partial,
    { ...context, slot: "three" },
    { raise: targets.raise, call: targets.call },
    prefs,
  );
  assert.deepEqual(result, reverse);
  close(result.callMass, weightedCombos(partial) * 0.34);
  close(result.raiseMass, weightedCombos(partial) * 0.096);
  close(result.call.AsAh, 3712.5);
  close(result.call.AdAc, 6000);
  assert.equal(result.raise.AsAh, undefined);
  assert.equal(result.source.AsKs, undefined);
  assert.equal(hand(result.raise, "KQs"), 0);
  const free = automaticDecision(partial, context, targets, {
    premiumSlowplay: 0,
  });
  assert.equal(hand(free.raise, "KK"), 1);
  assert.equal(hand(free.source, "72o"), 0);
  for (const [c, cap] of Object.entries(partial)) {
    const sum = (result.call[c] ?? 0) + (result.raise[c] ?? 0);
    assert(sum <= cap);
    close(sum, result.source[c] ?? 0);
  }
});

test("an explicit reserve also constrains disjoint requests when both actions are positive", () => {
  const tiny = {
    call: { ...targets.call, percent: 0.8 },
    raise: { ...targets.raise, percent: 0.4 },
  };
  const original = automaticDecision(parent, context, tiny);
  assert.equal(original.method, "direct");
  assert(hand(original.raise, "AA") > 0);
  const reserved = automaticDecision(parent, context, tiny, {
    individualSlowplay: { AA: 100 },
  });
  assert.equal(hand(reserved.raise, "AA"), 0);
  close(reserved.raiseMass, 5.304);
  const all = { AsAh: 10000 };
  assert.throws(
    () => automaticDecision(all, context, tiny, { premiumSlowplay: 100 }),
    /capacity/,
  );
});
