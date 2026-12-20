import { test } from "node:test";
import assert from "node:assert/strict";
import {
  historyFor,
  recordRange,
  travelRange,
} from "../../src/modules/analysis/range-builder-history.ts";
import { generateRange } from "../../src/modules/analysis/range-builder-model.ts";
import {
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";

test("one edit restores all original suit weights including blocked and tiny values, redo survives a no-op", () => {
  const original = parseRange("AsAh:37.125 AdAc:0.00000000001");
  const generated = generateRange("polar", 17.125, original);
  const changed = recordRange(historyFor(original), generated);
  const afterSave = historyFor(parseRange(rangeText(generated)), changed);
  const back = travelRange(afterSave, false);
  assert.deepEqual(back.current, original);
  assert.deepEqual(
    travelRange(recordRange(back, { ...original, AsKs: 0 }), true).current,
    generated,
  );
  const branch = recordRange(back, parseRange("QQ:30"));
  assert.equal(travelRange(branch, true), branch);
});

test("a seat swap or a new raw draft invalidates the old undo and redo stacks", () => {
  const before = recordRange(historyFor(parseRange("AA")), parseRange("KK"));
  const replacement = parseRange("54s:23.45");
  for (const history of [before, travelRange(before, false)]) {
    const updated = historyFor(replacement, history);
    assert.deepEqual(travelRange(updated, true).current, replacement);
    assert.deepEqual(travelRange(updated, false).current, replacement);
  }
});
