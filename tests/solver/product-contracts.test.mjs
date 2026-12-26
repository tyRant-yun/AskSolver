import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  contracts,
  evidencePlan,
  desktopImpact,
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
const executed = journey("a", "required pass");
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
