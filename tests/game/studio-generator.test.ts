import test from "node:test";
import assert from "node:assert/strict";
import {
  allCombos,
  type RangeWeights,
} from "../../src/modules/study/domain.ts";
import { automaticDecision } from "../../src/modules/analysis/range-studio-profile.ts";
import {
  orderedHandClasses,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model.ts";
import {
  defaultPreset,
  decisionContext,
  generatePreset,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  revisePreset,
  sceneDecision,
} from "../../src/modules/analysis/studio-decision-plan.ts";
import {
  favoriteDraft,
  readFavorite,
} from "../../src/modules/analysis/studio-favorites.ts";
import { blankStudio } from "../../src/modules/analysis/studio-session.ts";
import {
  rememberTargets,
  restoreTargets,
} from "../../src/modules/analysis/studio-automatic.ts";
import { buildStep } from "../../src/modules/analysis/studio-scene.ts";
import {
  saveWorkspace,
  openWorkspace,
} from "../../src/modules/analysis/studio-workspace.ts";
import type { Generator } from "../../src/modules/analysis/studio-generator.ts";

const full = Object.fromEntries(allCombos.map((c) => [c, 10000]));
const f = defaultPreset(),
  context = decisionContext(f, "call");
const targets = (c = 34, r = 9.6) =>
  ({
    call: { shape: "condensed", basis: "parent", percent: c },
    raise: { shape: "polar", basis: "parent", percent: r },
  }) as const;
const style = (
  style: Generator["style"],
  patch: Partial<Generator> = {},
): Generator => ({
  version: 1,
  style,
  mix: 38,
  polarization: 75,
  blockers: 60,
  speculative: 55,
  position: 50,
  risk: 50,
  opponent: "neutral",
  knots: [95, 80, 25, 15, 45, 50, 10, 5],
  ...patch,
});
const solve = (
  generator: Generator,
  source: RangeWeights = full,
  c = 34,
  r = 9.6,
) =>
  automaticDecision(source, context, targets(c, r), {
    premiumSlowplay: 0,
    generator,
  });
const mass = (w: RangeWeights, n: number) =>
  assert(Math.abs(weightedCombos(w) - n) < 1e-8);
const sum = (w: RangeWeights, keys: string) =>
  keys.split(" ").reduce((n, k) => n + (w[k] ?? 0), 0);
test("linear has a monotone boundary, merging expands value and polar assigns blocker bluffs at fixed mass", () => {
  const linear = solve(style("linear")),
    polar = solve(style("polar")),
    merged = solve(style("merged"));
  let last = 1e4;
  for (const { combos } of orderedHandClasses) {
    const w = linear.raise[combos[0]] ?? 0;
    assert(w <= last + 1e-9);
    last = w;
  }
  for (const p of [linear, polar, merged]) {
    mass(p.raise, 127.296);
    mass(p.call, 450.84);
    assert.equal(p.method, "studio-generator/1");
    assert.equal(p.raise.AsAh, 10000);
    assert.equal(p.source["7s2h"], undefined);
  }
  const light = "As5s As4s As3s Ks5s 7s6s",
    medium = "AsJs KsQs QsJs AsQh 9s9h";
  assert(sum(polar.raise, light) > sum(linear.raise, light) + 3500);
  assert(sum(merged.raise, medium) > sum(polar.raise, medium) + 3500);
  assert(
    sum(solve(style("merged", { opponent: "caller" })).raise, medium) >
      sum(solve(style("merged", { opponent: "overfold" })).raise, medium),
  );
  assert(
    sum(solve(style("polar", { blockers: 100 })).raise, light) >
      sum(solve(style("polar", { blockers: 0 })).raise, light),
  );
});
test("a drawn curve changes relative aggression while preserving explicit endpoints, tiny parents and locks", () => {
  const curve = style("curve");
  const head = solve(curve);
  const tail = solve({ ...curve, knots: [5, 5, 5, 10, 50, 80, 60, 10] });
  assert((head.raise.AsAh ?? 0) > (tail.raise.AsAh ?? 0));
  assert((head.raise["7s6s"] ?? 0) < (tail.raise["7s6s"] ?? 0));
  const p: RangeWeights = { ...full, AsAh: 134.75, AhKh: 1e-8 };
  const mixed = automaticDecision(
    p,
    context,
    targets(),
    { generator: curve, premiumSlowplay: 20 },
    { AsAh: [10, 90], AhKh: [0, 100] },
  );
  assert.equal(mixed.call.AsAh, 13.475);
  assert.equal(mixed.raise.AhKh, 1e-8);
  assert(mixed.call.AsAd >= 1999.999);
  for (const c of allCombos)
    assert((mixed.call[c] ?? 0) + (mixed.raise[c] ?? 0) <= p[c]);
  assert.deepEqual(solve(curve, p, 0, 100).raise, p);
  assert.deepEqual(solve(curve, p, 100, 0).call, p);
  assert.deepEqual(solve(curve, p, 0, 0).source, {});
  assert.throws(() => solve(curve, p, 90, 11), /profile-target-capacity/);
  assert.throws(
    () => solve({ ...curve, knots: [] }),
    /range-generator-invalid/,
  );
  assert.throws(
    () =>
      automaticDecision(p, context, targets(), {
        generator: curve,
        reactionOverrides: { AA: { score: 1, width: 1 } },
      }),
    /range-generator-overrides/,
  );
});
test("fixed-price tuning stays in one node and replays through a favorite, workspace and line", async () => {
  const raised = defaultPreset("6max", "3bp");
  const before = generatePreset(raised);
  const plan = sceneDecision(raised, before, "defend", 0);
  const tuned = revisePreset(raised, "defend", {
    ...plan.request,
    preferences: { generator: style("merged"), premiumSlowplay: 35 },
  });
  const after = generatePreset(tuned);
  assert.deepEqual(before.branches.call, after.branches.call);
  assert.deepEqual(before.branches.three, after.branches.three);
  assert.notDeepEqual(before.branches.four, after.branches.four);
  assert.equal(after.decisions.defend, "studio-generator/1");
  assert.equal(
    sceneDecision(tuned, after, "defend", 0).request.preferences
      .premiumSlowplay,
    35,
  );
  const draft = await favoriteDraft(after.snapshot, tuned);
  const reopened = await readFavorite(draft);
  const expected = JSON.parse(JSON.stringify(tuned));
  assert.deepEqual(reopened.recipe, expected);
  const savedFile = await saveWorkspace(buildStep(tuned), "Tuned");
  const opened = await openWorkspace(JSON.stringify(savedFile));
  assert.deepEqual(opened.form, expected);
  const request = {
    ...targets(),
    preferences: { generator: style("curve"), premiumSlowplay: 20 },
  };
  const split = automaticDecision(full, context, request, request.preferences);
  const line = blankStudio(["BTN", "BB"]);
  const saved = rememberTargets(
    { ...line, sizes: context.sizes, slot: "call" },
    { ...line.ranges, call: split.call, three: split.raise },
    request,
  );
  assert.deepEqual(
    restoreTargets(saved).automatic?.call?.preferences?.generator,
    request.preferences.generator,
  );
});
