import { test } from "node:test";
import { strict as assert } from "node:assert";
import { Duplex } from "node:stream";
import { setImmediate as tick } from "node:timers/promises";
import { DesktopPlatform } from "../../runtime/desktop-platform.ts";

function setup() {
  const sent: Array<{
    op: string;
    id: string;
    reason?: string;
    status?: string;
  }> = [];
  const wire = new Duplex({
    read() {},
    write(b, _, next) {
      sent.push(JSON.parse(b));
      next();
    },
  });
  wire.setEncoding = () => {
    throw Error("ERR_HTTP_SOCKET_ENCODING");
  };
  const platform = new DesktopPlatform();
  assert(platform.attach(wire));
  const tell = (id: string, action: string, reason?: string) =>
    wire.push(JSON.stringify({ id, action, reason }) + "\n");
  return { platform, wire, sent, tell };
}

test("gateway writes are one-shot and cancellation waits until the file handle closes", async (t) => {
  const { platform, wire, sent, tell } = setup();
  t.after(() => platform.close());
  const budget = {
    minBytes: 80 << 20,
    maxBytes: 80 << 20,
    diskBytes: 2 ** 31 + 7,
  };
  const plan = {
    kind: "verify",
    priority: "normal",
    interruptible: true,
    budget,
  } as const;
  let reads = 0;
  const token = "a".repeat(64),
    file = "d28ad6a6-7efc-4c30-abcd-123456789abc";
  for (const mode of ["ok", "cancel", "lost"]) {
    const run = platform.run(plan, async (_, grant) => {
      assert(grant.upload);
      assert(grant.watchRead);
      grant.watchRead(() => reads++);
      const identity = { dev: "123", ino: "983", size: "0", mtimeNs: "0" };
      const copy = grant.upload(token, file, identity);
      await assert.rejects(grant.upload(token, file, identity), {
        code: "PLATFORM_UNAVAILABLE",
      });
      await copy;
      return 42;
    });
    const id = sent.at(-1)!.id;
    wire.push(
      JSON.stringify({
        id,
        action: "start",
        grant: {
          memoryBytes: budget.minBytes,
          diskBytes: budget.diskBytes,
          cpuThreads: 1,
        },
      }) + "\n",
    );
    await tick();
    assert.deepEqual(sent.at(-1), {
      op: "upload",
      id,
      upload: { token, file, dev: "123", ino: "983" },
    });
    if (mode === "lost") {
      platform.close();
      await assert.rejects(run, { name: "AbortError" });
    } else if (mode === "cancel") {
      tell(id, "abort");
      await tick();
      assert.equal(sent.at(-1)?.op, "upload");
      tell(id, "upload-failed");
      await assert.rejects(run, { name: "AbortError" });
      assert.equal(sent.at(-1)?.status, "cancelled");
    } else {
      tell(id, "uploaded");
      tell(id, "verify-read");
      assert.equal(await run, 42);
      assert.equal(reads, 1);
      assert.equal(sent.at(-1)?.status, "succeeded");
    }
  }
});

test("coalesced policy views isolate subscribers and preserve the actual native rejection", async (t) => {
  const { platform, sent, tell } = setup();
  t.after(() => platform.close());
  const a = new AbortController();
  let calls = 0;
  const visit = async (signal: AbortSignal) => {
    calls++;
    signal.throwIfAborted();
    throw Object.assign(Error("private-path-input"), {
      code: "POLICY_VALUE_RESOURCE_LIMIT",
      reason: "VALUE_LIMIT_GROUP_CELLS",
    });
  };
  const plan = {
    kind: "values",
    priority: "interactive",
    share: "scope/key/board/seat",
    interruptible: true,
  } as const;
  const first = platform.run({ ...plan, signal: a.signal }, visit);
  const second = platform.run(plan, visit);
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(calls, 0);
  assert.equal(sent.length, 1);
  assert(!JSON.stringify(sent).includes("scope"));
  tell(sent[0].id, "start");
  await assert.rejects(second, { code: "POLICY_VALUE_RESOURCE_LIMIT" });
  assert.equal(calls, 1);
  assert.equal(sent.at(-1)?.status, "failed");
  assert.equal(sent.at(-1)?.reason, "VALUE_LIMIT_GROUP_CELLS");
  assert(!JSON.stringify(sent).includes("private"));
});

