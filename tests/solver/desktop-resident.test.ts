import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  desktopResident,
  desktopStudy,
} from "../../runtime/desktop-resident.ts";
import {
  residentWorkerSource,
  mainlineWorkerSource,
  riverBinary16Storage,
} from "../../contracts/solver/resident-worker-pin.ts";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function fixture(mainline = false) {
  const root = mkdtempSync(join(tmpdir(), "resident-native-")),
    gpu = join(root, "gpu"),
    system = join(root, "system");
  mkdirSync(gpu);
  mkdirSync(system);
  const sourceCommit = mainline ? mainlineWorkerSource : residentWorkerSource,
    buildSha256 = "a".repeat(64);
  const data = JSON.stringify({
    schema: "riverline-resident-distribution/1",
    protocol: "riverline-cuda-worker/1",
    averageStorageOptions: mainline ? ["fp32"] : ["fp32", riverBinary16Storage],
    sourceCommit,
    buildSha256,
    files: [{ file: "proof", bytes: 4, sha256: hash("good") }],
  });
  const manifest = join(gpu, "resident-manifest.json");
  writeFileSync(join(gpu, "proof"), "good");
  writeFileSync(manifest, data);
  return {
    root,
    gpu,
    system,
    manifest,
    pin: { sourceCommit, buildSha256, manifestSha256: hash(data) },
  };
}
test("only the mainline inventory advertises DCFR and it cannot claim legacy binary16", () => {
  for (const mainline of [true, false]) {
    const { root, pin, system } = fixture(mainline);
    for (const name of ["nvml.dll", "nvcuda.dll"])
      writeFileSync(join(system, name), "");
    const worker = desktopResident(root, pin, system, () =>
      join(system, "python.exe"),
    ).residentFlop;
    assert.ok(worker);
    assert.equal(
      worker.sourceCommit,
      mainline ? mainlineWorkerSource : undefined,
    );
    assert.equal(worker.riverBinary16, mainline ? undefined : true);
  }
});
test("missing driver or CPython exposes no CUDA capability, CPU stays independent", () => {
  const { root, pin, system } = fixture();
  const missing = () => {
    throw Error("no interpreter should be started without drivers");
  };
  assert.deepEqual(desktopResident(root, pin, system, missing), {
    residentIssue: "driver",
  });
  for (const name of ["nvml.dll", "nvcuda.dll"])
    writeFileSync(join(system, name), "");
  assert.deepEqual(
    desktopResident(root, pin, system, () => undefined),
    { residentIssue: "python" },
  );
});
test("missing NVIDIA driver and host Python do not disable bundled Study reader", () => {
  const { root, pin, system } = fixture(true);
  const noGpu = desktopResident(root, pin, system, () => {
    throw Error("must not discover external Python for GPU without drivers");
  });
  const python = join(root, "compact", "python", "python.exe");
  const options = desktopStudy(root, noGpu, python, () => {
    throw Error(
      "must not discover external Python when bundled interpreter available",
    );
  });
  assert.deepEqual(options, {
    residentIssue: "driver",
    studyHost: { python, evaluationRoot: join(root, "study-runtime") },
  });
});
test("reject altered manifests, additional importable files, and in-place replacement before discovery", () => {
  const a = fixture();
  writeFileSync(a.manifest, "{}");
  assert.throws(
    () => desktopResident(a.root, a.pin, a.system),
    /CUDA_MANIFEST_MISMATCH/,
  );
  const b = fixture();
  writeFileSync(join(b.gpu, "extra.py"), "x");
  assert.throws(
    () => desktopResident(b.root, b.pin, b.system),
    /CUDA_INVENTORY_MISMATCH/,
  );
  const c = fixture();
  writeFileSync(join(c.gpu, "proof"), "evil");
  assert.throws(
    () => desktopResident(c.root, c.pin, c.system),
    /CUDA_FILE_MISMATCH/,
  );
});
