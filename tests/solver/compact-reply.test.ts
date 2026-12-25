import { test } from "node:test";
import assert from "node:assert/strict";
import { readCompactReply } from "../../src/modules/analysis/compact-reply";

test("a 200 transport carrying a business failure is not an active solve", () => {
  const failure = { ok: false, code: "NOT_FOUND", message: "未知业务工具" };
  for (const action of ["list", "status", "plan", "run"]) {
    assert.throws(
      () => readCompactReply(action, true, failure),
      /未知业务工具/,
    );
  }
  assert.throws(() => readCompactReply("status", true, {}));
  assert.throws(() => readCompactReply("status", true, { stage: "running" }));
  assert.throws(() => readCompactReply("status", false, { stage: "idle" }));
});

test("idle needs no id; an identified active job keeps its original state", () => {
  for (const status of [{ stage: "idle" }, { stage: "running", id: "job-1" }]) {
    assert.equal(readCompactReply("status", true, status), status);
  }
});
