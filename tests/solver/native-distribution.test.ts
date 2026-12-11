import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineCommit, engineProtocol } from "../../contracts/solver/engine.ts";
import { nativeDistributionStatus, nativeEnginePath } from "../../runtime/engines/native-distribution.ts";

test("desktop release only reads the selected compatible engine pair, never falls back to the development engine", () => {
  const root = mkdtempSync(join(tmpdir(), "Riverline test - "));
  const oldRelease = process.env.RIVERLINE_RELEASE, oldDir = process.env.RIVERLINE_SOLVER_DIR;
  const set = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  try {
    process.env.RIVERLINE_RELEASE = "1";
    delete process.env.RIVERLINE_SOLVER_DIR;
    const missing = nativeDistributionStatus();
    assert.equal(missing.available, false);
    assert.throws(() => nativeEnginePath("solver"), /ENGINE_UNAVAILABLE/);
    process.env.RIVERLINE_SOLVER_DIR = root;
    process.env.RIVERLINE_SOLVER_DIR = "relative/install";
    assert.equal(nativeDistributionStatus().available, false);
    process.env.RIVERLINE_SOLVER_DIR = root;

    const make = (name: string, data: string) => {
      writeFileSync(join(root, name), data);
      return { sha256: createHash("sha256").update(data).digest("hex"), bytes: Buffer.byteLength(data) };
    };
    const solver = "riverline-solver.exe", query = "query-session.exe";
    const manifest = {
      schema: "riverline-solver-distribution/1", target: "x86_64-pc-windows-msvc", cpuOnly: true,
      solverCommit: "1".repeat(40), upstreamCommit: engineCommit, engineProtocol,
      queryProtocol: "riverline-query/1",
      files: { [solver]: make(solver, "stand-in solver"), [query]: make(query, "stand-in query") },
      correspondingSource: { file: "source.zip", sha256: "1".repeat(64), bytes: 1 },
    };
    const manifestPath = join(root, "solver-manifest.json");
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, queryProtocol: "riverline-query/9" }));
    assert.equal(nativeDistributionStatus().available, false);
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(nativeDistributionStatus().available, true);
    assert.equal(nativeEnginePath("solver").toLowerCase(), join(root, solver).toLowerCase());
    assert.equal(nativeEnginePath("query").toLowerCase(), join(root, query).toLowerCase());
    writeFileSync(join(root, query), "different bytes");
    const bad = nativeDistributionStatus();
    assert.equal(bad.available, false);
    assert(!bad.available && /SHA-256/.test(bad.reason));
  } finally {
    set("RIVERLINE_RELEASE", oldRelease);
    set("RIVERLINE_SOLVER_DIR", oldDir);
    rmSync(root, { recursive: true, force: true });
  }
});
