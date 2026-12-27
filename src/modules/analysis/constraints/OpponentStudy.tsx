import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { experimentVersion, experimentPlan, type ExperimentPlan } from "../../../../contracts/research-opponent";
import { pairedHistory } from "../../../../contracts/research-paired-report";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { downloadText } from "../../../shared/download";
import { OpponentEditor, type ChangePlan } from "./OpponentEditor";
import { OpponentQuote } from "./OpponentQuote";
import { OpponentResults } from "./OpponentResults";
import { useOpponentJob } from "./use-paired-job";
import { newExperiment, validatePlan } from "./opponent-model";
import { pathLabel, tr } from "./paired-model";
import { message, research, statuses } from "./research";
import "./opponent.css";

type History=z.infer<typeof pairedHistory>;
type Props={view:ArchivedStudyView;policy:string;ready:boolean;initial:History;back:()=>void};
const forStudy=(list:History,id:string)=>list.filter(x=>x.version===experimentVersion && x.referenceStudyId===id);
function Guide() {
  return <details className="ol-guide">
    <summary>{tr("如何设计、检查和解读一组假设","Design, inspect and read a sweep")}</summary>
    <ol>
      <li>{tr("从登记的原始完整档开始。选定对手，在行动线中定位对手下注点。观察根要覆盖所有规则和回应点。更早的频率保持原样，根以原档条件范围起算。",
        "Start with a registered original study. Pick the opponent and their decision. The root must precede the rules and response. Earlier play stays frozen. The root uses the source ranges.")}</li>
      <li>{tr("例如研究河牌诈唬不足，选择诈唬候选和具体下注额。逐手 −30% 会将原 60% 变为 42%。减 30 个百分点会变成 30%。选择过牌承接减量。",
        "For a river underbluff, choose bluff candidates and a bet size. A relative 30% reduction takes 60% to 42%. A 30 point cut takes it to 30%. Send the remainder to check.")}</li>
      <li>{tr("总权重模式按原档节点的相容权重计算，减量从低权益开始。目标占比只改所选手，保持其他手的该动作总量。等量替换会同时调整价值牌。没有足够概率时按总量设定的要求会被拒绝。逐手调整若触及边界会在预检中标明。",
        "Mass uses the compatible source reach and removes low-equity hands first. Share holds unselected action mass constant. A swap changes value hands too. Impossible mass targets fail. Per-hand caps are reported.")}</li>
      <li>{tr("角色由原档条件范围和所选价格估算，可重叠。范围坚果表示当前没有可达的更强对手。强价值参考被跟权益 ≥70%，薄价值在 50% 与 70% 之间。诈唬要求继续时权益低于 36% 且当前权益低于 50%。无被跟样本会参照继续或原范围权益并提示不确定。移除差是继续权重与弃牌权重被阻挡比例之差。",
        "Roles are overlapping hypotheses at the source price. Range nuts have no better reached opponent. Strong and thin value start at 70% and above 50% called equity. Bluffs need below 36% paid equity and below 50% current equity. With no calls, use continuation or source equity and flag uncertainty. Removal compares blocked fractions of continues and folds.")}</li>
      <li>{tr("翻转牌会枚举相容的后续发牌。主要听牌或落后改善权重达到 11% 的诈唬划为半诈唬。选一组尺度时要求每个尺度都符合筛选。预检可逐手检查，必要时选单一动作复查。角色仅是研究假设，不可用于确定失误评分。",
        "Flop and turn enumerate compatible runouts. A bluff with a visible draw or at least 11% improvement mass is a semi-bluff. A size group requires a match at every size. Check individual actions and hands. Role tags do not establish mistakes.")}</li>
      <li>{tr("固定回应冻结对手整套策略。受限重算只冻结命中的完整行，其他行可继续调整。扫描会额外计算未修改控制组。请先选择回应节点，再看跟注转为弃牌的区间。",
        "Response freezes the opponent. A re-solve fixes matched rows and lets the rest adjust. The sweep includes a separate unmodified control. Observe a response to find where calls turn to folds.")}</li>
      <li>{tr("大窗口若被拒绝，先看是内存、组合对还是工作量。只改轮数不会减少实体组合。收窄窗口会冻结更多上游行动，必须重新预检。取消后从历史恢复原计划，已完成的实验直接读回。",
        "Check whether memory, pairs or work was exceeded. Fewer rounds do not remove physical pairs. A smaller root freezes more upstream play and requires a fresh preview. Reopen a cancelled plan or a completed result from history.")}</li>
    </ol>
  </details>;
}

