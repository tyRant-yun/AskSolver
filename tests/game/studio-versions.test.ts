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
import {
  addVersions,
  compareVersions,
  readVersions,
  versionPack,
  renameVersion,
  versionName,
} from "../../src/modules/analysis/studio-versions.ts";

test("version packs are atomic, name-safe, bounded and only restore verified editable workspaces", async () => {
  const base = buildStep(defaultPreset());
  const f = defaultPreset("9max", "5bp");
  f.costs = { ante: "0.15", rake: "fixed", fixed: "1", threshold: "5" };
  const updated = importedStep(
    buildStep(f),
    "ip",
    { AsAh: 1e-11, AdAc: 3712.5 },
    "fraction",
  );
  const a = await saveWorkspace(base, "线性 A");
  const b = await saveWorkspace(updated, "极化 B");
  const pack = await versionPack([a, b]);
  const text = JSON.stringify(pack);
  const items = await readVersions(text, "unused");
  assert.equal(items.length, 2);
  assert.throws(() => parseRangeSnapshot(pack));
  const restored = await openWorkspace(JSON.stringify(items[1]));
  assert.deepEqual(restored.form, updated.form);
  assert.deepEqual(restored.snapshot, updated.snapshot);
  assert.equal(restored.plan?.spot.line, "5bp");
  assert.equal(restored.plan?.costs?.checkdownFeeCbb, 100);
  assert.deepEqual(
    addVersions([a], items).map((v) => v.identity),
    [a.identity, b.identity],
  );
  assert.equal(
    (await readVersions(JSON.stringify(b), "ignored"))[0].identity,
    b.identity,
  );
  assert.equal(
    (await readVersions(JSON.stringify(a.snapshot), "新模板"))[0].name,
    "新模板",
  );
  const sameName = await renameVersion(b, "线性 A");
  assert.equal(sameName.snapshotId, b.snapshotId);
  assert.notEqual(sameName.identity, b.identity);
  assert.throws(() => addVersions([a], [sameName]), /range-version-duplicate/);
  assert.throws(() => versionName("  "), /range-version-name/);
  assert.throws(() => versionName("恶意\n名称"), /range-version-name/);
  const many = await Promise.all(
    Array.from({ length: 9 }, (_, i) => saveWorkspace(base, "V" + i)),
  );
  assert.throws(
    () => addVersions(many.slice(0, 8), [many[8]]),
    /range-version-full/,
  );
  for (const bad of [
    { ...pack, items: [b, a] },
    { ...pack, items: [a] },
    { ...pack, items: [a, { ...b, origin: undefined }] },
    {
      ...pack,
      items: [a, { ...b, snapshot: { ...b.snapshot, ip: { AsAh: 1 } } }],
    },
    { ...pack, extra: true },
    { ...pack, identity: "a".repeat(64) },
  ])
    await assert.rejects(
      readVersions(JSON.stringify(bad), "unused"),
      /range-version-invalid/,
    );
  await assert.rejects(
    readVersions(" ".repeat(4 * 1024 * 1024 + 1), "over"),
    /range-version-size/,
  );
  assert.deepEqual(a.snapshot, base.snapshot);
  assert.equal(b.name, "极化 B");
});

test("multi-range differences show suit-only movements and recompute the denominator after board removal", () => {
  const weights: Record<string, number>[] = [
    { AsAh: 5000, AhKh: 10000 },
    { AdAc: 5000, AhKh: 10000 },
    { AsAh: 1e-11, AsKs: 7500 },
  ];
  const all = compareVersions(weights, 0, []);
  const aa = all.rows.find((h) => h.label === "AA")!;
  assert.equal(aa.count, 6);
  assert.equal(aa.masses[0], 0.5);
  assert.equal(aa.masses[1], 0.5);
  assert.equal(aa.masses[2], 1e-11 / 10000);
  assert.equal(aa.change, 1);
  assert.equal(all.columns[1].added, 0.5);
  assert.equal(all.columns[1].removed, 0.5);
  assert.equal(all.columns[1].common, 1);
  assert.equal(all.columns[0].coverage, (1.5 / 1326) * 100);
  assert.equal(all.columns[2].common, 1e-11 / 10000);
  const live = compareVersions(weights, 1, ["Ah", "9s", "7d"]);
  assert.equal(live.rows.find((h) => h.label === "AA")!.count, 3);
  assert.equal(live.columns[0].mass, 0);
  assert.equal(live.columns[1].mass, 0.5);
  assert.equal(live.columns[1].blocked, 1);
  assert.equal(live.columns[2].coverage, (0.75 / 1176) * 100);
  assert.equal(live.columns[2].removed, 0.5);
  assert.deepEqual(weights[0], { AsAh: 5000, AhKh: 10000 });
  assert.throws(() => compareVersions(weights, 4, []));
  assert.throws(() => compareVersions(weights, 0, ["Ah", "Ah", "7d"]));
});
