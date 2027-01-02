import { spawn, execFileSync } from "node:child_process";
import { packagedValueCache } from "./policy-value-cache.ts";
import { authenticateFrozenPolicyPublication,authenticateManagedPolicyPublication,canAuthenticateManagedPolicyPublication,authenticatePolicyImport,assertRecoveredCpuPolicyTarget,exportManagedPolicy } from "./policy-publication.ts";
import { isLazyPolicyArchive, type PolicyHost } from "./policy-archive-reader.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  rmSync,
  renameSync,
  lstatSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { join, basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { availableParallelism } from "node:os";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { acceptCpuSaveProgress, cpuSaveResourcesSchema, type CpuSaveProgress, type CpuSaveResources } from "../../contracts/solver/cpu-save-progress.ts";
import type { DesktopComputeJobs } from "../desktop-compute-jobs.ts";
import { compactPhaseClock } from "./compact-job-progress.ts";
import { compactJobStates, type CompactJobOwner } from "./compact-job-state.ts";
import { storageTargetIntent, frozenPolicySource, storageTargetExpectation, policyStartSupported, requireFreshPolicy } from "../../contracts/solver/storage-target.ts";
import { assertStorageCapability, frozenSourceDigest, verifyStorageTargetBinding } from "./storage-target-binding.ts";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";
import compactWorker from "../../contracts/solver/compact-worker.json";
import { assertCpuJobOptions, assertCpuOptionalReceipt, cpuOptionalSettings,
  verifyCpuOptionalProof, type CpuJobOptions, type CpuOptionalFeatures } from "../../contracts/solver/cpu-optional.ts";

import {
  managedStudies,
  name,
  folder,
  regular,
  receiveStudyUpload,
  archivePublicationIdentity,
  importConflict,
  importTrashed,
  json,
  write,
} from "../analysis/managed-studies.ts";
import { workspaceSpace } from "../desktop-storage.ts";
import { CpuQuotes, cpuSpace } from "../desktop-cpu.ts";
import { DesktopResourceError, type DesktopGrant } from "../desktop-platform.ts";
import { desktopUpload, importBudget, assertFits, importChunks, resourceMessage } from "../desktop-import.ts";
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
  readers?: PolicyHost["readers"];
  root: string;
  pin: string;
  adapter: string;
}
// Trusted bridge fields are projected into the bounded terminal diagnostic.
// Byte counters are logical in-process extents, never measured SSD traffic.
const exactSaveCounters = new Set([
  "source_logical_bank_bytes", "dense_evaluation_bytes", "owned_policy_banks",
  "policy_copy_bytes", "archive_packet_bytes",
]);
export function cpuTerminalTimings(data: Record<string, unknown> | undefined) {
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
  "source_logical_bank_bytes", "dense_evaluation_bytes", "owned_policy_banks",
  "policy_copy_bytes", "policy_copy_wall_s", "archive_packet_bytes",
];
  return Object.fromEntries(keys.flatMap(key => {
    const raw = data?.[key];
    if (typeof raw !== "number" && (typeof raw !== "string" || !raw.trim())) return [];
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 &&
      (!exactSaveCounters.has(key) || Number.isSafeInteger(value)) ? [[key,value]] : [];
  }));
}

