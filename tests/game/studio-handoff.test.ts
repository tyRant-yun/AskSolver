import test from "node:test";
import assert from "node:assert/strict";
import { allCombos } from "../../src/modules/study/domain.ts";
import {
  defaultPreset,
  generatePreset,
  snapshotFromLine,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  favoriteDraft,
  readFavorite,
} from "../../src/modules/analysis/studio-favorites.ts";
import {
  blankStudio,
  slots,
} from "../../src/modules/analysis/studio-session.ts";
import { rangeSnapshotId } from "../../src/modules/analysis/studio-snapshot.ts";
import { changeSeat } from "../../src/modules/analysis/studio-pair.ts";
import { restoreTargets } from "../../src/modules/analysis/studio-automatic.ts";
import {
  sceneFromLine,
  lineFromScene,
  draftFromScene,
  studyLine,
  sceneFromDraft,
} from "../../src/modules/analysis/studio-handoff.ts";
import { buildStep } from "../../src/modules/analysis/studio-scene.ts";

test("all supported native lines recover the exact final branches without reading the machine draft", async () => {
  for (const table of ["hu", "6max"] as const)
    for (const line of ["srp", "3bp", "4bp"] as const) {
      const f = defaultPreset(table, line);
      f.targets.call = "31.125";
      f.locks = { call: { AsAh: [10, 90] } };
      const saved = await favoriteDraft(generatePreset(f).snapshot, f);
      const a = await studyLine(saved);
      assert.equal(a.data.ranges.call.AsAh, 1000);
      assert.equal(a.data.ranges.three.AsAh, 9000);
      assert.deepEqual(
        restoreTargets(a.data).automatic?.call?.locks,
        f.locks.call,
      );
      const step = sceneFromLine(a.data, a);
      assert.equal(step.form.line, line);
      const snap = snapshotFromLine(a.data, slots[a.data.slot][1]);
      assert.deepEqual(snap.oop, step.snapshot.oop);
      assert.deepEqual(snap.ip, step.snapshot.ip);
      const copy = await draftFromScene(step, true);
      const repriced = { ...copy, pot: "12", stack: "50" };
      const result = await sceneFromDraft(repriced);
      assert.equal(result.rangesOnly, true);
      assert.equal(
        await rangeSnapshotId(result.step.snapshot),
        await rangeSnapshotId(step.snapshot),
      );
      assert.equal(result.step.snapshot.potCbb, snap.potCbb);
      await assert.rejects(readFavorite({ ...saved, pot: "12" }));
      await assert.rejects(
        sceneFromDraft({ ...repriced, oop: "AA:100" }),
        /modified/,
      );
    }
});
test("manual line metadata round trips discarded siblings, fractional reach and partial parents independently of the open seat", async () => {
  const data = blankStudio(["CO", "BB"]);
  data.slot = "four";
  data.ranges = {
    open: { AsAh: 5500, AdAc: 3000 },
    call: { AsAh: 1200 },
    three: { KhKd: 2000, AsAh: 4800 },
    defend: { AdAc: 2300, AsAh: 0.000001 },
    four: { AsAh: 4900, AdAc: 510.125 },
    last: { KhKd: 1100, AsAh: 1e-12 },
  };
  data.anchors = { four: [{ AdAc: 1 }] };
  const step = sceneFromLine(data);
  const draft = await draftFromScene(step);
  const loaded = await studyLine(draft);
  assert.deepEqual(loaded.data.ranges, data.ranges);
  assert.deepEqual(loaded.data.anchors, {});
  assert.equal(loaded.data.slot, "four");
  await assert.rejects(studyLine({ ...draft, ip: "AhAs:100" }));
  const dense = blankStudio(["SB", "BB"]);
  dense.slot = "last";
  for (const [i, c] of allCombos.entries()) {
    const x = 1000.01 + i * 0.0000071;
    dense.ranges.open[c] = x * 2;
    dense.ranges.three[c] = x;
    dense.ranges.four[c] = x / 5;
    dense.ranges.call[c] = x / 3;
    dense.ranges.defend[c] = x / 7;
    dense.ranges.last[c] = x / 4;
  }
  const packed = await draftFromScene(sceneFromLine(dense));
  assert.ok(packed.preflopSource.length <= 100000);
  assert.deepEqual((await studyLine(packed)).data.ranges, dense.ranges);
});
test("nine-handed, missing history and conflicting final edits stay editable in scenes without inventing upstream weights", async () => {
  for (const form of [
    defaultPreset("9max"),
    defaultPreset("6max", "iso"),
    defaultPreset("6max", "squeeze"),
  ]) {
    const step = buildStep(form);
    assert.throws(() => lineFromScene(step), /range-line-unsupported/);
    const restored = await sceneFromDraft(await draftFromScene(step));
    assert.equal(restored.step.form.table, form.table);
  }
  const step = buildStep(defaultPreset("6max", "3bp"));
  step.snapshot = changeSeat(
    step.snapshot,
    "ip",
    { ...step.snapshot.ip, AsAh: 10000 },
    ["AsAh"],
  );
  assert.throws(() => lineFromScene(step), /range-line-conflict/);
  const restored = await sceneFromDraft(await draftFromScene(step));
  assert.equal(restored.step.snapshot.ip.AsAh, 10000);
});
