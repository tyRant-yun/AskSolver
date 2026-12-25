import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { researchJobs, type Submit } from "../../runtime/jobs/research.ts";
import type { LockPlan } from "../../contracts/research.ts";
import type { SolvePlan } from "../../contracts/research-solve.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { lockService } from "../../runtime/research/lock.ts";
import type { Cpu } from "../../runtime/research/observe.ts";
import { qualityTargetCbb } from "../../contracts/study-quality.ts";

test("quality target can be below one centiblind without disabling stopping", () => {
  assert.equal(qualityTargetCbb(0.1, 500), 0.5);
  assert.equal(qualityTargetCbb(0.001, 500), 0.005);
  assert.equal(qualityTargetCbb(0, 500), 0);
});

function workspace(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "riverline-jobs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const journal = (directory: string) => join(directory, "research-jobs.jsonl");
function request(): Extract<Submit, { plan: LockPlan }> {
  return {
    requestId: randomUUID(),
    intentId: randomUUID(),
    previewId: "b".repeat(64),
    plan: {
      studyId: "a".repeat(64),
      root: [],
      path: [1],
      mode: "equilibrium",
      rounds: 10,
      rule: { kind: "manual", rows: { AsAd: { fold: 0.1, call: 0.9 } } },
    },
  };
}

test("lost replies and aliases replay one durable job before new admission checks", async (t) => {
  const dir = workspace(t);
  const runs: string[] = [];
  const execute = async (input: Submit) => {
    runs.push(input.intentId);
    return { rounds: input.plan.rounds };
  };
  const jobs = researchJobs(dir, execute);
  const input = request();
  const stale = () => {
    throw Error("stale preview");
  };
  assert.throws(() => jobs.submit(input, stale), /stale/);
  assert.deepEqual(jobs.list(), []);
  const alias = structuredClone(input);
  alias.requestId = randomUUID();
  alias.plan.rule = {
    kind: "manual",
    rows: { AsAd: { call: 0.9, fold: 0.1 } },
  };
  const { jobId } = jobs.submit(input);
  assert.equal(jobs.submit(alias, stale).jobId, jobId);
  input.plan.rounds = 50;
  const conflict = { code: "IDEMPOTENCY_CONFLICT" };
  assert.throws(() => jobs.submit(input), conflict);
  assert.throws(
    () =>
      jobs.submit({
        ...alias,
        requestId: randomUUID(),
        previewId: "c".repeat(64),
      }),
    conflict,
  );
  await tick();
  assert.deepEqual(jobs.list(), [{ jobId, status: "succeeded" }]);
  await jobs.close();
  const reopened = researchJobs(dir, execute);
  assert.deepEqual(reopened.submit(alias, stale), {
    jobId,
    status: "succeeded",
    result: { rounds: 10 },
  });
  assert.throws(
    () => reopened.submit({ ...alias, intentId: randomUUID() }),
    conflict,
  );
  const repeat = { ...alias, requestId: randomUUID(), intentId: randomUUID() };
  assert.notEqual(reopened.submit(repeat).jobId, jobId);
  await tick();
  await reopened.close();
  assert.deepEqual(runs, [input.intentId, repeat.intentId]);
});

test("one execution slot, queued and active cancellation, verified publication wins a race", async (t) => {
  const starts: string[] = [];
  const jobs = researchJobs(workspace(t), async (_, id, signal) => {
    starts.push(id);
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve(), { once: true }),
    );
    if (starts.length === 1) throw Error("aborted");
    return { published: true };
  });
  const first = jobs.submit(request()).jobId;
  const skipped = jobs.submit(request()).jobId;
  const last = jobs.submit(request()).jobId;
  await tick();
  assert.deepEqual(starts, [first]);
  assert.equal(jobs.cancel(skipped).status, "cancelled");
  assert.equal(jobs.cancel(first).status, "cancelling");
  await tick();
  assert.equal(jobs.get(first).status, "cancelled");
  assert.deepEqual(starts, [first, last]);
  assert.equal(jobs.cancel(last).status, "cancelling");
  await jobs.close();
  assert.equal(jobs.get(last).status, "succeeded");
  assert.throws(() => jobs.submit(request()), { code: "JOB_CLOSED" });
});

