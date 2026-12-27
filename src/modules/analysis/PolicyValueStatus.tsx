import { useEffect, useRef, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import type { CurrentPolicyMetrics, PolicyMetricStatus, RootPolicyEvaluationState } from "./policy-evaluation-client";
import { fixedPolicyLimit, policyIssueText, policyLimitText, policyMetricIssue } from "./policy-metric-issue";
import "./policy-value-status.css";

export function CurrentPolicyValueStatus({value,retryEv,retryEq}:{value:CurrentPolicyMetrics;retryEv:()=>void;retryEq:()=>void}){
  const {locale}=useProductLocale(), en=locale==="en";
  const label=(status:PolicyMetricStatus)=>en?({deferred:"Waiting",loading:"Reading",ready:"Ready",error:"Unavailable","not-applicable":"—"}[status]):({deferred:"待计算",loading:"计算中",ready:"已就绪",error:"暂不可用","not-applicable":"—"}[status]);
  function hint(name: string, state: PolicyMetricStatus, error?: string) {
    const details=policyLimitText(name==="EQ"?value.equityLimit:value.evLimit,en);
    const text = state === "error" ? [policyIssueText(error, en),details].filter(Boolean).join(" ") : label(state);
    if (name !== "EQ") return text;
    if (!value.equityBySeat) return value.selectedPlayer === undefined ? text :
      [value.selectedPlayer === 0 ? "OOP" : "IP", "EQ", text].join(" ");
    const seats = value.equityBySeat.flatMap((s, i) => s === state ? [i === 0 ? "OOP" : "IP"] : []);
    return [seats.join(" / "), "EQ", text].join(" ");
  }
  const selectedEqPending = value.selectedPlayer === undefined ||
    value.equityBySeat?.[value.selectedPlayer] !== "ready";
  return <div className="policy-current-status" aria-label={en?"Current node values":"当前节点估值"}>
    {([["EQ",value.equity,value.equityError,retryEq],["EV",value.ev,value.evError,retryEv]] as const).map(([name,state,error,retry])=>
      state==="not-applicable"?null:state==="ready"?
      <span key={name} data-current-value={name.toLowerCase()} data-state={state} hidden/>:
      state==="error"&&fixedPolicyLimit(error)?
      <span key={name} data-current-value={name.toLowerCase()} data-state={state} role="status" tabIndex={0} aria-label={name+" "+hint(name,state,error)} title={hint(name,state,error)}>{name} <span>{en?"Limit":"受限"}</span></span>:
      state==="error"||state==="deferred"&&value.equity!=="loading"?
      <button key={name} type="button" data-current-value={name.toLowerCase()} data-state={state} title={hint(name,state,error)} disabled={name==="EQ"&&value.ev==="loading"&&selectedEqPending} onClick={retry}>{name} <span>{state==="error"?(en?"Retry":"重试"):(en?"Compute":"计算")}</span></button>:
      <span key={name} data-current-value={name.toLowerCase()} data-state={state} role="status" title={hint(name,state,error)}>{state==="loading"&&<i aria-hidden="true"/>}{name} <span>{label(state)}</span></span>)}
  </div>;
}

export function RootPolicyValueStatus({state,inArchive=false}:{state:RootPolicyEvaluationState;inArchive?:boolean}){
  const ref=useRef<HTMLDetailsElement>(null);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!open)return;
    function closeOutside(e:Event){
      const node=ref.current;
      if(node && !node.contains(e.target as Node))node.open=false;
    }
    document.addEventListener("pointerdown",closeOutside);
    document.addEventListener("focusin",closeOutside);
    return ()=>{
      document.removeEventListener("pointerdown",closeOutside);
      document.removeEventListener("focusin",closeOutside);
    };
  },[open]);
  const {locale}=useProductLocale(), en=locale==="en";
  if(!state.available)return null;
  const value=state.value,s=value?.status;
  const trans={
    idle:en?"Not started":"未开始",queued:en?"Queued":"排队",running:en?"Running":"运行中",
    paused:en?"Paused":"已暂停",cancelled:en?"Cancelled":"已取消",complete:en?"Complete":"已完成",
    error:en?"Failed":"失败","resource-limit":en?"Resource limit":"资源受限",evicted:en?"Cache evicted":"缓存已清理",
  };
  const progress=value&&value.bankProgress.total>0?`${value.bankProgress.completed}/${value.bankProgress.total}`:undefined;
  const problem = s === "resource-limit" || s === "error"
    ? policyMetricIssue({code:s === "resource-limit" ? "POLICY_VALUE_RESOURCE_LIMIT" : "POLICY_VALUE_UNAVAILABLE", reason:value?.error})
    : s === "evicted" ? "POLICY_VALUE_EVICTED" : undefined;
  const deferred = problem || s === "cancelled"
    ? (en ? "Not produced" : "未产出") : (en ? "Pending" : "待计算");
  const canStart=!s||s==="idle"||s==="cancelled"||s==="error"||(s==="resource-limit"&&!fixedPolicyLimit(problem))||s==="evicted";
  // Let an open menu finish its interaction before folding a completed job away.
  const done=s==="complete"&&!state.error;
  if(inArchive&&!done)return null;
  const body=(
    <div className={inArchive?"policy-root-result":"policy-root-menu"} aria-label={en?"Background root evaluation":"后台根估值"}>
      <strong>{en?"Background root evaluation":"后台根节点估值"}</strong>
      {!done&&<small>{en?"Pausing also pauses root EV. EQ and other nodes remain available.":"暂停会同时暂停根节点 EV。仍可查看 EQ 和其他节点。"}</small>}
      {problem && <small role="status">{policyIssueText(problem,en)}</small>}
      {problem && value?.limitDetail && <small data-policy-limit={value.limitDetail.stage}>{policyLimitText(value.limitDetail,en)}</small>}
      {value&&<div className="policy-root-progress">
        <span>{progress ? (en ? "Frontier groups merged" : "已合并前沿组") : trans[value.status]}</span>
        {progress&&<b>{progress}</b>}
        {value.bankProgress.total>0&&<progress aria-label={en?"Root frontier progress":"根前沿进度"} max={value.bankProgress.total} value={value.bankProgress.completed}/>}
      </div>}
      {value&&<div className="policy-root-metrics" role="group" aria-label={en?"Background job results":"后台任务结果"}>
        {([["EQ",value.readiness.equity],["EV",value.readiness.ev],[en?"Action EV":"行动 EV",value.readiness["action-ev"]]] as const).map(([name,status])=>
          <span key={name}>{name} <b>{status==="ready"?(en?"Ready":"已就绪"):status==="deferred"?deferred:"—"}</b></span>)}
      </div>}
      {state.error&&<small role="alert">{en?"Could not read background status.":"暂时无法读取后台状态。"}</small>}
      {!done&&<div className="policy-root-actions">
        {canStart&&<button disabled={!!state.pending} onClick={()=>void state.command("start-root")}>{en?"Start": "开始"}</button>}
        {s==="paused"&&<button disabled={!!state.pending} onClick={()=>void state.command("resume")}>{en?"Resume":"继续"}</button>}
        {(s==="running"||s==="queued")&&<button disabled={!!state.pending} onClick={()=>void state.command("pause")}>{en?"Pause":"暂停"}</button>}
        {(s==="running"||s==="queued"||s==="paused")&&<button disabled={!!state.pending} onClick={()=>void state.command("cancel")}>{en?"Cancel":"取消"}</button>}
        {state.error&&<button disabled={!!state.pending} onClick={state.refresh}>{en?"Refresh":"刷新状态"}</button>}
      </div>}
    </div>
  );
  if(inArchive)return body;
  return <details ref={ref} className="policy-root-status"
    hidden={done&&!open}
    onToggle={event=>setOpen(event.currentTarget.open)}
    onKeyDown={event=>{
      if(event.key!=="Escape"||!event.currentTarget.open)return;
      event.stopPropagation();
      event.currentTarget.open=false;
      event.currentTarget.querySelector("summary")?.focus();
    }} data-root-policy-status={s??"unknown"}>
    <summary title={en?"Background root evaluation. Current node values are read separately.":"后台根估值与当前节点估值分别读取。"}>
      {state.running&&<i aria-hidden="true"/>}
      <span>{en?"Root":"根估值"}</span><b>{state.error?(en?"Offline":"暂不可用"):s==="running"&&progress?progress:s?trans[s]:"…"}</b>
    </summary>
    {body}
  </details>;
}
