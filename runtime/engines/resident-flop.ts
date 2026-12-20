import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  readdir,
  unlink,
  rmdir,
} from "node:fs/promises";
import { isAbsolute, join, dirname, basename } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import {
  riverBinary16Storage,
  riverBinary16MaxRounds,
  mainlineWorkerSource,
  dcfrMaxRounds,
} from "../../contracts/solver/resident-worker-pin.ts";
import {
  cfr,
  dcfr,
  target,
  schedule,
  trainingArgs,
  verifyTraining,
} from "./resident-schedule.ts";
import { generalPostflopInputSchema } from "../../contracts/solver/general-postflop.ts";

// Separate opt-in profile. Never route this to the legacy DCFR or CPU entry point.
const protocol = "riverline-cuda-worker/1";
const positive = z.number().int().positive();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const MiB = 1024 ** 2;
const request = z
  .object({
    profile: z.enum(["resident-flop-cfr-plus/1", "resident-flop-dcfr/1"]),
    targetHalfPct: target.optional(),
    minBetCbb: positive.max(1_000_000),
    vramCapBytes: positive.max(10240 * MiB),
    averageStorage: z.literal(riverBinary16Storage).optional(),
    input: generalPostflopInputSchema,
  })
  .strict();
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

function menu({ bet, raise }: { bet: string; raise: string }) {
  // The resident profile supplies matched-SPR <= 1.5 jam independently of ordinary raises.
  // An explicit depth-restricted jam must not become an unrestricted jam.
  if (raise === "@0:" || !raise) return { bet, raise: "" };
  const sizes = raise.split(",").map((token) => {
    const match = /^@1:(\d+(?:\.\d{1,2})?%|\d+(?:\.\d{1,4})?x)$/.exec(
      token.trim(),
    );
    if (!match) throw Error("CUDA_UNSUPPORTED_RAISE");
    return match[1];
  });
  return { bet, raise: sizes.join(",") };
}

export function freezeResidentFlop(raw: unknown) {
  const {
    input,
    minBetCbb,
    vramCapBytes,
    averageStorage,
    profile,
    targetHalfPct,
  } = request.parse(raw);
  const algorithm = profile === "resident-flop-dcfr/1" ? dcfr : cfr;
  if (averageStorage && (algorithm === dcfr || targetHalfPct !== undefined))
    throw Error("CUDA_AVERAGE_STORAGE_UNAVAILABLE");
  const { board, pot, stack, ranges, streetMenus, limits } = input;
  if (
    board.length !== 3 ||
    limits.maxIterations > (algorithm === dcfr ? dcfrMaxRounds : 512) ||
    limits.targetExploitability !== 0
  )
    throw Error("CUDA_REQUIRES_FLOP_FIXED_ROUNDS");
  if (averageStorage && limits.maxIterations > riverBinary16MaxRounds)
    throw Error("CUDA_BINARY_SIXTEEN_ROUND_LIMIT");
  const wire = JSON.stringify({
    format: "riverline-resident-flop/1",
    board,
    pot,
    stack,
    minBet: minBetCbb,
    ranges,
    streetMenus: {
      flop: streetMenus.flop.map(menu),
      turn: streetMenus.turn.map(menu),
      river: streetMenus.river.map(menu),
    },
  });
  if (Buffer.byteLength(wire) > 512 * 1024) throw Error("CUDA_INPUT_TOO_LARGE");
  return {
    wire,
    inputSha256: hash(wire),
    vramCapBytes,
    averageStorage,
    rounds: limits.maxIterations,
    algorithm,
    targetHalfPct,
    timeout: limits.maxSeconds,
  };
}

