import { useEffect, useState } from "react";
import { z } from "zod";
import { useProductLocale } from "../../i18n/product-locale";
import { call } from "./compact-api";
import { connectAnalysis } from "./client";
import { residentRequest, ResidentRequestError } from "./gpu-adapter";
import { requestComputeRefresh } from "../../app/ComputeJobs";
import { Board } from "../../shared/ui";
import "./study-recovery-shelf.css";

import { inspectRecoveryCatalog, canRestoreCpu, canRestoreGpu, canRestorePublication, published, cpuJobSchema, type CpuRecovery, type GpuRecovery, type Catalog } from "./study-recovery-contract";
export function StudyRecoveryShelf({cpuEnabled,disabled,refreshLibrary,onBusy}:{cpuEnabled:boolean;disabled:boolean;refreshLibrary:()=>Promise<void>;onBusy:(busy:boolean)=>void}){
 const {locale}=useProductLocale(),en=locale==="en";
 const t=(zh:string,english:string)=>en?english:zh;
 const [catalog,setCatalog]=useState<Catalog>(),[version,setVersion]=useState(0),[busy,setBusy]=useState<string>(),[message,setMessage]=useState(""),[cpuJob,setCpuJob]=useState<{source:string;id:string;stage:string}>();
 const refresh=()=>setVersion(n=>n+1);
 const unavailable=(backend:"CPU"|"GPU",row:Extract<GpuRecovery,{kind:"unavailable"}>)=>
  <article key={row.id} data-recovery-kind={backend.toLowerCase()}>
   <div><strong>{backend} · {row.id.slice(0,8)}</strong>
    <small>{row.reason==="source-version"
      ?t("求解器版本不匹配。请用生成该策略的版本恢复，保留原记录。","Solver version mismatch. Keep the record and reopen it with the original solver version.")
      :t("无法验证恢复记录。请保留源文件，核对原始存档和回执后再导入。","Recovery record could not be verified. Keep the source and check the original archive and receipt before importing.")}</small>
   </div>
  </article>;
 useEffect(()=>{onBusy(!!busy);return()=>onBusy(false);},[busy,onBusy]);
 useEffect(()=>{
  let live=true;
  const attempt=async()=>Promise.allSettled([
    cpuEnabled?call("frozen-sources"):Promise.resolve([]),
    connectAnalysis().then(c=>c.residentFlop?residentRequest<unknown>({op:"native-recoveries"}):[]),
    cpuEnabled?call("publication-recovery"):Promise.resolve(null),
  ]);
  void attempt().then(([c,g,p])=>{
    if(!live)return;
    const value=(x:PromiseSettledResult<unknown>)=>x.status==="fulfilled"?x.value:undefined;
    setCatalog(inspectRecoveryCatalog(value(c),value(g),value(p)));
  });
  return()=>{live=false;};
 },[cpuEnabled,version]);
 useEffect(()=>{
  if(!cpuJob)return;
  let live=true,timer:number|undefined;
  async function update(){
    try{
      const st=cpuJobSchema.parse(await call("status",{id:cpuJob!.id,owner:"desktop"}));
      if(st.id!==cpuJob!.id)throw Error("RECOVERY_JOB_IDENTITY");
      if(!live)return;
      if(st.stage==="saved"){
        if(!st.key)throw Error("RECOVERY_PUBLICATION_MISSING");
        setMessage(t("CPU 策略已登记，可从研究库打开。","CPU policy registered; open it from the library."));
        setCpuJob(undefined);setBusy(undefined);requestComputeRefresh();await refreshLibrary();refresh();return;
      }
      if(st.stage==="failed"){
        setMessage(t("恢复未完成，记录已保留。","Recovery did not finish; the source record is retained."));
        setCpuJob(undefined);setBusy(undefined);requestComputeRefresh();refresh();return;
      }
      setCpuJob(old=>old&&old.stage!==st.stage?{...old,stage:st.stage}:old);
    }catch{
      if(live)setMessage(t("恢复作业状态暂不可用，正在重连。","Recovery status unavailable; reconnecting."));
    }
    if(live)timer=window.setTimeout(update,1000);
  }
  timer=window.setTimeout(update,750);
  return()=>{live=false;window.clearTimeout(timer);};
 },[cpuJob?.id,cpuJob?.stage,locale,refreshLibrary]);
 async function restoreCpu(row:CpuRecovery){
  if(!canRestoreCpu(row)||busy||disabled)return;
  setBusy(row.id);setMessage("");
  try{
    const job=cpuJobSchema.parse(await call("resume-frozen",{id:row.id}));
    requestComputeRefresh();
    setCpuJob({source:row.id,id:job.id,stage:job.stage});
    setMessage(t("已接续冻结策略写入。无需重新求解。","Frozen-policy publication resumed; no retraining."));
  }catch(error){
    setBusy(undefined);
    setMessage(error instanceof Error&&error.message==="CPU_FROZEN_ALREADY_PUBLISHED"
      ?t("策略已验证并登记。可从研究库打开，无需再次写入。","Policy verified and registered. Open it from the library without saving again.")
      :t("无法接续此记录，原策略仍保留。请核对原始存档和回执。","Could not resume. The policy is retained. Check the original archive and receipt."));
    refresh();
  }
 }
 async function restoreGpu(row:GpuRecovery){
  if(!canRestoreGpu(row)||busy||disabled)return;
  setBusy(row.id);setMessage(t("正在验证保留的 GPU 策略…","Verifying retained GPU policy…"));
  try{
    const reply=published.parse(await residentRequest<unknown>({op:"native-recover",id:row.id}));
    if(!reply.study)throw Error("RECOVERY_PUBLICATION_MISSING");
    setMessage(reply.status==="registered-open-failed"
      ?t("GPU 策略已登记，但未能打开。已保留记录，请核对研究库后重试。","GPU policy registered. Opening failed. The record is retained. Check the library and retry.")
      :reply.cleanupPending
        ?t("GPU 策略已登记，源文件清理尚未确认。请保留恢复记录，无需重新求解。","GPU policy registered. Source cleanup is unconfirmed. Keep the recovery record. No retraining is needed.")
        :t("GPU 策略已登记，可从研究库打开。","GPU policy registered. Open it from the library."));
    await refreshLibrary();refresh();
  }catch(error){
    setMessage(error instanceof ResidentRequestError&&error.code==="CUDA_NATIVE_RECOVERY_TARGET_UNVERIFIED"
      ?t("未能验证或打开已登记的 GPU 档。请检查研究库和回收站，必要时重导同一完整档。冻结源仍保留。","Could not verify or open the registered GPU archive. Check the library and trash. Reimport the same intact archive if needed. The frozen source is retained.")
      :t("GPU 策略恢复未完成，原记录仍保留。","GPU recovery did not finish. The source record is retained."));
    refresh();
  }
  finally{setBusy(undefined);}
 }
 async function restorePublication(){
  if(!catalog?.publication||!canRestorePublication(catalog.publication)||busy||disabled)return;
  setBusy("publication");setMessage(t("正在验证中断的登记…","Verifying interrupted publication…"));
  try{
    const response=z.union([z.null(),published]).parse(await call("recover-publication",{"id":"id" in catalog.publication?catalog.publication.id:undefined,"manifestSha256":"manifestSha256" in catalog.publication?catalog.publication.manifestSha256:undefined}));
    setMessage(response?t("研究已登记。","Study registered."):t("登记记录已变化，请刷新。","Publication record changed; refresh."));
    await refreshLibrary();refresh();
  }catch{setMessage(t("登记尚未恢复，原记录已保留。","Publication not recovered; the record is retained."));refresh();}
  finally{setBusy(undefined);}
 }
 const total=(catalog?.cpu.length??0)+(catalog?.gpu.length??0)+(catalog?.publication?1:0);
 if(!catalog||!total&&!catalog.failures.length&&!message)return null;
 return <section className="study-recovery-shelf" aria-label={t("待恢复的研究","Recoverable studies")}>
  <header><strong>{t("待恢复","Recovery")} {total>0&&<span>{total}</span>}</strong><button disabled={!!busy||disabled} onClick={refresh}>{t("刷新","Refresh")}</button></header>
  {catalog.failures.length>0&&<small role="status">{t("部分恢复记录暂不可读 · ","Some recovery records are unavailable · ")}{catalog.failures.join(", ")}</small>}
  {catalog.publication&&<article data-recovery-kind="publication">
    <div><strong>{t("未完成的登记","Interrupted publication")}</strong>
      {"board" in catalog.publication&&<Board cards={catalog.publication.board} small/>}
      <small>{catalog.publication.blocked||!canRestorePublication(catalog.publication)?t("无法安全恢复，保留原记录","Cannot safely recover; record retained"):t("待验证并登记","Awaiting verification and registration")}</small>
    </div>
    {canRestorePublication(catalog.publication)&&<button disabled={!!busy||disabled} onClick={()=>void restorePublication()}>{t("恢复登记","Recover")}</button>}
  </article>}
  {catalog.cpu.map(row=>row.kind==="unavailable"?unavailable("CPU",row):<article key={row.id} data-recovery-kind="cpu">
     <div><strong>{row.name||t("未命名研究","Untitled study")}</strong><small>CPU · {row.cleanupPending?t("已登记，待清理 · 无需重复写入","Registered; cleanup pending · no rewrite"):canRestoreCpu(row)?t("冻结策略 · 待接续写入","Frozen policy · resume publication"):t("历史路径已退役，记录保留","Legacy producer retired; record retained")}</small></div>
     {canRestoreCpu(row)&&<button disabled={!!busy||disabled} onClick={()=>void restoreCpu(row)}>{cpuJob?.source===row.id?t("恢复中…","Recovering…"):t("继续写入","Resume save")}</button>}
   </article>)}
  {catalog.gpu.map(row=>row.kind==="unavailable"?unavailable("GPU",row):<article key={row.id} data-recovery-kind="gpu">
    <div><strong>GPU · {row.nodes.toLocaleString(locale)} {t("节点","nodes")}</strong><small>{canRestoreGpu(row)?row.kind==="written-candidate"?t("保留候选 · 校验或续登","Retained candidate · verify or register"):t("原生冻结策略","Native frozen policy"):t("历史路径已退役，记录保留","Legacy producer retired; record retained")}</small></div>
    {canRestoreGpu(row)&&<button disabled={!!busy||disabled} onClick={()=>void restoreGpu(row)}>{busy===row.id?t("恢复中…","Recovering…"):t("恢复登记","Recover")}</button>}
  </article>)}
  {message&&<small role="status">{message}</small>}
 </section>;
}