test("receiving cancellation does not release a reservation before cleanup", async (t) => {
  const { platform, sent, tell } = setup();
  t.after(() => platform.close());
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  const gate = { promise, resolve };
  const end = platform.run(
    { kind: "equity", priority: "interactive", interruptible: true },
    async (signal) => {
      await gate.promise;
      signal.throwIfAborted();
    },
  );
  const id = sent[0].id;
  tell(id, "start");
  await tick();
  tell(id, "abort");
  await tick();
  assert.equal(sent.length, 1);
  gate.resolve();
  await assert.rejects(end, { name: "AbortError" });
  assert.equal(sent.at(-1)?.status, "cancelled");
});

test("pressure, queued cancellation, bridge loss and committed success have distinct outcomes", async () => {
  const { platform, sent, tell, wire } = setup();
  const plan = {
    kind: "verify",
    priority: "background",
    reserveBytes: 65536,
  } as const;
  const no = platform.run(plan, async () => assert.fail());
  tell(sent[0].id, "refuse", "commit");
  await assert.rejects(no, { code: "DESKTOP_COMMIT_LIMIT" });
  const a = new AbortController();
  const queued = platform.run({ ...plan, signal: a.signal }, async () =>
    assert.fail(),
  );
  const id = sent.at(-1)!.id;
  a.abort();
  assert.equal(sent.at(-1)?.op, "cancel");
  tell(id, "refuse", "cancelled");
  await assert.rejects(queued, { name: "AbortError" });
  const done = platform.run(plan, async () => 42);
  tell(sent.at(-1)!.id, "start");
  assert.equal(await done, 42);
  assert.equal(sent.at(-1)?.status, "succeeded");
  const other = platform.run(plan, async () => assert.fail());
  wire.destroy();
  await assert.rejects(other, { code: "PLATFORM_UNAVAILABLE" });
  platform.close();
});

import {
  desktopSnapshot,
  desktopDiagnostic,
  redactedDiagnostic,
} from "../../contracts/desktop-platform.ts";
test("diagnostics include only bounded counters, component identities and known reasons", () => {
  const task = {
    kind: "values",
    status: "failed",
    priority: "interactive",
    reason: "VALUE_LIMIT_GROUP_CELLS",
    id: "e".repeat(32),
    read: false,
    interruptible: true,
    queuedAt: 1711234567000,
    updatedAt: 1711234567421,
    reserveBytes: 1024,
  };
  const detail = {
    stage: "paired-work",
    unit: "work",
    required: 487688640,
    limit: 250000000,
  };
  const refusal = {
    ...task,
    id: "c".repeat(32),
    kind: "node-lock",
    reason: "LOCK_LIMIT",
    limitDetail: detail,
  };
  const state = desktopSnapshot.parse({
    protocol: "asksolver.desktop/1",
    history: "ready",
    connected: true,
    memory: {
      known: true,
      physical: 123456789,
      available: 456,
      commitLimit: 814,
      commitFree: 433,
      processFree: 400,
    },
    headroom: {
      bytes: 0,
      limiting: "job-commit",
      heldRAM: 0,
      heldCommit: 2 ** 20,
      threads: 4,
      freeThreads: 0,
      jobFree: 0,
      workerLimit: 2 ** 30,
    },
    usage: {
      known: true,
      processes: 2,
      workingSet: 4096,
      private: 800,
      peakCommit: 2400,
      cpuMs: 34,
    },
    tasks: [
      task,
      { ...task, id: "d".repeat(32), reason: "PrivateName" },
      refusal,
    ],
  });
  const diag = desktopDiagnostic.parse({
    version: "0.4.0",
    product: "b".repeat(40),
    core: "a".repeat(40),
    compact: "c".repeat(64),
    cpuFiles: true,
    gpuFiles: true,
    logicalCpu: 8,
    avx2: true,
    writable: true,
    diskFree: 123456789,
    cuda: 13030,
    gpu: [
      {
        model: "Private label",
        driver: "560.1",
        freeMiB: 4001,
        totalMiB: 8192,
      },
    ],
  });
  const json = JSON.stringify(redactedDiagnostic(state, diag));
  assert(
    !json.includes("Private") &&
      !json.includes("1711234567") &&
      !json.includes("eee") &&
      !json.includes("123456789"),
  );
  assert(json.includes("VALUE_LIMIT_GROUP_CELLS") && json.includes("0.4.0"));
  assert(
    !desktopDiagnostic.safeParse({ ...diag, version: "C:/user/key" }).success,
  );
  assert.deepEqual(JSON.parse(json).recent.at(-1).limitDetail, detail);
  assert.deepEqual(JSON.parse(json).scheduler, {
    allocatableMiB: 0,
    limiting: "job-commit",
    pendingRamMiB: 0,
    pendingCommitMiB: 1,
    threads: 4,
    freeThreads: 0,
    jobFreeMiB: 0,
    processCapMiB: 1024,
  });
  assert(
    !desktopSnapshot.safeParse({
      ...state,
      headroom: { ...state.headroom, freeThreads: 5 },
    }).success,
  );
  for (const bad of [
    { ...refusal, kind: "cpu" },
    { ...refusal, status: "succeeded" },
    { ...refusal, limitDetail: { ...detail, unit: "bytes" } },
    { ...refusal, limitDetail: { ...detail, path: "private" } },
  ]) {
    assert(!desktopSnapshot.safeParse({ ...state, tasks: [bad] }).success);
  }
  assert(!desktopSnapshot.safeParse({ ...state, path: "workspace" }).success);
});

