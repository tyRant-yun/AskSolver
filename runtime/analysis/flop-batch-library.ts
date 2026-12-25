import { createHash, randomUUID } from "node:crypto";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { gameRules } from "../../contracts/solver/game-spec.ts";
import residentPin from "../../contracts/solver/resident-worker.json" with { type: "json" };
import {
  gpuResourcesFit,
  type GpuPlan,
} from "../../contracts/solver/gpu-preflight.ts";
import { streetMenuSchema } from "../../contracts/solver/general-postflop.ts";
import { freezeResidentFlop } from "../engines/resident-flop.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import { newStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import {
  effectiveRange,
  parseRange,
} from "../../src/modules/analysis/range-text.ts";
import {
  boardKey,
  equivalentPhysicalBoards,
  flopPanel,
  panelVersion,
  preservedSuitPermutations,
} from "../../src/modules/analysis/flop-batch-panel.ts";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const bytes = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positiveBytes = bytes.min(1);
const menus = z.tuple([streetMenuSchema, streetMenuSchema]);
export const batchRecipeSchema = z
  .object({
    panel: z.union([z.literal(196), z.literal(199)]),
    // The initial adapter supports only the current Direct Full DCFR profile.
    profile: z.literal("resident-flop-dcfr/1"),
    storage: z.literal("full"),
    residency: z.literal("gpu-only"),
    potBb: z.string().min(1).max(40),
    effectiveStackBb: z.string().min(1).max(40),
    oop: z.string().min(1).max(100000),
    ip: z.string().min(1).max(100000),
    streetMenus: z.object({ flop: menus, turn: menus, river: menus }).strict(),
    // Explicitly no node locks. Unconstrained sizes are board-independent.
    constraints: z.literal("none"),
    maxIterations: z.number().int().min(1).max(4096),
    maxSeconds: z.number().int().min(1).max(600),
    preflightSeconds: z.number().int().min(1).max(600),
    vramCapMiB: z.number().int().min(1).max(10240),
    targetHalfPct: z.number().positive().max(100).nullable(),
    expectedWorkerBuildSha256: digest.nullable(),
  })
  .strict();
export type BatchRecipe = z.infer<typeof batchRecipeSchema>;

// Exact weighted compatible pair mass via card marginals and duplicate correction.
// Recompute cancellation near zero using positive products only.
function jointMass(
  left: Record<string, number>,
  right: Record<string, number>,
) {
  const combos = (range: Record<string, number>) =>
    Object.entries(range)
      .filter(([, w]) => w > 0)
      .map(([c, w]) => ({ a: c.slice(0, 2), b: c.slice(2), w: w / 10000 }));
  const a = combos(left),
    b = combos(right),
    card = new Map<string, number>(),
    exact = new Map<string, number>();
  let total = 0;
  for (const h of b) {
    total += h.w;
    card.set(h.a, (card.get(h.a) ?? 0) + h.w);
    card.set(h.b, (card.get(h.b) ?? 0) + h.w);
    exact.set(boardKey([h.a, h.b]), h.w);
  }
  let all = 0;
  for (const h of a) {
    let mass =
      total -
      (card.get(h.a) ?? 0) -
      (card.get(h.b) ?? 0) +
      (exact.get(boardKey([h.a, h.b])) ?? 0);
    if (mass <= total * 1e-8)
      mass = b.reduce(
        (s, k) =>
          h.a === k.a || h.a === k.b || h.b === k.a || h.b === k.b
            ? s
            : s + k.w,
        0,
      );
    all += h.w * mass;
  }
  return all;
}

export function rowRequest(recipe: BatchRecipe, board: readonly string[]) {
  const draft = {
    ...newStudyDraft,
    name: "",
    model: "general",
    board: board.join(" "),
    pot: recipe.potBb,
    stack: recipe.effectiveStackBb,
    oop: recipe.oop,
    ip: recipe.ip,
    streetMenus: recipe.streetMenus,
    maxSeconds: String(recipe.maxSeconds),
  };
  return {
    ...residentSettings(
      draft,
      recipe.maxIterations,
      recipe.vramCapMiB,
      true,
      recipe.targetHalfPct === null ? "" : String(recipe.targetHalfPct),
    ),
    preflightSeconds: recipe.preflightSeconds,
  };
}

