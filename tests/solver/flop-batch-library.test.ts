import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { freezeResidentFlop } from "../../runtime/engines/resident-flop.ts";
import type { GpuPlan } from "../../contracts/solver/gpu-preflight.ts";
import {
  makeBatchPlan,
  rowRequest,
  persistBatchPlan,
  reopenBatchPlan,
  bindBatchPreflight,
  batchDiskBudget,
  persistBatchObservation,
  batchFailure,
  type BatchRecipe,
} from "../../runtime/analysis/flop-batch-library.ts";
import {
  flopPanel,
  preservedSuitPermutations,
  equivalentPhysicalBoards,
} from "../../src/modules/analysis/flop-batch-panel.ts";

const pair = [
  { bet: "", raise: "" },
  { bet: "", raise: "" },
] as [{ bet: string; raise: string }, { bet: string; raise: string }];
const recipe: BatchRecipe = {
  panel: 196,
  profile: "resident-flop-dcfr/1",
  storage: "full",
  residency: "gpu-only",
  potBb: "2",
  effectiveStackBb: "4",
  oop: "AA",
  ip: "KK",
  streetMenus: { flop: pair, turn: pair, river: pair },
  constraints: "none",
  maxIterations: 2,
  maxSeconds: 2,
  preflightSeconds: 2,
  vramCapMiB: 1024,
  targetHalfPct: null,
  expectedWorkerBuildSha256: "a".repeat(64),
};
test("versioned 196 and opt-in 199 reuse exact orbit catalog, J97 is held out", () => {
  for (const [size, physical] of [
    [196, 2424],
    [199, 2496],
  ] as const) {
    const rows = flopPanel(size);
    assert.equal(rows.length, size);
    assert.equal(
      rows.reduce((s, r) => s + r.physical, 0),
      physical,
    );
    assert.equal(new Set(rows.map((r) => r.orbit)).size, size);
    assert.equal(
      rows.some((r) => r.board.map((c) => c[0]).join("") === "J97"),
      false,
    );
  }
  const extra = flopPanel(199).slice(-3);
  assert.deepEqual(
    extra.map((r) => r.board),
    [
      ["8h", "7d", "2c"],
      ["9c", "6s", "2d"],
      ["Qs", "8h", "4d"],
    ],
  );
});
test("one mapping must preserve both weighted ranges and individual board identity", () => {
  const all = preservedSuitPermutations([
    { AsKs: 100, AhKh: 100, AdKd: 100, AcKc: 100 },
    { QsJs: 100, QhJh: 100, QdJd: 100, QcJc: 100 },
  ]);
  assert.equal(all.length, 24);
  const common = preservedSuitPermutations([{ AsKs: 100 }, { AhKh: 100 }]);
  assert.equal(common.length, 2);
  assert.equal(equivalentPhysicalBoards(["8s", "7h", "2d"], common).length, 2);
  assert.equal(
    preservedSuitPermutations([{ AsKs: 100, AhKh: 99 }, { AhKh: 100 }]).length,
    2,
  );
});
test("frozen physical input identity, weighted conditioned chance and zero-reach stay distinct", () => {
  const symmetric = makeBatchPlan(recipe);
  assert.equal(symmetric.coverage.geometricBoards, 2424);
  assert.equal(symmetric.coverage.exactBoards, 2424);
  assert.ok(
    symmetric.coverage.exactChance > 0 && symmetric.coverage.exactChance < 1,
  );
  const asymmetric = makeBatchPlan({ ...recipe, oop: "AsAh", ip: "KsKh" });
  assert.ok(asymmetric.coverage.exactBoards < 2424);
  const row = asymmetric.rows.find((r) => r.inputSha256 !== null)!;
  assert.equal(row.physicalChance, 1 / ((48 * 47 * 46) / 6));
  assert.equal(
    row.inputSha256,
    freezeResidentFlop(rowRequest(asymmetric.recipe, row.board)).inputSha256,
  );
  assert.ok(asymmetric.rows.some((r) => r.status === "zero-reach"));
  assert.notEqual(
    asymmetric.planId,
    makeBatchPlan({ ...asymmetric.recipe, maxIterations: 3 }).planId,
  );
  assert.throws(() => makeBatchPlan({ ...recipe, potBb: "" }));
  assert.throws(() => makeBatchPlan({ ...recipe, constraints: "nodelock" }));
  assert.throws(() => makeBatchPlan({ ...recipe, oop: "AsAh", ip: "AsAc" }));
});
test("restart reads exactly the immutable plan, repeats deduplicate, conflicting bytes fail", () => {
  const root = mkdtempSync(join(tmpdir(), "flop-batch-dry-run-"));
  try {
    const first = persistBatchPlan(root, recipe);
    assert.equal(first.path, persistBatchPlan(root, recipe).path);
    assert.deepEqual(reopenBatchPlan(first.path), first.plan);
    writeFileSync(
      first.path,
      readFileSync(first.path, "utf8").replace("dry-run-only", "automatic"),
    );
    assert.throws(() => reopenBatchPlan(first.path), /mismatch/);
    assert.throws(() => persistBatchPlan(root, recipe), /conflict/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
const reply: GpuPlan = {
  supported: true,
  nodes: 100,
  archiveBytes: 1000,
  resources: ["vram", "commit", "encoding", "disk", "library"].map((kind) => ({
    kind: kind as GpuPlan["resources"][number]["kind"],
    requiredBytes: 1000,
    availableBytes: 10000,
  })),
  handSharing: false,
  layoutSavedMiB: 0,
};
test("synthetic host preflight observations are bound, persist without launch, and incomplete evidence blocks budget", () => {
  const plan = makeBatchPlan(recipe);
  const expected = plan.rows.filter((r) => r.inputSha256 !== null);
  const hostCheck = (row: (typeof expected)[number]) =>
    bindBatchPreflight(
      plan,
      row.board,
      row.inputSha256!,
      recipe.expectedWorkerBuildSha256!,
      reply,
      500,
    );
  const row = expected[0];
  assert.throws(
    () =>
      bindBatchPreflight(
        plan,
        row.board,
        "0".repeat(64),
        recipe.expectedWorkerBuildSha256!,
        reply,
        500,
      ),
    /identity/,
  );
  assert.throws(
    () =>
      bindBatchPreflight(
        plan,
        row.board,
        row.inputSha256!,
        "0".repeat(64),
        reply,
        500,
      ),
    /identity/,
  );
  assert.throws(() =>
    bindBatchPreflight(
      plan,
      row.board,
      row.inputSha256!,
      recipe.expectedWorkerBuildSha256!,
      { ...reply, resources: [] },
      500,
    ),
  );
  const check = hostCheck(row);
  const folder = mkdtempSync(join(tmpdir(), "flop-batch-observation-"));
  try {
    const p = persistBatchObservation(folder, plan, check);
    assert.deepEqual(JSON.parse(readFileSync(p, "utf8")).observation, check);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  assert.deepEqual(batchDiskBudget(plan, [check], 1e6, 1e6, 200), {
    status: "incomplete-or-blocked",
  });
  const all = expected.map(hostCheck);
  const retained = expected.length * 1000;
  assert.deepEqual(batchDiskBudget(plan, all, retained + 700, retained, 200), {
    status: "estimated",
    retainedBytes: retained,
    peakAdditionalBytes: retained + 700,
    fits: true,
  });
  assert.equal(
    batchDiskBudget(plan, all, retained + 699, retained, 200).status,
    "estimated",
  );
  assert.deepEqual(batchDiskBudget(plan, all, retained + 699, retained, 200), {
    status: "estimated",
    retainedBytes: retained,
    peakAdditionalBytes: retained + 700,
    fits: false,
  });
  assert.deepEqual(
    batchDiskBudget(plan, all, retained + 700, retained - 1, 200),
    {
      status: "estimated",
      retainedBytes: retained,
      peakAdditionalBytes: retained + 700,
      fits: false,
    },
  );
  assert.deepEqual(
    batchDiskBudget(
      plan,
      [{ ...all[0], extraTemporaryBytes: null }, ...all.slice(1)],
      1e6,
      1e6,
      200,
    ),
    { status: "incomplete-or-blocked" },
  );
  assert.equal(batchFailure("CUDA_FULL_DISK"), "disk");
  assert.equal(batchFailure("unexpected"), "unknown");
});
