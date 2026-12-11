import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assessCpuMemory,
  sampleHostMemory,
} from "../../runtime/engines/host-memory.ts";

const MiB = 1024 ** 2;
const GiB = 1024 * MiB;
test("CPU tree budget keeps both model ceiling and live OS reserve", () => {
  const host = { availableBytes: 4 * GiB, totalBytes: 16 * GiB };
  assert.equal(assessCpuMemory(1 * GiB, 2 * GiB, host).fits, true);
  assert.equal(assessCpuMemory(3 * GiB, 2 * GiB, host).fits, false);
  const blocked = assessCpuMemory(1 * GiB, 2 * GiB, {
    ...host,
    availableBytes: 2 * GiB,
  });
  assert.equal(blocked.fits, false);
  if (!blocked.fits) assert.match(blocked.reason, /CPU 内存不足/);
});
test("no speculative solve on invalid or exhausted memory observations", () => {
  for (const availableBytes of [NaN, -1, Infinity, 17 * GiB, 0])
    assert.equal(
      assessCpuMemory(100 * MiB, 2 * GiB, {
        availableBytes,
        totalBytes: 16 * GiB,
      }).fits,
      false,
    );
  const host = sampleHostMemory();
  assert.ok(host.totalBytes > 0 && host.availableBytes <= host.totalBytes);
});