export function makeBatchPlan(raw: unknown) {
  const recipe = batchRecipeSchema.parse(raw);
  if (
    residentPin.mainlineWorkerSource !== gameRules.resident.verifiedWorkerSource
  )
    throw Error("Worker/profile pin mismatch");
  const ranges = [parseRange(recipe.oop), parseRange(recipe.ip)];
  const pairMass = jointMass(ranges[0], ranges[1]);
  if (!(pairMass > 0)) throw Error("No compatible original private ranges");
  const mappings = preservedSuitPermutations(ranges);
  const panel = flopPanel(recipe.panel);
  // No requirement on the caller to choose a board in advance; validate the
  // actual tree menus against the first feasible board via existing GPU API.
  const denominator = pairMass * ((48 * 47 * 46) / 6);
  const rows = panel.map((row) => {
    const [oop, ip] = ranges.map(
      (range) => effectiveRange(range, row.board).weights,
    );
    const weight = jointMass(oop, ip) / denominator;
    const exactBoards = equivalentPhysicalBoards(row.board, mappings);
    const geometry = {
      ...row,
      eligibleExactBoardKeys: exactBoards,
      physicalChance: weight,
      exactCoveredChance: weight * exactBoards.length,
      liveHands: [Object.keys(oop).length, Object.keys(ip).length],
    };
    if (!(weight > 0))
      return { ...geometry, status: "zero-reach" as const, inputSha256: null };
    const frozen = freezeResidentFlop(rowRequest(recipe, row.board));
    return {
      ...geometry,
      status: "needs-preflight" as const,
      inputSha256: frozen.inputSha256,
    };
  });
  if (!rows.some((r) => r.status === "needs-preflight"))
    throw Error("No panel board compatible with both ranges");
  const plan = {
    schema: "asksolver-flop-batch-plan/1" as const,
    panelVersion,
    recipe,
    workerSource: residentPin.mainlineWorkerSource,
    studySourceSha256: residentPin.residentEvaluationSourceSha256,
    gameRules: gameRules.resident.id,
    // Plans are deliberately not admitted work. Preflight readings will expire;
    // they do not book device or disk capacity.
    execution: "dry-run-only" as const,
    coverage: {
      geometricBoards: rows.reduce((sum, row) => sum + row.physical, 0),
      exactBoards: rows.reduce(
        (sum, row) => sum + row.eligibleExactBoardKeys.length,
        0,
      ),
      reachableExactBoards: rows.reduce(
        (sum, row) =>
          sum +
          (row.inputSha256 === null ? 0 : row.eligibleExactBoardKeys.length),
        0,
      ),
      exactChance: rows.reduce((sum, row) => sum + row.exactCoveredChance, 0),
    },
    rows,
  };
  return { ...plan, planId: sha(JSON.stringify(plan)) };
}
export type BatchPlan = ReturnType<typeof makeBatchPlan>;

