import { createHash, randomUUID } from "node:crypto";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { z } from "zod";
import { physicalQuality } from "./resident-full.ts";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().positive();
export const fullSaveSeconds = 600;
export const fullRecoverySeconds = 600;
export const fullWatchdog = (training: number) =>
  training + fullSaveSeconds + fullRecoverySeconds + 15;
const evidence = z.object({
  manifestSha256: digest,
  archiveBytes: count,
  kind: z.enum([
    "verified-full",
    "frozen-policy",
    "quarantined-full",
    "completed-full",
  ]),
  contextVerified: z.boolean(),
  archiveByteVerified: z.boolean(),
  archiveSemanticVerified: z.boolean(),
  quality: physicalQuality.optional(),
  qualityTargetMet: z.boolean().nullable().optional(),
});
export const directFailure = z.object({
  protocol: z.literal("riverline-cuda-worker/1"),
  ok: z.literal(false),
  phase: z.enum(["preflight", "training", "save", "recovery"]),
  code: z.string().regex(/^[a-z-]{1,64}$/),
  inputSha256: digest.optional(),
  message: z
    .string()
    .transform((s) => s.slice(0, 512))
    .optional(),
  recovery: evidence.extend({ archivePath: z.string() }).optional(),
});
// Only classify known worker contracts. File paths and unknown exception text stay
// out of the public result. A valid recovery receipt takes precedence at the caller.
export function classifyFullFailure(
  failure: Pick<z.infer<typeof directFailure>, "phase" | "code" | "message">,
) {
  const { phase, code, message = "" } = failure;
  if (code === "save-timeout") return "CUDA_SAVE_TIMEOUT";
  if (code === "recovery-timeout") return "CUDA_RECOVERY_TIMEOUT";
  if (code === "timeout") return "CUDA_TIMEOUT";
  if (code === "cancelled") return "CUDA_CANCELLED";
  if (phase === "training" && code === "rejected" && message === "GPU quality target missed")
    return "CUDA_FULL_QUALITY";
  if (phase === "save" && code === "save-io") return "CUDA_FULL_SAVE_IO";
  if ((phase === "save" && code === "save-rejected") || (phase === "preflight" && code === "rejected")) {
    if (message === "insufficient host commit for direct Full") return "CUDA_FULL_MEMORY";
    if (message === "physical block exceeds size contract") return "CUDA_FULL_BLOCK_LIMIT";
    const quota = new Set(["study byte limit", "library byte limit", "insufficient free disk"]);
    if (message === "study, library or disk capacity exceeded during write" ||
        message === "library capacity changed during save" ||
        message.split(", ").every(reason => quota.has(reason))) return "CUDA_FULL_DISK";
  }
  return phase === "save" ? "CUDA_FULL_SAVE_FAILED" : "CUDA_WORKER_FAILED";
}
const context = z.object({
  id: z.string().uuid(),
  inputSha256: digest,
  buildSha256: digest,
  nodes: count,
  limit: count,
  cap: count,
  target: z.number().positive().nullable(),
  pot: count,
  stack: count,
  board: z.array(z.string()).length(3),
  counts: z.array(z.number().int().nonnegative()).length(2),
  encoderSha256: digest,
  trainingLayout: z.object({}).passthrough(),
});
export type RecoveryContext = z.infer<typeof context>;
const recordSchema = evidence.extend({
  context,
  name: z.string(),
  phase: z.enum(["save", "recovery"]),
  code: z.string(),
  message: z.string().max(512).optional(),
});
export type FullRecoveryRecord = z.infer<typeof recordSchema>;
const file = "full-recovery.json";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function validateName(
  name: string,
  id: string,
  kind: FullRecoveryRecord["kind"],
) {
  if (name !== basename(name)) throw Error("CUDA_RECOVERY_INVALID");
  const allowed =
    kind === "completed-full"
      ? name === id + ".rls"
      : kind === "frozen-policy"
        ? name === id + ".recovery.rlp"
        : new RegExp("^\\." + id + "\\.[a-f0-9]{32}\\.candidate\\.rls$").test(
            name,
          );
  if (!allowed) throw Error("CUDA_RECOVERY_INVALID");
}
async function regular(path: string, bytes: number) {
  const st = await lstat(path);
  if (
    !st.isFile() ||
    st.size !== bytes ||
    resolve(await realpath(path)) !== resolve(path)
  )
    throw Error("CUDA_RECOVERY_INVALID");
}
export function recoveryTargetMet(quality: number, target: number | null) {
  return target === null ? null : quality <= target;
}
export async function recordFullRecovery(
  dir: string,
  library: string,
  expected: RecoveryContext,
  wire: Buffer,
  raw: unknown,
) {
  const result = directFailure.parse(raw),
    r = result.recovery;
  if (
    !r ||
    (result.phase !== "save" && result.phase !== "recovery") ||
    (result.inputSha256 && result.inputSha256 !== expected.inputSha256) ||
    hash(wire) !== expected.inputSha256 ||
    !isAbsolute(r.archivePath) ||
    resolve(dirname(r.archivePath)) !== resolve(library)
  )
    throw Error("CUDA_RECOVERY_INVALID");
  if (r.kind === "completed-full") throw Error("CUDA_RECOVERY_INVALID");
  if (
    r.kind !== "quarantined-full" &&
    (!r.contextVerified || !r.archiveByteVerified)
  )
    throw Error("CUDA_RECOVERY_INVALID");
  return store(
    dir,
    library,
    expected,
    wire,
    r,
    result.phase,
    result.code,
    result.message,
  );
}
export async function recordCompletedFull(
  dir: string,
  library: string,
  expected: RecoveryContext,
  wire: Buffer,
  raw: unknown,
) {
  const r = evidence.parse(raw);
  if (
    r.kind !== "completed-full" ||
    !r.contextVerified ||
    hash(wire) !== expected.inputSha256
  )
    throw Error("CUDA_RECOVERY_INVALID");
  return store(
    dir,
    library,
    expected,
    wire,
    { ...r, archivePath: join(library, expected.id + ".rls") },
    "save",
    "product-publication",
  );
}
async function store(
  dir: string,
  library: string,
  expected: RecoveryContext,
  wire: Buffer,
  raw: z.infer<typeof evidence> & { archivePath: string },
  phase: "save" | "recovery",
  code: string,
  message?: string,
) {
  const name = basename(raw.archivePath);
  validateName(name, expected.id, raw.kind);
  if (raw.kind === "verified-full" || raw.kind === "completed-full") {
    if (
      !raw.quality ||
      raw.qualityTargetMet !==
        recoveryTargetMet(raw.quality.halfPct, expected.target)
    )
      throw Error("CUDA_RECOVERY_INVALID");
  }
  await regular(join(library, name), raw.archiveBytes);
  const record = recordSchema.parse({
    ...raw,
    context: expected,
    name,
    phase,
    code,
    ...(message === undefined ? {} : { message }),
  });
  await mkdir(dir, { recursive: false });
  await writeFile(join(dir, "frozen.json"), wire, { flag: "wx", flush: true });
  const temp = join(dir, "." + randomUUID() + ".tmp");
  try {
    await writeFile(temp, JSON.stringify(record), { flag: "wx", flush: true });
    await rename(temp, join(dir, file));
  } finally {
    await rm(temp, { force: true });
  }
  return record;
}
export async function loadFullRecovery(dir: string) {
  const record = recordSchema.parse(
    JSON.parse(await readFile(join(dir, file), "utf8")),
  );
  if (
    basename(dir) !== record.context.id ||
    hash(await readFile(join(dir, "frozen.json"))) !==
      record.context.inputSha256
  )
    throw Error("CUDA_RECOVERY_INVALID");
  validateName(record.name, record.context.id, record.kind);
  return record;
}
export async function recoveryArchive(
  dir: string,
  library: string,
  r: FullRecoveryRecord,
) {
  if (r.kind === "quarantined-full") throw Error("CUDA_FULL_QUARANTINED");
  for (const folder of [dir, library]) {
    if (
      !(await lstat(folder)).isDirectory() ||
      resolve(await realpath(folder)) !== resolve(folder)
    )
      throw Error("CUDA_RECOVERY_INVALID");
  }
  const source = join(library, r.name);
  const target =
    r.kind === "frozen-policy"
      ? join(dir, "policy.rlp")
      : join(library, r.context.id + ".rls");
  if (source === target) {
    await regular(source, r.archiveBytes);
    return source;
  }
  const has = async (path: string) =>
    await lstat(path).then(
      () => true,
      (e) => {
        if (e.code === "ENOENT") return false;
        throw e;
      },
    );
  const from = await has(source),
    to = await has(target);
  if (from && to) throw Error("CUDA_RECOVERY_INVALID");
  if (from) {
    await regular(source, r.archiveBytes);
    await rename(source, target);
  }
  await regular(target, r.archiveBytes);
  return target;
}
export async function clearFullRecovery(dir: string) {
  await rm(join(dir, file), { force: true });
}
