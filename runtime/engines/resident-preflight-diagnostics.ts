import { basename, join } from "node:path";
import { mkdirSync } from "node:fs";
import { write } from "../analysis/managed-studies.ts";

type Reply = Record<string, unknown>;
type Child = {stdout?: unknown; stderr?: unknown; code?: unknown; killed?: unknown; signal?: unknown};
const protocol = "riverline-cuda-worker/1";
const workerCode = /^[a-z-]{1,64}$/;
const productCode = /^CUDA_[A-Z_]+$/;
const numberFields = ["publicNodes","estimatedGpuBufferBytes","residentTableBytes","residentAverageBytes",
  "fp32TableBytes","runtimeMarginBytes","availableBytes","limitBytes","reserveBytes"] as const;
function numbers(raw: unknown, fields: readonly string[]) {
  const result: Record<string, number> = {};
  if (raw && typeof raw === "object") for (const key of fields) {
    const value = (raw as Reply)[key];
    if (typeof value === "number" && Number.isSafeInteger(value)) result[key] = value;
  }
  return result;
}
function parsed(stdout: unknown): Reply | undefined {
  if (typeof stdout !== "string") return;
  try {
    const raw = JSON.parse(stdout);
    if (raw?.protocol === protocol && typeof raw.ok === "boolean") return raw;
  } catch { /* Invalid or truncated child output. */ }
}
// Never persist arbitrary worker text, CLI args or raw stderr. Preserve only
// audited error signatures and traceback source basename/line numbers. The
// process can echo user ranges, filenames, credentials or local paths.
// Keep Python module names on an explicit allowlist. An arbitrary import
// error can contain a private package name or a path supplied by the caller.
export function missingWorkerModule(message: unknown) {
  if (typeof message !== "string") return;
  const match = /^(?:ModuleNotFoundError: )?No module named ['"]([^'"\r\n]+)['"](?:; .*)?$/m.exec(message.slice(-8192));
  if (!match) return;
  return /^(?:study(?:\.(?:gpu_policy_frozen|gpu_frozen|frozen_source|storage_target|policy_archive|direct_full|capacity))?|packed_native|worker|numpy)$/.test(match[1])
    ? match[1] : "other";
}
function signature(message:unknown) {
  if (typeof message !== "string") return undefined;
  // CUDA driver wrapper reports a fixed API name and numeric CUresult.
  const driver=/^(cu(?:Init|DeviceGet|DevicePrimaryCtxRetain|CtxSetCurrent|MemGetInfo_v2|DeviceGetUuid_v2|DeviceGetUuid|DeviceGetAttribute)) returned ([0-9]{1,5})$/.exec(message.trim());
  if(driver)return driver[0];
  const known = ["GPU quality target missed","host commit","disk","byte limit",
    "deadline exceeded","out of memory","CUDA_ERROR_OUT_OF_MEMORY",
    "CUDA_ERROR_NO_DEVICE","CUDA_ERROR_INVALID_DEVICE","CUDA_ERROR_NOT_SUPPORTED",
    "CUDA_ERROR_UNKNOWN","NVML","WDDM","no WDDM samples","PDH","host stats","native library","layout",
    "No module named","DLL load failed","permission denied","Access is denied"];
  return known.find(x=>message.toLowerCase().includes(x.toLowerCase()));
}
function stderrEvidence(stderr: unknown) {
  if (typeof stderr !== "string") return [];
  return stderr.slice(-8192).split(/\r?\n/).slice(-30).flatMap(line=>{
    const frame=/^\s*File "([^"]+)", line ([0-9]{1,7})/.exec(line);
    if(frame) {
      const file=basename(frame[1].replaceAll("\\","/"));
      return /^(worker|game|resident_layout|monitor|driver|direct_full|physical|stream_eval|codec|build|audit|training|e6m9|reader|discount|river_fast|export_fast)\.py$/.test(file)?[file+":"+frame[2]]:[];
    }
    const kind=/^\s*(TimeoutError|MemoryError|RuntimeError|ValueError|OSError|ImportError|ModuleNotFoundError|PermissionError|FileNotFoundError|OverflowError):/.exec(line);
    const known=signature(line);
    return kind||known?[[kind?.[1],known].filter(Boolean).join(": ")]:[];
  }).slice(-12);
}