export function compactTrial(config: TrialPin, data: string, desktopJobs?: DesktopComputeJobs, externalPolicyHost?: PolicyHost, productPolicyOnly=false, platform?: import("../desktop-platform.ts").DesktopPlatform) {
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
  const optionalFeatures = verifyCpuOptionalProof(dist, source, mainlineWorkerSource, (flag) =>
    execFileSync(exe, [flag], { windowsHide:true,encoding:"utf8",timeout:10000 }).trim());
  const storageCap=dist.storageTargets===undefined?undefined:assertStorageCapability(root,dist.storageTargets,source,[
    "compact/compact-cpu.exe","compact/solver/study/candidate.py","compact/solver/study/cpu_frozen.py",
    "compact/solver/study/frozen_source.py","compact/solver/study/storage_target.py",
  ],hash(exe));
  // The window reader and lock producer are one verified module closure; an
  // external policy reader root cannot confer the CPU constraint capability.
  const lockModules=["policy_lock.py","policy_lock_cli.py","policy_window.py","policy_window_view.py"];
  const presentLocks=lockModules.filter(name=>dist.files.some((f:{path:string})=>f.path==="solver/study/"+name));
  if(presentLocks.length&&presentLocks.length!==lockModules.length)fail("Incomplete policy window modules");
  const policyLockSource=presentLocks.length===lockModules.length&&storageCap?.profiles.includes("policy-lossless-1")?pin:undefined;
  const packagedPolicyHost=storageCap?.profiles.includes("policy-lossless-1")?{python,evaluationRoot:join(dep,"solver"),compact:true as const,
    ...(policyLockSource?{policyWindow:true as const}:{}),
    ...(storageCap.policyEvaluationProtocol?{evaluationProtocol:storageCap.policyEvaluationProtocol}:{})}:undefined;
  // Prefer the verified packaged Core closure when it includes the window reader.
  const policyHost=policyLockSource||storageCap?.policyEvaluationProtocol?packagedPolicyHost:externalPolicyHost??packagedPolicyHost;
  const legacyLockSource=!productPolicyOnly&&dist.files.some((f:{path:string})=>f.path==="solver/research_lock.py")?pin:undefined;
  const features={...optionalFeatures,...(storageCap?{storageTargets:storageCap.profiles,...(storageCap.policyStartStreets?{policyStartStreets:storageCap.policyStartStreets}:{})}:{})};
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
  const readers = policyHost === packagedPolicyHost && policyHost?.evaluationProtocol === "fixed-policy-hybrid/1"
    ? config.readers : undefined;
  const host = {
    ...(readers ? {readers} : {}),
    ...(policyHost === packagedPolicyHost && policyHost?.evaluationProtocol === "fixed-policy-hybrid/1"
      ? { valueCache: packagedValueCache(data, dep, pin, dist.files) } : {}),
    python,
    evaluationRoot: join(dep, "solver"),
    compact: true as const,
    ...(policyHost ? { policyHost } : {}),
    ...(productPolicyOnly?{legacyLock:false as const}:legacyLockSource?{legacyLock:true as const}:{}),
  };
  const catalog = managedStudies(data);
  const { home, library } = catalog;
  const quotes = new CpuQuotes();
  // Local producer evidence is not part of an import receipt. Re-bind it to
  // the fully decoded incoming object before preserving the original receipt.
  async function verifyPriorPolicy(host:PolicyHost,archive:string,key:string,identity:ReturnType<typeof archivePublicationIdentity>){
    const prior=catalog.registeredReceipt(key);
    if(!prior||prior.publicationOrigin==="policy-import/1")return;
    try{
      const bound=prior.sourceKind==="locked-river-window/1"
        ? await authenticateManagedPolicyPublication(host,archive,prior)
        : await authenticateFrozenPolicyPublication(host,archive,prior,false);
      if(!isDeepStrictEqual(bound,identity))fail(importConflict);
    }catch{fail(importConflict);}
  }
  const jobs = folder(join(home, "jobs"));
  // Private durable source references stay outside the ephemeral work folder.
  const frozenRecords=folder(join(home,"frozen-sources"));
  const frozenEvent=z.strictObject({receipt:frozenPolicySource,receiptSha256:studyDigest,recoverySha256:studyDigest});
  const frozenRecord=z.object({id:z.string().uuid(),request:settings,source:frozenEvent,publishedStudy:studyDigest.optional()}).strict();
  type FrozenRecord=z.infer<typeof frozenRecord>;
  const recordPath=(id:string)=>join(frozenRecords,z.string().uuid().parse(id)+".json");
  const sourceDir=(id:string)=>join(library,".cpu-frozen-"+z.string().uuid().parse(id));
  function storeFrozen(record:FrozenRecord){
    const file=recordPath(record.id),tmp=file+"."+randomUUID()+".tmp";
    try{writeFileSync(tmp,JSON.stringify(frozenRecord.parse(record)),{flag:"wx",flush:true});renameSync(tmp,file);}
    finally{rmSync(tmp,{force:true});}
  }
  function readFrozen(id:string){
    const file=recordPath(id),st=lstatSync(file);
    if(!st.isFile()||st.size>512*1024)fail("CPU_FROZEN_RECOVERY_INVALID");
    const value=frozenRecord.parse(json(file));
    const receipt=value.source.receipt;
    if(value.id!==id||receipt.backend!=="cpu"||value.source.receiptSha256!==frozenSourceDigest(receipt))
      fail("CPU_FROZEN_RECOVERY_INVALID");
    if(receipt.sourceCommit!==source||receipt.buildSha256!==pin)fail("CPU_FROZEN_SOURCE_VERSION");
    if(receipt.inputSha256!==normalizedInput(value.request.frame))fail("CPU_FROZEN_RECOVERY_INVALID");
    return value;
  }
  function frozenList(){
    const rows=[];
    for(const file of readdirSync(frozenRecords)){
      if(!file.endsWith(".json"))continue;
      const id=basename(file,".json");
      if(!z.string().uuid().safeParse(id).success)continue;
      try{
        const r=readFrozen(id);
        rows.push({id,name:r.request.name,mode:r.request.mode,targetIntent:r.request.targetIntent,
          frozenSourceSha256:r.source.receiptSha256,cleanupPending:!!r.publishedStudy});
      }catch(error){
        rows.push({id,kind:"unavailable",reason:error instanceof Error&&error.message==="CPU_FROZEN_SOURCE_VERSION"
          ?"source-version":"invalid-record"});
      }
    }
    return rows;
  }
  function startStreet(frame:string){
    const board=frame.split("\n")[1].split(","); return board.length===3?"flop":board.length===4?"turn":"river";
  }
  function normalizedInput(frame:string){
    const rows=frame.split("\n"), skip=rows[1].split(",").length-3;
    rows[0]="riverline-flop-capacity/1";
    rows.splice(7,0,...Array.from({length:skip},()=>"-"));
    return createHash("sha256").update(rows.join("\n"),"ascii").digest("hex");
  }
  function assertTarget(params:z.infer<typeof settings>,fresh=false){
    if(fresh&&productPolicyOnly)requireFreshPolicy(params.targetIntent);
    if(!params.targetIntent)return;
    if(params.targetIntent.profile==="policy-lossless-1"&&!policyStartSupported(features.storageTargets,features.policyStartStreets,startStreet(params.frame)))fail("CPU_STORAGE_TARGET_UNAVAILABLE");
    const expected=storageTargetExpectation(params.targetIntent.profile,"cpu",startStreet(params.frame));
    if(expected.mode!==params.mode||params.audit!==params.targetIntent.qualityAudit||
       (expected.layout==="policy-lossless-1"&&!policyHost))fail("CPU_STORAGE_TARGET_UNAVAILABLE");
  }
  const list = (current=catalog.list()) => {
    // A failed disk sample blocks new writes but must not hide readable studies.
    let space:ReturnType<typeof workspaceSpace>|undefined;
    try { space=workspaceSpace(library); } catch { /* expose unknown capacity */ }
    return {...current,cap:space?.libraryBytes,space,threads:threadLimit,entries:current.entries.map(row=>
      row.receipt.analysisProfile==="fixed-policy-lazy/1"&&(!policyHost||
        (row.receipt.sourceKind==="locked-river-window/1"&&!policyHost.policyWindow))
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
    recovery?:FrozenRecord;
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
  let waiting:AbortController|undefined;
  let exporting: AbortController | undefined;
  const cancel = () => {
    if (waiting) {
      waiting.abort();
      if(state.id&&!state.cancelRequested)update({...state,cancelRequested:true});
      return;
    }
    if (active && current && existsSync(current)) {
      const flag = join(current, "cancel");
      if (!existsSync(flag)) writeFileSync(flag, "1");
      if (!gpuWriting && state.id && !state.cancelRequested)
        update({ ...state, cancelRequested: true });
    }
  };
  function launch(request: Record<string, unknown>, work: string, jobId?: string, onFrozen?:(raw:unknown)=>void, grant?:DesktopGrant) {
    return new Promise<Event>((resolveJob, reject) => {
      // The pinned bridge uses json.load(sys.stdin). With a Windows pipe,
      // isolated Python ignores PYTHONUTF8 and otherwise uses the ANSI code page.
      const child = spawn(python, ["-I", "-B", "-X", "utf8", bridge], {
        cwd: work,
        // The native worker owns solver threads. Importing NumPy in the
        // controller must not reserve another full machine's BLAS pool.
        env: {...process.env,OPENBLAS_NUM_THREADS:"1"},
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      grant?.track(child.pid);
      let failure:Error|undefined;
      let last: Event | undefined;
      let err = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (data: string) => {
        err = (err + data).slice(-640);
      });
      child.once("error", error=>{failure=error;});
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
          if(last.stage==="plan"&&grant?.confirmCPU){
            const actual=quotes.remember(settings.parse(request),last.plan,request.action==="resume");
            if(actual)grant.confirmCPU(actual);
          }
          if(last.stage==="frozen"||last.stage==="frozen-recovered"){
            if(!onFrozen)throw Error("Unexpected frozen source event");
            onFrozen(last.result);
            if(jobId&&state.id===jobId)update({...state,stage:"freezing",recoverableSource:true});
            return;
          }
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
          failure=Error("CPU 通信中断");
          child.kill();
        }
      });
      child.on("close", (code) => {
        if(failure)reject(failure);
        // Error() would coerce a malformed array like ["memory"] into a known refusal.
        else if (last?.stage === "error") reject(Error(typeof last.message === "string" ? last.message : "protocol"));
        else if (writeFailed) reject(Error("worker-pipe"));
        else if (code !== 0 || !last) reject(Error("CPU 进程异常 " + err));
        else resolveJob(last);
      });
      child.stdin.end(JSON.stringify(request), "utf8");
    });
  }
  async function job(req: Job, upload?: IncomingMessage, publication?: Publication, owner: CompactJobOwner = upload ? "import" : "desktop") {
    if (active) fail("请等待当前作业结束");
    catalog.ensureWritable();
    const id = publication ? z.string().uuid().parse(publication.jobId) : randomUUID(),
      work = join(jobs, id),
      temp = join(library, id + (publication || req.targetIntent || upload ? ".rls" : ".pending"));
    const incoming = upload ? desktopUpload(
      platform ? upload.headers["x-host-upload"] : undefined, upload.headers["content-length"],
    ) : undefined;
    const size = incoming?.size ?? 0;
    const transfer=upload?new AbortController():undefined;
    const disconnected=()=>transfer?.abort();
    const durable=!!req.targetIntent&&req.action!=="plan"&&!upload;
    let retained=req.recovery;
    let importedTransfer:Awaited<ReturnType<typeof authenticatePolicyImport>>|undefined;
    let uploadIdentity:ReturnType<typeof archivePublicationIdentity>|undefined;
    const originalSource=retained?.id??id;
    active = true;
    current = work;
    if(owner==="desktop" && (req.action==="run"||req.action==="resume") && req.frame && req.mode && desktopJobs) {
      const [,cards,pot,stack]=req.frame.split("\n");
      desktopJobs.start({id,engine:"cpu",name:req.name,board:cards?.split(","),pot:Number(pot),stack:Number(stack),
        inputSha256:createHash("sha256").update(req.frame).digest("hex"),storage:req.targetIntent?.profile==="policy-lossless-1"?"policy":req.mode},"planning",req.rounds);
    }
    update({ stage: "planning", id, owner, name: req.name, roundsLimit: req.rounds });
    const execute=async(signal=transfer?.signal,grant?:DesktopGrant)=>{
      waiting=transfer;
      folder(work);
      if (upload) {
        signal?.throwIfAborted();
        assertFits(size,workspaceSpace(library).availableBytes);
        update({ ...state, stage: "importing" });
        const ticket = incoming?.token;
        const input = ticket
          ? async (empty: ReturnType<typeof archivePublicationIdentity>) => {
              if (!grant?.upload) throw Error("PLATFORM_UNAVAILABLE");
              await grant.upload(ticket, id, empty);
            }
          : importChunks(upload, size, signal);
        uploadIdentity = await receiveStudyUpload(temp, input, size);
        signal?.throwIfAborted();
        update({ ...state, stage: "verifying" });
      }
      let result: Event;
      if (upload && req.digest && isLazyPolicyArchive(temp, req.digest)) {
        if (!policyHost) fail("POLICY_ARCHIVE_NOT_ENABLED");
        // Provisional uploads never reuse a reader of a registered archive.
        const verifier={...policyHost!,readers:undefined,transfer:{signal,track:grant?.track,watchRead:grant?.watchRead}};
        const imported=await authenticatePolicyImport(verifier,temp,req.digest).catch(error=>{
          // The dedicated reader reports a closed pipe after cancellation.
          // Preserve that cause through the scheduler's final acknowledgement.
          signal?.throwIfAborted();
          throw Object.assign(Error("POLICY_IMPORT_INVALID",{cause:error}),{code:"OFFLINE_ARCHIVE_INVALID"});
        });
        if(!uploadIdentity||JSON.stringify(uploadIdentity)!==JSON.stringify(imported.identity))fail("POLICY_PUBLICATION_BINDING");
        signal?.throwIfAborted();
        try { await verifyPriorPolicy(verifier,temp,req.digest,imported.identity); }
        catch(error){ signal?.throwIfAborted(); throw error; }
        importedTransfer=imported;
        result = {stage:"saved",receipt:imported.receipt};
      } else {
        if(upload&&productPolicyOnly)fail("POLICY_IMPORT_REQUIRED");
        const {recovery,...fields}=req;
        const libraryBytes=cpuSpace(workspaceSpace(library),grant?.diskBytes);
        result = await launch({ ...fields, output: temp, work, source, pin,libraryBytes,
          ...(grant&&!upload?{desktopGrant:{memoryBytes:grant.memoryBytes,diskBytes:grant.diskBytes,cpuThreads:grant.cpuThreads}}:{}),
          ...(durable?{freezeDir:sourceDir(originalSource)}:{}),
          ...(recovery?{frozenReceiptSha256:recovery.source.receiptSha256,recoverySha256:recovery.source.recoverySha256}:{})
        }, work, id,durable?raw=>{
          const event=frozenEvent.parse(raw),r=event.receipt;
          if(r.backend!=="cpu"||r.sourceCommit!==source||r.buildSha256!==pin||r.inputSha256!==normalizedInput(req.frame!)||
             event.receiptSha256!==frozenSourceDigest(r))fail("CPU_FROZEN_SOURCE_BINDING");
          if(retained){
            if(retained.source.receiptSha256!==event.receiptSha256||retained.source.recoverySha256!==event.recoverySha256)fail("CPU_FROZEN_SOURCE_BINDING");
          }else{
            retained={id:originalSource,request:settings.parse(req),source:event};
            storeFrozen(retained);
          }
        }:undefined,grant);
      }
      if (upload) {
        signal?.throwIfAborted();
        waiting=undefined;
      }
      if (existsSync(join(work, "cancel"))) fail("cancelled");
      if (result.stage === "plan") {
        if (req.action === "run") fail("可用资源已变化，请重新预检");
        update({ ...state, stage: "planned" });
        return state;
      }
      if (result.stage !== "saved" || req.action === "plan") fail("计算尚未完成");
      if (req.action === "run" || req.action==="resume")
        assertCpuOptionalReceipt({ nativeExport:req.nativeExport,qualityCadence:req.qualityCadence,
          bits:req.bits!,rounds:req.rounds!,target:req.target!,ms:req.ms! }, result.receipt);
      if(req.targetIntent){
        if(!durable||!retained)throw Error("CPU_FROZEN_SOURCE_MISSING");
        const receipt=z.object({targetIntent:storageTargetIntent,targetWitness:z.unknown(),frozenSource:frozenPolicySource,
          frozenSourceSha256:studyDigest,physicalPolicySha256:studyDigest,logicalPolicyBytesConsumed:z.number().int().positive(),
          recoverySha256:studyDigest,manifestSha256:studyDigest,gameId:studyDigest,mode:z.string(),archiveBytes:z.number().int().positive()}).passthrough().parse(result.receipt);
        if(JSON.stringify(receipt.targetIntent)!==JSON.stringify(req.targetIntent)||
           receipt.frozenSourceSha256!==retained.source.receiptSha256||receipt.recoverySha256!==retained.source.recoverySha256||
           receipt.gameId!==receipt.frozenSource.gameId||receipt.mode!==req.mode||
           receipt.physicalPolicySha256!==(receipt.targetWitness as {physicalPolicySha256?:unknown})?.physicalPolicySha256)
          fail("CPU_STORAGE_TARGET_MISMATCH");
        const actual=verifyStorageTargetBinding(req.targetIntent,receipt.frozenSource,receipt.targetWitness,startStreet(req.frame!),receipt.logicalPolicyBytesConsumed);
        result.receipt={...receipt,storageVerification:actual.verification,valueCoverage:actual.valueCoverage,
          ...(actual.layout==="policy-lossless-1"?{analysisProfile:"fixed-policy-lazy/1"}:{})};
      }
      update({ ...state, stage: "publishing" });
      const publishStarted = performance.now();
      const publishedData = () => ({
        ...state.data, ...result.data,
        catalog_publish_s: ((performance.now() - publishStarted) / 1000).toFixed(6),
      });
      if(durable&&retained){
        const receipt=z.object({manifestSha256:studyDigest}).passthrough().parse(result.receipt);
        const validated=publication?publication.verify(receipt):receipt;
        const key=studyDigest.parse(validated.manifestSha256);
        const identity=req.targetIntent?.profile==="policy-lossless-1"
          ? await authenticateFrozenPolicyPublication(policyHost!,temp,validated,false)
          :archivePublicationIdentity(temp);
        catalog.publishGpu(id,{...validated,jobId:id},req.name,identity);
        // Archive is now registered. Keep a durable cleanup-pending marker if
        // safe exact source retirement cannot be completed.
        retained={...retained,publishedStudy:key};
        try{
          storeFrozen(retained);
          const released=await launch({action:"release-source",output:join(library,key+".rls"),work,
            freezeDir:sourceDir(retained.id),frozenReceiptSha256:retained.source.receiptSha256,recoverySha256:retained.source.recoverySha256,digest:key},work);
          if(released.stage==="released"&&z.object({released:z.literal(true)}).passthrough().safeParse(released.result).success)rmSync(recordPath(retained.id));
          else throw Error("CPU_FROZEN_RELEASE_PENDING");
        }catch(error){console.warn("CPU archive saved; source cleanup deferred",error);}
        update({...state,stage:"saved",key,receipt:validated,data:publishedData(),recoverableSource:existsSync(recordPath(retained.id))});
        return state;
      }
      if(importedTransfer){
        const receipt=catalog.publishGpu(id,{...importedTransfer.receipt,jobId:id},req.name,importedTransfer.identity);
        const key=receipt.manifestSha256;
        update({...state,stage:"saved",key,receipt,data:publishedData()});
        return state;
      }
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
    };
    try {
      upload?.once("aborted",disconnected);
      if(upload?.aborted)disconnected();
      if(!platform)return await execute();
      // Keep the planning receipt visible while queued. Import can stop until
      // the last verification completes, never during catalog publication.
      waiting=transfer??new AbortController();
      return await platform.run<Event>({
        kind:upload?"verify":"cpu", priority:owner==="research"?"background":"normal",
        signal:waiting.signal,interruptible:!!upload,
        budget:upload?importBudget(size):quotes.request(req.action,settings.parse(req)),
        outcome:value=>({status:value.stage==="failed"?value.message==="cancelled"?"cancelled":"failed":"succeeded"}),
      },execute);
    } catch (e) {
      if(transfer?.signal.aborted||e instanceof Error&&e.name==="AbortError")e=Error("cancelled");
      if(e instanceof DesktopResourceError)e=Error(resourceMessage(e));
      update({
        ...state,
        stage: "failed",
        failedPhase: state.stage,
        recovery:retained?{id:retained.id,frozenSourceSha256:retained.source.receiptSha256}:undefined,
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
          const timings = cpuTerminalTimings(state.data);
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
      upload?.off("aborted",disconnected);
      waiting=undefined;
      current = "";
      active = false;
      if(upload){
        // A pending authenticated transfer must retain its candidate. Never
        // unlink a substituted path or an upload we did not exclusively own.
        if(uploadIdentity&&!catalog.ownsPublication(id)){
          try{if(JSON.stringify(archivePublicationIdentity(temp))===JSON.stringify(uploadIdentity))rmSync(temp,{force:true});}catch{/* Preserve unrecognized or already published entry. */}
        }
      }else if (!(publication||durable) || !catalog.ownsPublication(id))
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
    assertTarget(params.data,true);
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
      if (result.stage === "failed") {
        if (result.message==="cancelled") fail("导入已取消");
        if (result.message==="STORAGE_SAMPLE_FAILED"||result.message?.startsWith("RESOURCE_LIMIT ")) fail(result.message);
        if (result.failedPhase === "importing")
          fail("导入文件未完整写入，请检查可用空间后重试");
        if (result.message === "导入文件大小或研究库配额超限") fail(result.message);
        if (result.message === importTrashed || result.message === importConflict) fail(result.message);
        if (result.message === "POLICY_IMPORT_REQUIRED") fail("请选择策略档及其配套回执");
        fail("导入失败，请检查配套回执及档案完整性");
      }
      return list();
    }
    req.setEncoding("utf8");
    let text = "";
    for await (const chunk of req) {
      text += chunk.toString("utf8");
      if (text.length > 320000) fail("请求过大");
    }
    const r = JSON.parse(text);
    if (r.action === "capabilities") return { threads: threadLimit, ...features,...(productPolicyOnly?{storageTargets:features.storageTargets?.filter(x=>x==="policy-lossless-1")??[]}: {}) };
    if(r.action==="publication-recovery"){
      try{
        const p=catalog.pendingPublication();
        return p?{id:p.id,manifestSha256:p.manifestSha256,board:p.receipt.board,source:p.receipt.source,
          profile:p.receipt.analysisProfile??null,blocked:!canAuthenticateManagedPolicyPublication(policyHost,p.receipt)}:null;
      }catch{return {blocked:true,reason:"untrusted-publication-journal"};}
    }
    if(r.action==="recover-publication"){
      if(active)fail("已有 CPU 作业在运行");
      const authenticatedHost=policyHost;
      if(!authenticatedHost)throw Error("POLICY_ARCHIVE_NOT_ENABLED");
      const id=z.string().uuid().parse(r.id),manifest=studyDigest.parse(r.manifestSha256);
      const selected=catalog.pendingPublication();
      if(!selected||selected.id!==id||selected.manifestSha256!==manifest)throw Error("PUBLICATION_RECOVERY_STALE");
      if(!canAuthenticateManagedPolicyPublication(authenticatedHost,selected.receipt))throw Error("POLICY_PUBLICATION_BINDING");
      active=true;
      try{
        const recovered=await catalog.recoverAuthenticatedPublication(async p=>{
          if(p.id!==id||p.manifestSha256!==manifest)throw Error("PUBLICATION_RECOVERY_STALE");
          const identity=await authenticateManagedPolicyPublication(authenticatedHost,p.archive,p.receipt);
          if(p.receipt.publicationOrigin==="policy-import/1")
            await verifyPriorPolicy(authenticatedHost,p.archive,manifest,identity);
          return identity;
        });
        if(!recovered||recovered.manifestSha256!==manifest)throw Error("PUBLICATION_RECOVERY_STALE");
        return {study:recovered.manifestSha256};
      }finally{active=false;}
    }
    if(r.action==="frozen-sources")return frozenList();
    if(r.action==="resume-frozen"){
      if(active)fail("已有 CPU 作业在运行");
      catalog.ensureWritable();
      const retained=readFrozen(z.string().uuid().parse(r.id));
      const params=settings.parse(retained.request);
      assertCpuJobOptions(features,params);assertTarget(params,true);
      const already=catalog.list().entries.find(e=>e.receipt.frozenSourceSha256===retained.source.receiptSha256);
      const unverifiable="已登记的策略档无法通过校验，请重新导入同一档案。原冻结策略已保留";
      if(retained.publishedStudy&&retained.publishedStudy!==already?.receipt.manifestSha256)fail(unverifiable);
      // A catalog commit can precede the cleanup marker; only the identical
      // authenticated policy target is evidence of a completed publication.
      if(already){
        if(already.trash)fail(importTrashed);
        assertRecoveredCpuPolicyTarget(already.receipt,retained.source.receipt.gameId,retained.source.receiptSha256,params.targetIntent);
        const key=already.receipt.manifestSha256,registered=catalog.find(key);
        if(!policyHost||!registered||!already.available||
           already.receipt.recoverySha256!==retained.source.recoverySha256||
           !isDeepStrictEqual(already.receipt.frozenSource,retained.source.receipt))
          throw Error(unverifiable);
        active=true;
        try{
          const verified=await authenticateFrozenPolicyPublication(policyHost,registered.archive,already.receipt,true)
            .catch(()=>fail(unverifiable));
          catalog.ensureWritable();
          if(!isDeepStrictEqual(catalog.registeredReceipt(key),already.receipt)||
             !isDeepStrictEqual(archivePublicationIdentity(registered.archive),verified)||
             !isDeepStrictEqual(readFrozen(retained.id),retained))fail(unverifiable);
          storeFrozen({...retained,publishedStudy:key});
        }finally{active=false;}
        fail("CPU_FROZEN_ALREADY_PUBLISHED");
      }
      void job({...params,action:"resume",recovery:retained}).catch(()=>console.warn("CPU source resume failed"));
      return state;
    }
    if (r.action === "list") {
      if (r.ifRevision === catalog.revision()) return null;
      const result = list();
      // Shelf refresh polls carry ifRevision. Only an explicit open with
      // a usable, non-trashed policy may launch speculative imports.
      if (!active && r.ifRevision === undefined && result.entries.some(row =>
        row.available && !row.trash && row.receipt.analysisProfile === "fixed-policy-lazy/1" &&
        row.receipt.sourceKind !== "locked-river-window/1"))
        readers?.prepare();
      return result;
    }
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
      assertTarget(params,true);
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
    if(r.action==="export"){
      if(active)fail("已有 CPU 作业在运行");
      const host=policyHost;
      if(!host)throw Error("POLICY_ARCHIVE_NOT_ENABLED");
      active = true;
      exporting = new AbortController();
      try {
        return await exportManagedPolicy(catalog, studyDigest.parse(r.key), host, platform, exporting.signal);
      } finally {
        exporting = undefined;
        active = false;
      }
    }
    const result=catalog.manage(r);
    return "entries" in result?list(result):result;
  }
  return {
    request,
    threadLimit,
    research,
    researchProgress(jobId: string) {
      if (!active || exporting || state.id !== jobId) return undefined;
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
    ...({features} as {readonly features?:Readonly<CpuOptionalFeatures>}),
    solveSource: pin, // verified manifest and native CPU handshake above
    lockSource: legacyLockSource,
    ...(policyLockSource?{policyLockSource}:{}),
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
      if(!active || gpuWriting || exporting || state.owner!=="desktop" || state.id!==id) return false;
      cancel();
      return true;
    },
    cancel,
    async close() {
      exporting?.abort();
      cancel();
      await host.valueCache?.close();
      while (active || reading)
        await new Promise((resolve) => setTimeout(resolve, 100));
    },
    find: catalog.find,
  };
}
