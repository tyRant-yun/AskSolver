import assert from "node:assert/strict";
import { test } from "node:test";
import { checkProductReleaseBaseline, isProductOrigin } from "../../desktop/require-main-baseline.mjs";

test("desktop packaging accepts only the canonical Riverline repository", () => {
  for (const url of ["https://github.com/tyRant-yun/riverline.git", "git@github.com:tyRant-yun/riverline.git", "https://github.com/tyRant-yun/riverline"]) assert.ok(isProductOrigin(url));
  for (const url of ["https://github.com/tyRant-yun/poker_coach.git", "https://github.com/other/riverline.git", "https://github.com/tyRant-yun/riverline-copy.git"]) assert.ok(!isProductOrigin(url));
});

const local = "a".repeat(40);
const clean = { expected:local, local, remote:local, dirty:"", ignored:"", srcTree:"b".repeat(40) };
test("a clean reviewed checkout of official main has explicit commit and UI tree identity", () => {
  assert.deepEqual(checkProductReleaseBaseline(clean), {productCommit:local,productSrcTree:clean.srcTree});
});
test("an obsolete or unpublished product commit cannot create a distributable", () => {
  assert.throws(() => checkProductReleaseBaseline({...clean,remote:"c".repeat(40)}), /differ/);
  assert.throws(() => checkProductReleaseBaseline({...clean,expected:"invalid"}), /full product commit/);
});
test("modified, untracked or ignored product inputs block packaging", () => {
  for (const state of [{dirty:" M src/a.ts"},{dirty:"?? public/a.json"},{ignored:"public/private.json"}]) {
    assert.throws(() => checkProductReleaseBaseline({...clean,...state}), /clean checkout/);
  }
});
