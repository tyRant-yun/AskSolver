import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectFlopBatchInput } from "../../src/modules/analysis/flop-report-batch-input.ts";
test("batch candidates preserve sequence and normalize pasted card codes without accepting alternate duplicates", () => {
  assert.deepEqual(inspectFlopBatchInput("2C, 3D  7h；aS 4d 8h"), [
    ["2c", "3d", "7h"],
    ["As", "4d", "8h"],
  ]);
  assert.throws(() => inspectFlopBatchInput("2c 3d 7h\n7h 3d 2c"), /重复/);
  assert.throws(() => inspectFlopBatchInput("2c 2c 7h"), /不同/);
  assert.throws(() => inspectFlopBatchInput("2c 3d 77h"), /有效/);
  assert.throws(() => inspectFlopBatchInput("2c 3d 7h;As 4d 8h", 1), /1–1/);
});
