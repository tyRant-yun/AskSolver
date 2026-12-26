// Windows host-only rehearsal. Never write a checkout pin or retain a candidate payload.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadAudit, validate } from "../scripts/check-capability-ledger.mjs";
import { assertStorageCapability } from "../runtime/engines/storage-target-binding.ts";
import { residentPinCandidate } from "./resident-pin-update.mjs";
import { studySources } from "./stage-resident.mjs";

const [checkout, revision, expectedDigest, archives, ...samples] = process.argv.slice(2);
if (process.platform !== "win32" || ![0, 2, 3].includes(samples.length) || !checkout || !archives ||
    !/^[a-f0-9]{40}$/.test(revision) || !/^[a-f0-9]{64}$/.test(expectedDigest))
  throw Error("Usage: node --import tsx desktop/preflight-policy-stage.mjs <Core> <commit> <expected-study-sha256> <offline-archives> [<cpu-sample> <gpu-sample> [<wide-sample>]]");

const product = resolve(import.meta.dirname, "..");
const read = (root, file) => JSON.parse(readFileSync(join(root, file), "utf8"));
const audit = loadAudit();
validate(audit); // Check the actual reviewedPins and reviewedStudy before any substitution.
const { reviewedPins, reviewedStudy } = audit.registry;
const source = resolve(checkout);
const options = { windowsHide: true, encoding: "utf8" };
assert.equal(execFileSync("git", ["-C", source, "cat-file", "-t", revision], options).trim(), "commit");
const { files, digest } = studySources(source, revision);
assert.equal(digest, expectedDigest, "Candidate Study digest mismatch");
const resident = residentPinCandidate(read(product, reviewedStudy.path), revision, digest, files);

// Run each host in a new process. In particular the complete Study tree must
// never supply an import missing from Compact's much smaller allowlist.
function probe(python, root, gpu) {
  execFileSync(python, ["-I", "-B", "-c", String.raw`
import sys
from pathlib import Path
root = Path(sys.argv[1])
sys.path.insert(0, str(root))
from study.policy_view import main
from study.policy_hybrid import serve_hybrid
from study.policy_equity import equity_query
entries = [main, serve_hybrid, equity_query]
if sys.argv[2] == "gpu":
    from study.gpu_policy_frozen import save_native_policy, resume_native_policy
    entries.extend([save_native_policy, resume_native_policy])
else:
    from study.policy_lock_cli import main as lock
    from study.policy_window_view import main as window, evaluator_sha
    evaluator_sha()
    entries.extend([lock, window])
for entry in entries:
    if not callable(entry) or not Path(sys.modules[entry.__module__].__file__).resolve().is_relative_to(root):
        raise RuntimeError("Missing staged policy entry: " + str(entry))
`, root, gpu ? "gpu" : "cpu"], {
    ...options, cwd: root, timeout: 30000,
    env: { ...process.env, PATH: join(process.env.SystemRoot, "System32") },
  });
}

async function rehearse(work) {
  // Keep production scripts and module lists intact. Their relative imports
  // resolve only the two scratch contracts in this temporary directory.
  const desktop = join(work, "desktop");
  const payload = join(work, "payload");
  mkdirSync(desktop);
  mkdirSync(join(work, "contracts/solver"), { recursive: true });
  for (const path of ["desktop/stage-compact-trial.ps1", "desktop/research_lock.py",
    "desktop/stage-resident.mjs", "contracts/solver/resident-worker-pin.ts", "package.json"])
    copyFileSync(join(product, path), join(work, path));
  writeFileSync(join(work, reviewedPins.cpu.path), JSON.stringify({ sourceCommit: revision }));
  writeFileSync(join(work, reviewedPins.resident.path), JSON.stringify(resident));

  const shell = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0");
  const compactSha256 = execFileSync(join(shell, "powershell.exe"), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-File",
    join(desktop, "stage-compact-trial.ps1"), "-SolverSource", source, "-StageRoot", payload,
    "-ArchiveDirectory", resolve(archives)], {
      ...options, cwd: work, stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, PSModulePath: join(shell, "Modules") },
    }).trim();
  const hash = path => createHash("sha256").update(readFileSync(join(payload, path))).digest("hex");
  assert.equal(compactSha256, hash("compact/manifest.json"));
  const python = join(payload, "compact/python/python.exe");
  const compact = read(payload, "compact/manifest.json");
  assert.equal(compact.sourceCommit, revision);
  assert.equal(compact.studySourceCommit, revision);
  const cpu = assertStorageCapability(payload, compact.storageTargets, revision,
    ["policy_lock", "policy_lock_cli", "policy_window", "policy_window_view"].map(name => "compact/solver/study/" + name + ".py"),
    hash("compact/compact-cpu.exe"));
  assert.deepEqual(cpu.policyStartStreets, ["flop", "turn", "river"]);
  assert.equal(cpu.policyEvaluationProtocol, "fixed-policy-hybrid/1");
  probe(python, join(payload, "compact/solver"), false);

  const stage = await import(pathToFileURL(join(desktop, "stage-resident.mjs")).href);
  const studyRoot = join(payload, "study-runtime");
  stage.stageStudy(source, studyRoot);
  stage.stageEvaluation(python, studyRoot);
  const pin = stage.stageResident(source, join(payload, "gpu"), { python, studyRoot, payloadRoot: payload });
  assert.equal(pin.sourceCommit, revision);
  const gpu = assertStorageCapability(payload, read(payload, "gpu/resident-manifest.json").storageTargets,
    revision, ["study-runtime/study/gpu_policy_frozen.py"]);
  assert.equal(gpu.gpuPolicy?.producer, "gpu-native-frozen-policy/1");
  assert.deepEqual(gpu.policyStartStreets, ["flop"]);
  probe(python, studyRoot, true);

  let replay;
  if (samples.length) {
    const { runSessions } = await import("./rehearse-policy-sessions.mjs");
    replay = await runSessions(work, samples.map(dir => resolve(dir)), compactSha256);
  }
  return {
    replay,
    scope: "candidate-only/windows-host-preflight", release: false,
    reviewed: { cpu: reviewedPins.cpu.reviewed, resident: reviewedPins.resident.reviewed, study: reviewedStudy.reviewed },
    candidate: { revision, study: digest, sourceFiles: files.length },
    compact: { manifestSha256: compactSha256, runtime: compact.runtime, files: cpu.files.length, streets: cpu.policyStartStreets },
    resident: { ...pin, files: gpu.files.length, streets: gpu.policyStartStreets, cudaInitialized: false },
  };
}

const work = mkdtempSync(join(realpathSync(tmpdir()), "asksolver-preflight-"));
let receipt;
try {
  receipt = await rehearse(work);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
console.log(JSON.stringify(receipt, null, 2));
