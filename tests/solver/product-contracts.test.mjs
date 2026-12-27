import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  contracts,
  evidencePlan,
  workflowChecks,
  desktopImpact,
  computeOptionsImpact,
  verifyContractEvents,
} from "../../scripts/product-contracts.mjs";
import {
  classifyJourneyTest,
  journeyEvidence,
  journeyExitCode,
} from "../../scripts/e2e-plan.ts";

const full = "tests/solver/resident-full.test.ts";
const witness = contracts.solver[full];
const good = {
  type: "test:pass",
  data: { file: resolve(full), name: witness, details: { type: "test" } },
};
const summary = {
  type: "test:summary",
  data: {
    success: true,
    counts: { tests: 1, skipped: 0, todo: 0, cancelled: 0 },
  },
};
test("change plan keeps docs lightweight, sources independently verified and unknown/shared code fail-safe", () => {
  assert.deepEqual(evidencePlan(["docs/guide.md", "README.md"]), {
    docsOnly: true,
    source: false,
    groups: [],
  });
  assert.deepEqual(evidencePlan(["runtime/engines/resident-full.ts"]), {
    docsOnly: false,
    source: false,
    groups: ["solver"],
  });
  assert.deepEqual(evidencePlan(["runtime/research/agent-engine.ts"]), {
    docsOnly: false,
    source: false,
    groups: ["agent"],
  });
  assert.deepEqual(evidencePlan(["src/modules/analysis/Solver.tsx"]).groups, [
    "agent",
    "solver",
    "ui",
  ]);
  assert.equal(
    evidencePlan(["engines/bot/worker.py"], ["engines/bot/worker.py"]).source,
    true,
  );
  assert.equal(evidencePlan(["components.lock.json"]).source, true);
  assert.deepEqual(evidencePlan(["package-lock.json"]).groups, [
    "agent",
    "solver",
    "ui",
  ]);
});
test("UI, website, tooling and release checks follow their own inputs", () => {
  const style = "src/modules/analysis/ResidentFlopPanel.module.css";
  assert.deepEqual(evidencePlan([style]).groups, ["ui"]);
  assert.equal(computeOptionsImpact([style]), true);
  assert.deepEqual(workflowChecks([style]), { tooling: false, release: false, site: false });
  assert.deepEqual(evidencePlan(["tests/site/study-guides.test.mjs"]).groups, []);
  assert.equal(workflowChecks(["scripts/site/guides.mjs"]).site, true);
  assert.equal(workflowChecks(["desktop/test-release-delta-gate.mjs"]).release, true);
  assert.equal(workflowChecks(["scripts/product-delivery.mjs"]).tooling, true);
  assert.deepEqual(evidencePlan(["src/modules/analysis/AgentThread.tsx", "runtime/engines/x.ts"]).groups,
    ["agent", "solver", "ui"]);
});
test("required Node test ID must actually pass; unrelated success, skip, todo, missing end or failed result cannot qualify", () => {
  assert.deepEqual(verifyContractEvents({ [full]: witness }, [good, summary]), {
    required: 1,
    passed: 1,
  });
  for (const events of [
    [{ ...good, data: { ...good.data, name: "unrelated" } }, summary],
    [{ ...good, data: { ...good.data, skip: "not run" } }, summary],
    [{ ...good, data: { ...good.data, todo: true } }, summary],
    [good],
    [
      good,
      {
        ...summary,
        data: {
          ...summary.data,
          counts: { ...summary.data.counts, skipped: 1 },
        },
      },
    ],
    [{ ...good, type: "test:fail" }, summary],
  ])
    assert.throws(
      () => verifyContractEvents({ [full]: witness }, events),
      /Contract evidence incomplete/,
    );
});
const journey = (id, title, overrides = {}) => ({
  id,
  title,
  titlePath: [title],
  expectedStatus: "passed",
  outcome: "expected",
  results: [{ status: "passed" }],
  ...overrides,
});
const gpuOption = "研究计算 GPU 全存档字节校验的中英文布局与预检选项";
const cpuOption = "研究计算 CPU 全存档字节校验的中英文布局与预检选项";
const executed = journey("a", gpuOption);
const omitted = journey("b", "required skip", {
  expectedStatus: "skipped",
  outcome: "skipped",
  results: [{ status: "skipped" }],
});
test("browser mandatory test IDs reject partial skips and expected failures even when Playwright reports expected", () => {
  assert.equal(
    journeyExitCode(
      journeyEvidence("ui-layout", [executed, omitted], {}),
      0,
      false,
    ),
    1,
  );
  assert.equal(
    classifyJourneyTest(
      journey("c", "expected failure", {
        expectedStatus: "failed",
        results: [{ status: "failed" }],
      }),
    ),
    "failed",
  );
  assert.equal(
    classifyJourneyTest(
      journey("c", "pass after retry", {
        outcome: "flaky",
        results: [{ status: "failed" }, { status: "passed" }],
      }),
    ),
    "flaky",
  );
  assert.throws(
    () => journeyEvidence("ui-layout", [executed, executed], {}),
    /duplicate/,
  );
  assert.throws(
    () => journeyEvidence("ui-layout", [], {}),
    /No executed test IDs/,
  );
  assert.throws(
    () => journeyEvidence("real-solver", [executed], {}),
    /Required browser test ID absent/,
  );
  assert.equal(journeyEvidence("real-solver", [executed], {}, false).passed, 1);
  assert.throws(
    () =>
      journeyEvidence("research-ux", [executed], { VITE_COMPACT_TRIAL: "1" }),
    /Required browser test ID absent/,
  );
});
test("worker launch and compact layout have separate, impact-selected witnesses", () => {
  const worker = "tests/solver/resident-worker-contract.test.ts";
  assert.equal(contracts.solver[worker], "Resident worker modes bind isolated Python dependencies");
  for (const path of [
    worker,
    "runtime/engines/resident-adapter.ts",
    "runtime/engines/resident-flop.ts",
    "contracts/solver/resident-worker-pin.ts",
    "desktop/stage-resident.mjs",
    "runtime/go-solver-assets.ts",
  ]) assert.ok(evidencePlan([path]).groups.includes("solver"), path);
  for (const path of [
    "src/modules/analysis/CompactTrial.tsx",
    "src/modules/analysis/ResidentFlopPanel.tsx",
    "src/modules/analysis/ResidentFlopPanel.module.css",
    "src/modules/analysis/StudyEditor.tsx",
    "src/modules/analysis/study-input.css",
    "src/modules/analysis/storage-selection.ts",
    "src/styles/global.css",
    "src/i18n/study-setup.ts",
    "tests/helpers/study-compute-options.ts",
    "tests/journeys/ui-layout.spec.ts",
    "scripts/e2e-plan.ts",
    ".github/workflows/product-evidence.yml",
  ]) {
    assert.equal(computeOptionsImpact(["docs/guide.md", path]), true, path);
    assert.ok(evidencePlan([path]).groups.length, path);
  }
  assert.equal(computeOptionsImpact([
    worker, "runtime/engines/resident-flop.ts", "src/modules/analysis/AgentThread.tsx",
    "runtime/research/embedded.ts", "site/index.html", "docs/product-delivery.md",
  ]), false);
});