test("reconcile publication after a crash, never repeat an uncertain run, resume queued work", async (t) => {
  const dir = workspace(t),
    published = workspace(t),
    lost = workspace(t);
  const jobs = researchJobs(dir, async (_, id, signal) => {
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve(), { once: true }),
    );
    throw Error(id);
  });
  const run = jobs.submit(request()).jobId;
  const pending = jobs.submit(request()).jobId;
  await tick();
  for (const dest of [published, lost])
    copyFileSync(journal(dir), journal(dest));
  await jobs.close();
  assert.equal(jobs.get(run).status, "interrupted");
  for (const dest of [published, lost]) {
    const starts: string[] = [];
    const recovered = researchJobs(
      dest,
      async (_, id) => {
        starts.push(id);
        throw Error("resource limit");
      },
      (id) => {
        assert([run, pending].includes(id));
        return id === run && dest === published
          ? { studyId: "verified" }
          : undefined;
      },
    );
    assert.equal(
      recovered.get(run).status,
      dest === published ? "succeeded" : "interrupted",
    );
    await tick();
    assert.deepEqual(starts, [pending]);
    assert.equal(recovered.get(pending).message, "resource limit");
    await recovered.close();
  }
});

test("repair only a torn tail and reject corrupted committed receipts", async (t) => {
  const dir = workspace(t);
  const execute = async () => ({ ok: true });
  const jobs = researchJobs(dir, execute);
  const input = request();
  const { jobId } = jobs.submit(input);
  jobs.cancel(jobId);
  await jobs.close();
  const path = journal(dir);
  appendFileSync(path, '{"check');
  const repaired = researchJobs(dir, execute);
  assert.deepEqual(repaired.submit(input), { jobId, status: "cancelled" });
  await repaired.close();
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace(input.intentId, randomUUID()),
  );
  assert.throws(() => researchJobs(dir, execute), /校验失败/);
});

