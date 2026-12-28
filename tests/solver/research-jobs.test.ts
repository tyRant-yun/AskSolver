import { approvals } from "../../runtime/research/agent-approval.ts";
import { cpuResourceMessage } from "../../runtime/research/cpu-resources.ts";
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
import { researchFailure } from "../../contracts/research.ts";
import type { LockPlan } from "../../contracts/research.ts";
import type { SolvePlan } from "../../contracts/research-solve.ts";
import { managedStudies,archivePublicationIdentity } from "../../runtime/analysis/managed-studies.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { lockLimit } from "../../runtime/research/lock-budget.ts";
import { lockService } from "../../runtime/research/lock.ts";
import type { Cpu } from "../../runtime/research/observe.ts";
import { qualityTargetCbb } from "../../contracts/study-quality.ts";
import { frozenSourceDigest } from "../../runtime/engines/storage-target-binding.ts";
import { storageTargetExpectation, type StorageTargetIntent } from "../../contracts/solver/storage-target.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";
import { hash } from "../../runtime/store.ts";
import { policySolveStreets } from "../../runtime/research/policy-solve.ts";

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

test("lock budget rejection survives a real journal reopen without retrying the worker", async t=>{
  const dir = workspace(t);
  let attempts=0;
  const rejected=lockLimit("paired-work",300_000_000,250_000_000);
  const run=async()=>{attempts++;throw rejected;};
  const jobs=researchJobs(dir,run);
  const input=request();
  const {jobId}=jobs.submit(input);
  await tick();
  const failed=jobs.get(jobId);
  assert.equal(failed.status,"failed");
  assert.deepEqual(failed.limitDetail,{stage:"paired-work",unit:"work",required:300_000_000,limit:250_000_000});
  await jobs.close();
  const reopened=researchJobs(dir,run);
  assert.deepEqual(reopened.get(jobId),failed);
  assert.deepEqual(reopened.submit(input),failed);
  await reopened.close();
  assert.equal(attempts,1);
});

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

function cpuPlan(): SolvePlan {
  return {
    kind: "solve",
    name: "Synthetic strategy archive",
    board: ["2c", "7d", "Jh"],
    ranges: { kind: "explicit", oop: "AcAd,QcQd:50", ip: "KcKd,AcAh" },
    potBb: 5,
    stackBb: 80,
    streets: Array.from({length:3},()=>({oopBetsPct:[75],ipBetsPct:[75],raiseCap:1,raises:["jam"]})),
    mode: "compact",
    bits: 32,
    threads: 1,
    rounds: 20,
    maxSeconds: 30,
    targetPctPot: 0.1,
    audit:false,
    targetIntent:{profile:"policy-lossless-1",audit:"writer-and-index",qualityAudit:false},
  };
}

test("CPU approval reports preview margin and launch uses only fresh counters", () => {
  const desk = approvals(async () => assert.fail("no automatic launch"));
  const MiB = 2 ** 20;
  const ram = 1130 * MiB;
  const cost = { ram, room: ram + 42 * MiB, blocked: [] };
  const input = { plan: cpuPlan(), previewId: "a".repeat(64), intentId: randomUUID(), cost };
  const card = desk.prepare("solve.preview", input);
  assert(card);
  assert.match(card.description, /预检内存余量 42\.0 MiB.*启动.*释放/);
  assert.match(card.descriptionEn!, /headroom: 42\.0 MiB.*launch/);
  assert.deepEqual(card.plan, input.plan);
  const event = { stage: "failed", message: "memory", plan: { ram, room: ram - 7 * MiB } };
  assert.match(cpuResourceMessage(event, "launch")!, /缺口约 7 MiB/);
  assert.match(cpuResourceMessage({ stage: "failed", message: "RESOURCE_LIMIT ram 3145728 1048576" }, "launch")!, /缺口约 2 MiB/);
  for (const plan of [cost, undefined, { ram, room: -1 }, { ram, room: "private" }])
    assert.equal(cpuResourceMessage({ ...event, plan }, "launch"), cpuResourceMessage(event));
});

