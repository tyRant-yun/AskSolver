import { spawn, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  renameSync,
  lstatSync,
  rmSync,
  createWriteStream,
  copyFileSync,
  constants,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { availableParallelism } from "node:os";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";

const M = 1024 * 1024,
  cap = 50 * 1024 * M;
const source = compactWorker.sourceCommit;
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const name = z.string().trim().min(1).max(100);
const settings = z.object({
  frame: z
    .string()
    .max(256 * 1024)
    .regex(/^riverline-current\/2\n[ -~\n]+\n$/),
  bits: z.union([z.literal(8), z.literal(16), z.literal(32)]),
  mode: z.enum(["compact", "standard", "full"]),
  threads: z.number().int().min(1).max(Math.min(64, availableParallelism())),
  rounds: z.number().int().min(1).max(1000),
  ms: z.number().int().min(1).max(86400000),
  target: z.number().min(0).max(1000000),
  name,
});
const receiptSchema = z
  .object({
    archiveBytes: z.number().int().positive(),
    mode: z.enum(["compact", "standard", "full", "s2", "s1"]),
    manifestSha256: studyDigest,
    gameId: studyDigest,
    board: z.array(z.string()),
    nodes: z.number().int().positive(),
  })
  .passthrough();
const fail = (message: string): never => {
  throw Error(message);
};
function json(file: string) {
  return JSON.parse(readFileSync(file, "utf8"));
}
function write(file: string, obj: unknown) {
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(tmp, JSON.stringify(obj), { flag: "wx" });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}
function folder(path: string) {
  mkdirSync(path, { recursive: true });
  if (!lstatSync(path).isDirectory()) fail("研究目录无效");
  return path;
}
function regular(path: string) {
  const s = lstatSync(path);
  if (!s.isFile()) fail("研究文件无效");
  return s.size;
}
export interface TrialPin {
  root: string;
  pin: string;
  adapter: string;
}
export function compactTrial(config: TrialPin, data: string) {
  const { root, pin } = config,
    dep = join(root, "compact"),
    manifest = join(dep, "manifest.json");
  const exe = join(dep, "compact-cpu.exe"),
    python = join(dep, "python", "python.exe"),
    bridge = join(root, "compact-entry.py");
  if (hash(manifest) !== pin || hash(bridge) !== config.adapter)
    fail("CPU 模块校验失败");
  const dist = json(manifest);
  if (
    dist.sourceCommit !== source ||
    dist.schema !== "riverline-compact-trial/1"
  )
    fail("CPU 版本不匹配");
  for (const f of dist.files) {
    const p = join(dep, f.path);
    if (regular(p) !== f.bytes || hash(p) !== f.sha256)
      fail("CPU 依赖校验失败 " + f.path);
  }
  if (
    execFileSync(exe, ["--describe-v2"], {
      windowsHide: true,
      encoding: "utf8",
    }).trim() !== "compact-study/2 source=" + source +
      " average=physical-average/2 rounds=1000 bits=8,16,32 streets=3,4,5"
  )
    fail("CPU 握手失败");
  const nativeThreads = Number(execFileSync(exe, ["--max-threads"], {
    windowsHide: true, encoding: "utf8", timeout: 10000,
  }).trim());
  if (!Number.isInteger(nativeThreads) || nativeThreads < 1 || nativeThreads > 64)
    fail("CPU 线程上限无效");
  const threadLimit = Math.min(nativeThreads, availableParallelism());
  const home = folder(join(data, "research")),
    jobs = folder(join(home, "jobs")),
    library = folder(join(home, "library"));
  const workspace = folder(join(home, "workspace"));
  const catalog = join(home, "catalog.json"),
    exportsDir = folder(join(home, "exports"));
  const host = {
    python,
    evaluationRoot: join(dep, "solver"),
    compact: true as const,
  };
  type Entry = {
    title: string;
    created: string;
    trash?: boolean;
    receipt: z.infer<typeof receiptSchema>;
  };
  const records = new Map<string, Entry>();
  if (existsSync(catalog)) {
    const rows = z
      .array(
        z.object({
          title: name,
          created: z.string(),
          trash: z.boolean().optional(),
          receipt: receiptSchema,
        }),
      )
      .parse(json(catalog));
    for (const row of rows) records.set(row.receipt.manifestSha256, row);
  }
  const persist = () => write(catalog, [...records.values()]);
  const file = (id: string) => join(library, studyDigest.parse(id) + ".rls");
  const status = (r: Entry) => {
    try {
      return regular(file(r.receipt.manifestSha256)) === r.receipt.archiveBytes;
    } catch {
      return false;
    }
  };
  const bookmark = (key: string) =>
    join(workspace, studyDigest.parse(key) + ".json");
  const position = (key: string) => {
    try {
      return z
        .string()
        .regex(/^\d+(\.\d+){0,95}$/)
        .parse(json(bookmark(key)).path);
    } catch {
      return "";
    }
  };
  const list = () => ({
    home,
    cap,
    threads: threadLimit,
    entries: [...records.values()]
      .map((r) => ({
        ...r,
        path: position(r.receipt.manifestSha256),
        available: status(r),
      }))
      .reverse(),
  });
  type Event = {
    stage: string;
    data?: Record<string, string>;
    message?: string;
    result?: unknown;
    receipt?: unknown;
    [key: string]: unknown;
  };
  type Job = { action: string; name: string; rounds?: number; digest?: string; threads?: number; bits?: number };
  let reading = false;
  let active = false,
    current = "",
    state: Event = { stage: "idle" };
  const cancel = () => {
    if (active && current) writeFileSync(join(current, "cancel"), "1");
  };
  function launch(request: Record<string, unknown>, work: string) {
    return new Promise<Event>((resolveJob, reject) => {
      const child = spawn(python, ["-I", "-B", bridge], {
        cwd: work,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let last: Event | undefined;
      let err = "";
      child.stderr.on("data", (data) => {
        err = (err + data.toString()).slice(-640);
      });
      child.once("error", reject);
      let writeFailed = false;
      child.stdin.on("error", () => { writeFailed = true; });
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        try {
          last = z
            .object({ stage: z.string() })
            .passthrough()
            .parse(JSON.parse(line));
          if (last.stage !== "saved" && last.stage !== "error")
            state = {
              ...state,
              ...last,
              data: { ...state.data, ...last.data },
            };
        } catch {
          child.kill();
          reject(Error("CPU 通信中断"));
        }
      });
      child.on("close", (code) => {
        if (last?.stage === "error") reject(Error(last.message));
        else if (writeFailed) reject(Error("worker-pipe"));
        else if (code !== 0 || !last) reject(Error("CPU 进程异常 " + err));
        else resolveJob(last);
      });
      child.stdin.end(JSON.stringify(request));
    });
  }
  async function job(req: Job, upload?: IncomingMessage) {
    if (active) fail("请等待当前作业结束");
    const id = randomUUID(),
      work = folder(join(jobs, id)),
      temp = join(library, id + ".pending");
    active = true;
    current = work;
    state = { stage: "planning", id, name: req.name, roundsLimit: req.rounds };
    try {
      if (upload) {
        const size = Number(upload.headers["content-length"]);
        if (
          !Number.isSafeInteger(size) ||
          size < 24 ||
          size > cap ||
          size +
            readdirSync(library).reduce(
              (n, f) => n + regular(join(library, f)),
              0,
            ) >
            cap
        )
          fail("导入文件大小或研究库配额超限");
        state.stage = "importing";
        await pipeline(upload, createWriteStream(temp, { flags: "wx" }));
        if (regular(temp) !== size) fail("导入文件不完整");
      }
      const result = await launch(
        { ...req, output: temp, work, source, pin },
        work,
      );
      if (existsSync(join(work, "cancel"))) fail("cancelled");
      if (result.stage === "plan") {
        if (req.action === "run") fail("可用资源已变化，请重新预检");
        state = { ...state, stage: "planned" };
        return state;
      }
      if (result.stage !== "saved") fail("计算尚未完成");
      const receipt = receiptSchema.parse(result.receipt),
        key = receipt.manifestSha256;
      if (upload && key !== req.digest) fail("研究摘要不匹配");
      if (regular(temp) !== receipt.archiveBytes) fail("档案大小不符");
      const before = records.get(key);
      if (before && status(before)) {
        if (before.trash) {
          records.set(key, { ...before, trash: false });
          try {
            persist();
          } catch (e) {
            records.set(key, before);
            throw e;
          }
        }
      } else {
        if (existsSync(file(key))) fail("档案已存在，请先检查原档");
        renameSync(temp, file(key));
        records.set(key, {
          title: req.name,
          created: new Date().toISOString(),
          receipt,
        });
        try {
          persist();
        } catch (e) {
          records.delete(key);
          renameSync(file(key), temp);
          throw e;
        }
      }
      state = { ...state, stage: "saved", key, receipt };
      return state;
    } catch (e) {
      state = {
        ...state,
        stage: "failed",
        message: e instanceof Error ? e.message : "作业失败",
      };
      if (!upload && !existsSync(join(work, "cancel"))) {
        write(join(home, "last-failure.json"), {
          id,
          name: req.name,
          time: new Date().toISOString(),
          action: req.action,
          threads: req.threads,
          threadLimit,
          bits: req.bits,
          source,
          message: state.message,
        });
      }
      return state;
    } finally {
      current = "";
      active = false;
      rmSync(temp, { force: true });
      rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  async function request(req: IncomingMessage) {
    const url = new URL(req.url!, "http://localhost");
    if (url.pathname === "/api/compact/import") {
      const result = await job(
        {
          action: "verify",
          digest: studyDigest.parse(url.searchParams.get("digest")),
          name: name.parse(url.searchParams.get("name")),
        },
        req,
      );
      if (result.stage === "failed")
        fail("导入失败，请检查配套回执及档案完整性");
      return list();
    }
    req.setEncoding("utf8");
    let text = "";
    for await (const chunk of req) {
      text += chunk.toString("utf8");
      if (text.length > 320000) fail("请求过大");
    }
    const r = JSON.parse(text);
    if (r.action === "list") return list();
    if (r.action === "folder") {
      const child = spawn(
        join(process.env.SystemRoot!, "explorer.exe"),
        [home],
        { windowsHide: true, stdio: "ignore" },
      );
      child.on("error", () => {});
      child.unref();
      return list();
    }
    if (r.action === "status") return state;
    if (r.action === "cancel") {
      if (r.id === state.id) cancel();
      return state;
    }
    if (r.action === "plan" || r.action === "run") {
      if (active) fail("已有 CPU 作业在运行");
      const params = settings.parse(r);
      if (params.threads > threadLimit) fail("线程数超过 CPU 引擎上限 " + threadLimit);
      void job({ ...params, action: r.action }).catch((e) => {
        state = { stage: "failed", message: e.message };
      });
      return state;
    }
    const id = studyDigest.parse(r.key),
      row = records.get(id);
    if (!row) throw Error("未找到研究");
    if (r.action === "position") {
      if (row.trash) fail("研究已移至回收站");
      const path = z
        .string()
        .max(400)
        .regex(/^(\d+(\.\d+){0,95})?$/)
        .parse(r.path);
      write(bookmark(id), { path });
      return { path };
    }
    if (r.action === "report" || r.action === "parts") {
      if (row.trash || !status(row)) fail("存档不可用");
      if (reading) fail("请等待上一次查询结束");
      const path = z
        .array(
          z.union([
            z.number().int().min(0).max(255),
            z.string().regex(/^[2-9TJQKA][cdhs]$/),
          ]),
        )
        .max(96)
        .parse(r.path);
      const hand =
        r.action === "parts"
          ? {
              seat: z.union([z.literal(0), z.literal(1)]).parse(r.seat),
              combo: z
                .string()
                .regex(/^([2-9TJQKA][cdhs]){2}$/)
                .parse(r.combo),
            }
          : {};
      reading = true;
      try {
        return (
          await launch(
            { action: r.action, output: file(id), digest: id, path, ...hand },
            home,
          )
        ).result;
      } finally {
        reading = false;
      }
    }
    if (r.action === "export") {
      const dir = folder(join(exportsDir, randomUUID()));
      try {
        copyFileSync(file(id), join(dir, "study.rls"), constants.COPYFILE_EXCL);
        write(join(dir, "receipt.json"), { ...row.receipt, title: row.title });
      } catch (e) {
        rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      return { path: dir };
    }
    if (r.action === "rename")
      records.set(id, { ...row, title: name.parse(r.name) });
    else if (r.action === "trash" || r.action === "restore")
      records.set(id, { ...row, trash: r.action === "trash" });
    else fail("未知操作");
    try {
      persist();
    } catch (e) {
      records.set(id, row);
      throw e;
    }
    return list();
  }
  return {
    request,
    host,
    cancel,
    async close() {
      cancel();
      while (active || reading)
        await new Promise((resolve) => setTimeout(resolve, 100));
    },
    find(key: string) {
      const id = key.replace(/^study-/, ""),
        entry = records.get(id);
      if (!entry) return;
      if (entry.trash) fail("研究已移至回收站");
      return { archive: file(id), digest: id, label: entry.title };
    },
  };
}