const preflight = z.object({
  inputSha256: digest,
  limitBytes: positive,
  estimatedGpuBufferBytes: positive,
  runtimeMarginBytes: z.literal(384 * MiB),
  reserveBytes: z.literal(512 * MiB),
  publicNodes: positive,
  fp32TableBytes: positive.optional(),
  averageStorage: z.literal(riverBinary16Storage).optional(),
  residentTableBytes: positive.optional(),
  residentAverageBytes: positive.optional(),
  archiveAverageEncoding: z.literal("little-endian-fp32").optional(),
  maxAverageRounds: z.literal(riverBinary16MaxRounds).optional(),
  device: z.object({
    uuid: z.string().min(1),
    cudaFreeBytes: positive,
    nvmlFreeBytes: positive,
  }),
});
type Frozen = ReturnType<typeof freezeResidentFlop>;
type Storage = Pick<
  z.infer<typeof preflight>,
  | "averageStorage"
  | "fp32TableBytes"
  | "residentTableBytes"
  | "residentAverageBytes"
  | "archiveAverageEncoding"
  | "maxAverageRounds"
>;
function checkStorage(
  data: Storage,
  expected?: Frozen["averageStorage"],
  stateBytes?: number,
) {
  if (data.averageStorage !== expected)
    throw Error("CUDA_AVERAGE_STORAGE_MISMATCH");
  if (!expected) {
    if (
      data.residentTableBytes !== undefined ||
      data.residentAverageBytes !== undefined ||
      data.archiveAverageEncoding !== undefined ||
      data.maxAverageRounds !== undefined
    )
      throw Error("CUDA_AVERAGE_STORAGE_MISMATCH");
    return;
  }
  const fp32 = data.fp32TableBytes,
    physical = data.residentTableBytes,
    average = data.residentAverageBytes;
  if (
    fp32 === undefined ||
    physical === undefined ||
    average === undefined ||
    physical > fp32 ||
    average !== physical - fp32 / 2 ||
    fp32 % 8 !== 0 ||
    physical % 4 !== 0 ||
    average % 4 !== 0 ||
    data.archiveAverageEncoding !== "little-endian-fp32" ||
    data.maxAverageRounds !== riverBinary16MaxRounds ||
    (stateBytes !== undefined && physical !== stateBytes)
  )
    throw Error("CUDA_AVERAGE_STORAGE_MISMATCH");
}
export function residentAdmission(raw: unknown, plan: Frozen) {
  const data = preflight
    .extend({ admission: z.literal("estimated"), availableBytes: positive })
    .parse(raw);
  checkStorage(data, plan.averageStorage);
  const available = Math.min(
    plan.vramCapBytes,
    Math.min(data.device.cudaFreeBytes, data.device.nvmlFreeBytes) -
      data.reserveBytes,
  );
  if (
    data.inputSha256 !== plan.inputSha256 ||
    data.limitBytes !== plan.vramCapBytes ||
    data.availableBytes !== available ||
    data.estimatedGpuBufferBytes + data.runtimeMarginBytes > available
  )
    throw Error("CUDA_PREFLIGHT_REJECTED");
  return data;
}

const receiptSchema = preflight.extend({
  manifestSha256: digest,
  buildSha256: digest,
  algorithm: z.enum([cfr, dcfr]),
  schedule: schedule.optional(),
  contextVerified: z.literal(true),
  quality: z.literal("not-evaluated"),
  stopReason: z.enum(["iteration-limit", "gpu-checkpoint-target"]),
  policyValidated: z.literal(true),
  gpu: z.object({
    nodes: positive,
    rounds: positive,
    owned: positive,
    state_bytes: positive,
    bb_ev: z.number(),
    sb_ev: z.number(),
    half_pct: z.number(),
  }),
  memory: z.object({
    resident_samples: positive,
    local_peak: positive,
    local_floor: positive,
    nonlocal_peak: z.number().int().nonnegative(),
    nonlocal_base: z.number().int().nonnegative(),
  }),
});

export const installSchema = z
  .object({
    python: z.string(),
    worker: z.string(),
    buildSha256: digest,
    riverBinary16: z.literal(true).optional(),
    sourceCommit: z.literal(mainlineWorkerSource).optional(),
  })
  .strict()
  .refine((v) => !(v.sourceCommit && v.riverBinary16));
type Installation = z.infer<typeof installSchema>;
const run = promisify(execFile);

