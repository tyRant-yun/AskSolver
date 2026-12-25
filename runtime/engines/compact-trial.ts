import { spawn, execFileSync } from "node:child_process";
import { isLazyPolicyArchive, verifyPolicyImport, type PolicyHost } from "./policy-archive-reader.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  rmSync,
  createWriteStream,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { availableParallelism } from "node:os";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { acceptCpuSaveProgress, cpuSaveResourcesSchema, type CpuSaveProgress, type CpuSaveResources } from "../../contracts/solver/cpu-save-progress.ts";
import type { DesktopComputeJobs } from "../desktop-compute-jobs.ts";
import { compactPhaseClock } from "./compact-job-progress.ts";
import { compactJobStates, type CompactJobOwner } from "./compact-job-state.ts";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";
import { assertCpuJobOptions, assertCpuOptionalReceipt, cpuOptionalSettings,
  verifyCpuOptionalProof, type CpuJobOptions } from "../../contracts/solver/cpu-optional.ts";

import {
  managedStudies,
  name,
  folder,
  regular,
  json,
  cap,
  write,
} from "../analysis/managed-studies.ts";
const source = compactWorker.sourceCommit;
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const settings = z.object({
  ...cpuOptionalSettings,
  audit: z.boolean().default(false),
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
const fail = (message: string): never => {
  throw Error(message);
};
export interface TrialPin {
  root: string;
  pin: string;
  adapter: string;
}
export function compactTrial(config: TrialPin, data: string, desktopJobs?: DesktopComputeJobs, policyHost?: PolicyHost) {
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
    dist.studySourceCommit !== mainlineWorkerSource ||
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
    }).trim() !==
    "compact-study/2 source=" +
      source +
      " average=physical-average/2 rounds=1000 bits=8,16,32 streets=3,4,5"
  )
    fail("CPU 握手失败");
  const features = verifyCpuOptionalProof(dist, source, mainlineWorkerSource, (flag) =>
    execFileSync(exe, [flag], { windowsHide:true,encoding:"utf8",timeout:10000 }).trim());
  const nativeThreads = Number(
    execFileSync(exe, ["--max-threads"], {
      windowsHide: true,
      encoding: "utf8",
      timeout: 10000,
    }).trim(),
  );
  if (
    !Number.isInteger(nativeThreads) ||
    nativeThreads < 1 ||
    nativeThreads > 64
  )
    fail("CPU 线程上限无效");
  const threadLimit = Math.min(nativeThreads, availableParallelism());
  const host = {
    python,
    evaluationRoot: join(dep, "solver"),
    compact: true as const,
    ...(policyHost ? { policyHost } : {}),
  };
  const catalog = managedStudies(data);
  const { home, library } = catalog;
  const jobs = folder(join(home, "jobs"));
  const list = () => {
    const current=catalog.list();
    return {...current,threads:threadLimit,entries:current.entries.map(row=>
      row.receipt.analysisProfile==="fixed-policy-lazy/1"&&!policyHost
        ? {...row,available:false,unsupportedProfile:true}
        : row)};
  };
  type Event = {
    stage: string;
    id?: string;
    owner?: CompactJobOwner;
    data?: Record<string, string>;
    phaseStartedAt?: number;
    saveProgress?: CpuSaveProgress;
    saveResources?: CpuSaveResources;
    failedPhase?: string;
    failedPhaseElapsedMs?: number;
    cancelRequested?: boolean;
    message?: string;
    result?: unknown;
    receipt?: unknown;
    [key: string]: unknown;
  };
  type Job = CpuJobOptions & {
    action: string;
    name: string;
    frame?: string;
    rounds?: number;
    digest?: string;
    threads?: number;
    bits?: number;
    target?: number;
    ms?: number;
    mode?: "compact" | "standard" | "full";
  };
  type Publication = {
    jobId: string;
    verify: (raw: unknown) => Record<string, unknown>;
  };
  let reading = false, gpuWriting = false;
  let active = false,
    current = "",
    state: Event = { stage: "idle" };
  const states = compactJobStates<Event>(state);
  const phases = compactPhaseClock();
  const update = (next: Event) => {
    phases.observe(next.id, next.stage);
    const samePhase = state.id === next.id && state.stage === next.stage;
    state = states.set({
      ...next,
      phaseStartedAt: samePhase ? state.phaseStartedAt ?? Date.now() : Date.now(),
    });
    if(next.id && next.owner==="desktop" && desktopJobs?.get(next.id)?.status==="running") {
      const n=(v:unknown)=> (typeof v==="number"||typeof v==="string"&&/^\d+$/.test(v)) &&
        Number.isSafeInteger(Number(v))&&Number(v)>=0 ? Number(v) : undefined;
      if(next.stage==="saved" && typeof next.key==="string") desktopJobs.finish(next.id,{status:"saved",output:{kind:"study",key:next.key}});
      else if(next.stage==="failed") desktopJobs.finish(next.id,{status:next.message==="cancelled"?"cancelled":"failed",reason:next.message?.slice(0,500)});
      else desktopJobs.progress(next.id,{
        phase:next.stage.slice(0,64),rounds:n(next.data?.iteration),limit:n(next.roundsLimit),nodes:n((next.plan as {nodes?:number}|undefined)?.nodes),
        done:n(next.done),total:n(next.total),saveProgress:next.saveProgress,canCancel:!next.cancelRequested,
        cancelRequested:next.cancelRequested===true,
      });
    }
  };
  const cancel = () => {
    if (active && current && existsSync(current)) {
      const flag = join(current, "cancel");
      if (!existsSync(flag)) writeFileSync(flag, "1");
      if (!gpuWriting && state.id && !state.cancelRequested)
        update({ ...state, cancelRequested: true });
    }
  };
  function launch(request: Record<string, unknown>, work: string, jobId?: string) {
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
      child.stdin.on("error", () => {
        writeFailed = true;
      });
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        try {
          last = z
            .object({ stage: z.string() })
            .passthrough()
            .parse(JSON.parse(line));
          if (last.stage === "save-resources") {
            if (jobId && state.id === jobId) {
              const parsed = cpuSaveResourcesSchema.safeParse(last.saveResources);
              if (parsed.success) update({ ...state, saveResources: parsed.data });
            }
            return;
          }
          if (last.stage === "save-progress") {
            if (jobId && state.id === jobId) {
              const progress = acceptCpuSaveProgress(last.saveProgress, state.saveProgress);
              if (progress) update({ ...state, stage: "saving", saveProgress: progress });
            }
            return;
          }
          if (jobId && state.id === jobId && last.stage !== "saved" && last.stage !== "error")
            update({
              ...state,
              ...last,
              id: jobId,
              owner: state.owner,
              data: { ...state.data, ...last.data },
            });
          else if (jobId && state.id === jobId && ["saved", "error"].includes(last.stage) && last.data)
            update({ ...state, data: { ...state.data, ...last.data } });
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
  async function job(req: Job, upload?: IncomingMessage, publication?: Publication, owner: CompactJobOwner = upload ? "import" : "desktop") {
    if (active) fail("请等待当前作业结束");
    catalog.ensureWritable();
    const id = publication ? z.string().uuid().parse(publication.jobId) : randomUUID(),
      work = join(jobs, id),
      temp = join(library, id + (publication ? ".rls" : ".pending"));
    active = true;
    current = work;
    if(owner==="desktop" && req.action==="run" && req.frame && req.mode && desktopJobs) {
      const [,cards,pot,stack]=req.frame.split("\n");
      desktopJobs.start({id,engine:"cpu",name:req.name,board:cards?.split(","),pot:Number(pot),stack:Number(stack),
        inputSha256:createHash("sha256").update(req.frame).digest("hex"),storage:req.mode},"planning",req.rounds);
    }
    update({ stage: "planning", id, owner, name: req.name, roundsLimit: req.rounds });
    try {
      folder(work);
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
        update({ ...state, stage: "importing" });
        await pipeline(upload, createWriteStream(temp, { flags: "wx" }));
        if (regular(temp) !== size) fail("导入文件不完整");
      }
      let result: Event;
      if (upload && req.digest && policyHost && isLazyPolicyArchive(temp, req.digest)) {
        if (!policyHost) fail("POLICY_ARCHIVE_NOT_ENABLED");
        update({ ...state, stage: "verifying" });
        result = {stage:"saved", receipt:await verifyPolicyImport(policyHost!,{
          archive:temp,manifestSha256:req.digest,label:req.name,
        })};
      } else {
        result = await launch({ ...req, output: temp, work, source, pin }, work, id);
      }
      if (existsSync(join(work, "cancel"))) fail("cancelled");
      if (result.stage === "plan") {
        if (req.action === "run") fail("可用资源已变化，请重新预检");
        update({ ...state, stage: "planned" });
        return state;
      }
      if (result.stage !== "saved" || req.action === "plan") fail("计算尚未完成");
      if (req.action === "run")
        assertCpuOptionalReceipt({ nativeExport:req.nativeExport,qualityCadence:req.qualityCadence,
          bits:req.bits!,rounds:req.rounds!,target:req.target!,ms:req.ms! }, result.receipt);
      update({ ...state, stage: "publishing" });
      const publishStarted = performance.now();
      const publishedData = () => ({
        ...state.data, ...result.data,
        catalog_publish_s: ((performance.now() - publishStarted) / 1000).toFixed(6),
      });
      if (publication) {
        // Use the managed library's resumable rename + catalog transaction.
        const receipt = publication.verify(result.receipt);
        const key = studyDigest.parse(receipt.manifestSha256);
        catalog.publishGpu(id, { ...receipt, jobId: id }, req.name);
        update({ ...state, stage: "saved", key, receipt, data: publishedData() });
        return state;
      }
      const receipt = catalog.publish(
        temp,
        result.receipt,
        req.name,
        upload ? req.digest : undefined,
      );
      const key = receipt.manifestSha256;
      update({ ...state, stage: "saved", key, receipt, data: publishedData() });
      return state;
    } catch (e) {
      update({
        ...state,
        stage: "failed",
        failedPhase: state.stage,
        failedPhaseElapsedMs: phases.currentElapsed(id),
        message: e instanceof Error ? e.message : "作业失败",
      });
      if (!upload && state.message !== "cancelled") {
        try {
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
          phase: state.failedPhase,
          cancelRequested: state.cancelRequested === true,
          });
        } catch { /* The original failure remains authoritative. */ }
      }
      return state;
    } finally {
      if (req.action !== "plan") {
        // One bounded, local diagnostic record; no input frame, range or file path.
        // Diagnostic I/O must not change a successful publication into a failed job.
        try {
          const keys = [
            "plan_s", "prepare_s", "train_s", "checks_s", "audit_s", "step_s", "final_quality_s",
            "replay_and_final_s", "freeze_s", "post_train_s", "post_train_elapsed_s", "writer_s",
            "fresh_readback_s", "fresh_open_s", "fresh_root_summary_s", "verify_readback_s", "catalog_publish_s",
            // Optional compact CPU Full writer spans. Concurrent task times overlap.
            "geometry_prepare_wall_s", "spool_read_wall_s",
            "spool_sha256_wall_s", "group_encoder_prepare_wall_s",
            "group_setup_task_s", "group_native_eval_task_s",
            "group_finite_check_task_s", "group_front_pack_task_s",
            "group_shuffle_task_s", "group_river_pack_task_s",
            "group_hash_task_s", "group_wait_wall_s",
            "group_reduce_wall_s", "group_write_wall_s",
            "group_pipeline_wall_s", "root_quality_pack_wall_s",
            "root_write_hash_wall_s", "manifest_encode_hash_wall_s",
            "manifest_write_wall_s", "flush_wall_s",
            "fsync_wall_s", "publication_wall_s",
            "save_total_wall_s", "source_wait_wall_s", "spool_bank_read_wall_s",
            "spool_hash_wall_s", "raw_prepare_wall_s", "raw_eval_wall_s", "bank_wait_wall_s",
            "bank_validate_wall_s", "block_index_hash_wall_s", "file_write_wall_s",
            "front_pack_task_s", "river_policy_codec_task_s", "decoded_replay_task_s",
            "river_residual_task_s", "river_compress_task_s", "root_check_wall_s", "optional_verify_wall_s",
            "encoder_workers", "bank_groups_started", "bank_groups_completed", "failed_task_count",
            "maximum_pending_banks", "planned_encoder_workers", "memory_fallback",
            "admission_room_bytes", "admission_disk_bytes",
          ];
          const timings = Object.fromEntries(keys.flatMap((key) => {
            const value = state.data?.[key];
            return value !== undefined && Number.isFinite(Number(value)) && Number(value) >= 0
              ? [[key, Number(value)]] : [];
          }));
          write(join(home, "last-cpu-timings.json"), {
            schema: "compact-cpu-timings/1",
            id,
            action: req.action,
            mode: req.mode,
            bits: req.bits,
            threads: req.threads,
            roundsLimit: req.rounds,
            ...(req.nativeExport ? {nativeExport:true} : {}),
            ...(req.qualityCadence ? {qualityCadence:req.qualityCadence} : {}),
            status: state.stage,
            // A cancelled save does not overwrite last-failure.json, but it has
            // its own complete terminal record here.
            outcome: state.stage === "saved" ? "saved" :
              state.message === "cancelled" ? "cancelled" : "failed",
            cancelRequested: state.cancelRequested === true,
            terminalReason: state.message && /^[a-z][a-z-]{0,40}$/.test(state.message) ? state.message : undefined,
            failedPhase: state.failedPhase,
            observedPhaseSeconds: phases.seconds(id),
            saveProgress: state.saveProgress,
            saveResources: state.saveResources,
            time: new Date().toISOString(),
            timings,
          });
        } catch {
          // The solver result and original failure are authoritative.
        }
      }
      current = "";
      active = false;
      if (!publication || !catalog.ownsPublication(id))
        rmSync(temp, { force: true });
      rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  async function research(
    input: z.input<typeof settings>,
    signal: AbortSignal,
    publication?: Publication,
  ) {
    signal.throwIfAborted();
    if (active) throw Object.assign(Error("请等待当前作业结束"), { code: "BUSY" });
    if (input.threads > threadLimit)
      throw Object.assign(Error("线程数超过 CPU 引擎上限 " + threadLimit), { code: "RESOURCE_LIMIT" });
    const params = settings.safeParse(input);
    if (!params.success)
      throw Object.assign(Error("请检查求解参数和目标误差"), { code: "INVALID_INPUT" });
    assertCpuJobOptions(features, params.data);
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await job(
        { ...params.data, action: publication ? "run" : "plan" },
        undefined,
        publication,
        "research",
      );
    } finally {
      signal.removeEventListener("abort", cancel);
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
    if (r.action === "capabilities") return { threads: threadLimit, ...features };
    if (r.action === "list") return r.ifRevision === catalog.revision() ? null : list();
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
    if (r.action === "status") {
      const id = r.id === undefined ? undefined : z.uuid().parse(r.id);
      const owner = r.owner === undefined ? undefined : z.literal("desktop").parse(r.owner);
      return states.get(id, owner) ?? fail("该计算作业的状态已过期，请检查研究库");
    }
    if (r.action === "cancel") {
      if (!gpuWriting && r.id === state.id) cancel();
      return state;
    }
    if (r.action === "plan" || r.action === "run") {
      if (active) fail("已有 CPU 作业在运行");
      catalog.ensureWritable();
      const params = settings.parse(r);
      assertCpuJobOptions(features, params);
      if (params.threads > threadLimit)
        fail("线程数超过 CPU 引擎上限 " + threadLimit);
      void job({ ...params, action: r.action }).catch(() => {
        // A cleanup or journal failure must not overwrite a newer or already
        // verified terminal status. The per-job catch publishes its own error.
        console.warn("CPU study job failed outside its execution phase");
      });
      return state;
    }
    if (r.action === "report" || r.action === "parts") {
      const id = studyDigest.parse(r.key);
      const row = catalog.find(id);
      if (!row) throw Error("未找到研究");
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
            {
              action: r.action,
              output: row.archive,
              digest: id,
              path,
              ...hand,
            },
            home,
          )
        ).result;
      } finally {
        reading = false;
      }
    }
    return catalog.manage(r);
  }
  return {
    request,
    threadLimit,
    research,
    researchProgress(jobId: string) {
      if (!active || state.id !== jobId) return undefined;
      // Never forward raw worker events, diagnostics or local file paths.
      const count = (v: unknown) =>
        typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))
          ? Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : undefined
          : undefined;
      const stage = ["planning", "running", "quality", "iteration", "check", "saving",
        "freezing", "encoding", "readback", "verifying", "replaying", "publishing"].includes(state.stage) ? state.stage : "running";
      return {
        stage,
        iteration: count(state.data?.iteration),
        roundsLimit: count(state.roundsLimit),
        ...(stage === "saving" ? state.saveProgress ? { saveProgress: state.saveProgress }
          : { done: count(state.done), total: count(state.total) } : {}),
        ...(state.saveResources && ["encoding", "saving"].includes(stage) ? { saveResources: state.saveResources } : {}),
      };
    },
    host,
    solveSource: pin, // verified manifest and native CPU handshake above
    lockSource: dist.files.some((f:{path:string})=>f.path==="solver/research_lock.py")?pin:undefined,
    catalog,
    busy: () => active,
    acquire(dir: string) {
      if (active) throw Error("CUDA_BUSY");
      catalog.ensureWritable();
      gpuWriting = active = true;
      current = dir;
      return () => {
        current = "";
        gpuWriting = active = false;
      };
    },
    cancelDesktop(id:string) {
      if(!active || gpuWriting || state.owner!=="desktop" || state.id!==id) return false;
      cancel();
      return true;
    },
    cancel,
    async close() {
      cancel();
      while (active || reading)
        await new Promise((resolve) => setTimeout(resolve, 100));
    },
    find: catalog.find,
  };
}
