import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyFlopJob,
  nextFlopBoard,
  parseFlopBatch,
  type BatchBoard,
} from "../../src/modules/analysis/flop-batch-plan.ts";
import type { RealJob } from "../../src/modules/analysis/real-domain.ts";
const spec = {
  kind: "real-spec",
  id: "real-spec-1",
  version: 1,
  contentHash: "a".repeat(64),
};
const ref = {
  kind: "real-job",
  id: "real-job-1",
  version: 1,
  contentHash: "b".repeat(64),
};
const base: BatchBoard = {
  board: ["As", "2c", "5s"],
  coverage: 0.03,
  status: "ready",
  spec,
};
const running = { ref, spec, status: "running" } as RealJob;
test("resume observes the exact unfinished job first and never switches IDs", () => {
  const row = applyFlopJob(base, running);
  assert.equal(row.status, "running");
  assert.equal(nextFlopBoard([base, row]), 1);
  assert.throws(
    () => applyFlopJob(row, { ...running, ref: { ...ref, id: "real-job-2" } }),
    /不一致/,
  );
  assert.throws(
    () => applyFlopJob(base, { ...running, status: "completed" }),
    /未返回固定解/,
  );
});
test("a restored batch must use the same anchor, at most one in-flight row and unique flops", () => {
  const anchor = "c".repeat(64);
  const row = applyFlopJob(base, running);
  const plan = {
    version: 1,
    anchor,
    budget: 20,
    boards: [row, { ...base, board: ["Ad", "2h", "7h"] }],
  };
  assert.deepEqual(
    parseFlopBatch(JSON.stringify(plan), anchor),
    JSON.parse(JSON.stringify(plan)),
  );
  assert.equal(parseFlopBatch(JSON.stringify(plan), "other-anchor"), undefined);
  assert.equal(
    parseFlopBatch(
      JSON.stringify({
        ...plan,
        boards: [row, { ...row, board: ["Ad", "2h", "7h"] }],
      }),
      anchor,
    ),
    undefined,
  );
  assert.equal(
    parseFlopBatch(
      JSON.stringify({
        ...plan,
        boards: [row, { ...base, board: [...base.board].reverse() }],
      }),
      anchor,
    ),
    undefined,
  );
});