test("full compact layout requires independent CPU and GPU option results, not other green rows", () => {
  const cpu = journey("c", cpuOption);
  const compact = { VITE_COMPACT_TRIAL: "1" };
  const proof = (tests) => journeyEvidence("ui-layout", tests, compact);
  assert.equal(proof([executed, cpu]).passed, 2);
  assert.equal(journeyEvidence("ui-layout", [executed], {}).passed, 1);
  for (const rows of [
    [executed], [cpu], [executed, journey("c", "renamed")],
    [executed, { ...omitted, titlePath: [cpuOption] }],
    [cpu, { ...executed, outcome: "flaky" }],
    [cpu, { ...executed, results: [{ status: "failed" }, { status: "passed" }] }],
  ]) assert.throws(() => proof(rows), /Required browser test ID/);
});

test("documented reference prerequisites are visible N/A only when legitimately absent", () => {
  const optional = journey(
    "r",
    "AF FJ04: actual full public Solver packs import and remain graded references on desktop/mobile",
    {
      expectedStatus: "skipped",
      outcome: "skipped",
      results: [{ status: "skipped" }],
    },
  );
  assert.equal(
    journeyExitCode(journeyEvidence("af", [executed, optional], {}), 0, false),
    0,
  );
  assert.equal(
    journeyEvidence("af", [executed, optional], {}).notApplicable,
    1,
  );
  for (const env of [
    { RIVERLINE_REFERENCE_DIRECTORY: "present" },
    { RIVERLINE_REQUIRE_REFERENCES: "1" },
  ])
    assert.equal(
      journeyExitCode(
        journeyEvidence("af", [executed, optional], env),
        0,
        false,
      ),
      1,
    );
  assert.equal(
    journeyExitCode(journeyEvidence("af", [optional], {}), 0, false),
    1,
  );
});

import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { verifySourceFile } from "../../scripts/component-source.mjs";
test("a coordinated snapshot and lock mutation cannot match the unchanged canonical Git object", () => {
  const directory = mkdtempSync(join(tmpdir(), "asksolver-source-regression-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  try {
    git("init", "--quiet");
    writeFileSync(join(directory, "rule.txt"), "original");
    git("add", "rule.txt");
    git(
      "-c",
      "user.name=Contract Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "fixture",
    );
    const component = { commit: git("rev-parse", "HEAD") };
    verifySourceFile(
      directory,
      component,
      { sourcePath: "rule.txt", sha256: hash("original") },
      "fixture",
    );
    // Even if the product and a source worktree are both edited, the commit is unchanged.
    writeFileSync(join(directory, "rule.txt"), "mutated");
    assert.throws(
      () =>
        verifySourceFile(
          directory,
          component,
          { sourcePath: "rule.txt", sha256: hash("mutated") },
          "fixture",
        ),
      /fixed source differs/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Windows evidence follows the host, publication and recovery paths without widening doc-only checks", () => {
  for (const path of [
    "desktop/go/host/host.js",
    "desktop/go/launcher/updates/service_windows.go",
    "runtime/analysis/managed-studies.ts",
    "runtime/desktop-compute-jobs.ts",
    "tests/solver/desktop-bridge.test.mjs",
  ]) assert.equal(desktopImpact([path]), true, path);
  assert.equal(desktopImpact(["desktop/go/README.md", "site/index.html"]), false);
});
