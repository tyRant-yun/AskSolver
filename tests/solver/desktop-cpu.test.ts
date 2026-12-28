import { backgroundCpu } from "../../src/app/desktop-status.ts";
import type { DesktopTask } from "../../contracts/desktop-platform.ts";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { CpuQuotes, cpuSpace } from "../../runtime/desktop-cpu.ts";
const MiB = 2 ** 20;
const settings = { name: "A", frame: "actual", threads: 8, bits: 32 };
const plan = {
  ram: 500 * MiB,
  activeThreads: 1,
  encoderWorkers: 2,
  disk: 4 * MiB,
  blocked: [],
};
test("CPU estimates are bound to normalized compute inputs and never authorize a changed job", () => {
  const q = new CpuQuotes();
  const unknown = {
    minBytes: 64 * MiB,
    claimDisk: true,
    diskBytes: 1,
    cpuThreads: 8,
  };
  assert.deepEqual(q.request("run", settings), unknown);
  const actual = q.remember(settings, plan);
  assert.deepEqual(actual, {
    memoryBytes: 500 * MiB,
    cpuThreads: 2,
    diskBytes: 4 * MiB,
  });
  assert.deepEqual(q.request("run", { ...settings, name: "review" }), {
    minBytes: plan.ram,
    claimDisk: true,
    cpuThreads: 2,
    diskBytes: plan.disk,
  });
  assert.deepEqual(
    q.request("run", { ...settings, frame: "changed" }),
    unknown,
  );
  assert.deepEqual(q.request("run", { ...settings, bits: 16 }), unknown);
  assert.deepEqual(q.request("resume", settings), unknown);
  assert.equal(q.remember(settings, { ...plan, blocked: ["disk"] }), undefined);
  assert.deepEqual(q.request("run", settings), unknown);
  assert.equal(q.remember(settings, { ...plan, ram: NaN }), undefined);
});
test("native library limit includes already stored files and at most the grant", () => {
  const volume = {
    usedBytes: 75 * MiB,
    availableBytes: 50 * MiB,
    freeBytes: 82 * MiB,
    libraryBytes: 125 * MiB,
  };
  assert.equal(cpuSpace(volume, 20 * MiB), 95 * MiB);
  assert.equal(cpuSpace(volume, 90 * MiB), 125 * MiB);
  assert.equal(cpuSpace(volume, 0), 75 * MiB);
  assert.equal(cpuSpace(volume), 125 * MiB);
});

test("solver history surfaces background CPU failures and prioritizes live work", () => {
  const failed: DesktopTask = {
    id: "a".repeat(32), kind: "cpu", priority: "background", status: "failed",
    queuedAt: 1, updatedAt: 3, read: false, reserveBytes: 0, interruptible: false,
  };
  const running: DesktopTask = { ...failed, id: "b".repeat(32), status: "running", updatedAt: 2 };
  assert.equal(backgroundCpu([{ ...failed, priority: "normal" }, { ...failed, kind: "verify" }]), undefined);
  assert.equal(backgroundCpu([{ ...running, status: "succeeded" }, failed]), failed);
  assert.equal(backgroundCpu([failed, running]), running);
});
