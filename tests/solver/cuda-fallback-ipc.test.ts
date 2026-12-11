import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startEngine } from "../../runtime/engines/process-runner.ts";
import { generalPostflopInputSchema } from "../../contracts/solver/general-postflop.ts";
import { sampleHostMemory } from "../../runtime/engines/host-memory.ts";

const mock = `
const fs = require("node:fs");
const crypto = require("node:crypto");
const readline = require("node:readline");
if (process.argv[2] === "preflight") {
  console.log(JSON.stringify({ok:true,inputSha256:crypto.createHash("sha256").update(fs.readFileSync(process.argv[3])).digest("hex"),
    estimatedGpuBufferBytes:65536,estimatedHostGameBytes:65536,gpuAvailable:true,
    device:{availableBytes:4294967296,totalBytes:8589934592,reserveBytes:67108864}}));
} else {
  const execution = {backendId:"gpu-cuda-dcfr",device:"mock-cuda",precision:"f32",workerPid:process.pid,jobContainment:"win32-kill-on-close"};
  let seq = 0;
  const emit = (kind,identity,payload) => console.log(JSON.stringify({protocolVersion:"riverline-engine/1",seq:seq++,kind,identity,payload}));
  emit("hello",null,{engineCommit:"9d1509fe5077d019825f833eed04b16d342dfda1",algorithmId:"riverline-cuda-exact-v1",features:["bincode"],resume:false,execution});
  const reader = readline.createInterface({input:process.stdin});
  reader.once("line",line => {
    const {identity} = JSON.parse(line);
    emit("started",identity,{});
    emit("failed",identity,{code:"gpu-out-of-memory",gpuReleased:process.env.MOCK_CUDA_RELEASED==="1",message:"injected CUDA OOM"});
    reader.close();
    process.stdin.destroy();
  });
}
`;

test(
  "injected CUDA IPC OOM falls back only after release, starting the identical tree once",
  {
    timeout: 20_000,
    skip: sampleHostMemory().availableBytes < 2 * 1024 ** 3,
  },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "riverline-cuda-ipc-"));
    const empty = () => [
      { bet: "", raise: "" },
      { bet: "", raise: "" },
    ];
    const input = generalPostflopInputSchema.parse({
      schemaVersion: 8,
      pot: 200,
      stack: 1000,
      caseId: "synthetic-river",
      board: ["2c", "5d", "7h", "9s", "Jd"],
      ranges: [{ AcAd: 1 }, { KcKd: 1 }],
      streetMenus: { flop: empty(), turn: empty(), river: empty() },
      locks: [],
      limits: {
        maxSeconds: 8,
        maxIterations: 100,
        maxMemoryBytes: 2 * 1024 ** 3,
        targetExploitability: 1,
      },
    });
    const script = join(directory, "mock.cjs");
    writeFileSync(script, mock);
    writeFileSync(join(directory, "solver-gpu-dcfr.py"), "# mock\n");
    const overrides = {
      RIVERLINE_EXPERIMENTAL_CUDA: "1",
      RIVERLINE_CUDA_PYTHON: process.execPath,
      RIVERLINE_CUDA_WORKER: script,
      RIVERLINE_CUDA_VERIFIER: script,
      MOCK_CUDA_RELEASED: "1",
    };
    const old = Object.fromEntries(
      Object.keys(overrides).map((k) => [k, process.env[k]]),
    );
    Object.assign(process.env, overrides);
    try {
      const okPath = join(directory, "released");
      const result = await startEngine(input, {
        directory: okPath,
        experimentalCuda: true,
        beforeSpawn: () => undefined,
      }).result;
      assert.equal(result.status, "completed", result.error);
      assert.equal(result.identity.attempt, 2);
      assert.match(result.fallbackReason ?? "", /显存不足.*CPU/);
      assert.deepEqual(
        readFileSync(join(okPath, "cuda-attempt/input.json")),
        readFileSync(join(okPath, "cpu-fallback/input.json")),
      );
      const blockedPath = join(directory, "host-low");
      let checks = 0;
      const blocked = await startEngine(input, {
        directory: blockedPath,
        experimentalCuda: true,
        beforeSpawn: () => (++checks === 1 ? undefined : "CPU 内存不足"),
      }).result;
      assert.equal(blocked.status, "failed");
      assert.match(blocked.error ?? "", /CPU 内存不足/);
      assert.equal(existsSync(join(blockedPath, "cpu-fallback")), false);
      process.env.MOCK_CUDA_RELEASED = "0";
      const unknownPath = join(directory, "unconfirmed");
      const unknown = await startEngine(input, {
        directory: unknownPath,
        experimentalCuda: true,
        beforeSpawn: () => undefined,
      }).result;
      assert.match(unknown.error ?? "", /injected CUDA OOM/);
      assert.equal(existsSync(join(unknownPath, "cpu-fallback")), false);
    } finally {
      for (const [k, v] of Object.entries(old)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
