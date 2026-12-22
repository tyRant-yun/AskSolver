import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readIndependentProductLaunch } from "../../runtime/independent-product-launch.ts";
import { nativeDistributionStatus } from "../../runtime/engines/native-distribution.ts";
import { engineCommit, engineProtocol } from "../../contracts/solver/engine.ts";

test("comparison is pinned and isolated; desktop rejects unpromoted CPU and mismatched pairs never run", async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rl-cpu-preview-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const installRoot = join(dir, "bin"),
    config = join(dir, "review.json");
  mkdirSync(installRoot);
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  function fixture(name: string) {
    writeFileSync(join(installRoot, name), name);
    return { sha256: hash(name), bytes: name.length };
  }
  const sourceCommit = "a".repeat(40);
  const manifest = JSON.stringify({
    schema: "riverline-solver-distribution/1",
    target: "x86_64-pc-windows-msvc",
    cpuOnly: true,
    solverCommit: sourceCommit,
    upstreamCommit: engineCommit,
    engineProtocol,
    queryProtocol: "riverline-query/1",
    files: {
      "riverline-solver.exe": fixture("riverline-solver.exe"),
      "query-session.exe": fixture("query-session.exe"),
    },
    correspondingSource: { file: "src.zip", sha256: "1".repeat(64), bytes: 1 },
  });
  writeFileSync(join(installRoot, "solver-manifest.json"), manifest);
  const pin = { sourceCommit, manifestSha256: hash(manifest) };
  const launch = {
    schema: "riverline-parallel-launch/1",
    profile: "daily",
    installRoot,
    pin,
  };
  const args = ["--independent-product-config", config];
  const regular = join(dir, "independent-original-hu-daily");
  writeFileSync(config, JSON.stringify(launch));
  await assert.rejects(
    readIndependentProductLaunch(args),
    /reviewed product snapshot/,
  );
  assert.equal(existsSync(regular), false);
  writeFileSync(
    config,
    JSON.stringify({
      ...launch,
      pin: { ...pin, manifestSha256: "f".repeat(64) },
    }),
  );
  await assert.rejects(
    readIndependentProductLaunch(args, true),
    /Invalid pinned/,
  );
  writeFileSync(config, JSON.stringify(launch));
  const candidate = await readIndependentProductLaunch(args, true);
  assert.ok(candidate?.parallelProduct);
  assert.notEqual(candidate.directory, regular);
  const marker = JSON.parse(
    readFileSync(
      join(candidate.directory, "independent-review-workspace.json"),
      "utf8",
    ),
  );
  assert.equal(marker.sourceCommit, sourceCommit);
  assert.equal(marker.manifestSha256, pin.manifestSha256);
  assert.equal(nativeDistributionStatus().available, true);
  writeFileSync(join(installRoot, "query-session.exe"), "changed");
  assert.equal(nativeDistributionStatus().available, false);
  assert.equal(existsSync(regular), false);
});
