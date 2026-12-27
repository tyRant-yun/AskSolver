import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { PreflightTrace, preflightReply } from "../../runtime/engines/resident-preflight-diagnostics.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import { storageIntentForMode, type StorageTargetCapability } from "../../contracts/solver/storage-target.ts";
import { dcfr } from "../../runtime/engines/resident-adapter.ts";
import {
  legacyTarget,
  nativeTarget,
  workerLaunch,
  type WorkerRequest,
} from "../../runtime/engines/resident-worker-contract.ts";
import { nativeVolume } from "../../runtime/engines/resident-volume.ts";
import { workspaceCapacity } from "../../runtime/desktop-storage.ts";
import { gpuResourcesFit } from "../../contracts/solver/gpu-preflight.ts";
import { fullWatchdog } from "../../runtime/engines/resident-recovery.ts";

const run = promisify(execFile);
const python = process.platform === "win32" ? "python" : "python3";

test("Resident missing modules stay distinct from measured VRAM rejection", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "resident-dependency-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const trace = new PreflightTrace(dir, {
    operation: "estimate",
    inputSha256: "a".repeat(64),
    buildSha256: "b".repeat(64),
    full: false,
    timeoutSeconds: 10,
    capBytes: 2 ** 30,
    rounds: 4,
  });
  trace.begin("preflight", true);
  const missing = run(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import json, sys",
        "sys.path.clear()",
        "try: import study",
        "except ModuleNotFoundError as e:",
        "    print(json.dumps(dict(protocol='riverline-cuda-worker/1',ok=False,code='rejected',message=str(e))))",
        "    sys.exit(1)",
      ].join("\n"),
    ],
    { encoding: "utf8", timeout: 10_000 },
  );
  await assert.rejects(preflightReply(missing, trace), /CUDA_EVAL_UNAVAILABLE/);
  const probe = JSON.parse(readFileSync(join(dir, "last-gpu-preflight.json"), "utf8")).probes[0];
  assert.equal(probe.classification, "CUDA_EVAL_UNAVAILABLE");
  assert.equal(probe.workerCode, "rejected");
  assert.equal(probe.workerReason, "No module named");
  assert.equal(probe.missingModule, "study");
  assert.equal(probe.action, "repair-installation");
  assert.deepEqual(probe.device, {});
  assert.deepEqual(probe.measured, {});

  // A bootstrap import can fail before the JSON protocol is available.
  trace.begin("preflight", true);
  const stderrOnly = run(
    python,
    ["-I", "-S", "-B", "-c", "import sys; sys.path.clear(); import private_fixture_name"],
    { encoding: "utf8", timeout: 10_000 },
  );
  await assert.rejects(preflightReply(stderrOnly, trace), /CUDA_EVAL_UNAVAILABLE/);
  const receipt = readFileSync(join(dir, "last-gpu-preflight.json"), "utf8");
  assert(!receipt.includes("private_fixture_name"));
  assert.equal(JSON.parse(receipt).probes[1].missingModule, "other");

  trace.begin("preflight", true);
  const oom = {
    protocol: "riverline-cuda-worker/1",
    ok: false,
    code: "gpu-out-of-memory",
    availableBytes: -512,
    device: { cudaFreeBytes: 0, nvmlFreeBytes: 128 },
  };
  const rejected = await preflightReply(Promise.resolve({ stdout: JSON.stringify(oom), stderr: "" }), trace);
  assert.deepEqual(rejected, oom);
  const capacity = JSON.parse(readFileSync(join(dir, "last-gpu-preflight.json"), "utf8")).probes[2];
  assert.equal(capacity.classification, "CUDA_OVER_BUDGET");
  assert.equal(capacity.device.cudaFreeBytes, 0);
  assert.equal(capacity.measured.availableBytes, -512);
  assert.equal(capacity.missingModule, undefined);
});

const digest = "a".repeat(64);
const install = {
  worker: "worker.py",
  sourceCommit: mainlineWorkerSource,
  storageTargets: {
    protocol: "asksolver-storage-target/1",
    sourceCommit: mainlineWorkerSource,
    buildSha256: digest,
    profiles: ["s3-valued-full/1", "s3-valued-standard/1", "s3-valued-compact/1", "policy-lossless-1"],
    gpuPolicy: {
      producer: "gpu-native-frozen-policy/1",
      encoderSha256: digest,
      recovery: "asksolver-gpu-native-policy-recovery/1",
    },
    files: [{ path: "gpu/cuda/worker/packed_native.py", sha256: digest }],
  } satisfies StorageTargetCapability,
};
const plan = { algorithm: dcfr, rounds: 4, vramCapBytes: 2 ** 30, targetHalfPct: 0.1 };
const input = "input with spaces.json",
  archive = "archive.rls",
  cancel = "cancel";