// Match worker.py::build_hash prior to executing any code from this bundle.
// The interpreter and read-only install root are trusted launcher inputs, not browser parameters.
async function verifyInstall(install: Installation) {
  const root = dirname(install.worker);
  if (
    process.platform !== "win32" ||
    !isAbsolute(install.python) ||
    !isAbsolute(install.worker) ||
    basename(install.worker) !== "worker.py"
  )
    throw Error("CUDA_INSTALL_REQUIRED");
  const files = [
    "audit",
    "build",
    ...(install.sourceCommit ? ["discount"] : []),
    "driver",
    "game",
    "monitor",
    "reader",
    "training",
    "worker",
  ].map((stem) => join(root, stem + ".py"));
  for (const file of await readdir(join(root, "kernels")))
    if (file.endsWith(".ptx")) files.push(join(root, "kernels", file));
  files.push(join(root, "../../target/resident/resident.dll"));
  const digest = createHash("sha256");
  for (const path of files.sort())
    digest.update(basename(path) + "\0").update(
      createHash("sha256")
        .update(await readFile(path))
        .digest(),
    );
  if (digest.digest("hex") !== install.buildSha256)
    throw Error("CUDA_BUILD_MISMATCH");
}

async function call(install: Installation, timeout: number, ...args: string[]) {
  const { stdout } = await run(
    install.python,
    ["-E", "-s", "-S", "-B", install.worker, ...args],
    {
      windowsHide: true,
      timeout: (timeout + 15) * 1000,
      maxBuffer: 512 * 1024,
      encoding: "utf8",
    },
  ).catch((e: unknown) => {
    const raw = (e as { stdout?: unknown })?.stdout;
    let reason = "";
    if (typeof raw === "string") {
      try {
        const err = JSON.parse(raw);
        if (err?.protocol === protocol && err.ok === false) reason = err.code;
      } catch {
        /* untrusted output */
      }
    }
    throw Error(
      reason === "gpu-out-of-memory"
        ? "CUDA_OVER_BUDGET"
        : reason === "timeout"
          ? "CUDA_TIMEOUT"
          : "CUDA_WORKER_FAILED",
    );
  });
  const reply = JSON.parse(stdout);
  if (reply?.protocol !== protocol || reply.ok !== true)
    throw Error("CUDA_INVALID_REPLY");
  return reply;
}

const action = z
  .object({ kind: z.literal("action"), index: z.number().int().min(0).max(16) })
  .strict();
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const step = z.union([
  action,
  z.object({ kind: z.literal("deal"), card }).strict(),
]);
const pathSchema = z.array(step).max(24);
const pageSchema = z.object({
  board: z.array(card).min(3).max(5),
  path: pathSchema,
  counts: z.array(positive).length(2),
  absoluteReach: z.number().nonnegative(),
});
const pageResult = z.discriminatedUnion("kind", [
  pageSchema.extend({
    kind: z.literal("decision"),
    actor: z.union([z.literal(0), z.literal(1)]),
    actions: z
      .array(
        z.object({
          kind: z.enum(["check", "bet-to", "raise-to", "fold", "call"]),
          toCbb: positive.optional(),
          jam: z.boolean().optional(),
        }),
      )
      .min(1),
    rows: z
      .array(
        z.object({
          combo: z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/),
          reach: z.number().nonnegative(),
          compatibleMass: z.number().nonnegative(),
          strategy: z.array(z.number().min(0).max(1)).nullable(),
        }),
      )
      .max(100),
  }),
  pageSchema.extend({ kind: z.literal("chance"), deals: z.array(card) }),
  pageSchema.extend({
    kind: z.literal("terminal"),
    reason: z.enum(["fold", "showdown"]),
  }),
]);
type Receipt = z.infer<typeof receiptSchema>;
type Step = z.infer<typeof step>;

async function query(
  install: Installation,
  archive: string,
  r: Receipt,
  path: Step[],
  start = 0,
) {
  const q = await call(
    install,
    60,
    "query",
    archive,
    JSON.stringify(path),
    "--manifest",
    r.manifestSha256,
    "--start",
    String(start),
  );
  const page = pageResult.parse(q.page);
  if (
    q.manifestSha256 !== r.manifestSha256 ||
    JSON.stringify(page.path) !== JSON.stringify(path)
  )
    throw Error("CUDA_QUERY_BINDING_FAILED");
  if (
    page.kind === "decision" &&
    page.rows.some(
      (row) =>
        row.strategy &&
        (row.strategy.length !== page.actions.length ||
          Math.abs(row.strategy.reduce((a, b) => a + b, 0) - 1) > 1e-6),
    )
  )
    throw Error("CUDA_INVALID_STRATEGY");
  return page;
}

