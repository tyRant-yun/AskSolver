import { test } from "node:test";
import assert from "node:assert/strict";
import {
  handStudyUrl,
  initialStudyPhase,
} from "../../src/modules/analysis/study-routing.ts";
test("legacy hand identity and decision/report survive routing into the sole study workspace", () => {
  const url = new URL(
    handStudyUrl("?hand=h1&decision=7&report=r2&marked=1&resume=old"),
    "http://localhost",
  );
  assert.equal(url.pathname, "/solver/real");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    hand: "h1",
    decision: "7",
    report: "r2",
    marked: "1",
  });
  assert.equal(initialStudyPhase("?records=1"), "preflop");
  assert.equal(initialStudyPhase("?unrelated=1"), "preflop");
  assert.equal(initialStudyPhase("?new=1"), "postflop");
});
