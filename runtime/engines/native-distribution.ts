import { projectEnv } from "../project-env.ts";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { engineCommit, engineProtocol } from "../../contracts/solver/engine.ts";
import components from "../../components.lock.json";

const names = ["riverline-solver.exe", "query-session.exe"] as const;
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const fileProof = z.object({ sha256: hash, bytes: z.number().int().min(1).max(64 * 1024 ** 2) });
const manifestSchema = z.object({
  schema: z.literal("riverline-solver-distribution/1"),
  target: z.literal("x86_64-pc-windows-msvc"),
  cpuOnly: z.literal(true),
  solverCommit: z.string().regex(/^[0-9a-f]{40}$/),
  upstreamCommit: z.literal(engineCommit),
  engineProtocol: z.literal(engineProtocol),
  queryProtocol: z.literal("riverline-query/1"),
  files: z.object({ "riverline-solver.exe": fileProof, "query-session.exe": fileProof }),
  correspondingSource: z.object({
    file: z.string().regex(/^[a-zA-Z0-9._-]+\.zip$/), sha256: hash, bytes: z.number().int().positive(),
  }),
});

const hint = "请解压单独的 Windows x64 Solver 包，在 Riverline 托盘选择「设置解算器目录」，然后重启。";
type Paths = { solver: string; query: string };
type Status =
  | ({ available: true; mode: "development" | "external"; solverCommit?: string } & Paths)
  | { available: false; mode: "development" | "external"; reason: string };
let cache: { key: string; value: Status } | undefined;
type Pin = { sourceCommit: string; manifestSha256: string };
let desktop: { root: string; pin: Pin } | undefined;

// One product process owns one engine pair. Never mix a desktop solver
// with a development query worker or an ambient RIVERLINE_SOLVER_DIR.
export function bindParallelCpu(root: string, pin: Pin) {
  if (pin.sourceCommit !== components.components.solver.commit)
    throw Error("CPU component does not match the reviewed product snapshot");
  bindPinnedPair(root,pin);
}

// The local comparison launcher has an independently supplied trust file.
// It may precede components.lock promotion, but still requires the same
// protocol, upstream model, source identity and both binary digests.
export function bindPinnedPair(root:string,pin:Pin) {
  if (desktop) throw Error("CPU already bound. Start a separate process.");
  const status = inspectDistribution(root, pin);
  if (!status.available) throw Error("Invalid pinned CPU distribution");
  desktop = { root, pin: { ...pin } };
}

export function nativeDistributionStatus(): Status {
  if (desktop) return inspectDistribution(desktop.root, desktop.pin);
  return inspectDistribution(projectEnv("SOLVER_DIR"));
}

function inspectDistribution(external?: string, pin?: Pin): Status {
  if (!pin && process.env.RIVERLINE_RELEASE !== "1" && !external) {
    const suffix = process.platform === "win32" ? ".exe" : "";
    const path = (name: string) =>
      fileURLToPath(new URL("../../engines/postflop/target/release/" + name + suffix, import.meta.url));
    const solver = path("riverline-solver"), query = path("query-session");
    return existsSync(solver) && existsSync(query)
      ? { available: true, mode: "development", solver, query }
      : { available: false, mode: "development", reason: "请先运行 npm run solver:build 构建开发用引擎。" };
  }
  const fail = (message: string): Status => ({ available: false, mode: "external", reason: `${message} ${hint}` });
  if (!external) return fail("尚未设置 Solver。");
  if (!isAbsolute(external) || external.startsWith("\\\\"))
    return fail("Solver 目录必须是本机绝对路径。");
  try {
    const root = realpathSync(external);
    if (root.startsWith("\\\\")) return fail("不使用网络共享里的 Solver。");
    const locate = (name: string) => {
      const file = join(root, name), stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || relative(root, realpathSync(file)) !== name)
        throw Error("Solver 文件不在选定目录中");
      return { file, stat };
    };
    const info = locate("solver-manifest.json");
    if (info.stat.size > 65_536) return fail("Solver 清单大小异常。");
    const bytes = readFileSync(info.file);
    const identity = createHash("sha256").update(bytes).digest("hex");
    if (pin && identity !== pin.manifestSha256) return fail("CPU 清单与产品版本不符。");
    const payloadFiles = names.map(locate);
    const key = JSON.stringify([root, identity, pin?.sourceCommit, ...payloadFiles.map(({ stat }) =>
      [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs])]);
    if (cache?.key === key) return cache.value;
    const m = manifestSchema.parse(JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")));
    if (pin && m.solverCommit !== pin.sourceCommit) return fail("CPU 组件来源与产品不符。");
    for (const [i, { file, stat }] of payloadFiles.entries()) {
      const proof = m.files[names[i]];
      if (stat.size !== proof.bytes || createHash("sha256").update(readFileSync(file)).digest("hex") !== proof.sha256)
        return fail("Solver 文件和清单的 SHA-256 或大小不符；未运行。");
    }
    const value: Status = { available: true, mode: "external", solverCommit: m.solverCommit,
      solver: payloadFiles[0].file, query: payloadFiles[1].file };
    cache = { key, value };
    return value;
  } catch {
    return fail("Solver 文件缺失，或清单/协议与此版本不兼容。");
  }
}

export function nativeEnginePath(kind: keyof Paths): string {
  const status = nativeDistributionStatus();
  if (!status.available) throw Error("ENGINE_UNAVAILABLE: " + status.reason);
  return status[kind];
}
