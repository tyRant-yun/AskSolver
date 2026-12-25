import { useProductLocale } from "../../i18n/product-locale";
import type { CurrentPolicyMetrics, PolicyMetricStatus, RootPolicyEvaluationState } from "./policy-evaluation-client";
import "./policy-value-status.css";

export function CurrentPolicyValueStatus({value,retryEv,retryEq}:{value:CurrentPolicyMetrics;retryEv:()=>void;retryEq:()=>void}){
  const {locale}=useProductLocale(), en=locale==="en";
  const label=(status:PolicyMetricStatus)=>en?({deferred:"Waiting",loading:"Reading",ready:"Ready",error:"Unavailable","not-applicable":"—"}[status]):({deferred:"待计算",loading:"计算中",ready:"已就绪",error:"暂不可用","not-applicable":"—"}[status]);
  const reason=(error:string|undefined)=>error==="POLICY_VALUE_RESOURCE_LIMIT"?(en?"Memory limit":"内存预算不足"):error==="POLICY_VALUE_TIMEOUT"?(en?"Timed out":"计算超时"):(en?"Unavailable; strategy remains usable":"暂不可用，策略仍可浏览");
  return <div className="policy-current-status" aria-label={en?"Current node values":"当前节点估值"}>
    {([["EQ",value.equity,value.equityError,retryEq],["EV",value.ev,value.evError,retryEv]] as const).map(([name,state,error,retry])=>
      state==="not-applicable"?null:state==="error"||state==="deferred"&&value.equity!=="loading"?
      <button key={name} type="button" data-current-value={name.toLowerCase()} data-state={state} title={state==="error"?reason(error):label(state)} disabled={name==="EQ"&&value.ev==="loading"} onClick={retry}>{name} <span>{state==="error"?(en?"Retry":"重试"):(en?"Compute":"计算")}</span></button>:
      <span key={name} data-current-value={name.toLowerCase()} data-state={state} role="status" title={label(state)}>{state==="loading"&&<i aria-hidden="true"/>}{name} <span>{label(state)}</span></span>)}
  </div>;
}

export function RootPolicyValueStatus({state}:{state:RootPolicyEvaluationState}){
  const {locale}=useProductLocale(), en=locale==="en";
  if(!state.available)return null;
  const value=state.value,s=value?.status;
  const trans={
    idle:en?"Not started":"未开始",queued:en?"Queued":"排队",running:en?"Running":"运行中",
    paused:en?"Paused":"已暂停",cancelled:en?"Cancelled":"已取消",complete:en?"Complete":"已完成",
    error:en?"Failed":"失败","resource-limit":en?"Memory limit":"内存不足",evicted:en?"Cache removed":"缓存已清理",
  };
  const progress=value&&value.bankProgress.total>0?`${value.bankProgress.completed}/${value.bankProgress.total}`:undefined;
  const canStart=!s||s==="idle"||s==="cancelled"||s==="error"||s==="resource-limit"||s==="evicted";
  return <details className="policy-root-status" data-root-policy-status={s??"unknown"}>
    <summary title={en?"Background evaluation of the archive root. Its frontier bank may be reused; this is not all descendants.":"后台恢复存档根节点价值；前沿缓存可供复用，不表示所有后代节点的值已就绪。"}>
      {state.running&&<i aria-hidden="true"/>}
      <span>{en?"Root":"根估值"}</span><b>{state.error?(en?"Offline":"暂不可用"):s==="running"&&progress?progress:s?trans[s]:"…"}</b>
    </summary>
    <div className="policy-root-menu" aria-label={en?"Root evaluation controls":"后台根估值控制"}>
      <strong>{en?"Background root evaluation":"后台根节点估值"}</strong>
      <small>{en?"Navigation does not stop this job. Completed frontier values may be reused; descendant values are computed separately.":"切换节点不会停止任务。已完成前沿可复用；其他节点价值按需计算。"}</small>
      {value&&<div className="policy-root-progress">
        <span>{trans[value.status]}</span>
        {progress&&<b>{progress}</b>}
        {value.bankProgress.total>0&&<progress aria-label={en?"Root frontier progress":"根前沿进度"} max={value.bankProgress.total} value={value.bankProgress.completed}/>}
      </div>}
      {value&&<div className="policy-root-metrics">
        {([["EQ",value.readiness.equity],["EV",value.readiness.ev],[en?"Action EV":"行动 EV",value.readiness["action-ev"]]] as const).map(([name,status])=>
          <span key={name}>{name} <b>{status==="ready"?(en?"Ready":"已就绪"):status==="deferred"?(en?"Waiting":"待计算"):"—"}</b></span>)}
      </div>}
      {state.error&&<small role="alert">{en?"Could not read background status.":"暂时无法读取后台状态。"}</small>}
      <div className="policy-root-actions">
        {canStart&&<button disabled={!!state.pending} onClick={()=>void state.command("start-root")}>{en?"Start": "开始"}</button>}
        {s==="paused"&&<button disabled={!!state.pending} onClick={()=>void state.command("resume")}>{en?"Resume":"继续"}</button>}
        {(s==="running"||s==="queued")&&<button disabled={!!state.pending} onClick={()=>void state.command("pause")}>{en?"Pause":"暂停"}</button>}
        {(s==="running"||s==="queued"||s==="paused")&&<button disabled={!!state.pending} onClick={()=>void state.command("cancel")}>{en?"Cancel":"取消"}</button>}
        {state.error&&<button disabled={!!state.pending} onClick={state.refresh}>{en?"Refresh":"刷新状态"}</button>}
      </div>
    </div>
  </details>;
}
