import test from "node:test";
import assert from "node:assert/strict";
import {
  allCombos,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import {
  automaticDecision,
  type ProfileContext,
  type AutomaticTarget,
} from "../../src/modules/analysis/range-studio-profile.ts";
import {
  defaultPreset,
  generatePreset,
  readPercent,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  favoriteDraft,
  readFavorite,
} from "../../src/modules/analysis/studio-favorites.ts";
import {
  revisePreset,
  sceneDecision,
} from "../../src/modules/analysis/studio-decision-plan.ts";
import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import {
  capacity,
  validateRanges,
} from "../../src/modules/analysis/studio-line.ts";
import { blankStudio } from "../../src/modules/analysis/studio-session.ts";
import {
  rememberTargets,
  restoreTargets,
  resizeLine,
} from "../../src/modules/analysis/studio-automatic.ts";

const base = blankStudio(["BTN", "BB"]);
base.sizes.three = "10";
base.sizes.four = "24";
const context: ProfileContext = { ...base, slot: "call" };
const full = capacity(base.ranges, "call", true);
const targets = (c: number, r: number) => ({
  call: {
    basis: "parent",
    shape: "condensed",
    percent: c,
  } satisfies AutomaticTarget,
  raise: {
    basis: "parent",
    shape: "polar",
    percent: r,
  } satisfies AutomaticTarget,
});
function check(w: RangeWeights, target: number) {
  const v = weightedCombos(w);
  assert.ok(
    Math.abs(v - target) <= Math.max(v, target) * 2e-10,
    `${v} expected ${target}`,
  );
}
test("locking fold, pure and mixed physical combos coordinates changes without consuming the class", () => {
  const locks = {
    AsAh: [10, 90],
    AdAc: [0, 0],
    AhKh: [0, 100],
    As5s: [30, 45],
  } satisfies Record<string, [number, number]>;
  for (const r of [9.6, 12, 4]) {
    const split = automaticDecision(
      full,
      context,
      targets(34, r),
      { premiumSlowplay: 20 },
      locks,
    );
    check(split.call, 450.84);
    check(split.raise, (1326 * r) / 100);
    assert.equal(split.call.AsAh, 1000);
    assert.equal(split.raise.AsAh, 9000);
    assert.equal(split.source.AdAc, undefined);
    assert.equal(split.raise.AhKh, 10000);
    assert.equal(split.source.As5s, 7500);
    assert.ok(split.call.AsAd >= 1999.9999);
    for (const c of allCombos) {
      const sum = (split.call[c] ?? 0) + (split.raise[c] ?? 0);
      assert.ok(sum <= 10000 && sum >= 0, c);
      assert.ok(Math.abs((split.source[c] ?? 0) - sum) <= 1e-9, c);
    }
    validateRanges({ ...base.ranges, call: split.call, three: split.raise });
    const next = rememberTargets(
      { ...base, slot: "three" },
      { ...base.ranges, call: split.call, three: split.raise },
      { ...targets(34, r), preferences: { premiumSlowplay: 20 }, locks },
    );
    assert.deepEqual(restoreTargets(next).automatic?.call?.locks, locks);
  }
});
test("conditional locks use the actor's actual partial budget, including tiny and exhausted parents", () => {
  for (const u of [1, 1e-9, 1e-17]) {
    const p = { AsAh: 300 * u, AhAd: 500 * u, AhAc: 750 * u };
    const { call, raise } = automaticDecision(
      p,
      { ...context, slot: "four" },
      targets(30, 20),
      { premiumSlowplay: 5 },
      { AsAh: [25, 50] },
    );
    check(call, (1550 * u * 0.3) / 10000);
    check(raise, (1550 * u * 0.2) / 10000);
    assert.equal(call.AsAh, (300 * u * 25) / 100);
    assert.equal(raise.AsAh, (300 * u * 50) / 100);
    const exact = automaticDecision(
      { AsAh: p.AsAh },
      { ...context, slot: "four" },
      targets(75, 25),
      {},
      { AsAh: [75, 25] },
    );
    check(exact.call, (p.AsAh * 0.75) / 10000);
    check(exact.raise, (p.AsAh * 0.25) / 10000);
    const pure = automaticDecision(
      p,
      context,
      targets(0, 100),
      { premiumSlowplay: 90 },
      { AhAc: [0, 100] },
    );
    assert.deepEqual(pure.call, {});
    check(pure.raise, (1550 * u) / 10000);
  }
});
test("bad locks, absent parents and incompatible targets fail before writing an action", () => {
  const p = { AsAh: 500, AhAd: 500 };
  assert.throws(
    () =>
      automaticDecision(p, context, targets(30, 20), {}, { AsAh: [0, 100] }),
    /lock-conflict/,
  );
  assert.throws(
    () => automaticDecision(p, context, targets(30, 30), {}, { AsAh: [0, 0] }),
    /lock-conflict/,
  );
  assert.throws(
    () => automaticDecision(p, context, targets(30, 20), {}, { AhAc: [0, 5] }),
    /lock-parent/,
  );
  for (const [c, r] of [
    [80, 21],
    [Number.NaN, 20],
    [1, -1],
  ]) {
    assert.throws(
      () =>
        automaticDecision(p, context, targets(30, 20), {}, { AsAh: [c, r] }),
      /lock-invalid/,
    );
  }
  assert.deepEqual(p, { AsAh: 500, AhAd: 500 });
});
test("a favorite replays the exact locked decision at both depths and rejects inconsistent recipes", async () => {
  const form = defaultPreset("6max", "3bp");
  form.targets = {
    open: "45",
    call: "34",
    three: "9.6",
    defend: "48",
    four: "12",
  };
  form.locks = {
    call: { AsAh: [25, 75], AdAc: [30, 40] },
    defend: { AsAh: [60, 25] },
  };
  const plan = generatePreset(form);
  assert.equal(plan.branches.three.AsAh, 7500);
  assert.equal(plan.branches.defend.AsAh, plan.branches.open.AsAh * 0.6);
  const draft = await favoriteDraft(plan.snapshot, form);
  assert.deepEqual((await readFavorite(draft)).recipe?.locks, form.locks);
  const changed = {
    ...draft,
    preflopSource: draft.preflopSource.replace("[25,75]", "[30,70]"),
  };
  await assert.rejects(readFavorite(changed), /range-favorite-modified/);
});
test("a direct edit keeps physical locks or refuses the whole transaction, including a resize and a parent change", () => {
  const line = { ...base, slot: "three" as const };
  const locks = { AsAh: [10, 90] } satisfies Record<string, [number, number]>;
  const split = automaticDecision(full, context, targets(34, 9.6), {}, locks);
  const next = rememberTargets(
    line,
    { ...line.ranges, call: split.call, three: split.raise },
    { ...targets(34, 9.6), locks },
  );
  const manually = rememberTargets(next, {
    ...next.ranges,
    three: { ...next.ranges.three, AdAc: 0 },
  });
  const reloaded = restoreTargets(JSON.parse(JSON.stringify(manually)));
  assert.deepEqual(reloaded.automatic?.call?.locks, locks);
  assert.equal(reloaded.automatic?.call?.raise, undefined);
  assert.throws(
    () =>
      rememberTargets(next, {
        ...next.ranges,
        three: { ...next.ranges.three, AsAh: 5000 },
      }),
    /lock-protected/,
  );
  const resized = resizeLine(next, { ...next.sizes, open: "2.75" });
  assert.deepEqual(restoreTargets(resized).automatic?.call?.locks, locks);
  assert.equal(resized.automatic?.call?.raise, undefined);
  const ranges = {
    ...base.ranges,
    open: { AsAh: 500 },
    defend: { AsAh: 50 },
    four: { AsAh: 450 },
  };
  const partial = rememberTargets({ ...base, slot: "defend" }, ranges, {
    locks,
  });
  assert.throws(
    () =>
      rememberTargets(
        { ...partial, slot: "open" },
        { ...ranges, open: { AsAh: 800 } },
      ),
    /lock-protected/,
  );
});
test("a sub-micro percent raise goes through joint editing and favorite replay as positive mass", async () => {
  const form = defaultPreset("6max", "srp");
  const joint = sceneDecision(form, generatePreset(form), "call", 0);
  const percent = 0.0000001;
  const request = {
    ...joint.request,
    call: { ...joint.request.call, percent: 34 },
    raise: { ...joint.request.raise, percent },
    preferences: { ...joint.request.preferences, premiumSlowplay: percent },
  };
  joint.priceForRaise?.(percent);
  const updated = revisePreset(form, "call", request);
  const plan = generatePreset(updated);
  check(plan.branches.three, (1326 * percent) / 100);
  assert.match(plan.snapshot.source.label, /3b 0\.0000001(?: |$)/);
  const favorite = await readFavorite(
    await favoriteDraft(plan.snapshot, updated),
  );
  assert.ok(favorite.recipe);
  const copy = generatePreset(favorite.recipe);
  assert.deepEqual(copy.branches.three, plan.branches.three);
  assert.equal(copy.targets.three, percent);
  assert.equal(
    sceneDecision(favorite.recipe, copy, "call", 0).request.preferences
      .premiumSlowplay,
    percent,
  );
});
test("an unrepresentable positive percentage cannot silently become a pure fold", () => {
  assert.throws(
    () => readPercent("0." + "0".repeat(340) + "1"),
    /profile-target-invalid/,
  );
  assert.throws(() => readPercent("1e-7"), /profile-target-invalid/);
  assert.equal(readPercent(".0000001"), 1e-7);
});