// Commit one fsynced record to an exclusive destination. A killed writer may
// leave an unreferenced temp file; it must never look like a valid plan/event.
// Keep all objects in a trusted, isolated host-owned directory on one volume.
function immutableRecord(path: string, content: string) {
  const temp = path + "." + randomUUID() + ".partial";
  writeFileSync(temp, content, { flag: "wx", flush: true });
  try {
    try {
      linkSync(temp, path);
    } catch (cause) {
      if (
        !(
          cause &&
          typeof cause === "object" &&
          "code" in cause &&
          cause.code === "EEXIST"
        )
      )
        throw cause;
      const stat = lstatSync(path);
      if (
        !stat.isFile() ||
        stat.size !== Buffer.byteLength(content) ||
        readFileSync(path, "utf8") !== content
      )
        throw Error("Record identity conflict; preserve original");
    }
  } finally {
    rmSync(temp, { force: true });
  }
}
// Persist immutable plans outside browser origin-local storage. Never auto-run
// or silently replace a recipe. Local file identity is not a solve receipt.
export function persistBatchPlan(directory: string, raw: unknown) {
  const plan = makeBatchPlan(raw);
  mkdirSync(directory, { recursive: true });
  if (!lstatSync(directory).isDirectory())
    throw Error("Not a regular plan directory");
  const path = join(directory, plan.planId + ".json");
  immutableRecord(path, JSON.stringify(plan));
  return { path, plan };
}
export function reopenBatchPlan(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 5 * 1024 * 1024)
    throw Error("Invalid plan file");
  const content = readFileSync(path, "utf8");
  const { recipe } = JSON.parse(content);
  const plan = makeBatchPlan(recipe);
  if (JSON.stringify(plan) !== content)
    throw Error("Plan identity mismatch or incompatible current pin");
  return plan;
}
const resource = z
  .object({
    kind: z.enum(["vram", "commit", "encoding", "disk", "library"]),
    requiredBytes: positiveBytes,
    availableBytes: bytes,
  })
  .strict();
const summary = z
  .object({
    supported: z.boolean(),
    nodes: positiveBytes,
    archiveBytes: positiveBytes,
    resources: z.array(resource).min(1),
    workerCommitRejected: z.literal(true).optional(),
  })
  .strict();
type Summary = z.infer<typeof summary>;
function validateSummary(raw: unknown, capMiB: number) {
  const result = summary.parse(raw);
  const { resources, supported, workerCommitRejected, archiveBytes } = result;
  if (
    new Set(resources.map((r) => r.kind)).size !== resources.length ||
    !["vram", "commit", "encoding", "disk", "library"].every((k) =>
      resources.some((r) => r.kind === k),
    ) ||
    resources.some(
      (r) =>
        (r.kind === "disk" || r.kind === "library") &&
        r.requiredBytes < archiveBytes,
    ) ||
    resources.some(
      (r) => r.kind === "vram" && r.availableBytes > capMiB * 1048576,
    ) ||
    (supported && (workerCommitRejected || !gpuResourcesFit(resources)))
  )
    throw Error("Incomplete/contradictory Direct Full preflight");
  return result;
}

type BoundPreflight = {
  planId: string;
  inputSha256: string;
  workerBuildSha256: string;
  result: Summary;
  // Extra temporary storage beyond the final physical archive + user headroom.
  extraTemporaryBytes: number | null;
};

/** Only call from trusted, in-process host adapter AFTER actual residentApi plan.
 * A GUI or imported file may not self-assert a preflight. This records observation,
 * not admission. Recheck the same worker/resource cap at actual launch.
 */
export function bindBatchPreflight(
  plan: BatchPlan,
  board: readonly string[],
  expectedInput: string,
  observedBuildSha256: string,
  reply: GpuPlan,
  extraTemporaryBytes: number | null,
): BoundPreflight {
  const row = plan.rows.find((r) => boardKey(r.board) === boardKey(board));
  if (
    !row?.inputSha256 ||
    row.inputSha256 !== expectedInput ||
    observedBuildSha256 !== plan.recipe.expectedWorkerBuildSha256 ||
    plan.workerSource !== residentPin.mainlineWorkerSource
  )
    throw Error("Preflight identity mismatch or unbound worker");
  digest.parse(observedBuildSha256);
  if (extraTemporaryBytes !== null) bytes.parse(extraTemporaryBytes);
  const { supported, nodes, archiveBytes, resources, workerCommitRejected } =
    reply;
  const result: Summary = summary.parse({
    supported,
    nodes,
    archiveBytes,
    resources,
    ...(workerCommitRejected ? { workerCommitRejected } : {}),
  });
  validateSummary(result, plan.recipe.vramCapMiB);
  return {
    planId: plan.planId,
    inputSha256: expectedInput,
    workerBuildSha256: observedBuildSha256,
    result,
    extraTemporaryBytes,
  };
}

