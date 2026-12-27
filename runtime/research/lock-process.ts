import { spawn } from "node:child_process";
import { lockLimit, type LockGrant } from "./lock-budget.ts";
import { problem } from "./observe.ts";

const requestLimit=128*1024;
const outputLimit=1024*1024;
export function checkLockBody(body:string){
  const bytes=Buffer.byteLength(body);
  if(bytes>requestLimit)throw lockLimit("request",bytes,requestLimit);
}
export function lockProcess(python:string,args:string[],body:string,signal:AbortSignal,grant:LockGrant,solve:boolean){
  signal.throwIfAborted();
  checkLockBody(body);
  return new Promise<{raw:string;code:number}>((accept,reject)=>{
    const child=spawn(python,["-I","-B","-X","utf8","-c",...args],{
      windowsHide:true,stdio:"pipe",env:{...process.env,OPENBLAS_NUM_THREADS:"1"},
    });
    const idle=solve?120_000:30_000;
    const chunks:Buffer[]=[];
    let size=0,progress="",sequence=0,last=performance.now();
    let stopped:Error|undefined;
    function stop(){child.kill();}
    function fail(error:Error){
      if(stopped)return;
      stopped=error;
      stop();
    }
    // Only monotonically advancing, worker-owned progress can renew the
    // original deadline. Arbitrary stderr output does not extend a job.
    const timer=setTimeout(()=>{
      const elapsed=Math.max(idle,Math.ceil(performance.now()-last));
      fail(lockLimit("deadline",elapsed,idle,true));
    },idle);
    signal.addEventListener("abort",stop,{once:true});
    child.stdout.on("data",(data:Buffer)=>{
      if(stopped)return;
      size+=data.length;
      if(size>outputLimit)return fail(lockLimit("output",size,outputLimit,true));
      chunks.push(data);
    });
    child.stderr.setEncoding("ascii").on("data",part=>{
      if(stopped)return;
      const lines=(progress+part).split(/\r?\n/);
      const partial=lines.pop()??"";
      progress=partial.length>40?"":partial;
      for(const line of lines){
        const n=/^lock-progress\/1 ([1-9][0-9]{0,7})$/.exec(line);
        if(n&&Number(n[1])>sequence){
          sequence=Number(n[1]);
          last=performance.now();timer.refresh();
        }
      }
    });
    child.stdin.once("error",()=>{});
    child.once("error",()=>fail(problem("WORKER_ERROR","无法启动 CPU 研究进程，请检查已安装的求解组件。")));
    child.once("close",code=>{
      clearTimeout(timer);
      signal.removeEventListener("abort",stop);
      if(signal.aborted)return reject(signal.reason);
      if(stopped)return reject(stopped);
      if(code!==0&&code!==1)return reject(problem("WORKER_ERROR","CPU 研究进程异常退出，请核对求解组件与系统状态。"));
      accept({raw:Buffer.concat(chunks,size).toString("utf8"),code});
    });
    if(signal.aborted)return stop();
    try { grant.track?.(child.pid); }
    catch { return fail(problem("WORKER_ERROR","未能绑定研究进程的桌面授权。")); }
    child.stdin.end(body,"utf8");
  });
}
