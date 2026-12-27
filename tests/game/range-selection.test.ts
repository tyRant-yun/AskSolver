import test from "node:test";
import assert from "node:assert/strict";
import { allCombos } from "../../src/modules/study/domain.ts";
import {
  rectangle,
  selectionKeys,
  selectedMass,
  writeSelection,
  percentageFromMass,
} from "../../src/modules/analysis/range-selection.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";
test("rectangles are reversible, suit filters keep blockers explicit and ctrl toggles physical hands", () => {
  const area = rectangle(14, 0);
  assert.deepEqual([...area.cells], [0, 1, 13, 14]);
  const plus = rectangle(2, 2, area, true);
  const hearts = { ...plus, suit: "h" as const };
  const dead = new Set(["AsAh", "AhKh"]);
  assert.equal(selectionKeys(area, dead).length, 28);
  assert.equal(selectionKeys(hearts, dead).length, 14);
  assert.equal(selectionKeys({ ...hearts, live: true }, dead).length, 12);
  assert.deepEqual([...rectangle(2, 2, plus, true).cells], [...area.cells]);
  assert.equal(selectionKeys(rectangle(0, 168), dead).length, allCombos.length);
  assert.throws(() => rectangle(-1, 2));
});
test("target combo count scales each partial capacity and stepping never exceeds that capacity", () => {
  const caps = { AsAh: 7000, AdAc: 500, AhKh: 1e-12 };
  const keys = [...Object.keys(caps), "KsKh"];
  assert(Math.abs(selectedMass(keys, caps) - 0.75) < 1e-12);
  const source = { AsKs: 131.5 };
  const next = writeSelection(source, keys, "set", 50, caps);
  assert.deepEqual(next, { ...source, AsAh: 3500, AdAc: 250, AhKh: 5e-13 });
  assert.deepEqual(writeSelection(next, keys, "shift", 70, caps), {
    ...source,
    ...caps,
  });
  assert.deepEqual(writeSelection(next, keys, "shift", -50, caps), source);
  assert.deepEqual(
    writeSelection({}, ["AsAh"], "set", 0.29),
    parseRange("AsAh:0.29"),
  );
  assert.equal(percentageFromMass("132.6", 1326), "10");
  assert.equal(percentageFromMass("0.0000000000001", 1), "0.00000000001");
  assert.equal(percentageFromMass("10", 9), "");
  assert.throws(() => writeSelection({}, ["AsAs"], "set", 0));
  assert.throws(() => writeSelection({}, ["AsAh"], "set", -5));
  assert.equal(percentageFromMass("1e-3", 9), "");
  assert.equal(percentageFromMass("0.1", 0), "");
  assert.equal(percentageFromMass("0.125", 0.25), "50");
});
