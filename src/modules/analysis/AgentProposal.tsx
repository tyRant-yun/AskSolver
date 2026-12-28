import { getProductLocale } from "../../i18n/product-locale";
import { reportText } from "../../i18n/agent-report-messages";
import { CardText } from "./AgentCards";
import { AgentTree } from "./AgentTree";
import type { SolvePlan } from "../../../contracts/research-solve";
import { useEffect, useEffectEvent, useState } from "react";
import { PairedCard } from "./CoachReadouts";
import type { CoachTask as TaskState } from "./coach-paired";
import type { Proposal } from "../../../contracts/research-agent";
import { jobState } from "./agent-client";
import { lockPlan } from "../../../contracts/research";
import { agentActionLabel } from "./agent-action-label";
import { actionPaint } from "./action-colors";
import { resultFrequency } from "./coach-display";

// Only summarize a single, fully specified distribution. A partial row,
// a paired plan or several different policies needs the full preview.
export function ManualLockChart({plan}:{plan:unknown}) {
  const parsed = lockPlan.safeParse(plan);
  if (!parsed.success || parsed.data.paired || parsed.data.rule.kind !== "manual") return null;
  const rows = Object.entries(parsed.data.rule.rows);
  if (!rows.length || rows.length > 32) return null;
  const actions = Object.keys(rows[0][1]);
  if (!actions.length || !actions.every(a=>/^(check|fold|call|(?:bet|raise)-to:\d+)$/.test(a)) ||
      rows.some(([,row]) => Object.keys(row).length !== actions.length ||
        actions.some(a=>row[a]!==rows[0][1][a])) ||
      Math.abs(Object.values(rows[0][1]).reduce((x,y)=>x+y,0)-1) > 1e-7) return null;
  const en = getProductLocale()==="en";
  const menu = actions.map(a=>a.replace(/^(bet|raise)-to:(\d+)$/, "$1($2)"));
  return <div className="rl-lock-policy">
    <strong>{en ? "Target for each combo" : "每个组合的目标频率"}</strong>
    <div className="rl-lock-combos">
      {rows.map(([combo])=><span key={combo}><CardText text={combo}/></span>)}
    </div>
    <div className="rl-policy-stack" aria-hidden="true">
      {menu.map((a,i)=><i key={a} style={{width:rows[0][1][actions[i]]*100+"%",background:actionPaint(a,menu)}}/>)}
    </div>
    {actions.map((a,i)=><div key={a} className="rl-lock-policy-row">
      <i style={{background:actionPaint(menu[i],menu)}}/>
      <span>{agentActionLabel(a)}</span><b>{resultFrequency(rows[0][1][a],2)}</b>
    </div>)}
  </div>;
}

const actionNames = () => ({
  solve: reportText("求解"),
  lock: "Node Lock",
  cancel: reportText("取消作业"),
});
const statusNames = (): Record<string, string> => ({
  queued: reportText("排队中"),
  running: reportText("计算中"),
  cancelling: reportText("正在取消"),
  succeeded: reportText("已完成"),
  failed: reportText("失败"),
  cancelled: reportText("已取消"),
  interrupted: reportText("已中断"),
});
const terminal = new Set(["succeeded", "failed", "cancelled", "interrupted"]);
export type Decision =
  | { type: "closed"; text: string }
  | { type: "submitting" }
  | { type: "job"; task: TaskState };

type ResultActions = {
  libraryAccess?: boolean;
  openResult?: (jobId: string, studyId: string) => void;
};
export function JobProgress({
  task,
  activeStudy,
  onUpdate,
  explain,
  canAsk,
  openResult,
  libraryAccess,
}: ResultActions & {
  task: TaskState;
  activeStudy?:string;
  onUpdate: (next: TaskState) => void;
  explain: (question: string, jobId?: string) => void;
  canAsk: boolean;
}) {
  const [error, setError] = useState("");
  const update = useEffectEvent(onUpdate);
  const [recheck,setRecheck]=useState(false);
  const [checked,setChecked]=useState(false);
  const { jobId, status, detail, studyId } = task;
  const en = getProductLocale() === "en";
  const needsStudy = !libraryAccess && activeStudy !== studyId;
  useEffect(() => {
    if ((terminal.has(task.status) && !recheck) || error) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      try {
        const next = await jobState(task.jobId);
        if(live){
          if(recheck){setRecheck(false);setChecked(true);}
          update(next);
        }
      } catch (e) {
        if(live)setRecheck(false);
        if (live)
          setError(
            e instanceof Error ? e.message : reportText("无法查询作业状态。"),
          );
      }
    }, recheck?0:1000);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [task, error, recheck]);

  return (
    <div className="rl-tutor-job">
      <div role="status">
        <strong>
          {error ? reportText("上次查询") : reportText("作业")} ·{" "}
          {statusNames()[status] ?? status}
        </strong>
        {detail && !task.paired && !task.sensitivity && <div>{detail}</div>}
      </div>
      <details className="rl-tutor-muted">
        <summary>
          {reportText("作业编号 ·")} {jobId.slice(0, 8)}
        </summary>
        <div>{jobId}</div>
        {studyId && (
          <div>
            {reportText("研究档案 ·")} {studyId}
          </div>
        )}
      </details>
      {error && (
        <div className="rl-tutor-row" role="alert">
          {error}
          <button type="button" onClick={() => {setError("");if(terminal.has(status))setRecheck(true);}}>
            {reportText("重新查询")}{" "}
          </button>
        </div>
      )}
      {status==="succeeded"&&!studyId&&!task.paired&&!task.sensitivity&&!error&&(
        checked?<small>{getProductLocale()==="en"?"No verified paired report.":"无可核对的配对报告。"}</small>:
        <button type="button" disabled={recheck} onClick={()=>setRecheck(true)}>
          {getProductLocale()==="en"?"Recheck local report":"复查本机报告"}</button>
      )}
      {task.paired&&<>
        <PairedCard report={task.paired} activeStudy={activeStudy}/>
        <button type="button" className="rl-tutor-primary" disabled={!canAsk||!!activeStudy&&task.paired.referenceStudyId!==activeStudy}
          onClick={()=>explain(getProductLocale()==="en"?"Explain the paired result, convergence and limits.":"请说明这次配对实验的收益差、质量和局限。",jobId)}>
          {getProductLocale()==="en"?"Explain this report":"讲解本次报告"}
        </button>
      </>}
      {status === "succeeded" && studyId && (
        <div className="rl-tutor-row">
          <button type="button" data-open-solve disabled={!openResult}
            onClick={() => openResult?.(jobId, studyId)}>
            {en ? "Open locally" : "在本机打开"}
          </button>
          <button
            type="button"
            className="rl-tutor-primary"
            data-explain-solve
            title={en ? "Send the verified root summary to the model" : "把核验过的根节点摘要发给模型"}
            disabled={!canAsk || needsStudy}
            onClick={() => explain(en
              ? "Show the completed study and explain the strategy, quality and limits."
              : "请展示本次作业的结果，讲解策略、质量和局限。", jobId)}
          >
            {reportText("展示并讲解结果")}
          </button>
          {needsStudy && <small>{en ? "Open this study first to explain its results." : "请先打开这个研究，再讲解结果。"}</small>}
        </div>
      )}
    </div>
  );
}

