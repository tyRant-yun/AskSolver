import { test } from "node:test";
import assert from "node:assert/strict";
import { cpuThreads } from "../../runtime/engines/cpu-execution.ts";
import { cpuExecutionSchema } from "../../contracts/solver/cpu-execution.ts";
test("CPU execution selects bounded defaults, explicit single and rejects invalid configuration", () => {
  assert.equal(cpuThreads(undefined, 24), 16);
  assert.equal(cpuThreads(undefined, 4), 2);
  assert.equal(cpuThreads("1", 24), 1);
  for (const v of ["0", "25", "abc", "1.5", ""])
    assert.throws(() => cpuThreads(v, 24));
  assert.equal(
    cpuExecutionSchema.parse({
      backendId: "upstream-dcfr-cpu-rayon/1",
      threads: 16,
      parallelCompiled: true,
    }).threads,
    16,
  );
  assert.throws(() =>
    cpuExecutionSchema.parse({
      backendId: "upstream-dcfr-cpu-single/1",
      threads: 16,
      parallelCompiled: true,
    }),
  );
});
