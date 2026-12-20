import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blankStudio,
  parseStudio,
  transfer,
} from "../../src/modules/analysis/studio-session.ts";
import {
  parseRange,
  studyBoard,
  effectiveStudyRanges,
} from "../../src/modules/analysis/range-text.ts";
import { studyDraftSchema } from "../../src/modules/analysis/study-draft.ts";

test("HU line reopens with anchors, decimals, seats and full pre-blocker support", () => {
  const data = blankStudio();
  data.sizes.three = "10.75";
  data.anchors.open = [{ AdAc: 3712.5 }];
  const copy = parseStudio(JSON.stringify(data));
  assert.deepEqual(copy, data);
  const draft = studyDraftSchema.parse(transfer(copy, "defend"));
  assert.equal(draft.pot, "21.5");
  assert.equal(draft.stack, "89.25");
  assert.equal(draft.board, "");
  for (const [text, w] of [
    [draft.ip, copy.ranges.defend],
    [draft.oop, copy.ranges.three],
  ] as const) {
    const parsed = parseRange(text);
    assert.equal(Object.keys(parsed).length, Object.keys(w).length);
    for (const c in w) assert(Math.abs(parsed[c] - w[c]) < 1e-9);
  }
  const input = effectiveStudyRanges(draft.oop, draft.ip, "8h7d2c");
  assert.deepEqual(
    input,
    effectiveStudyRanges(draft.oop, draft.ip, "8h 7d 2c"),
  );
  assert.throws(() => studyBoard("8h8h2c"));
  assert.throws(() => studyBoard("8h7d2"));
});
test("invalid line backups and ambiguous amounts cannot seed a study", () => {
  const original = blankStudio();
  const encoded = JSON.stringify(original);
  assert.throws(() => parseStudio(encoded.slice(1)));
  assert.throws(() => parseStudio('{"__proto__":{},' + encoded.slice(1)));
  assert.throws(() =>
    parseStudio(
      JSON.stringify({ ...original, anchors: { three: [{ XX: 5000 }] } }),
    ),
  );
  assert.throws(() =>
    parseStudio(
      JSON.stringify({ ...original, ranges: { ...original.ranges, open: {} } }),
    ),
  );
  original.sizes.three = "0x10";
  assert.throws(() => transfer(original, "defend"));
  assert.equal(transfer(original, "call").pot, "5");
});