async function exerciseCpuPublication(t: TestContext, lostReply: boolean) {
  const dir = workspace(t);
  const catalog = managedStudies(dir);
  const log = journal(join(catalog.home, "experiments"));
  const plan: SolvePlan = {
    kind: "solve",
    name: "Synthetic river",
    board: ["2c", "7d", "Jh", "9s", "4c"],
    ranges: { kind: "explicit", oop: "AcAd,QcQd:50", ip: "KcKd,AcAh" },
    potBb: 5,
    stackBb: 80,
    streets: [
      { oopBetsPct: [75], ipBetsPct: [75], raiseCap: 1, raises: ["jam"] },
    ],
    mode: "standard",
    bits: 32,
    threads: 1,
    rounds: 20,
    maxSeconds: 30,
    targetPctPot: 0.1,
    audit: true,
  };
  const studyId = "c".repeat(64);
  let blocked = true;
  let launches = 0;
  let beforeSuccess = "";
  let frame = "";
  const cpu: Cpu = {
    threadLimit: 1,
    researchProgress: () => undefined,
    catalog,
    solveSource: "verified-cpu-pin",
    lockSource: undefined,
    host: { python: "", evaluationRoot: "", compact: true },
    busy: () => false,
    cancel() {},
    cancelDesktop:()=>false,
    async close() {},
    find: catalog.find,
    acquire: () => assert.fail("CPU solve owns its own write slot"),
    request: async () => assert.fail("No HTTP loopback"),
    async research(params, signal, publication) {
      signal.throwIfAborted();
      if (!publication) {
        frame = params.frame;
        return {
          stage: "planned",
          plan: {
            nodes: 15,
            ram: 2000,
            room: 3000,
            estimate: 500,
            disk: 700,
            blocked: blocked ? ["memory"] : [],
            activeThreads: 1,
            startStreet: "river",
          },
        };
      }
      launches++;
      assert.equal(params.frame, frame);
      assert.equal(params.target, 0.5);
      assert.equal(params.ms, 30000);
      assert.equal(params.rounds, 20);
      const receipt = publication.verify({
        manifestSha256: studyId,
        gameId: "d".repeat(64),
        board: plan.board,
        archiveBytes: 1,
        nodes: 15,
        pot: 500,
        source: "CPU",
        mode: "standard",
        targetCbb: params.target,
        halfCbb: 3,
        targetMet: false,
        scoreSource: "training",
        rounds: 20,
        audited: true,
        privatePath: dir,
      });
      const { jobId } = publication;
      writeFileSync(join(catalog.library, jobId + ".rls"), "x");
      catalog.publishGpu(jobId, { ...receipt, jobId }, plan.name);
      beforeSuccess = readFileSync(log, "utf8");
      if (lostReply)
        throw Error("executor reply lost after catalog publication");
      return { stage: "saved", key: studyId, receipt };
    },
  };
  // Exercise the actual research dispatcher with a ready normal CPU and no optional lock module.
  const service = researchService({} as OfflineStudies, () => true, cpu);
  try {
    const info = await service.call("capabilities.get", {}, true);
    assert(info.ok);
    const caps = info.data as {
      solve: { engine: string };
      lock: unknown;
      operations: string[];
    };
    assert.equal(caps.solve.engine, "compact-cpu");
    assert.equal(caps.lock, null);
    assert(
      caps.operations.includes("solve.submit") &&
        !caps.operations.includes("experiment.submit"),
    );
    const dry = await service.call("solve.preview", plan, true);
    assert(dry.ok);
    const cost = (dry.data as { cost: { blocked: string[] } }).cost;
    assert.deepEqual(cost.blocked, ["memory"]);
    assert.deepEqual(
      await service.call("constraint.preview", request().plan, true),
      {
        ok: false,
        code: "LOCK_UNAVAILABLE",
        message: "未安装支持 Node Lock 的 CPU 模块",
      },
    );
    for (const action of ["solve.preview", "constraint.preview"]) {
      const denied = await service.call(action, plan, false);
      assert(!denied.ok && denied.code === "INFORMATION_RESTRICTED");
    }
    assert.equal(launches, 0);
  } finally {
    await service.close();
  }
  const api = lockService(cpu, () => true);
  async function prepare() {
    const { cost, previewId, intentId } = await api.solvePreview(plan);
    assert.equal(cost.targetCbb, 0.5);
    assert.equal(cost.effectiveTargetPctPot, 0.1);
    assert.equal(cost.blocked.length > 0, blocked);
    return { plan, previewId, intentId, requestId: randomUUID() };
  }
  const rejected = await prepare();
  assert.throws(() => api.submit(rejected), { code: "STALE_PREVIEW" });
  assert.deepEqual(api.jobs.list(), []);
  blocked = false;
  const input = await prepare();
  assert.throws(() => api.submit({ ...input, plan: { ...plan, rounds: 21 } }), {
    code: "STALE_PREVIEW",
  });
  const accepted = api.submit(input);
  assert(!("plan" in accepted));
  assert.equal(api.submit(input).jobId, accepted.jobId);
  await tick();
  const view = api.jobs.get(accepted.jobId);
  assert.equal(view.status, "succeeded");
  assert.equal(view.result?.studyId, studyId);
  assert(!JSON.stringify(view).includes("privatePath"));
  assert.deepEqual(view.plan, plan);
  assert(!("plan" in api.jobs.cancel(accepted.jobId)));
  assert(!("plan" in api.jobs.list()[0]));
  await api.close();

  // Reopen from the instant after catalog publication and before job completion.
  writeFileSync(log, beforeSuccess);
  const reopened = lockService(
    { ...cpu, catalog: managedStudies(dir) },
    () => true,
  );
  assert.deepEqual(reopened.jobs.get(accepted.jobId), view);
  assert.equal(
    reopened.submit({ ...input, requestId: randomUUID() }).jobId,
    accepted.jobId,
  );
  assert.throws(
    () =>
      reopened.submit({
        ...request(),
        intentId: input.intentId,
      }),
    { code: "IDEMPOTENCY_CONFLICT" },
  );
  await reopened.close();
  assert.equal(launches, 1);
  // Simulate a pre-migration publication with the old integer quality
  // threshold. Recovery must not re-run the job or attribute its success to
  // the user's stricter originally requested target.
  const catalogPath = join(catalog.home, "catalog.json");
  const oldCatalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  oldCatalog[0].receipt = {
    ...oldCatalog[0].receipt,
    targetCbb: 1,
    halfCbb: 0.75,
    targetMet: true,
    solverTargetMet: true,
  };
  writeFileSync(catalogPath, JSON.stringify(oldCatalog));
  writeFileSync(log, beforeSuccess);
  const legacy = lockService(
    { ...cpu, catalog: managedStudies(dir) },
    () => true,
  );
  const oldView = legacy.jobs.get(accepted.jobId);
  assert.equal(oldView.status, "succeeded");
  const old = oldView.result?.receipt as {
    targetCbb: number;
    effectiveTargetPctPot: number;
    requestedTargetCbb: number;
    requestedTargetMet: boolean;
    legacyRoundedTarget: boolean;
  };
  assert.equal(old.targetCbb, 1);
  assert.equal(old.effectiveTargetPctPot, 0.2);
  assert.equal(old.requestedTargetCbb, 0.5);
  assert.equal(old.requestedTargetMet, false);
  assert.equal(old.legacyRoundedTarget, true);
  await legacy.close();
  assert.equal(launches, 1);
}