import {
  desktopRootTasks,
  scheduledPractice,
} from "../../runtime/desktop-operations.ts";
import type { RootState } from "../../contracts/solver/policy-evaluation.ts";
import type { PracticeStudies } from "../../runtime/game/practice-study.ts";

const initial: RootState = {
  status: "running",
  jobId: "a".repeat(32),
  archiveSha256: "b".repeat(64),
  physicalPath: [],
  evaluatorSha256: "c".repeat(64),
  bankProgress: { completed: 1, total: 3 },
  error: null,
  readiness: { ev: "deferred", equity: "deferred", "action-ev": "deferred" },
};

test("background root acknowledges once, waits for the actual terminal state and records the native cause", async (t) => {
  const { platform, sent, tell } = setup();
  t.after(() => platform.close());
  let state = initial,
    starts = 0;
  const read = desktopRootTasks(platform, async (_, action) => {
    if (action === "start-root") starts++;
    return state;
  });
  const id = "d".repeat(64);
  const a = read(id, "start-root"),
    b = read(id, "start-root");
  assert.equal(sent.length, 1);
  tell(sent[0].id, "start");
  assert.equal(await a, initial);
  assert.equal(await b, initial);
  assert.equal(starts, 1);
  state = { ...initial, status: "paused" };
  assert.equal((await read(id, "pause")).status, "paused");
  assert.equal(sent.length, 1);
  state = {
    ...initial,
    status: "resource-limit",
    error: "VALUE_LIMIT_GROUP_CELLS",
  };
  assert.equal(await read(id, "status"), state);
  await tick();
  assert.equal(sent.at(-1)?.status, "failed");
  assert.equal(sent.at(-1)?.reason, "VALUE_LIMIT_GROUP_CELLS");
  assert(!JSON.stringify(sent).includes(id));
});

test("pending root cancel cannot start the worker, a replacement does not finish the old job as success", async (t) => {
  const { platform, sent, tell } = setup();
  t.after(() => platform.close());
  let state: RootState = initial,
    starts = 0;
  const read = desktopRootTasks(platform, async (_, action) => {
    if (action === "start-root") starts++;
    return state;
  });
  const id = "d".repeat(64),
    queued = read(id, "start-root");
  await read(id, "cancel");
  assert.equal(sent.at(-1)?.op, "cancel");
  tell(sent[0].id, "refuse", "cancelled");
  await assert.rejects(queued, { name: "AbortError" });
  assert.equal(starts, 0);
  const next = read(id, "start-root");
  tell(sent.at(-1)!.id, "start");
  await next;
  state = { ...initial, status: "complete", jobId: "f".repeat(32) };
  await read(id, "status");
  await tick();
  assert.equal(sent.at(-1)?.status, "failed");
  assert.equal(sent.at(-1)?.reason, "POLICY_VALUE_EVICTED");
});

