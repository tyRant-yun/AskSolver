import { test } from "node:test";
import assert from "node:assert/strict";
import { editPathLanguage } from "../../src/i18n/study-setup.ts";
import { parseRiverTree } from "../../src/modules/analysis/river-tree-draft.ts";

test("editing translated river actions preserves exact amounts, percent units and wire actions", () => {
  const en = "Check > Bet 33.33% > Raise 60%\nBet to 2.75 > Raise to 6.25\nBet 120% > All-in > Fold";
  const zh = "过牌 > 下注 33.33% > 加注 60%\n下注至 2.75 > 加注至 6.25\n下注 120% > 全下 > 弃牌";
  assert.equal(editPathLanguage(en, false), zh);
  assert.equal(editPathLanguage(zh, true), en);
  assert.deepEqual(parseRiverTree(editPathLanguage(en, false), 500, 2000), parseRiverTree(zh, 500, 2000));
  assert.equal(editPathLanguage("NotAnAction", false), "NotAnAction");
  assert.throws(() => parseRiverTree(editPathLanguage("Check > Raise 60%", false), 500, 2000));
});