type Props = ResultActions & {
  proposal: Proposal;
  activeStudy?:string;
  onPreview: (plan: SolvePlan) => Promise<void>;
  revising: boolean;
  decision?: Decision;
  accept: (decoded: boolean) => void;
  reject: () => void;
  onUpdate: (next: TaskState) => void;
  explain: (question: string, jobId?: string) => void;
  canAsk: boolean;
};

export function AgentProposal({
  proposal,
  onPreview,
  revising,
  decision,
  accept,
  reject,
  ...job
}: Props) {
  const { kind, cost, plan, decoded, expires } = proposal;
  const en=getProductLocale()==="en";
  const description=en&&proposal.descriptionEn?proposal.descriptionEn:proposal.description;
  const [dirty, setDirty] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [checked, setChecked] = useState(false);
  const [expired, setExpired] = useState(() => Date.now() >= expires);
  useEffect(() => {
    if (decision || expired) return;
    const timer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, expires - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [decision, expires, expired]);

  return (
    <section
      className="rl-tutor-proposal"
      aria-label={actionNames()[kind] + reportText("方案")}
    >
      <strong>
        {actionNames()[kind]} ·{" "}
        {decision?.type === "job"
          ? reportText("作业记录")
          : decision?.type === "closed"
            ? reportText("已关闭")
            : decision
              ? reportText("正在提交")
              : expired
                ? reportText("方案已过期")
                : reportText("待你确认")}
      </strong>
      <div>
        <CardText text={description} />
      </div>
      {kind==="lock" && !decision && <ManualLockChart plan={plan}/>}
      {kind === "solve" && !decision && (
        <AgentTree
          scenario={proposal.scenario}
          key={proposal.id}
          plan={plan}
          disabled={revising || expired}
          onPreview={onPreview}
          onDirtyChange={setDirty}
        />
      )}
      {dirty && !decision && (
        <div role="status">{reportText("方案有修改，请先重新预检。")}</div>
      )}
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>{reportText("完整方案与预检成本")}</summary>
        {expanded && (
          <>
            <div>{reportText("计划")}</div>
            <pre>{JSON.stringify(plan, null, 2)}</pre>
            <div>{reportText("成本与预检")}</div>
            <pre>{JSON.stringify(cost, null, 2)}</pre>
          </>
        )}
      </details>
      {decision?.type === "job" ? (
        <JobProgress task={decision.task} {...job} />
      ) : decision?.type === "closed" ? (
        <div role="status">{decision.text}</div>
      ) : expired ? (
        <div role="status">{reportText("请重新提问并核对新方案。")}</div>
      ) : (
        <>
          {decoded && (
            <label>
              <input
                type="checkbox"
                checked={checked}
                disabled={!!decision}
                onChange={(event) => setChecked(event.target.checked)}
              />
              {reportText(
                "我同意使用存档解码策略，无法还原量化前的原始策略。",
              )}{" "}
            </label>
          )}
          <div className="rl-tutor-muted">
            {en?"Expires at ":""}{new Date(expires).toLocaleTimeString()}{reportText("前有效。发送新问题会放弃此方案。")}{" "}
          </div>
          <div className="rl-tutor-row">
            <button
              type="button"
              disabled={!!decision || revising}
              onClick={reject}
            >
              {reportText("拒绝")}{" "}
            </button>
            <button
              type="button"
              className="rl-tutor-primary"
              disabled={
                dirty || revising || !!decision || (decoded && !checked)
              }
              onClick={() => accept(decoded && checked)}
            >
              {decision
                ? reportText("正在提交…")
                : reportText("确认") +
                  (getProductLocale() === "en" || kind === "lock" ? " " : "") +
                  actionNames()[kind]}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