export async function solveResidentFlop(
  install: Installation,
  raw: unknown,
  directory: string,
) {
  const plan = freezeResidentFlop(raw);
  if (
    (plan.algorithm === dcfr || plan.targetHalfPct !== undefined) &&
    !install.sourceCommit
  )
    throw Error("CUDA_SCHEDULE_UNAVAILABLE");
  if (plan.averageStorage && !install.riverBinary16)
    throw Error("CUDA_AVERAGE_STORAGE_UNAVAILABLE");
  if (!isAbsolute(directory)) throw Error("CUDA_INSTALL_REQUIRED");
  await verifyInstall(install);
  await mkdir(directory, { recursive: false });
  const input = join(directory, "frozen.json"),
    archive = join(directory, "policy.rlp");
  const flags = [
    "--cap",
    String(plan.vramCapBytes),
    "--timeout",
    String(plan.timeout),
    "--cancel",
    join(directory, "cancel"),
    ...(plan.averageStorage ? ["--river-average", "binary16"] : []),
  ];
  await writeFile(input, plan.wire, { flag: "wx" });
  let check;
  try {
    check = residentAdmission(
      await call(install, plan.timeout, "preflight", input, ...flags),
      plan,
    );
  } catch (error) {
    await unlink(input);
    await rmdir(directory);
    throw error;
  }
  const solved = await call(
    install,
    plan.timeout,
    "solve",
    input,
    archive,
    ...trainingArgs(plan),
    ...flags,
  );
  const r = receiptSchema.parse(solved),
    m = r.memory;
  checkStorage(r, plan.averageStorage, r.gpu.state_bytes);
  verifyTraining(r, plan);
  const available = Math.min(
    plan.vramCapBytes,
    Math.min(r.device.cudaFreeBytes, r.device.nvmlFreeBytes) - r.reserveBytes,
  );
  if (
    r.buildSha256 !== install.buildSha256 ||
    r.inputSha256 !== plan.inputSha256 ||
    (!plan.averageStorage && r.fp32TableBytes !== r.gpu.state_bytes) ||
    r.limitBytes !== plan.vramCapBytes ||
    r.device.uuid !== check.device.uuid ||
    r.publicNodes !== check.publicNodes ||
    r.publicNodes !== r.gpu.nodes ||
    r.estimatedGpuBufferBytes !== check.estimatedGpuBufferBytes ||
    r.residentTableBytes !== check.residentTableBytes ||
    r.residentAverageBytes !== check.residentAverageBytes ||
    r.fp32TableBytes !== check.fp32TableBytes ||
    r.estimatedGpuBufferBytes + r.runtimeMarginBytes > available ||
    r.gpu.owned > r.estimatedGpuBufferBytes ||
    m.nonlocal_peak > m.nonlocal_base ||
    m.local_peak > plan.vramCapBytes ||
    m.local_floor < r.gpu.owned ||
    m.local_floor > m.local_peak
  )
    throw Error("CUDA_RESIDENCY_OR_IDENTITY_FAILED");
  const opened = receiptSchema.parse(
    await call(
      install,
      plan.timeout,
      "open",
      archive,
      "--manifest",
      r.manifestSha256,
    ),
  );
  if (
    JSON.stringify(r) !== JSON.stringify(opened) ||
    hash(await readFile(input)) !== r.inputSha256
  )
    throw Error("CUDA_REOPEN_FAILED");
  await writeFile(join(directory, "receipt.json"), JSON.stringify(solved), {
    flag: "wx",
  });
  return {
    receipt: r,
    query: (path: Step[], start = 0) => query(install, archive, r, path, start),
  };
}
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("plan"), request }).strict(),
  z.object({ op: z.literal("solve"), request }).strict(),
  z
    .object({
      op: z.literal("query"),
      id: z.string().uuid(),
      manifest: digest,
      path: pathSchema,
      start: z.number().int().min(0).max(1325),
    })
    .strict(),
]);
function view(id: string, r: Receipt, page: z.infer<typeof pageResult>) {
  return {
    id,
    manifest: r.manifestSha256,
    rounds: r.gpu.rounds,
    algorithm: r.algorithm === dcfr ? "DCFR" : "CFR+",
    roundLimit: r.schedule?.limit ?? r.gpu.rounds,
    halfPct: r.gpu.half_pct,
    targetHalfPct: r.schedule?.targetHalfPct ?? null,
    stopReason: r.stopReason,
    nodes: r.publicNodes,
    peak: r.memory.local_peak,
    averageStorage: r.averageStorage ?? "fp32",
    page,
  };
}
export type ResidentView = ReturnType<typeof view>;