test("private practice work keeps its own cancellation and never shares across hands", async (t) => {
  const { platform, sent, tell } = setup();
  t.after(() => platform.close());
  let reviews = 0, restores = 0;
  const unused = async () => assert.fail("unexpected practice request");
  const raw: PracticeStudies = {
    list: unused,
    play: unused,
    load: unused,
    canRestore: () => true,
    restore: () => { restores++; },
    atStreetStart: unused,
    riverTopics: async (_review, signal) => {
      signal.throwIfAborted();
      return ["blocker"];
    },
    async review(...args: Parameters<PracticeStudies["review"]>) {
      reviews++;
      args[4]?.throwIfAborted();
      assert.equal(args[5], false, "a strategy-only review must not schedule EV");
      throw Object.assign(Error("no row for private hand"), {
        code: "INVALID_INPUT",
      });
    },
  };
  const scheduled = scheduledPractice(platform, raw);
  const ctrl = new AbortController();
  const run = (signal?: AbortSignal) =>
    scheduled.review(null!, null!, ["As", "Kd"], null!, signal, false);
  const one = run(ctrl.signal),
    two = run();
  assert.equal(sent.length, 2);
  assert(!JSON.stringify(sent).includes("As"));
  ctrl.abort();
  tell(sent[0].id, "refuse", "cancelled");
  await assert.rejects(one, { name: "AbortError" });
  tell(sent[1].id, "start");
  await assert.rejects(two, { code: "INVALID_INPUT" });
  assert.equal(reviews, 1);
  const count = sent.length;
  assert.equal(scheduled.canRestore(null!), true);
  assert.equal(scheduled.restore(null!), undefined);
  assert.equal(restores, 1);
  assert.equal(sent.length, count);
  const topics = scheduled.riverTopics(null!, new AbortController().signal);
  tell(sent.at(-1)!.id, "start");
  assert.deepEqual(await topics, ["blocker"]);
  const street = scheduled.atStreetStart(null!, null!);
  tell(sent.at(-1)!.id, "refuse", "cancelled");
  await assert.rejects(street, { name: "AbortError" });
});

test("startup recovery waits for the authenticated host and never replays after pipe loss", async () => {
  const p = new DesktopPlatform();
  let calls = 0;
  const messages: Array<{ id: string; op: string }> = [];
  const run = () =>
    p.run({ kind: "cpu", priority: "background" }, async () => ++calls);
  const restoring = run();
  const wire = new Duplex({
    read() {},
    write(b, _, next) {
      messages.push(JSON.parse(b));
      next();
    },
  });
  await tick();
  assert.equal(calls, 0);
  assert.equal(messages.length, 0);
  assert(p.attach(wire));
  await tick();
  assert.equal(messages[0].op, "submit");
  wire.push(JSON.stringify({ id: messages[0].id, action: "start" }) + "\n");
  assert.equal(await restoring, 1);
  p.close();
  await assert.rejects(run(), { code: "PLATFORM_UNAVAILABLE" });
  const stopped = new DesktopPlatform();
  const pending = stopped.run(
    { kind: "research", priority: "normal" },
    async () => ++calls,
  );
  stopped.close();
  await assert.rejects(pending, { code: "PLATFORM_UNAVAILABLE" });
  assert.equal(calls, 1);
});

test("new root control waits for native subscription and cannot cancel an unrelated replacement", async (t) => {
  const { platform, sent, tell } = setup();
  t.after(() => platform.close());
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const read = desktopRootTasks(platform, async (_, op) => {
    order.push(op);
    if (op === "start-root") {
      await gate;
      return initial;
    }
    return { ...initial, status: "cancelled" };
  });
  const id = "e".repeat(64);
  const first = read(id, "start-root");
  tell(sent[0].id, "start");
  await tick();
  const stop = read(id, "cancel");
  await tick();
  assert.deepEqual(order, ["start-root"]);
  release();
  await first;
  assert.equal((await stop).status, "cancelled");
  await tick();
  assert.deepEqual(order, ["start-root", "cancel"]);
  assert.equal(sent.at(-1)?.status, "cancelled");
});
