import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { lockLimitDetail, lockLimitText, lockUnit, type LockLimitDetail, type LockLimitStage } from "../../contracts/solver/lock-budget.ts";

const M=2**20;
function failure(message:string,limitDetail?:LockLimitDetail) {
  return Object.assign(Error(message),{code:"RESOURCE_LIMIT" as const,...(limitDetail?{limitDetail}:{})});
}
export function lockLimit(stage:LockLimitStage,required:number|null,limit:number|null,partial=false) {
  const detail=lockLimitDetail.parse({stage,unit:lockUnit(stage),required,limit,...(partial?{partial:true}:{})});
  return failure(lockLimitText(detail,false),detail);
}
export function lockWorkerFailure(reply: {error?:unknown; code?:unknown; limitDetail?:unknown}) {
  const detail=lockLimitDetail.safeParse(reply.limitDetail);
  if(detail.success)return failure(lockLimitText(detail.data,false),detail.data);
  if(reply.error==="host-sample"||reply.error==="allocation")return lockLimit(reply.error,null,null);
  return failure("锁定受资源限制。当前计算模块未报告具体限额，请检查可用资源和观察窗口。");
}
export function publicLockDetail(error:unknown) {
  if(!(error instanceof Error)||!("code" in error)||error.code!=="RESOURCE_LIMIT"||!("limitDetail" in error))return {};
  const detail=lockLimitDetail.safeParse(error.limitDetail);
  return detail.success?{limitDetail:detail.data}:{};
}

// The preliminary read informs scheduling only. The worker reopens and
// authenticates the manifest and all referenced archive chunks itself.
export function policyReaderMinimum(file:string) {
  const fd=openSync(file,"r");
  try {
    const size=fstatSync(fd).size;
    const footer=Buffer.alloc(16);
    if(size>=56 && Number.isSafeInteger(size) && readSync(fd,footer,0,16,size-16)===16 &&
       footer.subarray(8).equals(Buffer.from("RLSTUDY3"))){
      const index=Number(footer.readBigUInt64LE());
      if(index>0 && index<=Math.min(size-56,64*M))return 256*M+16*index;
    }
    throw Object.assign(Error("参考档索引不完整，请重新核对原档。"),{code:"LOCK_INVALID"});
  } finally { closeSync(fd); }
}

export type LockGrant={memoryBytes:number;cpuThreads:number;diskBytes?:number;track?:(pid:number|undefined)=>void};
// Structural subset of DesktopPlatform.run. No secondary scheduler or
// reservation store. One admission ends after the domain operation returns.
export interface LockPlatform {
  run<T>(
    plan:{kind:"node-lock";priority:"normal"|"background";signal:AbortSignal;interruptible:true;
      budget:{minBytes:number;maxBytes?:number;diskBytes?:number}},
    action:(admitted:AbortSignal,grant:LockGrant)=>Promise<T>,
  ):Promise<T>;
}
type Admission={
  signal:AbortSignal;available:()=>number;platform?:LockPlatform;
  floor:number;peak?:number;diskBytes?:number;ceiling?:number;execution?:boolean;
};

const resourceStages=new Set<string>(["ram","commit","process-commit","job-commit","reservation","ceiling","disk","vram","cpu"]);
function translate(error:unknown) {
  if(error instanceof Error && "code" in error && error.code==="STORAGE_SAMPLE_FAILED")
    return lockLimit("disk-sample",null,null);
  if(error instanceof Error && "code" in error && error.code==="RESOURCE_LIMIT" && "resource" in error){
    const e=error as Error & {resource:unknown;required?:unknown;available?:unknown};
    if(e.resource==="sample")return lockLimit("host-sample",null,null);
    if(typeof e.resource==="string"&&resourceStages.has(e.resource)&&typeof e.required==="number"&&
       typeof e.available==="number"&&Number.isSafeInteger(e.required)&&Number.isSafeInteger(e.available)&&
       e.required>e.available&&e.available>=0)
      return lockLimit(e.resource as LockLimitStage,e.required,e.available);
    return failure("调度器未能核实资源授权。请检查资源监测状态。");
  }
  if(error instanceof Error && "code" in error && error.code==="PLATFORM_UNAVAILABLE")
    return Object.assign(Error("桌面资源调度暂不可用，本次未继续计算。请检查桌面运行状态。"),{code:"WORKER_ERROR"});
  return error;
}

export async function admitLock<T>(options:Admission,action:(signal:AbortSignal,grant:LockGrant)=>Promise<T>){
  const {signal,available,platform,floor,peak,diskBytes,execution,ceiling}=options;
  signal.throwIfAborted();
  const minBytes=peak??floor;
  const maxBytes=ceiling===undefined?peak:Math.min(peak??ceiling,ceiling);
  if((diskBytes!==undefined&&(!Number.isSafeInteger(diskBytes)||diskBytes<=0))||!Number.isSafeInteger(floor)||floor<1||!Number.isSafeInteger(minBytes)||minBytes<floor||
    (maxBytes!==undefined&&(!Number.isSafeInteger(maxBytes)||maxBytes<1)))
    throw failure("锁定预算无效，请重新预览。");
  if(maxBytes!==undefined&&minBytes>maxBytes)throw lockLimit("ceiling",minBytes,maxBytes);
  if(platform){
    try{
      return await platform.run({kind:"node-lock",priority:execution?"background":"normal",signal,
        interruptible:true,budget:{minBytes,...(maxBytes===undefined?{}:{maxBytes}),...(diskBytes===undefined?{}:{diskBytes})}},
        async(admitted,grant)=>{
          admitted.throwIfAborted();
          if(!Number.isSafeInteger(grant?.memoryBytes)||grant.memoryBytes<minBytes||
             (diskBytes!==undefined&&(!Number.isSafeInteger(grant.diskBytes)||(grant.diskBytes??0)<diskBytes))||
             (maxBytes!==undefined&&grant.memoryBytes>maxBytes))
            throw failure("未收到有效的桌面资源授权，本次未执行。");
          try{return await action(admitted,grant);}
          catch(error){admitted.throwIfAborted();throw error;}
        });
    }catch(error){throw translate(error);}
  }
  // No platform is configured on the standalone host. This branch must
  // never run after a grant is refused or a platform connection is lost.
  let free:number;
  try { free=available(); } catch { throw lockLimit("host-sample",null,null); }
  if(!Number.isSafeInteger(free)||free<0)throw lockLimit("host-sample",null,null);
  const room=Math.max(0,free-Math.max(768*M,Math.ceil(free/8)));
  if(room<minBytes)throw lockLimit("ram",minBytes,room);
  return await action(signal,{memoryBytes:Math.min(room,maxBytes??room),cpuThreads:1,...(diskBytes===undefined?{}:{diskBytes})});
}

export function checkLockPeak(cost:{estimatedBytes:number;estimatedReaderBytes:number},grant:LockGrant) {
  const total=cost.estimatedBytes+cost.estimatedReaderBytes;
  if(!Number.isSafeInteger(total)||total<=0)throw failure("求解器报告的工作集大小无效。");
  if(total>grant.memoryBytes)throw lockLimit("ceiling",total,grant.memoryBytes);
  return total;
}
