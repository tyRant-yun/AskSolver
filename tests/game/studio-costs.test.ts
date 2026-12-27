import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultPreset,
  generatePreset,
  decisionContext,
  presetTargets,
  type Preset,
} from "../../src/modules/analysis/studio-presets.ts";
import { buildStep } from "../../src/modules/analysis/studio-scene.ts";
import { decisionForHand } from "../../src/modules/analysis/studio-pair.ts";
import { parseRangeSnapshot } from "../../src/modules/analysis/studio-snapshot.ts";
import {
  draftFromScene,
  sceneFromDraft,
} from "../../src/modules/analysis/studio-handoff.ts";
import { readFavorite } from "../../src/modules/analysis/studio-favorites.ts";

import { weightedCombos } from "../../src/modules/analysis/range-builder-model.ts";
import { automaticDecision } from "../../src/modules/analysis/range-studio-profile.ts";
import { sceneDecision } from "../../src/modules/analysis/studio-decision-plan.ts";
import {
  openWorkspace,
  saveWorkspace,
} from "../../src/modules/analysis/studio-workspace.ts";

const fees = {
  ante: "0.10",
  rake: "percent" as const,
  rate: "5",
  cap: "3",
  threshold: "0",
};
const form = (): Preset => ({ ...defaultPreset(), costs: fees });

test("SRP counts six dead antes without changing raise-to, gross pot or exact check-down rounding", () => {
  const f = form();
  const free = generatePreset(defaultPreset());
  const plan = generatePreset(f);
  assert.equal(plan.snapshot.potCbb, 610);
  assert.equal(plan.snapshot.stackCbb, 9740);
  assert.equal(plan.spot.startStackCbb, 10000);
  assert.deepEqual(plan.spot.history, free.spot.history);
  assert.deepEqual(
    plan.spot.history.filter((a) => a.action !== "fold").map((a) => a.toCbb),
    [250, 250],
  );
  assert.equal(plan.costs?.totalAnteCbb, 60);
  assert.equal(plan.costs?.checkdownFeeCbb, 30);
  assert.equal(plan.costs?.netCbb, 580);
  assert.equal(plan.snapshot.line, "custom");
  assert.equal(plan.snapshot.history.length, 0);
  assert.match(plan.snapshot.source.label, /unraked copy/i);
  assert.equal(decisionForHand(plan, "oop", "AA").slot, "call");
  assert.notEqual(plan.decisions.call, "six-max-joint/1");
  assert.equal(decisionContext(f, "call").price?.dead, 110);
  assert.equal(decisionContext(f, "call").price?.feeCbb, 30);
  assert.equal(decisionContext(f, "call").price?.stack, 9990);
  assert.ok(plan.targets.call > free.targets.call);
  const tuned = generatePreset({ ...f, targets: { call: "34", three: "9.6" } });
  assert.equal(tuned.targets.call, 34);
  assert.equal(tuned.targets.three, 9.6);
  assert.throws(
    () => parseRangeSnapshot({ ...plan.snapshot, anteCbb: 10 }),
    /snapshot-invalid/,
  );
  assert.deepEqual(
    generatePreset({ ...f, costs: { ante: "0", rake: "none" } }),
    free,
  );
});

test("fee structures distinguish cap, fixed fee, threshold and preflop dead money at the actual decision", () => {
  const p = (costs: Preset["costs"]) => generatePreset({ ...form(), costs });
  assert.equal(p({ ...fees, cap: "0.25" }).costs?.checkdownFeeCbb, 25);
  assert.equal(p({ ...fees, threshold: "6.11" }).costs?.checkdownFeeCbb, 0);
  assert.equal(
    p({ ante: "0.1", rake: "fixed", fixed: "1.19", threshold: "6.1" }).costs
      ?.netCbb,
    491,
  );
  const ante = p({ ante: "0.1", rake: "none" });
  assert.equal(ante.costs?.checkdownFeeCbb, 0);
  assert.ok(ante.targets.call > p(fees).targets.call);
  assert.ok(
    p({ ...fees, ante: "0" }).targets.call <
      presetTargets(defaultPreset()).call,
  );
  const sq = { ...defaultPreset("9max", "squeeze"), costs: fees };
  const q = generatePreset(sq);
  assert.equal(q.snapshot.potCbb, 2500 + 250 + 50 + 90);
  assert.equal(decisionContext(sq, "defend").price?.dead, 250 + 50 + 90);
  const late = { ...defaultPreset("hu", "5bp"), costs: fees };
  assert.equal(generatePreset(late).costs?.checkdownFeeCbb, 300);
  assert.equal(decisionContext(late, "last").price?.feeCbb, 241);
});

