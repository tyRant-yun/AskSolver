import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseRange,
  effectiveRange,
  effectiveStudyRanges,
} from "../../src/modules/analysis/range-text.ts";
import {
  initialStudyDraft,
  restoreStudyDraft,
  sameStudyDraft,
} from "../../src/modules/analysis/study-draft.ts";
test("raw ranges survive public-card blocking, board replacement and draft recovery without rescaling", () => {
  const raw = parseRange("AA:37.125 QhQd:50.125"),
    board = ["Ac", "9h", "7d", "4c"],
    r = effectiveRange(raw, board);
  assert.equal(r.inputCount, 7);
  assert.equal(r.excluded.length, 3);
  assert.equal(r.effectiveCount, 4);
  assert.equal(r.weights.AhAd ?? r.weights.AdAh, 3712.5);
  assert.equal(Object.values(raw).filter((v) => v === 3712.5).length, 6);
  const restored = effectiveRange(raw, ["2c", "9h", "7d", "4c"]);
  assert.equal(restored.effectiveCount, 7);
  assert.deepEqual(restored.weights, raw);
  const pair = effectiveStudyRanges(
    "AA:37.125 QhQd:50.125",
    "KhKd:70 JhTh:25.125",
    board.join(" "),
  );
  assert.equal(pair.ranges[0].effectiveCount, 4);
  const draft = {
    ...initialStudyDraft,
    board: board.join(" "),
    oop: "AA:37.125 QhQd:50.125",
    ip: "KhKd:70 JhTh:25.125",
    maxSeconds: "2",
  };
  const loaded = restoreStudyDraft({
    ...draft,
    streetMenus: JSON.stringify(draft.streetMenus),
  });
  assert.equal(loaded.oop, draft.oop);
  assert(
    sameStudyDraft(loaded, {
      ...loaded,
      oop: Object.entries(r.weights)
        .map(([c, w]) => `${c}:${w / 100}`)
        .join(" "),
    }),
  );
  assert.throws(
    () => effectiveStudyRanges("AcAd:37.125", "KhKd:100", board.join(" ")),
    /OOP有效范围为空/,
  );
  assert.throws(
    () => effectiveStudyRanges("AsAh:50", "AsKd:100", "2c 9h 7d 4c"),
    /没有合法联合私牌/,
  );
  assert.throws(() => parseRange("AcAd:50 AdAc:30"), /重复/);
  assert.throws(() => effectiveRange(raw, ["Ac", "Ac"]), /重复/);
});