export function OpponentStudy({view,policy,ready,initial,back}:Props) {
  const id=view.identity;
  const [stack,save]=useState(()=>[newExperiment(view,policy)]);
  const draft=stack[stack.length-1];
  const [history,list]=useState(()=>forStudy(initial,id));
  const [issue,setIssue]=useState("");
  const [hand,setHand]=useState<string[]>();
  const job=useOpponentJob(id,policy,view.study.path);
  const {review,current,running,busy,uncertain}=job;
  const result=current?.result;
  const status=current?.status;
  const panel=useRef<HTMLDivElement>(null);
  const file=useRef<HTMLInputElement>(null);
  const editing=!job.id&&!review&&!uncertain;
  useEffect(()=>{panel.current?.scrollTo(0,0);},[editing,job.id,result]);
  useEffect(()=>{
    if(running)return;
    const ctrl=new AbortController();
    void research("job.list",{},pairedHistory,ctrl.signal)
      .then(data=>{if(!ctrl.signal.aborted) list(forStudy(data,id));})
      .catch(e=>{if(!ctrl.signal.aborted)setIssue(message(e));});
    return ()=>ctrl.abort();
  },[id,running,job.id]);
  const push=(p:ExperimentPlan)=>{
    job.clear();
    setIssue("");
    save(previous=>[...previous.slice(-31),p]);
  };
  const edit:ChangePlan=apply=>{
    const next=structuredClone(draft);
    apply(next);
    next.rule.inspect={index:next.rule.inspect.index,offset:0};
    push(next);
  };
  const revise=(p:ExperimentPlan)=>{
    setHand(undefined);
    job.open();
    push(p);
  };
  const inspect=(p:ExperimentPlan)=>job.inspect(()=>validatePlan(p));
  async function loadPlan(f:File) {
    try {
      if(f.size>128*1024)throw Error();
      const plan=experimentPlan.parse(JSON.parse(await f.text()));
      if(plan.studyId!==id||plan.rule.policySha256!==policy)throw Error();
      revise(plan);
    } catch {setIssue(tr("载入失败。请在原档选择同来源的有效计划，文件最多 128 KiB。","Choose a valid plan from this exact source, up to 128 KiB."));}
  }
  const restore=current?.experiment??result?.plan??review?.plan??draft;
  const info=busy==="inspect"?tr("检查物理路径、组合与资源…","Checking paths, hands and resources…")
    :busy==="cancel"?tr("正在取消…","Cancelling…")
    :busy==="submit"?tr("正在提交…","Submitting…")
    :uncertain?tr("未确认提交结果。重试复用原请求。","Submission unconfirmed. Retry the same request.")
    :status?tr(statuses[status],status)
    :job.id?tr("正在重开…","Opening…")
    :hand?tr("这手频率还未应用。请先应用并重审，或放弃本手修改。","Apply and review this hand or discard its changes before continuing.")
    :review?tr("确认前可逐手检查或覆写。","Inspect or override hands before confirming.")
    :tr("仅离桌研究 · 原档只读 · 100 cbb = 1 bb","Offline · Read-only source · 100 cbb = 1 bb");
  const locked=!!busy||uncertain||running||!!hand;
  const error=job.error || job.warning || issue;
  return <div className="rl-lock pl-shell ol-shell" data-opponent={experimentVersion}>
    <div className="rl-lock-context">
      <strong>{tr("对手偏差研究","Opponent study")}</strong>
      <span title={id}>{id.slice(0,10)}</span>
      <select aria-label={tr("本档偏差实验历史","Opponent study history")} disabled={!history.length||locked} value=""
        onChange={e=>{if(e.target.value){setIssue("");job.open(e.target.value);}}}>
        <option value="">{tr("实验历史","History")} · {history.length}</option>
        {history.map(x=><option key={x.jobId} value={x.jobId}>{tr(statuses[x.status],x.status)} · {pathLabel(x.referencePath??[])} · {x.jobId.slice(0,8)}</option>)}
      </select>
      <button type="button" disabled={locked} onClick={back}>{tr("配对实验","Paired study")}</button>
      {editing&&ready&&<>
        <input type="file" hidden ref={file} accept=".json" onChange={e=>{
          const f=e.target.files?.[0];e.target.value="";if(f)void loadPlan(f);
        }}/>
        <button type="button" disabled={locked} onClick={()=>file.current?.click()}>{tr("载入计划","Open plan")}</button>
        <button type="button" disabled={locked} onClick={()=>{
          try {downloadText("opponent-plan.json",JSON.stringify(validatePlan(draft)),"application/json");}
          catch(e){setIssue(message(e));}
        }}>{tr("保存计划","Save plan")}</button>
      </>}
    </div>
    <div ref={panel} className="rl-lock-scroll">
      <Guide/>
      {result?<OpponentResults key={result.jobId} r={result} revise={revise}/>
        :job.id?<section className="pl-run">
          <h3>{info}</h3><p>{job.id}</p>
          {current?.message&&<p role="alert">{current.message}</p>}
          <p>{running?tr("关闭窗口不会取消作业。可从当前档的实验历史重开。","Closing this dialog leaves the job running. Reopen it from history."):
            tr("没有成功回执，原档未变。可恢复计划并重新预检。","No successful receipt. The original is unchanged. Restore and preview again.")}</p>
        </section>
        :uncertain?<p role="alert">{info}</p>
        :review?<fieldset className="pl-fieldset" disabled={!!busy}>
          <OpponentQuote r={review} review={inspect} edit={revise} input={{hand,setHand}}/></fieldset>
        :ready?<fieldset className="pl-fieldset" disabled={!!busy}>
          <OpponentEditor view={view} plan={draft} edit={edit}/></fieldset>
        :<p>{tr("当前未启用同源实验模块，可重开历史结果。","No verified model module. History remains available.")}</p>}
    </div>
    <div className="rl-lock-footer">
      <div role={error?"alert":"status"} aria-live="polite">{error||info}</div>
      {busy==="inspect"?<button type="button" onClick={job.stop}>{tr("停止预检","Stop preview")}</button>
        :result?<>
          <button type="button" onClick={()=>revise(result.plan)}>{tr("修改计划","Edit plan")}</button>
          <button type="button" className="rl-lock-primary" onClick={()=>downloadText("asksolver-opponent-"+result.jobId.slice(0,8)+".json",JSON.stringify(result),"application/json")}>
            {tr("导出证据","Export evidence")}</button>
        </>:uncertain?<>
          <button type="button" disabled={!!busy} onClick={()=>job.open()}>{tr("放弃重试","Discard retry")}</button>
          <button type="button" disabled={!!busy||!ready} className="rl-lock-primary" onClick={job.submit}>{tr("原请求重试","Retry")}</button>
        </>:job.id?<>
          {job.error?<button type="button" disabled={!!busy} onClick={job.clear}>{tr("重连","Reconnect")}</button>
            :running?<button type="button" disabled={!!busy||status==="cancelling"} onClick={job.cancel}>{tr("取消作业","Cancel job")}</button>:null}
          {(!running||job.error)&&<button type="button" disabled={!!busy} onClick={()=>revise(restore)}>{tr("恢复计划","Restore plan")}</button>}
        </>:review?<>
          <button type="button" disabled={locked} onClick={()=>revise(review.plan)}>{tr("修改假设","Edit hypothesis")}</button>
          <button type="button" disabled={locked||!ready||!!job.error} className="rl-lock-primary" onClick={job.submit}>{tr("确认计算","Confirm and run")}</button>
        </>:<>
          <button type="button" disabled={!!busy||stack.length<2} onClick={()=>{save(xs=>xs.slice(0,-1));job.clear();setIssue("");}}>{tr("撤销","Undo")}</button>
          <button type="button" disabled={!!busy||!ready} className="rl-lock-primary" onClick={()=>void inspect(draft)}>{tr("预览假设","Preview model")}</button>
        </>}
    </div>
  </div>;
}
