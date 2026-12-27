import assert from "node:assert/strict";
import test from "node:test";
import { capacity, editSlot } from "../../src/modules/analysis/studio-line.ts";
import {
  automaticDecision,
  profileAllocation,
  type AutomaticTarget,
} from "../../src/modules/analysis/range-studio-profile.ts";
import {
  blankStudio,
  parseStudio,
  readStudioFile,
  studioFileText,
} from "../../src/modules/analysis/studio-session.ts";
import {
  rememberTargets,
  restoreTargets,
} from "../../src/modules/analysis/studio-automatic.ts";

const call: AutomaticTarget = {
  shape: "condensed",
  basis: "deck",
  percent: 34,
};
const raise: AutomaticTarget = { shape: "polar", basis: "deck", percent: 9.6 };
function linked() {
  const line = blankStudio(["BTN", "BB"]);
  line.slot = "three";
  const preferences = { premiumSlowplay: 17, individualSlowplay: { KK: 31 } };
  const split = automaticDecision(
    capacity(line.ranges, "call", true),
    line,
    { call, raise },
    preferences,
  );
  const ranges = { ...line.ranges, call: split.call, three: split.raise };
  return rememberTargets(line, ranges, { call, raise, preferences });
}
test("only unchanged generated siblings regain joint editing from a line or a local save", () => {
  const a = linked();
  for (const b of [
    readStudioFile(studioFileText(a))[0],
    parseStudio(JSON.stringify(a)),
  ]) {
    assert.deepEqual(restoreTargets(b).automatic, a.automatic);
    assert.equal(
      restoreTargets(b).automatic?.call?.preferences?.individualSlowplay?.KK,
      31,
    );
    const weights = { ...b.ranges.call, AsAh: b.ranges.call.AsAh - 1e-8 };
    const changed = restoreTargets({
      ...b,
      ranges: { ...b.ranges, call: weights },
    });
    assert.equal(changed.automatic?.call, undefined);
    assert.equal(changed.ranges.call.AsAh, weights.AsAh);
    assert.equal(
      restoreTargets({ ...b, sizes: { ...b.sizes, stack: "90" } }).automatic
        ?.call,
      undefined,
    );
    assert.equal(
      restoreTargets({ ...b, pair: ["CO", "BB"] }).automatic?.call,
      undefined,
    );
    assert.equal(rememberTargets(b, b.ranges).automatic?.call, undefined);
  }
});
test("a single automatic target against a partial parent can be replayed but a hand edit or parent change releases it", () => {
  const line = blankStudio(["BTN", "BB"]);
  line.slot = "four";
  line.ranges.open = { AsAh: 0.13, KhKd: 8900 };
  line.ranges.defend = { AsAh: 0.08, KhKd: 2000 };
  const raise: AutomaticTarget = {
    shape: "linear",
    basis: "parent",
    percent: 35,
  };
  const w = profileAllocation({
    ...raise,
    context: line,
    capacity: capacity(line.ranges, "four"),
    parentMass: 8900.13 / 10000,
  }).weights;
  const next = rememberTargets(line, editSlot(line.ranges, "four", w), {
    raise,
  });
  const restored = restoreTargets(parseStudio(JSON.stringify(next)));
  assert.deepEqual(restored.automatic?.defend?.raise, raise);
  assert.equal(
    rememberTargets({ ...next, slot: "defend" }, next.ranges).automatic?.defend,
    undefined,
  );
  const changed = rememberTargets(
    { ...next, slot: "open" },
    editSlot(next.ranges, "open", { KhKd: 400 }),
  );
  assert.equal(changed.automatic?.defend, undefined);
  assert.equal(
    restoreTargets({ ...changed, automatic: next.automatic }).automatic?.defend,
    undefined,
  );
  assert.equal(restoreTargets(blankStudio()).automatic, undefined);
});
