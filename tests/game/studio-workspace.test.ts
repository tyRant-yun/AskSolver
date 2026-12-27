import test from "node:test";
import assert from "node:assert/strict";
import { defaultPreset } from "../../src/modules/analysis/studio-presets.ts";
import {
  buildStep,
  importedStep,
} from "../../src/modules/analysis/studio-scene.ts";
import {
  openWorkspace,
  saveWorkspace,
} from "../../src/modules/analysis/studio-workspace.ts";
import { parseRangeSnapshot } from "../../src/modules/analysis/studio-snapshot.ts";
import { allCombos } from "../../src/modules/study/domain.ts";

test("a workspace preserves fees, preflop history, overrides and exact individual frequencies outside the study service", async () => {
  const f = defaultPreset("9max", "5bp");
  f.costs = { ante: "0.15", rake: "fixed", threshold: "5", fixed: "1" };
  const step = importedStep(
    buildStep(f),
    "ip",
    { [allCombos[0]]: 1e-11, [allCombos[1]]: 3712.5 },
    "fraction",
  );
  const saved = await saveWorkspace(step, "SB test");
  assert.equal(saved.origin?.spot.history.length, 12);
  assert.equal(saved.origin?.costs?.checkdownFeeCbb, 100);
  assert.throws(() => parseRangeSnapshot(saved), /range-snapshot-invalid/);
  const restored = await openWorkspace(JSON.stringify(saved));
  assert.deepEqual(restored.snapshot, step.snapshot);
  assert.deepEqual(restored.form, step.form);
  assert.equal(restored.plan?.spot.line, "5bp");
  assert.equal(restored.plan?.spot.potCbb, 10185);
  assert.equal(restored.plan?.spot.stackCbb, 4985);
  assert.equal(restored.snapshot.ip[allCombos[0]], 1e-11);
  assert.match(restored.snapshot.source.label, /Unraked copy/);
  for (const tamper of [
    { ...saved, origin: undefined },
    { ...saved, name: "wrong" },
    { ...saved, snapshot: { ...saved.snapshot, potCbb: 10186 } },
    { ...saved, recipe: { ...saved.recipe, slowplay: "80" } },
    { ...saved, identity: "f".repeat(64) },
  ]) {
    await assert.rejects(
      openWorkspace(JSON.stringify(tamper)),
      /range-workspace-modified/,
    );
  }
});

test("raw snapshots remain importable without guessing a recipe", async () => {
  const step = buildStep(defaultPreset("hu", "limp"));
  const restored = await openWorkspace(JSON.stringify(step.snapshot));
  assert.equal(restored.plan, undefined);
  assert.deepEqual(restored.snapshot, step.snapshot);
  const edited = {
    ...step,
    snapshot: { ...step.snapshot, oop: { [allCombos[4]]: 1 } },
  };
  await assert.rejects(
    saveWorkspace(edited, "unsafe"),
    /range-favorite-modified/,
  );
});
