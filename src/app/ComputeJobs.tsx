import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {computeJobPath,computeJobsReply,type ComputeJob} from "../../contracts/compute-jobs";
import { useProductLocale } from "../i18n/product-locale";
import { setupDiagnostic } from "../i18n/study-setup";
import { reasons,stages } from "../modules/analysis/cpu-adapter";
import { CpuArchiveProgress } from "../modules/analysis/CpuArchiveProgress";
import { url } from "../modules/analysis/study-file-info";
import { residentJobDiagnostic } from "../modules/analysis/gpu-adapter";
import { Board } from "../shared/ui";
import "./compute-jobs.css";
import {ActivityProvider, DesktopViews, useDesktopActivity} from "./DesktopActivity";
import { activeTask } from "./desktop-status";

const text={
  en:{title:"Computations",running:"Running",saved:"Saved",cancelled:"Cancelled",failed:"Failed",interrupted:"Interrupted",recovery:"Recovery available",empty:"No recent computations.",close:"Close computations",cancel:"Cancel",cancelWaiting:"Cancellation requested",open:"Open result",openPolicy:"Open retained strategy",identity:"Frozen input",pot:"Pot",stack:"Stack",source:"Source",nodes:"Nodes",unknown:"Connection unavailable. Last status is not live.",restart:"The previous runtime stopped. Its training cannot be resumed; check the study library for any completed or recoverable files.",library:"Open study library",recorded:"Elapsed",more:"Local computations",runningNote:"This job continues while you work elsewhere.",lost:"No valid terminal result was received.",recoveryNote:"GPU training finished. The source strategy remains available; conversion or registration did not complete.",openFailed:"The study was registered, but its first open failed. Try opening it again.",gpuPreflight:"Checking the tree and VRAM",gpuPrepare:"Preparing GPU",gpuTrain:"Training",gpuSave:"Saving",gpuVerify:"Verifying",gpuAudit:"Auditing archive",gpuRecover:"Recovering strategy",gpuOpen:"Opening study",gpuEvaluate:"Encoding archive"},
  "zh-CN":{title:"计算任务",running:"计算中",saved:"已保存",cancelled:"已取消",failed:"未完成",interrupted:"已中断",recovery:"可恢复",empty:"暂无最近的计算任务。",close:"关闭计算任务",cancel:"取消",cancelWaiting:"已请求取消",open:"打开结果",openPolicy:"打开已保留策略",identity:"冻结输入",pot:"底池",stack:"有效后手",source:"原始策略",nodes:"节点",unknown:"连接已断开，上次状态不是实时状态。",restart:"上次运行时已停止，不能恢复训练；请检查研究库是否有已经完成或可恢复的文件。",library:"打开研究库",recorded:"用时",more:"本机计算任务",runningNote:"切换到其他界面也会继续计算。",lost:"未收到有效的结束回执。",recoveryNote:"GPU 训练已完成，原始策略仍可用；转存或登记未完成。",openFailed:"研究档已登记，但首次打开失败。可以再次打开。",gpuPreflight:"检查行动树与显存",gpuPrepare:"准备 GPU",gpuTrain:"训练策略",gpuSave:"保存策略",gpuVerify:"校验",gpuAudit:"校验存档",gpuRecover:"恢复策略",gpuOpen:"打开研究档",gpuEvaluate:"正在转存研究档"},
} as const;
type State={jobs:ComputeJob[];available:boolean;online:boolean;refresh:()=>void;cancel:(id:string)=>Promise<void>};
const Context=createContext<State|undefined>(undefined);
export const useDesktopComputeJobs=()=>useContext(Context);
const showEvent="asksolver:show-computations";
export function showComputations(){window.dispatchEvent(new Event(showEvent));}
export const requestComputeRefresh=()=>window.dispatchEvent(new Event("asksolver-compute-refresh"));
async function fetchJobs(op:{op:"list"}|{op:"cancel";id:string}){
  const response=await fetch("/api/analysis/session",{cache:"no-store",signal:AbortSignal.timeout(5000)});
  if(!response.ok) throw Error();
  const session=await response.json();
  if(!session.desktopComputeJobs) return undefined;
  const result=await fetch(computeJobPath,{method:"POST",signal:AbortSignal.timeout(5000),
    headers:{"Content-Type":"application/json","X-Riverline-Session":session.token},body:JSON.stringify(op)});
  if(!result.ok)throw Error();
  return computeJobsReply.parse(await result.json()).jobs;
}
export function ComputeJobsProvider({children}:{children:ReactNode}) {
  const [jobs,setJobs]=useState<ComputeJob[]>([]),[online,setOnline]=useState(false),[available,setAvailable]=useState(false);
  const requestRef=useRef(0), interval=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  function refresh(){window.dispatchEvent(new Event("asksolver-compute-refresh"));}
  useEffect(()=>{
    let live=true;
    async function poll(){
      if(interval.current)clearTimeout(interval.current);
      const serial=++requestRef.current;
      let nextDelay=2200;
      try{
        const rows=await fetchJobs({op:"list"});
        if(!live||serial!==requestRef.current)return;
        setAvailable(rows!==undefined);setOnline(true);setJobs(rows??[]);
        if(rows?.some(j=>j.status==="running"))nextDelay=750;
        else if(rows===undefined)nextDelay=30000;
      }catch{
        if(live&&serial===requestRef.current)setOnline(false);
      }finally{
        if(live&&serial===requestRef.current)interval.current=setTimeout(()=>void poll(),nextDelay);
      }
    }
    const wake=()=>void poll();
    window.addEventListener("asksolver-compute-refresh",wake);
    window.addEventListener("focus",wake);
    void poll();
    return ()=>{live=false;clearTimeout(interval.current);window.removeEventListener("asksolver-compute-refresh",wake);window.removeEventListener("focus",wake);};
  },[]);
  async function cancel(id:string){
    try{
      await fetchJobs({op:"cancel",id});
    }finally{refresh();}
  }
  return <Context.Provider value={{jobs,available,online,refresh,cancel}}><ActivityProvider enabled={available}>{children}</ActivityProvider></Context.Provider>;
}
function elapsed(job:ComputeJob,now:number,online:boolean){
  const end=job.status==="running"&&online?now:job.updatedAt;
  const seconds=Math.max(0,Math.floor((end-job.startedAt)/1000));
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,"0")).join(":");
}
function phase(job:ComputeJob,t:typeof text.en|typeof text["zh-CN"]){
  if(job.engine==="cpu") return setupDiagnostic(stages[job.phase]??job.phase);
  const key=("gpu"+job.phase[0]?.toUpperCase()+job.phase.slice(1)) as keyof typeof t;
  return t[key]??job.phase;
}
export function ComputeJobEntry({beforeOpen}:{beforeOpen:()=>void}){
  const state=useDesktopComputeJobs();
  const activity=useDesktopActivity();
  const {locale}=useProductLocale(), t=text[locale];
  const [open,setOpen]=useState(false),[now,setNow]=useState(Date.now());
  const ref=useRef<HTMLButtonElement>(null);
  const [requested,setRequested]=useState<string>();
  const [cancelError,setCancelError]=useState(false);
  useEffect(()=>{
    if(!state?.available)return;
    const show=()=>{setOpen(true);setNow(Date.now());requestComputeRefresh();ref.current?.focus();};
    window.addEventListener(showEvent,show);
    return ()=>window.removeEventListener(showEvent,show);
  },[state?.available]);
  useEffect(()=>{
    if(!open)return;
    const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);ref.current?.focus();}};
    window.addEventListener("keydown",onKey); const timer=setInterval(()=>setNow(Date.now()),500);
    return ()=>{clearInterval(timer);window.removeEventListener("keydown",onKey);};
  },[open]);
  if(!state?.available)return null;
  const solver=state.online?state.jobs.filter(j=>j.status==="running"):[];
  const count=solver.length+(activity?.online?activity.snapshot.tasks.filter(task=>activeTask(task)&&!solver.some(job=>job.engine===task.kind)).length:0);
  function openOutput(job:ComputeJob){
    beforeOpen();
    const result=job.output;
    // Forward only exact authenticated identities produced by the runtime.
    if(result) location.assign(result.kind==="study"?url(result.key):"/solver/real#gpu="+result.id+"."+result.manifest);
    else location.assign("/solver/real?library=1");
  }
  return <div className="as-compute">
    <button ref={ref} type="button" className="as-compute-trigger" aria-label={t.more} aria-expanded={open} data-active={count>0} onClick={()=>{setOpen(!open);setNow(Date.now());state.refresh();}}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 12h6m-3-3v6"/></svg>
      <span>{count? t.running+" "+count:t.title}</span>
    </button>
    {open&&<section className="as-compute-panel" role="region" aria-label={t.title}>
      <header><h2>{t.title}</h2><button type="button" aria-label={t.close} onClick={()=>{setOpen(false);ref.current?.focus();}}>×</button></header>
      {!state.online&&<p role="status" className="compute-muted">{t.unknown}</p>}
      {cancelError&&<p role="alert">{t.unknown}</p>}
      <DesktopViews beforeOpen={beforeOpen} empty={!state.jobs.length&&<p className="compute-muted">{t.empty}</p>}>
      <div className="as-compute-items">{state.jobs.map(job=>{
        const live=job.status==="running"&&state.online;
        const writing=job.phase==="saving"||job.phase==="evaluate";
        const training=job.engine==="gpu"?job.phase==="train":["running","iteration","quality","check"].includes(job.phase);
        const value=writing?job.done:training?job.rounds:undefined, total=writing?job.total:training?job.limit:undefined;
        return <article className="as-compute-item" key={job.id} data-job-id={job.id} data-job-status={job.status}>
          <div className="as-compute-line"><strong>{job.engine.toUpperCase()} · {job.storage.toUpperCase()} {job.name&&"· "+job.name}</strong><b>{!state.online&&job.status==="running"?"—":t[job.status]}</b></div>
          {job.board&&<Board cards={job.board} small/>}
          <small>{job.pot!==undefined&&job.stack!==undefined&&<>{t.pot} {job.pot/100} bb · {t.stack} {job.stack/100} bb · </>}{t.identity} <code title={job.inputSha256}>{job.inputSha256.slice(0,10)}</code> · <code title={job.id}>{job.id.slice(0,8)}</code></small>
          {(job.nodes!==undefined||job.source)&&<small>{job.nodes!==undefined&&<>{t.nodes} {job.nodes.toLocaleString()}{job.source?" · ":""}</>}{job.source&&<>{t.source} <code title={job.source.manifest}>{job.source.manifest.slice(0,10)}</code></>}</small>}
          <div className="as-compute-line"><span>{phase(job,t)}</span><span>{t.recorded} {elapsed(job,now,state.online)}</span></div>
          {job.saveProgress&&job.phase==="saving"?<CpuArchiveProgress progress={job.saveProgress} stopped={!live}/>:
          live&&<><progress aria-label={phase(job,t)} max={total||undefined} value={value!==undefined&&total!==undefined&&value<=total?value:undefined}/>{value!==undefined&&total!==undefined&&<small>{value} / {total}</small>}</>}
          {live&&<small>{t.runningNote}</small>}
          {job.status==="interrupted"&&<p>{t.restart}</p>}
          {job.status==="recovery"&&<p>{t.recoveryNote}{job.reason&&/^CUDA_[A-Z_]+$/.test(job.reason)?" "+setupDiagnostic(residentJobDiagnostic(job.reason)):""}</p>}
          {job.reason==="registered-open-failed"&&<p>{t.openFailed}</p>}
          {job.reason&&["failed","cancelled"].includes(job.status)&&<p role="status">{job.engine==="gpu"?setupDiagnostic(residentJobDiagnostic(job.reason)):setupDiagnostic(reasons[job.reason]??job.reason)} <code>{/^[A-Z_]+$/.test(job.reason)?job.reason:""}</code></p>}
          <div className="as-compute-actions">{job.status==="running"&&job.cancelRequested&&<span>{t.cancelWaiting}</span>}
            {live&&job.canCancel&&!job.cancelRequested&&<button disabled={requested===job.id} onClick={()=>{setCancelError(false);setRequested(job.id);void state.cancel(job.id).catch(()=>setCancelError(true)).finally(()=>setRequested(undefined));}}>{t.cancel}</button>}
            {job.output&&<button onClick={()=>openOutput(job)}>{job.status==="recovery"?t.openPolicy:t.open}</button>}
            {!job.output&&["failed","interrupted","recovery"].includes(job.status)&&<button onClick={()=>openOutput(job)}>{t.library}</button>}
          </div>
        </article>;
      })}</div>
      </DesktopViews>
    </section>}
  </div>;
}
