import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { desktopResident, desktopStudy } from "../../runtime/desktop-resident.ts";
import {
  residentWorkerSource,
  mainlineWorkerSource,
  riverBinary16Storage,
} from "../../contracts/solver/resident-worker-pin.ts";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function fixture(t: TestContext, mainline = false) {
  const root = mkdtempSync(join(tmpdir(), "resident-native-")),
    gpu = join(root, "gpu"),
    system = join(root, "system");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(gpu);
  mkdirSync(system);
  const sourceCommit = mainline ? mainlineWorkerSource : residentWorkerSource,
    buildSha256 = "a".repeat(64);
  // Synthetic bytes, with the same separate native inventory hash and Study
  // annex required by the installed worker. The old FP32 reader has neither.
  const paths = mainline
    ? [
        "gpu/cuda/worker/packed_native.py",
        "gpu/cuda/worker/worker.py",
        "gpu/target/resident/resident.dll",
        ...[
          "gpu_frozen.py",
          "frozen_source.py",
          "storage_target.py",
          "parallel_full.py",
          "archive.py",
          "stream_eval.py",
          "stream_eval.cpp",
          "gpu_policy_frozen.py",
          "policy_archive.py",
          "policy_view.py",
          "policy_views.py",
          "policy_equity.py",
          "policy_hybrid.py",
        ].map((name) => "study-runtime/study/" + name),
      ]
    : ["gpu/proof"];
  const dependencies = paths.map((path) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), "good");
    return { path, sha256: hash("good") };
  });
  const nativeHash = createHash("sha256");
  const files = dependencies
    .filter((x) => x.path.startsWith("gpu/"))
    .map(({ path, sha256 }) => {
      nativeHash.update(basename(path) + "\0").update(Buffer.from(sha256, "hex"));
      return { file: path.slice(4), bytes: 4, sha256 };
    });
  const storageTargets = mainline
    ? {
        protocol: "asksolver-storage-target/1",
        sourceCommit,
        buildSha256: nativeHash.digest("hex"),
        profiles: ["s3-valued-full/1", "s3-valued-standard/1", "s3-valued-compact/1", "policy-lossless-1"],
        gpuPolicy: {
          producer: "gpu-native-frozen-policy/1",
          encoderSha256: hash("encoder"),
          recovery: "asksolver-gpu-native-policy-recovery/1",
        },
        files: dependencies,
      }
    : undefined;
  const data = JSON.stringify({
    schema: "riverline-resident-distribution/1",
    protocol: "riverline-cuda-worker/1",
    averageStorageOptions: mainline ? ["fp32"] : ["fp32", riverBinary16Storage],
    sourceCommit,
    buildSha256,
    files,
    storageTargets,
  });
  const manifest = join(gpu, "resident-manifest.json");
  writeFileSync(manifest, data);
  return {
    root,
    gpu,
    system,
    manifest,
    pin: { sourceCommit, buildSha256, manifestSha256: hash(data) },
  };
}
test("only the mainline inventory advertises DCFR and it cannot claim legacy binary16", (t) => {
  for (const mainline of [true, false]) {
    const { root, pin, system } = fixture(t, mainline);
    for (const name of ["nvml.dll", "nvcuda.dll"]) writeFileSync(join(system, name), "");
    const worker = desktopResident(root, pin, system, () => join(system, "python.exe")).residentFlop;
    assert.ok(worker);
    assert.equal(!!worker.storageTargets?.gpuPolicy, mainline);
    assert.equal(worker.sourceCommit, mainline ? mainlineWorkerSource : undefined);
    assert.equal(worker.riverBinary16, mainline ? undefined : true);
  }
});
test("missing driver or CPython exposes no CUDA capability, CPU stays independent", (t) => {
  const { root, pin, system } = fixture(t);
  const missing = () => {
    throw Error("no interpreter should be started without drivers");
  };
  assert.deepEqual(desktopResident(root, pin, system, missing), {
    residentIssue: "driver",
  });
  for (const name of ["nvml.dll", "nvcuda.dll"]) writeFileSync(join(system, name), "");
  assert.deepEqual(
    desktopResident(root, pin, system, () => undefined),
    { residentIssue: "python" },
  );
});
test("missing NVIDIA driver and host Python do not disable bundled Study reader", (t) => {
  const { root, pin, system } = fixture(t, true);
  const noGpu = desktopResident(root, pin, system, () => {
    throw Error("must not discover external Python for GPU without drivers");
  });
  const python = join(root, "compact", "python", "python.exe");
  const options = desktopStudy(root, noGpu, python, () => {
    throw Error("must not discover external Python when bundled interpreter available");
  });
  assert.deepEqual(options, {
    residentIssue: "driver",
    studyHost: { python, evaluationRoot: join(root, "study-runtime") },
  });
});
test("reject altered manifests, additional importable files, and in-place replacement before discovery", (t) => {
  const a = fixture(t);
  writeFileSync(a.manifest, "{}");
  assert.throws(() => desktopResident(a.root, a.pin, a.system), /CUDA_MANIFEST_MISMATCH/);
  const b = fixture(t);
  writeFileSync(join(b.gpu, "extra.py"), "x");
  assert.throws(() => desktopResident(b.root, b.pin, b.system), /CUDA_INVENTORY_MISMATCH/);
  const c = fixture(t);
  writeFileSync(join(c.gpu, "proof"), "evil");
  assert.throws(() => desktopResident(c.root, c.pin, c.system), /CUDA_FILE_MISMATCH/);
});

test("a changed policy Study dependency blocks capability discovery before Python runs", (t) => {
  const { root, pin, system } = fixture(t, true);
  writeFileSync(join(root, "study-runtime", "study", "gpu_policy_frozen.py"), "evil");
  assert.throws(
    () =>
      desktopResident(root, pin, system, () => {
        throw Error("unexpected probe");
      }),
    /Storage capability dependency mismatch/,
  );
});
