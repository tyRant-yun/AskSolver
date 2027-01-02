import test from "node:test";
import assert from "node:assert/strict";
import { allCombos } from "../../src/modules/study/domain.ts";
import { weightedCombos as mass } from "../../src/modules/analysis/range-builder-model.ts";
import { profileExample } from "../../src/modules/analysis/range-studio-profile.ts";
import {
  defaultPreset,
  generatePreset,
  presetTargets,
  seatOptions,
  snapshotFromLine,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  parseRangeSnapshot,
  snapshotDraft,
} from "../../src/modules/analysis/studio-snapshot.ts";
import {
  blankStudio,
  transfer,
} from "../../src/modules/analysis/studio-session.ts";
import { studyDraftSchema } from "../../src/modules/analysis/study-draft.ts";
import { lineSchema } from "../../src/modules/analysis/studio-scenario.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";

const close = (a: number, b: number) =>
  assert(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
test("new call presets separate premium mixes by stage, legacy flat floors retain their value", () => {
  for (const table of ["hu", "6max"] as const) {
    const form = defaultPreset(table, "4bp");
    const {branches:r} = generatePreset(form);
    for (const c of ["AsAh", "KsKh"]) {
      assert(r.call[c] > 0 && r.call[c] < 1000);
      assert(r.defend[c] / r.open[c] > .10);
      close(r.last[c] / r.three[c], .18);
    }
    const legacy = generatePreset({...form, stagedSlowplay:undefined, slowplay:"20"});
    close(legacy.branches.call.AsAh, 2000);
  }
});

test("standard routes share the existing action editor's exact targets, parents and push to study", () => {
  for (const table of ["hu", "6max"] as const) {
    const data = blankStudio(table === "hu" ? undefined : ["BTN", "BB"]);
    data.sizes = { ...data.sizes, three: "10", four: "24" };
    data.ranges = profileExample(data.pair, data.sizes);
    for (const [line, end] of [
      ["srp", "call"],
      ["3bp", "defend"],
      ["4bp", "last"],
    ] as const) {
      const form = defaultPreset(table, line);
      const { snapshot, branches } = generatePreset({
        ...form,
        sizes: data.sizes,
      });
      const prev = transfer(data, end);
      const s = snapshotFromLine(data, end);
      assert.deepEqual(snapshot.oop, s.oop);
      assert.deepEqual(snapshot.ip, s.ip);
      assert.deepEqual(snapshot.history, s.history);
      const draft = studyDraftSchema.parse(snapshotDraft(snapshot));
      assert.equal(draft.pot, prev.pot);
      assert.equal(draft.stack, prev.stack);
      assert.equal(draft.preflopTableContext, prev.preflopTableContext);
      for (const key of ["oop", "ip"] as const) {
        const w = parseRange(draft[key]);
        for (const [c, n] of Object.entries(snapshot[key])) close(w[c], n);
      }
      if (table === "6max") {
        close(mass(branches.call), 450.84);
        close(mass(branches.three), 127.296);
        assert(snapshot.source.label.includes("six-max-joint/1"));
      }
    }
  }
});
test("a preset describes a legal public path ending with two seats, never a multiway solve", () => {
  for (const table of ["hu", "6max", "9max"] as const)
    for (const line of lineSchema.options) {
      if (line === "custom") continue;
      if (line === "squeeze" && table === "hu") {
        assert.deepEqual(seatOptions(table, line), []);
        assert.throws(() => defaultPreset(table, line), /squeeze/);
        continue;
      }
      const form = defaultPreset(table, line);
      const { snapshot, branches } = generatePreset(form);
      assert.deepEqual(parseRangeSnapshot(JSON.stringify(snapshot)), snapshot);
      assert.equal(
        snapshot.history.filter((a) => a.action === "fold").length,
        table === "hu" ? 0 : table === "6max" ? 4 : 7,
      );
      if (line === "squeeze") {
        assert.equal(snapshot.potCbb, 2800); // CO 12.5 + BTN 2.5 + SB 0.5 + BB 12.5
        assert.equal(snapshot.history.at(-1)?.seat, "BTN");
        assert(!snapshot.source.label.includes("six-max-joint/1"));
      }
      if (line === "limp") {
        assert.equal(snapshot.potCbb, 200);
        assert.equal(snapshot.history.at(-1)?.action, "check");
        for (const c of allCombos)
          close((branches.call[c] ?? 0) + (branches.three[c] ?? 0), 10000);
      }
      if (line === "iso")
        close(
          mass(branches.defend),
          (mass(branches.open) * presetTargets(form).defend) / 100,
        );
      if (table === "9max") {
        const first = seatOptions(table, line).find(
          (x) => x.first === "UTG+2",
        )!;
        const other = generatePreset({ ...form, ...first });
        assert.equal(other.snapshot.history[2].seat, "UTG+2");
        assert(!other.snapshot.source.label.includes("six-max-joint/1"));
      }
    }
});
test("percentages apply once to the chosen parent and reject empty or impossible paths", () => {
  const form = defaultPreset("6max", "4bp");
  const input = {
    ...form,
    targets: {
      open: "31.125",
      call: "27",
      three: "6",
      defend: "40",
      four: "14.5",
      last: "20",
    },
  };
  const { snapshot, branches } = generatePreset(input);
  close(mass(snapshot.oop), 1326 * 0.06 * 0.2);
  close(mass(snapshot.ip), 1326 * 0.31125 * 0.145);
  for (const c of allCombos) {
    assert(
      (branches.defend[c] ?? 0) + (branches.four[c] ?? 0) <=
        (branches.open[c] ?? 0),
    );
    assert((branches.last[c] ?? 0) <= (branches.three[c] ?? 0));
  }
  assert.throws(
    () => generatePreset({ ...input, targets: { call: "99", three: "2" } }),
    /capacity/,
  );
  assert.throws(
    () => generatePreset({ ...input, targets: { three: "" } }),
    /target/,
  );
  assert.throws(
    () => generatePreset({ ...input, targets: { last: "0" } }),
    /empty/,
  );
  assert.throws(
    () => generatePreset({ ...form, sizes: { ...form.sizes, four: "17.49" } }),
    /min-raise/,
  );
  const shallow = defaultPreset("hu", "srp");
  assert.doesNotThrow(() =>
    generatePreset({
      ...shallow,
      sizes: { ...shallow.sizes, stack: "5", three: "" },
      targets: { three: "0" },
    }),
  );
  assert.throws(
    () =>
      generatePreset({
        ...shallow,
        sizes: { ...shallow.sizes, stack: "5" },
        targets: { three: "8" },
      }),
    /all-in/,
  );
});