const lease = { leasePath: "source.receipt.json", leaseSha256: digest };

test("authenticated per-volume admission covers solve and lease resume and respects old worker limits",()=>{
  const M=2**20;
  const root=tmpdir();
  const prior={...install,evaluationRoot:root};
  const host={...prior,storageTargets:{...install.storageTargets,libraryBudget:"workspace-bytes/1" as const}};
  const space=workspaceCapacity(81*1024*M,80*1024*M+129);
  const quote=nativeVolume(space,host,200*M,110*M,true);
  const legacy=nativeVolume(space,prior,200*M,110*M,true);
  assert.equal(legacy.libraryBytes,undefined);
  assert.equal(legacy.resources[1].availableBytes,0);
  assert(!gpuResourcesFit(legacy.resources));
  assert(gpuResourcesFit(quote.resources));
  assert.equal(quote.libraryBytes,space.usedBytes+space.availableBytes);
  assert.equal(quote.resources[1].availableBytes,space.availableBytes);
  assert.equal(quote.limitMiB,Math.ceil((space.availableBytes-110*M)/M));
  const boundary=nativeVolume(space,host,space.availableBytes,110*M,true);
  assert(gpuResourcesFit(boundary.resources));
  assert(!gpuResourcesFit(nativeVolume(space,host,space.availableBytes+1,110*M,true).resources));
  assert(!gpuResourcesFit(nativeVolume(workspaceCapacity(2*M,2_000_000*M),host,1_000_000*M+1,0,true).resources));
  const restricted=workspaceCapacity(81*1024*M,80*1024*M,81*1024*M+4);
  assert(!gpuResourcesFit(nativeVolume(restricted,host,5).resources));
  for(const mode of ["policy","compact"] as const){
    const intent=storageIntentForMode(mode);
    const reqs: WorkerRequest[]=[
      {op:"solve",plan,input,archive,cancel,target:{...nativeTarget(host,plan,intent),limitMiB:quote.limitMiB},libraryBytes:quote.libraryBytes},
      {op:"resume",archive,lease,intent,limitMiB:quote.limitMiB,libraryBytes:quote.libraryBytes},
    ];
    for (const req of reqs) {
      const args=workerLaunch(host,req,300).args;
      const key=args.indexOf("--library-bytes");
      assert(key>0 && args.lastIndexOf("--library-bytes")===key);
      assert.equal(args[key+1],String(space.libraryBytes));
      assert.throws(()=>workerLaunch(prior,req,300),/CUDA_STORAGE_TARGET_UNAVAILABLE/);
      for(const bad of [0, -1, 2**53, NaN, undefined])
        assert.throws(()=>workerLaunch(host,{...req,libraryBytes:bad} as WorkerRequest,300),/CUDA_FULL_DISK/);
    }
  }
});

