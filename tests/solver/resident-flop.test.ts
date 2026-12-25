import { desktopComputeJobs } from "../../runtime/desktop-compute-jobs.ts";
import { startRuntime } from "../../runtime/server.ts";
import { once } from "node:events";

import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { z } from "zod";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import { checkLayout, layoutArgs, workerCli } from "../../runtime/engines/resident-adapter.ts";
import {
  checkpoints,
  dcfr,
  verifyTraining,
} from "../../runtime/engines/resident-schedule.ts";
import {
  installSchema,
  freezeResidentFlop,
  residentAdmission,
  solveResidentFlop,
  residentApi,
} from "../../runtime/engines/resident-flop.ts";
const menu = (bet: string) => ({ bet, raise: "@1:60%" });
const M = 1024 ** 2;
function sample() {
  return {
    profile: "resident-flop-cfr-plus/1",
    minBetCbb: 100,
    vramCapBytes: 1024 * M,
    input: {
      caseId: "adapter-2x3",
      schemaVersion: 8,
      board: ["8h", "7d", "2c"],
      pot: 2000,
      stack: 9000,
      ranges: [
        { KdAc: 0.25, "3d4d": 1 },
        { AhJs: 1, "5c6c": 0.3, "4d3d": 0.1 },
      ],
      streetMenus: {
        flop: [menu("33%,75%"), menu("33%,75%")],
        turn: [menu("50%,75%"), menu("50%,75%")],
        river: [menu("33%,75%"), menu("75%,100%")],
      },
      limits: {
        maxIterations: 4,
        maxMemoryBytes: 2048 * M,
        maxSeconds: 60,
        targetExploitability: 0,
      },
      locks: [],
    },
  };
}
test("initial reduced paths fail closed before any worker for missing encoder, contradictory Full, or unsupported profile",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"asks-reduced-admission-"));
  const api=residentApi({python:"",worker:"",buildSha256:"a".repeat(64),sourceCommit:mainlineWorkerSource},dir);
  try {
    for (const op of ["plan","solve"]) for (const reducedArchive of ["standard","compact"]) {
      const request={...sample(),profile:"resident-flop-dcfr/1"};
      await assert.rejects(api({op,request,reducedArchive}), /CUDA_EVAL_UNAVAILABLE/);
      await assert.rejects(api({op,request,reducedArchive,directFull:true}), /CUDA_INVALID_REQUEST/);
      await assert.rejects(api({op,request:sample(),reducedArchive}), /CUDA_INVALID_REQUEST/);
    }
  } finally {api.close();await rm(dir,{recursive:true,force:true});}
});
test("resident solve ownership remains queryable independently of the submitter and duplicate requests cannot create another running job",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"asks-compute-resident-"));
  const jobs=desktopComputeJobs(dir);
  const api=residentApi({python:"",worker:"",buildSha256:"a".repeat(64),sourceCommit:mainlineWorkerSource},dir,undefined,undefined,jobs);
  try{
    const request={...sample(),profile:"resident-flop-dcfr/1"};
    await assert.rejects(api({op:"plan",request,reducedArchive:"compact"}),/CUDA_EVAL_UNAVAILABLE/);
    assert.equal(jobs.list().length,0,"Preflight does not claim a running solve");
    await assert.rejects(api({op:"solve",request,reducedArchive:"compact"}),/CUDA_EVAL_UNAVAILABLE/);
    const failed=jobs.list()[0];
    assert.equal(failed.status,"failed");
    assert.equal(failed.reason,"CUDA_EVAL_UNAVAILABLE");
    assert.equal(failed.inputSha256,freezeResidentFlop(request).inputSha256);
    assert.equal(failed.output,undefined);
    const active=api({op:"solve",request:sample()});
    await assert.rejects(api({op:"solve",request:sample()}),/CUDA_BUSY/);
    assert.equal(jobs.list().filter(j=>j.status==="running").length,1);
    const id=jobs.list().find(j=>j.status==="running")!.id;
    assert.deepEqual(await api({op:"cancel-training",jobId:failed.id}),{status:"inactive"});
    assert.equal(jobs.get(id)?.cancelRequested,false);
    await assert.rejects(active);
    assert.equal(jobs.get(id)?.status,"failed");
    assert.equal(jobs.list().length,2);
  }finally{api.close();await rm(dir,{recursive:true,force:true});}
});
test("compact DCFR binds resident bytes separately from physical FP32 export", () => {
  assert.deepEqual(layoutArgs(dcfr), ["--dcfr", "--auto-layout-v2"]);
  assert.deepEqual(layoutArgs("legacy"), []);
  assert(!workerCli("worker.py", true, true).includes("-S"));
  const report = {
    trainingLayout: {
      version: "resident-dcfr-layout/1",
      turnRiverStorage: "e6m9-weyl/1",
      archiveAverageEncoding: "little-endian-fp32",
      residentTableBytes: 384,
      physicalPolicyBytes: 512,
    },
    policyExport: "physical-pipeline/1",
    fp32TableBytes: 1024,
  } as const;
  checkLayout(dcfr, report, 384);
  assert.throws(() => checkLayout(dcfr, report, 1024));
  assert.throws(() => checkLayout(dcfr, { ...report, fp32TableBytes: 384 }));
  assert.throws(() => checkLayout(dcfr, {}));
  assert.throws(() => checkLayout("legacy", report));
});
test("mainline DCFR requires the pinned worker and supports an explicit GPU goal", async () => {
  const legacy = { python: "", worker: "", buildSha256: "a".repeat(64) };
  const raw = {
    ...sample(),
    profile: "resident-flop-dcfr/1",
    targetHalfPct: 0.05,
  };
  raw.input.limits.maxIterations = 4096;
  const plan = freezeResidentFlop(raw);
  assert.equal(plan.algorithm, dcfr);
  assert.equal(checkpoints(plan.rounds, plan.targetHalfPct).length, 64);
  assert.throws(() => freezeResidentFlop({ ...raw, targetHalfPct: 0 }));
  assert.throws(() =>
    freezeResidentFlop({ ...raw, averageStorage: "river-binary16/1" }),
  );
  assert.throws(() =>
    installSchema.parse({
      ...legacy,
      sourceCommit: mainlineWorkerSource,
      riverBinary16: true,
    }),
  );
  await assert.rejects(
    solveResidentFlop(legacy, raw, ""),
    /CUDA_SCHEDULE_UNAVAILABLE/,
  );
  raw.input.limits.maxIterations++;
  assert.throws(() => freezeResidentFlop(raw));
});
test("bind the first successful checkpoint, end point, units and actual rounds", () => {
  const plan = { algorithm: dcfr, rounds: 60, targetHalfPct: 0.05 };
  const first = { rounds: 25, half_pct: 0.06 },
    last = { rounds: 50, half_pct: 0.05 };
  const s = {
    delay: 0 as const,
    limit: 60,
    targetHalfPct: 0.05,
    checkpoints: [25, 50, 60],
    curve: [first, last],
  };
  const r = {
    algorithm: dcfr,
    schedule: s,
    gpu: last,
    stopReason: "gpu-checkpoint-target",
  };
  verifyTraining(r, plan);
  assert.throws(() => verifyTraining({ ...r, algorithm: "other" }, plan));
  assert.throws(() =>
    verifyTraining({ ...r, stopReason: "iteration-limit" }, plan),
  );
  assert.throws(() =>
    verifyTraining({ ...r, schedule: { ...s, targetHalfPct: 0.0005 } }, plan),
  );
  assert.throws(() =>
    verifyTraining(
      { ...r, schedule: { ...s, curve: [{ ...first, half_pct: 0.04 }, last] } },
      plan,
    ),
  );
  const end = { rounds: 60, half_pct: 0.07 };
  verifyTraining(
    {
      ...r,
      stopReason: "iteration-limit",
      gpu: end,
      schedule: { ...s, curve: [first, { ...last, half_pct: -0.01 }, end] },
    },
    plan,
  );
});
test("preserve frozen product weights, money and per-seat menus; separate the GPU budget", () => {
  const raw = sample(),
    p = freezeResidentFlop(raw),
    wire = JSON.parse(p.wire);
  assert.deepEqual(wire.ranges, raw.input.ranges);
  assert.equal(wire.streetMenus.river[1].bet, "75%,100%");
  assert.equal(wire.streetMenus.flop[1].raise, "60%");
  assert.equal(wire.minBet, 100);
  assert.equal(p.vramCapBytes, 1024 * M);
  assert.equal(raw.input.streetMenus.flop[1].raise, "@1:60%");
});
test("no silent conversion of locks, turn starts, mixed raise depths or convergence targets", () => {
  const raw = sample();
  assert.throws(() =>
    freezeResidentFlop({ ...raw, input: { ...raw.input, locks: [{}] } }),
  );
  assert.throws(() =>
    freezeResidentFlop({
      ...raw,
      input: { ...raw.input, board: [...raw.input.board, "Ac"] },
    }),
  );
  raw.input.streetMenus.turn[0].raise = "@1:60%,@2:75%";
  assert.throws(() => freezeResidentFlop(raw));
  const next = sample();
  next.input.limits.targetExploitability = 1;
  assert.throws(() => freezeResidentFlop(next));
});
test("check both driver budgets, runtime margin, hash and user cap, not CPU budget", () => {
  const p = freezeResidentFlop(sample());
  const admission = {
    inputSha256: p.inputSha256,
    limitBytes: 1024 * M,
    estimatedGpuBufferBytes: 640 * M,
    runtimeMarginBytes: 384 * M,
    reserveBytes: 512 * M,
    publicNodes: 1,
    device: { uuid: "card", cudaFreeBytes: 3072 * M, nvmlFreeBytes: 1536 * M },
    admission: "estimated",
    availableBytes: 1024 * M,
  };
  assert.doesNotThrow(() => residentAdmission(admission, p));
  assert.throws(() =>
    residentAdmission({ ...admission, inputSha256: "c".repeat(64) }, p),
  );
  assert.throws(() =>
    residentAdmission(
      { ...admission, estimatedGpuBufferBytes: 640 * M + 1 },
      p,
    ),
  );
  assert.throws(() =>
    residentAdmission(
      {
        ...admission,
        device: { ...admission.device, nvmlFreeBytes: 1536 * M - 1 },
      },
      p,
    ),
  );
});
test("binary16 admission binds a trusted mixed byte plan and refuses unexpected modes", async () => {
  const binary = { ...sample(), averageStorage: "river-binary16/1" };
  const full = sample();
  binary.input.limits.maxIterations = 256;
  full.input.limits.maxIterations = 512;
  const p = freezeResidentFlop(binary);
  assert.equal(p.averageStorage, "river-binary16/1");
  assert.equal(freezeResidentFlop(full).averageStorage, undefined);
  binary.input.limits.maxIterations = 257;
  assert.throws(
    () => freezeResidentFlop(binary),
    /CUDA_BINARY_SIXTEEN_ROUND_LIMIT/,
  );
  binary.input.limits.maxIterations = 256;
  await assert.rejects(
    solveResidentFlop(
      { python: "", worker: "", buildSha256: "a".repeat(64) },
      binary,
      "",
    ),
    /CUDA_AVERAGE_STORAGE_UNAVAILABLE/,
  );
  const a = {
    inputSha256: p.inputSha256,
    limitBytes: 1024 * M,
    estimatedGpuBufferBytes: 500 * M,
    runtimeMarginBytes: 384 * M,
    reserveBytes: 512 * M,
    publicNodes: 1,
    device: { uuid: "x", cudaFreeBytes: 2048 * M, nvmlFreeBytes: 2048 * M },
    admission: "estimated",
    availableBytes: 1024 * M,
    averageStorage: "river-binary16/1",
    residentTableBytes: 800,
    residentAverageBytes: 288,
    fp32TableBytes: 1024,
    archiveAverageEncoding: "little-endian-fp32",
    maxAverageRounds: 256,
  };
  assert.doesNotThrow(() => residentAdmission(a, p));
  assert.throws(
    () => residentAdmission({ ...a, averageStorage: undefined }, p),
    /CUDA_AVERAGE_STORAGE_MISMATCH/,
  );
  assert.throws(
    () => residentAdmission({ ...a, residentTableBytes: 832 }, p),
    /CUDA_AVERAGE_STORAGE_MISMATCH/,
  );
  assert.throws(
    () =>
      residentAdmission(
        { ...a, inputSha256: freezeResidentFlop(full).inputSha256 },
        freezeResidentFlop(full),
      ),
    /CUDA_AVERAGE_STORAGE_MISMATCH/,
  );
});
const {
  RIVERLINE_TEST_PYTHON: python,
  RIVERLINE_TEST_CUDA: worker,
  RIVERLINE_TEST_BUILD: buildSha256,
} = process.env;
test(
  "opt-in bounded CUDA smoke: over-budget rejection, policy save/reopen, weighted flop → turn → river",
  {
    skip: !(python || worker || buildSha256),
  },
  async (t) => {
    assert.ok(python && worker && buildSha256);
    const install = installSchema.parse({
        python,
        worker,
        buildSha256,
        sourceCommit: process.env.RIVERLINE_TEST_CUDA_SOURCE,
      }),
      dir = await mkdtemp(join(tmpdir(), "riverline-rlp-"));
    t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
    await assert.rejects(
      solveResidentFlop(
        install,
        { ...sample(), vramCapBytes: 400 * M },
        join(dir, "reject"),
      ),
      /CUDA_OVER_BUDGET/,
    );
    const result = await solveResidentFlop(install, sample(), join(dir, "ok"));
    const page = z.object({
      kind: z.literal("decision"),
      board: z.array(z.string()),
      actions: z.array(z.object({ kind: z.string() })),
      rows: z.array(
        z.object({
          reach: z.number(),
          strategy: z.array(z.number()).nullable(),
        }),
      ),
    });
    const check = { kind: "action", index: 0 } as const;
    const turn = [check, check, { kind: "deal" as const, card: "Qh" }];
    const flop = page.parse(await result.query([]));
    assert.deepEqual(flop.rows.map((r) => r.reach).sort(), [0.25, 1]);
    assert.deepEqual(
      flop.actions.map((a) => a.kind),
      ["check", "bet-to", "bet-to"],
    );
    assert.equal(page.parse(await result.query(turn)).board.length, 4);
    const river = page.parse(
      await result.query([...turn, check, check, { kind: "deal", card: "Jc" }]),
    );
    assert.equal(river.board.length, 5);
    assert.ok(
      river.rows.every(
        (r) =>
          r.strategy &&
          Math.abs(r.strategy.reduce((a, b) => a + b, 0) - 1) < 1e-6,
      ),
    );
    console.log({
      dir,
      nodes: result.receipt.publicNodes,
      rounds: result.receipt.gpu.rounds,
      localPeak: result.receipt.memory.local_peak,
      residentSamples: result.receipt.memory.resident_samples,
    });
  },
);
test("without an installation there is no browser capability or way to start CUDA", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "riverline-no-worker-"));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 3 }));
  const runtime = startRuntime({ directory, port: 0 });
  try {
    await once(runtime.server, "listening");
    const address = runtime.server.address();
    assert.ok(address && typeof address !== "string");
    const url = "http://127.0.0.1:" + address.port + "/api/analysis/";
    const session = await (await fetch(url + "session")).json();
    assert.equal(session.residentFlop, undefined);
    const res = await fetch(url + "resident-flop", {
      method: "POST",
      headers: { "x-riverline-session": session.token },
      body: JSON.stringify({ op: "solve", request: sample() }),
    });
    assert.equal(res.status, 404);
  } finally {
    await runtime.close();
  }
});


test("explicit preflight budget does not mutate solver time or frozen game identity",()=>{
  const old=freezeResidentFlop(sample());
  assert.equal(old.preflightTimeout,old.timeout);
  const separate=freezeResidentFlop({...sample(),preflightSeconds:180});
  assert.equal(separate.preflightTimeout,180);
  assert.equal(separate.timeout,old.timeout);
  assert.equal(separate.inputSha256,old.inputSha256);
  assert.throws(()=>freezeResidentFlop({...sample(),preflightSeconds:601}));
  assert.throws(()=>freezeResidentFlop({...sample(),preflightSeconds:0}));
});
