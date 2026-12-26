import { spawn } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import pin from "../../contracts/solver/paired-lock-engine.json";
import compact from "../../contracts/solver/compact-worker.json";
import type { LockPlan } from "../../contracts/research.ts";
import { pairedVersion } from "../../contracts/research-paired.ts";
import { pairedHeader, pairedReport, type PairedHeader, type PairedReport } from "../../contracts/research-paired-report.ts";
import { archivePublicationIdentity, M } from "../analysis/managed-studies.ts";
import { policyArchiveLayout } from "../engines/policy-archive-reader.ts";
import { plainDirectory } from "../go-solver-assets.ts";
import { hash } from "../store.ts";
import { problem, type Cpu } from "./observe.ts";
import { verifyPaired } from "./paired-evidence.ts";

const features = {
  version: pairedVersion, engineCommit: pin.sourceCommit, streets: ["flop", "turn", "river"],
  backend: "cpu-fp64", maxLocks: 8, maxObservations: 8, maxPath: 24, maxRounds: 4096,
  maxNodes: 20000, maxPairCells: 20000000, maxWork: 250000000, maxBytes: 1024 * M,
  source: "managed original policy-lossless-1, exact raw-average-fp32, HU, no rake",
  modes: { response: "one exact response per frozen opponent", equilibrium: "paired constrained re-solve" },
  result: "job.get.result, no derived study",
} as const;
export const pairedCommit = pin.sourceCommit;

// Additive, explicit research capability. No development path, environment
// switch or neighbouring unverified package may enable it.
function engine(cpu: Cpu) {
  const host = cpu.host.policyHost;
  if (!host?.policyWindow || cpu.policyLockSource !== pin.compactManifestSha256 ||
      compact.sourceCommit !== pin.baseCommit || pin.version !== pairedVersion) return;
  const dir = resolve(host.evaluationRoot, "../..", "paired-core");
  const modules = join(dir, "node_lock");
  try {
    plainDirectory(dir);
    plainDirectory(modules);
    if (readdirSync(dir).length !== 1 || readdirSync(modules).length !== Object.keys(pin.modules).length) return;
    for (const [name, sha] of Object.entries(pin.modules)) {
      const file = join(modules, name);
      const st = lstatSync(file);
      if (!st.isFile() || st.size > 128 * 1024 || hash(readFileSync(file)) !== sha) return;
    }
    return { host, dir };
  } catch {
    // Missing or untrusted optional modules never disable the verified v1 worker.
    return;
  }
}

export function pairedFeatures(cpu: Cpu) {
  return engine(cpu) ? features : undefined;
}

const script = "import sys;sys.path[:0]=sys.argv[1:3];del sys.argv[1:3];from node_lock.__main__ import main;raise SystemExit(main())";
type Run = { cpu: Cpu; plan: LockPlan; signal: AbortSignal; memoryBytes: number };

export function pairedWorker(run: Run, action: "preview"): Promise<PairedHeader>;
export function pairedWorker(run: Run, action: "solve"): Promise<PairedReport>;
export async function pairedWorker({ cpu, plan, signal, memoryBytes }: Run, action: "preview" | "solve") {
  signal.throwIfAborted();
  const selected = engine(cpu);
  if (!selected || !plan.paired) throw problem("LOCK_UNAVAILABLE", "未启用经过核验的三街配对研究模块");
  const { host, dir } = selected;
  const { studyId, root } = plan;
  const paths = [plan.path, ...plan.paired.extra.map(t => t.path), ...plan.paired.observe];
  if (paths.some(path => root.some((step, i) => step !== path[i])))
    throw problem("WINDOW_MISMATCH", "观察根必须覆盖所有锁定节点和观察点");
  const entry = cpu.find(studyId);
  const source = cpu.catalog.list().entries.find(e => e.receipt.manifestSha256 === studyId && e.available && !e.trash);
  if (!entry || !source) throw problem("REFERENCE_REQUIRED", "需要已登记且可读的参考档");
  if (entry.analysisProfile !== "fixed-policy-lazy/1" || policyArchiveLayout(entry.archive, studyId) !== "policy-lossless-1")
    throw problem("LOCK_UNAVAILABLE", "只支持完整原始策略档，派生窗口和旧值档不可用");
  const { nodes } = source.receipt;
  if (typeof nodes !== "number" || !Number.isSafeInteger(nodes) || nodes <= 0)
    throw problem("RESOURCE_LIMIT", "缺少可验证的原档节点预算");
  const body = JSON.stringify({ action, plan });
  if (Buffer.byteLength(body) > 128 * 1024)
    throw problem("RESOURCE_LIMIT", "约束请求超过 128 KiB");
  const stamp = archivePublicationIdentity(entry.archive);
  const { raw, code } = await new Promise<{ raw: string; code: number }>((accept, reject) => {
    const child = spawn(host.python, [
      "-I", "-B", "-c", script, host.evaluationRoot, dir, entry.archive, studyId,
      "--source-nodes", String(nodes), "--memory-bytes", String(memoryBytes),
    ], { windowsHide: true, stdio: "pipe", env: { ...process.env, OPENBLAS_NUM_THREADS: "1" } });
    let limited = false;
    let output = "";
    let failed = false;
    const stop = () => { child.kill(); };
    const limit = () => { limited = true; stop(); };
    const timer = setTimeout(limit, action === "preview" ? 30000 : 120000);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    child.stdout.setEncoding("utf8").on("data", part => {
      if (!limited) output += part;
      if (output.length > M) limit();
    });
    child.stderr.resume();
    child.stdin.once("error", () => { failed = true; });
    child.once("error", () => { failed = true; });
    child.once("close", code => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return reject(signal.reason);
      if (limited) return reject(problem("RESOURCE_LIMIT", "配对实验超出时间或输出预算"));
      if (failed || (code !== 0 && code !== 1))
        return reject(problem("WORKER_ERROR", "配对研究进程异常退出，请核对计算环境"));
      accept({ raw: output, code });
    });
    child.stdin.end(body);
  });
  let reply: unknown;
  try { reply = JSON.parse(raw); }
  catch { throw problem("WORKER_ERROR", "无法解析配对实验回执"); }
  if (code === 1 && reply && typeof reply === "object" && "code" in reply) {
    if (reply.code === "RESOURCE_LIMIT")
      throw problem("RESOURCE_LIMIT", "超出读器、完整窗口、配对工作量或报告预算，请核对可用内存和所选观察根");
    if (reply.code === "LOCK_INVALID")
      throw problem("LOCK_INVALID", "请核对原档摘要、动作、实体组合、祖先约束及节点到达");
  }
  if (code !== 0 || !reply || typeof reply !== "object" || !("result" in reply))
    throw problem("WORKER_ERROR", "配对计算失败，未登记结果");
  if (!cpu.find(studyId) || hash(archivePublicationIdentity(entry.archive)) !== hash(stamp) || !engine(cpu))
    throw problem("STALE_PREVIEW", "参考档或研究模块发生变化，请重新预览");
  if (action === "preview") {
    const r = pairedHeader.parse(reply.result);
    verifyPaired(plan, r);
    return r;
  }
  const r = pairedReport.parse(reply.result);
  verifyPaired(plan, r, r);
  return r;
}
