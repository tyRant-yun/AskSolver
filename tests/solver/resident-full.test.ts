import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { dcfr } from "../../runtime/engines/resident-adapter.ts";
import { gpuResourcesFit } from "../../contracts/solver/gpu-preflight.ts";
import { fullResources, verifyDirect } from "../../runtime/engines/resident-full.ts";
import { cap, managedStudies } from "../../runtime/analysis/managed-studies.ts";

const digest = "a".repeat(64);
const fixture = () => {
  const quality = {
    method: "physical-fp64/1",
    evBb: [0.1, -0.1],
    brBb: [0.11, -0.09],
    nashConvBb: 0.02,
    halfPct: 0.5,
  };
  const phase = {
    samples: 2,
    owned: 100,
    localFloor: 104,
    localPeak: 120,
    nonlocalPeak: 3,
  };
  return {
    fullPlan: { archiveBytes: 4, reserveBytes: 1, taskBytes: 1 },
    hostAvailable: { ram: 4, commit: 4 },
    inputSha256: digest,
    buildSha256: digest,
    manifestSha256: digest,
    encoderSha256: digest,
    publicNodes: 17,
    algorithm: dcfr,
    quality,
    policyExport: "gpu-direct-full/1",
    archiveVerified: false,
    residency: {
      training: phase,
      export: { ...phase, owned: 50, localFloor: 54, localPeak: 59 },
    },
    gpu: {
      owned: 100,
      rounds: 10,
      bb_ev: 0.1,
      sb_ev: -0.1,
      bb_br: 0.11,
      sb_br: -0.09,
    },
    memory: {
      local_peak: 120,
      local_floor: 54,
      nonlocal_base: 3,
      resident_samples: 4,
    },
    study: {
      pipeline: "gpu-direct-full/1",
      mode: "full",
      manifestSha256: digest,
      gameId: digest,
      nodes: 17,
      archiveBytes: 4,
      encoderSha256: digest,
      quality,
      workers: 1,
      archiveVerified: false,
      gpuMaxDeltaBb: 0,
    },
  };
};
test("Direct Full checks each GPU allocation independently and binds physical quality", () => {
  const r = fixture();
  assert.equal(verifyDirect(r, 0.5).quality.halfPct, 0.5);
  assert.throws(() => verifyDirect(r, 0.49));
  for (const phase of ["training", "export"] as const) {
    const bad = fixture();
    bad.residency[phase].localFloor = bad.residency[phase].owned - 1;
    assert.throws(() => verifyDirect(bad, 0.5));
  }
  assert.throws(() =>
    verifyDirect({ ...r, gpu: { ...r.gpu, sb_br: 0 } }, undefined),
  );
  assert.throws(() =>
    verifyDirect(
      { ...r, study: { ...r.study, manifestSha256: "b".repeat(64) } },
      0.5,
    ),
  );
});
test("GPU catalog recovers interrupted publication before and after rename exactly once", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "full-library-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  for (const renamed of [false, true]) {
    const root = join(temp, String(renamed));
    const { home, library } = managedStudies(root);
    const id = randomUUID(),
      receipt = { ...fixture().study, board: ["Jd", "Td", "9h"] };
    writeFileSync(join(library, (renamed ? digest : id) + ".rls"), "data");
    writeFileSync(
      join(home, "gpu-publish.json"),
      JSON.stringify({ id, receipt, title: "GPU" }),
    );
    assert.equal(managedStudies(root).list().entries[0].available, true);
    assert.equal(managedStudies(root).list().entries.length, 1);
    assert(!existsSync(join(home, "gpu-publish.json")));
  }
});

test("Full preflight keeps every resource and identifies a byte over any limit", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "full-resource-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const { library } = managedStudies(temp);
  writeFileSync(join(library, "example.rls"), Buffer.alloc(12));
  const resources = [
    { kind: "vram" as const, requiredBytes: 512, availableBytes: 512 },
    ...fullResources({ archiveBytes: 64, taskBytes: 8, reserveBytes: 16 }, 24, library),
  ];
  assert.deepEqual(resources.map(row => row.kind), ["vram", "commit", "encoding", "disk", "library"]);
  assert.deepEqual(resources[1], { kind: "commit", requiredBytes: 24, availableBytes: 24 });
  assert.equal(resources[2].requiredBytes, 8);
  assert.equal(resources[3].requiredBytes, 64);
  assert.equal(resources[4].availableBytes, cap - 12);
  assert.equal(gpuResourcesFit(resources), true);
  for (const row of resources) {
    const blocked = resources.map(resource => resource.kind === row.kind
      ? { ...resource, requiredBytes: resource.availableBytes + 1 } : resource);
    assert.equal(gpuResourcesFit(blocked), false, row.kind);
    assert.deepEqual(blocked.filter(resource => !gpuResourcesFit([resource])).map(resource => resource.kind), [row.kind]);
  }
});