// No device, Solver checkout, third-party Python packages or global site imports.
// Exercise the exact argv passed to execFile, including the progress wrapper.
test("Resident worker modes bind isolated Python dependencies", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "resident worker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const worker = join(dir, "worker.py"),
    evaluationRoot = join(dir, "study-runtime");
  const host = { ...install, worker, evaluationRoot };
  mkdirSync(join(evaluationRoot, "study"), { recursive: true });
  writeFileSync(join(evaluationRoot, "study", "__init__.py"), "verified_fixture = True\n");
  writeFileSync(
    worker,
    [
      "import json, sys",
      "def execute(): pass",
      "def run_checkpoints(): pass",
      "def main():",
      "    assert sys.flags.isolated and sys.dont_write_bytecode",
      "    assert sys.argv[0] == __file__",
      "    op = sys.argv[1]",
      "    if op in ('storage-capabilities','resume-policy-study','resume-study') or any(f in sys.argv for f in ('--direct-full','--direct-policy-study','--direct-study')):",
      "        import study",
      "        assert study.verified_fixture",
      "    print(json.dumps(dict(argv=sys.argv[1:], progress=run_checkpoints.__name__ == 'observed')))",
    ].join("\n"),
  );
  async function check(req: WorkerRequest, expected: string[], study: boolean, progress = false) {
    const launch = workerLaunch(host, req, 37, progress);
    assert.equal(launch.studyRoot, study ? evaluationRoot : undefined);
    assert.equal(launch.args.includes("-S"), !study && req.op !== "solve");
    assert.equal(launch.watchdogSeconds, study && req.op === "solve" ? fullWatchdog(37) : 52);
    if (study) assert.throws(() => workerLaunch(install, req, 37, progress), /CUDA_EVAL_UNAVAILABLE/);
    const { stdout } = await run(python, launch.args, {
      cwd: dir,
      encoding: "utf8",
      timeout: 10_000,
      env: { ...process.env, PYTHONPATH: evaluationRoot },
    });
    const result = JSON.parse(stdout);
    assert.deepEqual(result.argv, expected);
    assert.equal(result.progress, progress);
  }

  const common = ["--dcfr", "--auto-layout-v2"];
  const cap = ["--cap", String(plan.vramCapBytes)],
    timeout = ["--timeout", "37"];
  const train = ["--rounds", "4", "--target-half-pct", "0.1"];
  const budgets = ["--save-timeout", "600", "--recovery-timeout", "600"];
  const source = ["--source-commit", mainlineWorkerSource];
  await check({ op: "storage-capabilities" }, ["storage-capabilities", ...source], true);
  for (const mode of ["policy", "compact", "standard", "full"] as const) {
    const policy = mode === "policy";
    const intent = storageIntentForMode(mode, true);
    const target = nativeTarget(host, plan, intent);
    const flags = [
      ...common,
      ...(policy ? ["--direct-policy-study"] : ["--direct-study", mode]),
      ...source,
      ...cap,
    ];
    await check({ op: "preflight", input, target }, ["preflight", input, ...flags, ...timeout], true);
    await check(
      { op: "solve", input, archive, cancel, plan, target: { ...target, limitMiB: 100 } },
      [
        "solve",
        input,
        archive,
        ...train,
        ...flags,
        "--cancel",
        cancel,
        ...timeout,
        ...budgets,
        "--study-limit-mib",
        "100",
        "--audit",
        "--phase-progress",
      ],
      true,
      true,
    );
    await check(
      { op: "resume", lease, archive, intent, limitMiB: 200 },
      [
        policy ? "resume-policy-study" : "resume-study",
        lease.leasePath,
        archive,
        "--lease-sha256",
        digest,
        ...(policy ? [] : ["--storage", mode]),
        "--study-limit-mib",
        "200",
        ...timeout,
      ],
      true,
    );
  }
  const writer = nativeTarget(host, plan, storageIntentForMode("policy"));
  await check(
    { op: "solve", input, archive, cancel, plan, target: { ...writer, limitMiB: 100 } },
    [
      "solve",
      input,
      archive,
      ...train,
      ...common,
      "--direct-policy-study",
      ...source,
      ...cap,
      "--cancel",
      cancel,
      ...timeout,
      ...budgets,
      "--study-limit-mib",
      "100",
    ],
    true,
  );
  for (const full of [false, true]) {
    const target = legacyTarget(plan, full);
    const flags = [...common, ...(full ? ["--direct-full"] : []), ...cap];
    await check({ op: "plan", input, target }, ["plan", input, ...flags, ...timeout], full);
    await check({ op: "preflight", input, target }, ["preflight", input, ...flags, ...timeout], full);
    await check(
      { op: "solve", input, archive, cancel, plan, target },
      ["solve", input, archive, ...train, ...flags, "--cancel", cancel, ...timeout, ...(full ? budgets : [])],
      full,
    );
  }
  for (const op of ["open", "serve"] as const)
    await check({ op, archive, manifest: digest }, [op, archive, "--manifest", digest], false);
  await check(
    { op: "query", archive, manifest: digest, path: [], start: 0 },
    ["query", archive, "[]", "--manifest", digest, "--start", "0"],
    false,
  );
  assert(!existsSync(join(dir, "__pycache__")));
  assert(!existsSync(join(evaluationRoot, "study", "__pycache__")));
});

test("Resident policy and resume reject mismatched capabilities without a legacy fallback", () => {
  const intent = storageIntentForMode("policy");
  const host = { ...install, evaluationRoot: tmpdir() };
  for (const storageTargets of [
    undefined,
    { ...install.storageTargets, gpuPolicy: undefined },
    { ...install.storageTargets, sourceCommit: "0".repeat(40) },
    {
      ...install.storageTargets,
      profiles: install.storageTargets.profiles.filter((p) => p !== intent.profile),
    },
  ]) {
    const incompatible = { ...host, storageTargets };
    assert.throws(() => nativeTarget(incompatible, plan, intent), /CUDA_STORAGE_TARGET_UNAVAILABLE/);
    assert.throws(
      () => workerLaunch(incompatible, { op: "resume", lease, archive, intent, limitMiB: 200 }, 37),
      /CUDA_STORAGE_TARGET_UNAVAILABLE/,
    );
  }
  assert.throws(
    () => nativeTarget(host, plan, { ...intent, qualityAudit: true }),
    /CUDA_STORAGE_TARGET_UNAVAILABLE/,
  );
  const plain = workerLaunch(
    { worker: "worker.py" },
    {
      op: "solve",
      input: "--direct-policy-study",
      plan,
      archive,
      cancel,
      target: legacyTarget(plan, false),
    },
    37,
  );
  assert(plain.args.includes("-S"));
  assert.equal(plain.studyRoot, undefined);
});