export class PreflightTrace {
  private readonly started = Date.now();
  private probes: object[] = [];
  private pending?: {operation:string; direct:boolean; started:number; budgetSeconds:number; studyRuntimeVerified?:true};
  private state = "preparing";
  private failure?: string;
  private result?: object;
  constructor(private readonly folder:string, private readonly context:{
    operation:"estimate"|"solve-admission"; inputSha256:string; buildSha256:string;
    sourceCommit?:string; full:boolean; timeoutSeconds:number; solveTimeoutSeconds?:number; capBytes:number; rounds:number;
  }) {}
  private persist() {
    try {
      mkdirSync(this.folder,{recursive:true});
      write(join(this.folder,"last-gpu-preflight.json"),{
        schema:"asksolver-gpu-preflight/1", ...this.context,
        startedAt:new Date(this.started).toISOString(), elapsedMs:Date.now()-this.started,
        state:this.state, failure:this.failure, pending:this.pending, probes:this.probes,
        result:this.result,
      });
    } catch { /* Evidence I/O must not change admission result or allow training. */ }
  }
  begin(operation:string,direct:boolean,budgetSeconds=this.context.timeoutSeconds) {
    this.state="probing";this.pending={operation,direct,started:Date.now(),budgetSeconds};this.persist();
  }
  studyVerified() {
    if (this.pending?.direct) this.pending.studyRuntimeVerified = true;
  }
  record(raw:Reply|undefined, child:Child, classification:string, outcome:string) {
    const known=raw&&typeof raw.code==="string"&&workerCode.test(raw.code)?raw.code:undefined;
    const errorCode=typeof child.code==="number"?child.code:
      typeof child.code==="string"&&/^(?:E[A-Z0-9_]{1,30}|ERR_CHILD_PROCESS_STDIO_MAXBUFFER|ABORT_ERR)$/.test(child.code)?child.code:undefined;
    const missingModule = classification === "CUDA_EVAL_UNAVAILABLE"
      ? missingWorkerModule(raw?.message) ?? missingWorkerModule(child.stderr) : undefined;
    this.probes.push({
      ...this.pending,elapsedMs:this.pending?Date.now()-this.pending.started:undefined,
      outcome,classification,workerCode:known,workerReason:missingModule ? "No module named" : signature(raw?.message),
      ...(missingModule ? { missingModule, action: "repair-installation" } : {}),
      exitCode:errorCode, killed:child.killed===true, signal:child.signal==="SIGTERM"||child.signal==="SIGKILL"?child.signal:undefined,
      stderrTail:stderrEvidence(child.stderr), measured:numbers(raw,numberFields),
      device:numbers(raw?.device,["cudaFreeBytes","nvmlFreeBytes"]),
      fullPlan:numbers(raw?.fullPlan,["archiveBytes","reserveBytes","taskBytes"]),
      hostAvailable:numbers(raw?.hostAvailable,["commit","ram"]),
    });
    this.probes=this.probes.slice(-4);this.pending=undefined;this.persist();
  }
  finish(supported:boolean,result?:object) {
    this.state=supported?"accepted":"resource-rejected";this.result=result;this.persist();
  }
  fail(error:unknown) {
    this.state="failed";
    this.failure=error instanceof Error&&error.name==="AbortError"?"CUDA_CANCELLED":
      error instanceof Error&&productCode.test(error.message)?error.message:"CUDA_PREFLIGHT_REJECTED";
    this.persist();
  }
}

// Called only for plan/preflight; never for solve, reading or archive saving.
// The accepted OOM reply stays a measured admission result, not an exception.
export function remainingPreflightSeconds(deadline:number,now=performance.now()) {
  const remaining=deadline-now;
  if(remaining<=0)throw Error("CUDA_PREFLIGHT_TIMEOUT");
  return Math.ceil(remaining/1000);
}

export async function preflightReply(promise:Promise<{stdout:string;stderr:string}>,trace:PreflightTrace):Promise<Reply> {
  let child:Child;let exited=false;
  try { child=await promise; } catch(error) {child=(error??{}) as Child;exited=true;}
  const reply=parsed(child.stdout);
  const code=reply?.code;
  const message=signature(reply?.message);
  let classification="CUDA_PREFLIGHT_EXIT";
  if(child.code==="ABORT_ERR") classification="CUDA_CANCELLED";
  else if(reply?.ok===false) {
    if(code==="gpu-out-of-memory") classification="CUDA_OVER_BUDGET";
    else if(code==="timeout")classification="CUDA_PREFLIGHT_TIMEOUT";
    else if(code==="cancelled")classification="CUDA_CANCELLED";
    else if(missingWorkerModule(reply.message))classification="CUDA_EVAL_UNAVAILABLE";
    else if(message==="host commit")classification="CUDA_FULL_MEMORY";
    else if(message==="disk"||message==="byte limit")classification="CUDA_FULL_DISK";
    else if(message&&(message.startsWith("cu")||message.startsWith("CUDA_ERROR_")||
      ["PDH","NVML","WDDM","no WDDM samples","DLL load failed"].includes(message)))
      classification="CUDA_PREFLIGHT_DEVICE_ERROR";
    else classification="CUDA_PREFLIGHT_WORKER_REJECTED";
  } else if(child.code==="ERR_CHILD_PROCESS_STDIO_MAXBUFFER") classification="CUDA_PREFLIGHT_BAD_REPLY";
  else if(child.killed===true&&child.signal==="SIGTERM") {
    classification="CUDA_PREFLIGHT_WATCHDOG";
  } else if(exited && !reply && missingWorkerModule(child.stderr)) classification="CUDA_EVAL_UNAVAILABLE";
  else if(!exited||(typeof child.stdout==="string"&&child.stdout.trim().length>0)) classification="CUDA_PREFLIGHT_BAD_REPLY";
  const accepted=child.code!=="ABORT_ERR"&&((reply?.ok===true&&!exited)|| (reply?.ok===false&&code==="gpu-out-of-memory"));
  trace.record(reply,child,accepted&&reply?.ok===true?"CUDA_PREFLIGHT_OK":classification,accepted?"reply":"failure");
  if(!accepted)throw Error(classification);
  return reply!;
}