test("CPU solve tools expose confirmed resource failures without retrying or leaking diagnostics", async t => {
  const dir = workspace(t);
  const plan = cpuPlan();
  const original = structuredClone(plan);
  const catalog = managedStudies(dir);
  let message: unknown = "memory";
  let stage = "failed";
  const frames: string[] = [];
  let runs = 0;
  const host = { python: "", evaluationRoot: "", compact: true as const };
  const cpu: Cpu = {
    catalog,
    features: { storageTargets: ["policy-lossless-1"], policyStartStreets: ["flop"] },
    host: { ...host, policyHost: host },
    solveSource: "verified-cpu-pin",
    lockSource: undefined,
    threadLimit: 1,
    find: catalog.find,
    researchProgress: () => undefined,
    busy: () => false,
    cancel() {},
    cancelDesktop: () => false,
    async close() {},
    acquire: () => assert.fail("No lock worker"),
    request: async () => assert.fail("No desktop request"),
    async research(params, signal, publication) {
      signal.throwIfAborted();
      frames.push(params.frame);
      if (publication) runs++;
      if (stage === "planned") return {
        stage, plan: {
          nodes: 15, ram: 2000, room: 3000, estimate: 500, disk: 700,
          activeThreads: 1, startStreet: "flop", blocked: [],
          targetIntent: plan.targetIntent,
          targetExpectation: storageTargetExpectation("policy-lossless-1", "cpu", "flop"),
        },
      };
      return {
        stage, failedPhase: publication ? "running" : "planning", message: message as string,
        ...(publication ? { plan: { ram: 2000, room: 1000 } } : {}),
      };
    },
  };
  const open = () => researchService({} as OfflineStudies, () => true, cpu);
  let service = open();
  t.after(() => service.close());
  async function failure(reason: unknown, code: string) {
    message = reason;
    const count = frames.length;
    const reply = await service.call("solve.preview", plan, true);
    const result = researchFailure.parse(reply);
    assert.equal(result.code, code);
    assert.equal(frames.length, count + 1);
    assert.doesNotMatch(JSON.stringify(reply), /private|previewId|intentId|limitDetail/);
    return result.message;
  }
  const memory = await failure("memory", "RESOURCE_LIMIT");
  assert.match(memory, /内存不足.*释放.*重新预检/);
  assert.doesNotMatch(memory, /范围|缩小|精度/);
  for (const [reason, hint] of [
    ["disk", /磁盘/], ["storage-limit", /研究库/], ["thread-limit", /线程/],
    ["insufficient free disk", /磁盘/], ["library byte limit", /研究库/],
    ["study, library or disk capacity exceeded during write", /研究库/],
    ["RESOURCE_LIMIT ram 2048 1024", /内存/], ["RESOURCE_LIMIT ceiling 1024 0", /上限/],
    ["RESOURCE_LIMIT commit 3000 1000", /提交余量/], ["RESOURCE_LIMIT reservation 200 10", /内存/],
    ["RESOURCE_LIMIT process-commit 9 4", /进程/], ["RESOURCE_LIMIT job-commit 8 5", /作业/],
    ["RESOURCE_LIMIT disk 3000 1000", /磁盘/], ["RESOURCE_LIMIT cpu 4 2", /线程/],
  ] as const) assert.match(await failure(reason, "RESOURCE_LIMIT"), hint);
  for (const reason of [
    "memory-guard", "memory\n", "memory C:\\private", "private memory", "capacity",
    "verification", "numerical", "protocol", "cancelled", "constructor", ["memory"],
    "RESOURCE_LIMIT ram 5 6", "RESOURCE_LIMIT ram 6 6", "RESOURCE_LIMIT ram 6 5 private",
    "RESOURCE_LIMIT ram 9999999999999999 0", "RESOURCE_LIMIT private 2 1",
    "RESOURCE_LIMIT sample 2 0", "RESOURCE_LIMIT ram 5 -1", "RESOURCE_LIMIT ram 5 2\n",
  ]) await failure(reason, "WORKER_ERROR");
  stage = "planning";
  await failure("memory", "WORKER_ERROR");
  assert.equal(runs, 0);
  assert.deepEqual(await service.call("job.list", {}, true), { ok: true, data: [] });

  // A manual preflight of the unchanged plan can succeed after memory is freed.
  stage = "planned";
  const preview = await service.call("solve.preview", plan, true);
  assert(preview.ok);
  const { previewId, intentId } = preview.data as Submit;
  const input = { plan, previewId, intentId, requestId: randomUUID() };
  stage = "failed";
  message = "memory";
  const submission = await service.call("solve.submit", input, true);
  assert(submission.ok);
  const { jobId } = submission.data as { jobId: string };
  await tick();
  const failed = await service.call("job.get", { jobId }, true);
  assert.deepEqual(failed, { ok: true, data: { jobId, status: "failed", plan: original, message: "启动复查时内存缺口不足 0.1 MiB。" + memory } });
  assert.equal(new Set(frames).size, 1);
  await service.close();
  service = open();
  assert.deepEqual(await service.call("job.get", { jobId }, true), failed);
  const duplicate = await service.call("solve.submit", input, true);
  assert(duplicate.ok);
  assert.equal((duplicate.data as {jobId:string}).jobId, jobId);
  await tick();
  assert.equal(runs, 1);
  for (const [reason, hint] of [
    ["verification", /数值校验失败/],
    ["numerical", /数值校验失败/],
    ["memory private", /求解或发布失败/],
  ] as const) {
    stage = "planned";
    const quote = await service.call("solve.preview", plan, true);
    assert(quote.ok);
    const { previewId, intentId } = quote.data as Submit;
    stage = "failed";
    message = reason;
    const accepted = await service.call("solve.submit", { plan, previewId, intentId, requestId: randomUUID() }, true);
    assert(accepted.ok);
    await tick();
    const job = await service.call("job.get", { jobId: (accepted.data as { jobId: string }).jobId }, true);
    assert(job.ok);
    assert.match((job.data as { message: string }).message, hint);
    assert.doesNotMatch(JSON.stringify(job), /private|内存不足/);
  }
  assert.equal(runs, 4);
});