// Serial bound is relative to current free space, excluding old retained files
// already counted in free-space measurement. These values remain advisory.
export function batchDiskBudget(
  plan: BatchPlan,
  checks: readonly BoundPreflight[],
  freeBytes: number,
  libraryRemainingBytes: number,
  reserveBytes: number,
) {
  bytes.parse(freeBytes);
  bytes.parse(libraryRemainingBytes);
  positiveBytes.parse(reserveBytes);
  const expected = plan.rows.filter((r) => r.inputSha256 !== null);
  if (
    checks.length !== expected.length ||
    new Set(checks.map((r) => r.inputSha256)).size !== expected.length ||
    checks.some(
      (c) =>
        c.planId !== plan.planId ||
        c.workerBuildSha256 !== plan.recipe.expectedWorkerBuildSha256 ||
        !expected.some((r) => r.inputSha256 === c.inputSha256) ||
        c.extraTemporaryBytes === null ||
        !c.result.supported ||
        c.result.workerCommitRejected ||
        !gpuResourcesFit(c.result.resources),
    )
  )
    return { status: "incomplete-or-blocked" as const };
  for (const check of checks) {
    validateSummary(check.result, plan.recipe.vramCapMiB);
    bytes.parse(check.extraTemporaryBytes);
  }
  let retained = 0,
    peak = 0;
  for (const row of expected) {
    const check = checks.find((c) => c.inputSha256 === row.inputSha256)!;
    retained += check.result.archiveBytes;
    peak = Math.max(peak, retained + check.extraTemporaryBytes! + reserveBytes);
    bytes.parse(peak);
  }
  return {
    status: "estimated" as const,
    retainedBytes: retained,
    peakAdditionalBytes: peak,
    fits: peak <= freeBytes && retained <= libraryRemainingBytes,
  };
}

// Append-only observations are separate from plan identities. A restart keeps
// earlier observations for diagnostics, but the current scheduler must always
// rerun admission. There is deliberately no submitted/completed state yet.
const knownErrors = {
  CUDA_OVER_BUDGET: "vram",
  CUDA_FULL_MEMORY: "host-memory",
  CUDA_FULL_DISK: "disk",
  CUDA_PREFLIGHT_TIMEOUT: "timeout",
  CUDA_PREFLIGHT_WATCHDOG: "timeout",
  CUDA_PREFLIGHT_DEVICE_ERROR: "device",
  CUDA_PREFLIGHT_EXIT: "worker",
  CUDA_PREFLIGHT_REJECTED: "contract",
  CUDA_PREFLIGHT_BAD_REPLY: "contract",
  CUDA_LIBRARY_RECOVERY: "publication-recovery",
  CUDA_BUSY: "busy",
} as const;
export function batchFailure(code: string) {
  return Object.hasOwn(knownErrors, code)
    ? knownErrors[code as keyof typeof knownErrors]
    : "unknown";
}
export function persistBatchObservation(
  directory: string,
  plan: BatchPlan,
  observation: BoundPreflight,
) {
  if (
    observation.planId !== plan.planId ||
    observation.workerBuildSha256 !== plan.recipe.expectedWorkerBuildSha256 ||
    !plan.rows.some((r) => r.inputSha256 === observation.inputSha256)
  )
    throw Error("Preflight observation does not belong to plan");
  validateSummary(observation.result, plan.recipe.vramCapMiB);
  if (observation.extraTemporaryBytes !== null)
    bytes.parse(observation.extraTemporaryBytes);
  // Repeated attempts are distinct; never overwrite or use arrival order to
  // auto-admit. The event is an observation, not a live scheduler lock.
  const record = {
    schema: "asksolver-flop-batch-observation/1",
    observedAt: new Date().toISOString(),
    nonce: randomUUID(),
    observation,
  };
  const json = JSON.stringify(record);
  mkdirSync(directory, { recursive: true });
  if (!lstatSync(directory).isDirectory())
    throw Error("Not a regular observation directory");
  const path = join(directory, sha(json) + ".json");
  immutableRecord(path, json);
  return path;
}