for (const lostReply of [false, true]) {
  test(`CPU plans reconcile the verified receipt and frozen solve plan (lost reply: ${lostReply})`, (t) =>
    exerciseCpuPublication(t, lostReply));
}

test("a verified publication wins a lost reply, even after cancellation and restart", async (t) => {
  const dir = workspace(t);
  const committed = new Map<string, Record<string, unknown>>();
  let count = 0;
  const jobs = researchJobs(
    dir,
    async (_, jobId, signal) => {
      count++;
      if (count === 2) {
        await new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
      }
      // The durable catalog is authoritative, not the return/cleanup path.
      committed.set(jobId, { studyId: jobId });
      throw Error("reply lost after publication");
    },
    (jobId) => committed.get(jobId),
  );
  const first = request();
  const second = request();
  const ids = [jobs.submit(first).jobId, jobs.submit(second).jobId];
  await tick();
  assert.equal(jobs.cancel(ids[1]).status, "cancelling");
  await jobs.close();
  const reopened = researchJobs(dir, async () =>
    assert.fail("must not replay"),
  );
  try {
    for (const [i, input] of [first, second].entries()) {
      const expected = {
        jobId: ids[i],
        status: "succeeded",
        result: { studyId: ids[i] },
      };
      assert.deepEqual(jobs.get(ids[i]), expected);
      assert.deepEqual(reopened.submit(input), expected);
    }
    assert.equal(count, 2);
  } finally {
    await reopened.close();
  }
});

test("an unverifiable publication is interrupted without poisoning the next job", async (t) => {
  const dir = workspace(t);
  const jobs = researchJobs(
    dir,
    async (input) => {
      if (input.plan.rounds === 10) throw Error("reply lost");
      return { ok: true };
    },
    () => {
      throw Error("private/path/to/catalog");
    },
  );
  const uncertain = jobs.submit(request()).jobId;
  const next = request();
  next.plan.rounds = 20;
  const good = jobs.submit(next).jobId;
  await tick();
  assert.equal(jobs.get(uncertain).status, "interrupted");
  assert(!JSON.stringify(jobs.get(uncertain)).includes("private/path"));
  assert.equal(jobs.get(good).status, "succeeded");
  await jobs.close();
});
test("Node Lock preview denies low host memory before starting a worker and releases ownership", async (t) => {
  const root = workspace(t);
  let busy = false;
  let acquired = 0;
  let calls = 0;
  const cpu = {
    catalog: managedStudies(root),
    lockSource: "test",
    busy: () => busy,
    acquire() {
      assert(!busy);
      busy = true;
      acquired++;
      return () => {
        busy = false;
      };
    },
    find() {
      calls++;
      throw Error("worker must not start");
    },
  } as unknown as Cpu;
  const api = lockService(
    cpu,
    () => true,
    () => 800 * 1024 ** 2,
  );
  try {
    await assert.rejects(api.preview(request().plan), {
      code: "RESOURCE_LIMIT",
    });
    assert.equal(acquired, 1);
    assert.equal(busy, false);
    assert.equal(calls, 0);
    busy = true;
    await assert.rejects(api.preview(request().plan), { code: "BUSY" });
    assert.equal(acquired, 1);
  } finally {
    await api.close();
  }
});