async function exerciseCpuPublication(t: TestContext, lostReply: boolean) {
  const dir = workspace(t);
  const catalog = managedStudies(dir);
  const log = journal(join(catalog.home, "experiments"));
  const plan = cpuPlan();
  const intent:StorageTargetIntent=plan.targetIntent!;
  const expectation=storageTargetExpectation(intent.profile,"cpu","flop");
  const frozenSource={format:"asksolver-frozen-policy-source/1",backend:"cpu",encoding:"physical-average/2",
    inputSha256:"1".repeat(64),topologySha256:"2".repeat(64),gameId:"d".repeat(64),
    sourceCommit:compactWorker.sourceCommit,buildSha256:"3".repeat(64),algorithm:"test-cfr",rounds:20,publicNodes:15,scope:"complete-tree",
    qualityBasis:"training-source",sourceQualitySha256:"4".repeat(64),artifactSha256:"5".repeat(64),artifactBytes:20,logicalPolicyBytes:20,
    policySha256:"5".repeat(64),mappingSha256:null,trainingLayoutSha256:"6".repeat(64),precisionSha256:"7".repeat(64)};
  const verification={byteScope:"writer-index",numericAudit:"not-independent",rootReadback:true,indexedOnAccess:true};
  const witness={...expectation,profile:intent.profile,frozenSourceSha256:frozenSourceDigest(frozenSource),physicalPolicySha256:"5".repeat(64),verification};
  const legacyPlan: SolvePlan={...plan,mode:"standard",audit:true};delete legacyPlan.targetIntent;
  const studyId = "c".repeat(64);
  let blocked = true, badQuote=false, badReceipt=false;
  let launches = 0;
  let previews=0;
  let beforeSuccess = "";
  let frame = "";
  const cpu: Cpu & {features:{storageTargets:("policy-lossless-1")[];policyStartStreets:("flop")[]}} = {
    features:{storageTargets:["policy-lossless-1"],policyStartStreets:["flop"]},
    threadLimit: 1,
    researchProgress: () => undefined,
    catalog,
    solveSource: "verified-cpu-pin",
    lockSource: undefined,
    host: { python: "", evaluationRoot: "", compact:true,policyHost:{python:"",evaluationRoot:"",compact:true}},
    busy: () => false,
    cancel() {},
    cancelDesktop:()=>false,
    async close() {},
    find: catalog.find,
    acquire: () => assert.fail("CPU solve owns its own write slot"),
    request: async () => assert.fail("No HTTP loopback"),
    async research(params, signal, publication) {
      signal.throwIfAborted();
      assert.deepEqual(params.targetIntent,intent);assert.equal(params.mode,"compact");assert.equal(params.audit,false);
      if (!publication) {
        previews++;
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
            startStreet: "flop",
            targetIntent:badQuote?{...intent,profile:"s3-valued-compact/1"}:intent,
            targetExpectation:expectation,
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
        mode:"compact",
        targetCbb: params.target,
        analysisProfile:badReceipt?undefined:"fixed-policy-lazy/1",
        strategyEncoding:"raw-average-fp32",targetIntent:intent,
        targetWitness:witness,frozenSource,frozenSourceSha256:witness.frozenSourceSha256,
        physicalPolicySha256:witness.physicalPolicySha256,logicalPolicyBytesConsumed:20,recoverySha256:"8".repeat(64),
        storageVerification:verification,valueCoverage:expectation.valueCoverage,
        halfCbb: 3,
        targetMet: false,
        scoreSource: "training",
        rounds: 20,
        audited:false,
        privatePath: dir,
      });
      const { jobId } = publication;
      writeFileSync(join(catalog.library, jobId + ".rls"), "x");
      catalog.publishGpu(jobId, { ...receipt, jobId }, plan.name,archivePublicationIdentity(join(catalog.library,jobId+".rls")));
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
    const initialPreviews=previews;
    const legacyFresh=await service.call("solve.preview",legacyPlan,true);
    assert(!legacyFresh.ok&&legacyFresh.code==="POLICY_STORAGE_REQUIRED");
    const turn=await service.call("solve.preview",{...plan,board:[...plan.board,"9s"],streets:plan.streets.slice(1)},true);
    assert(!turn.ok&&turn.code==="SOLVE_UNAVAILABLE");
    assert.equal(previews,initialPreviews);
    badQuote=true;
    const invalid=await service.call("solve.preview",plan,true);assert(!invalid.ok&&invalid.code==="WORKER_ERROR");
    badQuote=false;
    assert(
      caps.operations.includes("solve.submit") &&
        !caps.operations.includes("experiment.submit"),
    );
    const dry = await service.call("solve.preview", plan, true);
    assert(dry.ok);
    const cost = (dry.data as { cost: { blocked: string[] } }).cost;
    assert.deepEqual(cost.blocked, ["memory"]);
    const locked=await service.call("constraint.preview",request().plan,true);
    assert(!locked.ok&&locked.code==="LOCK_UNAVAILABLE"&&locked.message.includes("完整策略档"));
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
  // A storage target is part of the preview identity, not an optional UI hint.
  assert.throws(()=>api.submit({...input,plan:{...plan,targetIntent:{...intent,audit:"independent-full"}}}),{code:"STALE_PREVIEW"});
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
  const legacyReceipt={...oldCatalog[0].receipt};
  for(const k of ["analysisProfile","targetIntent","targetWitness","frozenSource","frozenSourceSha256","physicalPolicySha256","logicalPolicyBytesConsumed","recoverySha256","storageVerification","valueCoverage"])delete legacyReceipt[k];
  oldCatalog[0].receipt = {
    ...legacyReceipt,mode:"standard",audited:true,
    targetCbb: 1,
    halfCbb: 0.75,
    targetMet: true,
    solverTargetMet: true,
  };
  writeFileSync(catalogPath, JSON.stringify(oldCatalog));
  // Rebuild the old-version fixture journal exactly with the old plan, not a
  // fraudulent old receipt attached to the new strategy-only intent.
  let prior="research-jobs/1";
  const rows=beforeSuccess.trim().split("\n").map(line=>{
    const event=JSON.parse(line).event;
    if(event.status==="queued")event.input.plan=legacyPlan;
    const checksum=hash([prior,event]);prior=checksum;return JSON.stringify({checksum,event});
  });
  writeFileSync(log,rows.join("\n")+"\n");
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
  // Legacy journal recovery cannot authorize a fresh valued job.
  await legacy.close();
  assert.equal(launches, 1);
  const failClosed=lockService({...cpu,catalog:managedStudies(dir)},()=>true);
  badReceipt=true;
  const failPreview=await failClosed.solvePreview(plan);
  const badJob=failClosed.submit({plan,previewId:failPreview.previewId,intentId:failPreview.intentId,requestId:randomUUID()});
  await tick();
  assert.equal(failClosed.jobs.get(badJob.jobId).status,"failed");
  assert.equal(launches,2);
  await failClosed.close();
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
test("Node Lock strategy publication unavailable is visible and denied before ownership or worker", async (t) => {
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
      code: "LOCK_UNAVAILABLE",
    });
    assert.equal(acquired, 0);
    assert.equal(busy, false);
    assert.equal(calls, 0);
    busy = true;
    await assert.rejects(api.preview(request().plan), { code: "LOCK_UNAVAILABLE" });
    assert.equal(acquired, 0);
  } finally {
    await api.close();
  }
});
test("authenticated strategy producer capability, not reader presence, controls supported starting streets",()=>{
  const readOnly={solveSource:"test",host:{policyHost:{}}} as unknown as Cpu;
  assert.deepEqual(policySolveStreets(readOnly),[]);
  const old={...readOnly,features:{storageTargets:["policy-lossless-1"] as const}};
  assert.deepEqual(policySolveStreets(old),["flop"]);
  const current={...old,features:{storageTargets:["policy-lossless-1"] as const,policyStartStreets:["flop","turn","river"] as const}};
  assert.deepEqual(policySolveStreets(current),["flop","turn","river"]);
  const invalid={...current,features:{...current.features,storageTargets:["s3-valued-compact/1"] as const}};
  assert.deepEqual(policySolveStreets(invalid),[]);
  assert.deepEqual(policySolveStreets({...current,host:{...current.host,policyHost:undefined}}),[]);
});