test("invalid fees and all-ins after antes are rejected even for an unselected raise", () => {
  const f = form();
  for (const bad of [
    { ...fees, rate: "100.01" },
    { ...fees, ante: "0.001" },
    { ...fees, cap: "0" },
    { ...fees, threshold: "-1" },
    { ante: "0", rake: "fixed" as const, fixed: "6", threshold: "0" },
  ]) {
    assert.throws(() => generatePreset({ ...f, costs: bad }), /range-cost/);
  }
  for (const stack of ["2.6", "10.1"])
    assert.throws(
      () => generatePreset({ ...f, sizes: { ...f.sizes, stack } }),
      /range-scenario-all-in/,
    );
  const shallow = {
    ...f,
    sizes: { ...f.sizes, stack: "10.1" },
    targets: { three: "0" },
  };
  assert.equal(generatePreset(shallow).spot.stackCbb, 750);
});

test("taking an unraked copy requires consent, keeps original recipe and detects editing the rates", async () => {
  const step = buildStep(form());
  await assert.rejects(async () => draftFromScene(step), /range-cost-consent/);
  const d = await draftFromScene(step, false, true);
  assert.equal(d.pot, "6.1");
  assert.equal(d.stack, "97.4");
  assert.match(d.preflopSource, /unraked copy/i);
  const opened = await sceneFromDraft(d);
  assert.deepEqual(opened.step.plan?.costs, step.plan?.costs);
  assert.deepEqual(opened.step.plan?.spot, step.plan?.spot);
  assert.deepEqual(opened.step.snapshot, step.snapshot);
  const changed = d.preflopSource.replace('"cap":"3"', '"cap":"2"');
  assert.notEqual(changed, d.preflopSource);
  await assert.rejects(
    readFavorite({ ...d, preflopSource: changed }),
    /range-favorite-modified/,
  );
});

test("a priced call cannot flatten all weak hands into a mandatory mixed tail and old files still replay", async () => {
  const f = { ...form(), targets: { call: "34", three: "9.6" } };
  const plan = generatePreset(f);
  assert.equal(plan.branches.call["7s2h"] ?? 0, 0);
  assert.equal(plan.branches.three["7s2h"] ?? 0, 0);
  assert(Math.abs(weightedCombos(plan.branches.call) - 450.84) < 1e-8);
  assert(Math.abs(weightedCombos(plan.branches.three) - 127.296) < 1e-8);
  const v1 = { ...f, feeResponse: undefined };
  const old = generatePreset(v1);
  assert(old.branches.call["7s2h"] > 0);
  for (const form of [f, v1]) {
    const step = buildStep(form);
    const restored = await openWorkspace(
      JSON.stringify(await saveWorkspace(step)),
    );
    assert.deepEqual(restored.snapshot, step.snapshot);
  }
});
test("reopening a legal priced raise after a zero frequency uses the actual amount offered", () => {
  const f = { ...form(), targets: { call: "34", three: "0" } };
  const d = sceneDecision(f, generatePreset(f), "call", 0);
  assert.equal(d.context.price?.raiseTo, undefined);
  const c = d.priceForRaise!(9.6);
  assert.equal(c.price?.raiseTo, 1000);
  const t = { ...d.request, raise: { ...d.request.raise, percent: 9.6 } };
  const s = automaticDecision(d.parent, c, t, t.preferences);
  assert.deepEqual(
    s.call,
    generatePreset({ ...f, targets: { ...f.targets, three: "9.6" } }).branches
      .call,
  );
});