async function estimate(install: Installation, raw: unknown, folder: string) {
  const plan = freezeResidentFlop(raw);
  if (!install.sourceCommit || plan.averageStorage)
    throw Error("CUDA_SCHEDULE_UNAVAILABLE");
  await verifyInstall(install);
  await mkdir(folder, { recursive: true });
  const file = join(folder, randomUUID() + ".json");
  await writeFile(file, plan.wire, { flag: "wx" });
  try {
    const result = preflight
      .omit({ device: true })
      .extend({
        admission: z.literal("not-evaluated"),
        fp32TableBytes: positive,
      })
      .parse(
        await call(
          install,
          plan.timeout,
          "plan",
          file,
          "--cap",
          String(plan.vramCapBytes),
          "--timeout",
          String(plan.timeout),
        ),
      );
    if (
      result.inputSha256 !== plan.inputSha256 ||
      result.limitBytes !== plan.vramCapBytes
    )
      throw Error("CUDA_PREFLIGHT_REJECTED");
    return {
      nodes: result.publicNodes,
      requiredMiB: Math.ceil(
        (result.estimatedGpuBufferBytes + result.runtimeMarginBytes) / MiB,
      ),
      archiveMiB: Math.ceil(result.fp32TableBytes / (2 * MiB)),
    };
  } finally {
    await unlink(file);
  }
}

// Dedicated local archives. Never register incomplete policy reports as StudyBundle objects.
export function residentApi(install: Installation, workspace: string) {
  let busy = false;
  const folder = join(workspace, "resident-flop-v1");
  return async (raw: unknown) => {
    const cmd = command.parse(raw);
    if (busy) throw Error("CUDA_BUSY");
    busy = true;
    try {
      if (cmd.op === "plan")
        return await estimate(install, cmd.request, folder);
      if (cmd.op === "solve") {
        const id = randomUUID();
        await mkdir(folder, { recursive: true });
        const result = await solveResidentFlop(
          install,
          cmd.request,
          join(folder, id),
        );
        return view(id, result.receipt, await result.query([]));
      }
      await verifyInstall(install);
      const dir = join(folder, cmd.id);
      const r = receiptSchema.parse(
        JSON.parse(await readFile(join(dir, "receipt.json"), "utf8")),
      );
      checkStorage(r, r.averageStorage, r.gpu.state_bytes);
      verifyTraining(r, {
        algorithm: r.algorithm,
        rounds: r.schedule?.limit ?? r.gpu.rounds,
        targetHalfPct: r.schedule?.targetHalfPct ?? undefined,
      });
      if (
        (!install.sourceCommit && !!r.schedule) ||
        (r.averageStorage && !install.riverBinary16) ||
        r.manifestSha256 !== cmd.manifest ||
        r.buildSha256 !== install.buildSha256 ||
        r.inputSha256 !== hash(await readFile(join(dir, "frozen.json")))
      )
        throw Error("CUDA_REOPEN_FAILED");
      return view(
        cmd.id,
        r,
        await query(install, join(dir, "policy.rlp"), r, cmd.path, cmd.start),
      );
    } finally {
      busy = false;
    }
  };
}
