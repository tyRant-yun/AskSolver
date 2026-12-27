import { test } from "node:test";
import { strict as assert } from "node:assert";
import { Duplex } from "node:stream";
import { setImmediate as tick } from "node:timers/promises";
import {
  DesktopPlatform,
  type DesktopGrant,
  DesktopResourceError,
} from "../../runtime/desktop-platform.ts";

function bridge() {
  const sent: Array<{
    op: string;
    id: string;
    budget?: unknown;
    pid?: number;
  }> = [];
  const wire = new Duplex({
    read() {},
    write(b, _, done) {
      sent.push(JSON.parse(b));
      done();
    },
  });
  const p = new DesktopPlatform();
  assert(p.attach(wire));
  const send = (command: object) =>
    wire.push(JSON.stringify({ id: sent.at(-1)?.id, ...command }) + "\n");
  return { sent, send, p };
}
const plan = {
  kind: "node-lock",
  priority: "background",
  interruptible: true,
  budget: { minBytes: 258 * 2 ** 20, maxBytes: 6 * 2 ** 30 },
} as const;
test("a signed-in worker consumes only the actual, bounded total grant and may track its own child", async (t) => {
  const { sent, send, p } = bridge();
  t.after(() => p.close());
  let held!: DesktopGrant;
  const result = p.run(plan, async (_, g) => {
    held = g;
    g.track(undefined);
    g.track(123);
    g.track(124);
    return g.memoryBytes;
  });
  assert.deepEqual(sent[0].budget, plan.budget);
  send({ action: "start", grant: { memoryBytes: 3 * 2 ** 30, cpuThreads: 3 } });
  assert.equal(await result, 3 * 2 ** 30);
  assert.equal(held.cpuThreads, 3);
  held.track(125);
  await tick();
  assert.deepEqual(
    sent.map((r) => r.op),
    ["submit", "track", "finish"],
  );
  assert.equal(sent[1].pid, 123);
});
test("disk sampling failure neither grants nor fabricates a free byte count", async (t) => {
  const { send, p } = bridge();
  t.after(() => p.close());
  const result = p.run(plan, async () => assert.fail());
  send({ action: "refuse", reason: "STORAGE_SAMPLE_FAILED" });
  await assert.rejects(result, { code: "STORAGE_SAMPLE_FAILED" });
});
test("budget refusal preserves dimensions and never runs the worker", async (t) => {
  const { send, p } = bridge();
  t.after(() => p.close());
  for (const resource of [
    "sample",
    "ceiling",
    "job-commit",
    "ram",
    "commit",
    "process-commit",
    "reservation",
    "disk",
    "vram",
    "cpu",
  ]) {
    const required = plan.budget.minBytes;
    const result = p.run(plan, async () => assert.fail());
    send({ action: "refuse", reason: resource, required, available: 0 });
    await assert.rejects(
      result,
      (e) =>
        e instanceof DesktopResourceError &&
        e.code === "RESOURCE_LIMIT" &&
        e.resource === resource &&
        e.required === required &&
        e.available === 0,
    );
  }
});
test("missing, undersized or oversized grants and duplicated reservations are never executable", async (t) => {
  const { sent, send, p } = bridge();
  t.after(() => p.close());
  await assert.rejects(
    p.run({ ...plan, reserveBytes: 1 }, async () => assert.fail()),
    { code: "INVALID_INPUT" },
  );
  await assert.rejects(
    p.run({ ...plan, budget: { minBytes: -1 } }, async () => assert.fail()),
    { code: "INVALID_INPUT" },
  );
  assert.equal(sent.length, 0);
  for (const grant of [
    undefined,
    { memoryBytes: 1, cpuThreads: 8 },
    { memoryBytes: 7 * 2 ** 30, cpuThreads: 8 },
  ]) {
    const run = p.run(plan, async () => assert.fail());
    send({ action: "start", grant });
    await assert.rejects(run, { code: "PLATFORM_UNAVAILABLE" });
    assert.equal(sent.at(-1)?.op, "finish");
  }
});
test("CPU preflight can release surplus once, only under the original grant", async (t) => {
  const { sent, send, p } = bridge();
  t.after(() => p.close());
  const budget = {
    minBytes: 64 << 20,
    claimDisk: true,
    diskBytes: 1,
    cpuThreads: 3,
  };
  await assert.rejects(
    p.run({ ...plan, budget }, async () => 0),
    /INVALID_INPUT/,
  );
  const quote = { memoryBytes: 256 << 20, diskBytes: 512 << 20, cpuThreads: 2 };
  let held!: DesktopGrant;
  const result = p.run({ ...plan, kind: "cpu", budget }, async (_, g) => {
    held = g;
    assert(g.confirmCPU);
    g.confirmCPU({ ...quote, diskBytes: 2 ** 33 });
    g.confirmCPU({ ...quote, cpuThreads: 4 });
    g.confirmCPU(quote);
    g.confirmCPU(quote);
  });
  send({
    action: "start",
    grant: { memoryBytes: 2 ** 32, cpuThreads: 3, diskBytes: 2 ** 32 },
  });
  await result;
  held.confirmCPU?.(quote);
  assert.deepEqual(
    sent.map((s) => s.op),
    ["submit", "confirm-cpu", "finish"],
  );
  assert.deepEqual(sent[1], { op: "confirm-cpu", id: sent[0].id, quote });
});
test("NodeLock work limits cross the scheduler without raw result, paths or byte relabeling", async (t) => {
  const { sent, send, p } = bridge();
  t.after(() => p.close());
  const detail = {
    stage: "paired-work",
    unit: "work",
    required: 487688640,
    limit: 250000000,
  };
  for (const item of [
    detail,
    { ...detail, unit: "bytes" },
    { ...detail, untrusted: "private body" },
  ]) {
    const pending = p.run(plan, async () => {
      throw Object.assign(Error("private text"), {
        code: "RESOURCE_LIMIT",
        limitDetail: item,
      });
    });
    send({ action: "start", grant: { memoryBytes: 2 ** 30, cpuThreads: 1 } });
    await assert.rejects(pending, /private text/);
    const finish = sent.at(-1);
    assert.equal(finish?.op, "finish");
    assert(!JSON.stringify(finish).includes("private"));
    if (item === detail)
      assert.deepEqual(finish, {
        op: "finish",
        id: finish?.id,
        status: "failed",
        reason: "LOCK_LIMIT",
        limitDetail: detail,
      });
    else assert(!Object.hasOwn(finish ?? {}, "limitDetail"));
  }
});
