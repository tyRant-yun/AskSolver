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

export function JobProgress({
  task,
  onUpdate,
  explain,
  canAsk,
}: {
  task: TaskState;
  onUpdate: (next: TaskState) => void;
  explain: (question: string, jobId?: string) => void;
  canAsk: boolean;
}) {
  const [error, setError] = useState("");
  const update = useEffectEvent(onUpdate);
  const [recheck,setRecheck]=useState(false);
  const [checked,setChecked]=useState(false);
  const { jobId, status, detail, studyId } = task;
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
        {detail && <div>{detail}</div>}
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
      {status==="succeeded"&&!studyId&&!task.paired&&!error&&(
        checked?<small>{getProductLocale()==="en"?"No verified paired report.":"无可核对的配对报告。"}</small>:
        <button type="button" disabled={recheck} onClick={()=>setRecheck(true)}>
          {getProductLocale()==="en"?"Recheck local report":"复查本机报告"}</button>
      )}
      {task.paired&&<>
        <PairedCard report={task.paired}/>
        <button type="button" className="rl-tutor-primary" disabled={!canAsk}
          onClick={()=>explain(getProductLocale()==="en"?"Explain the paired result, convergence and limits.":"请说明这次配对实验的收益差、质量和局限。",jobId)}>
          {getProductLocale()==="en"?"Explain this report":"讲解本次报告"}
        </button>
      </>}
      {status === "succeeded" && studyId && (
        <button
          type="button"
          className="rl-tutor-primary"
          title={reportText("向模型发送作业和档案编号，在工作台展示并讲解结果")}
          disabled={!canAsk}
          onClick={() =>
            explain(
              reportText(
                "请展示并讲解这次作业的结果，说明策略、质量和局限。jobId=",
              ) +
                jobId +
                "，studyId=" +
                studyId,
              jobId,
            )
          }
        >
          {reportText("展示并讲解结果")}{" "}
        </button>
      )}
    </div>
  );
}

type Props = {
  proposal: Proposal;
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
  const { kind, description, cost, plan, decoded, expires } = proposal;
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
            {new Date(expires).toLocaleTimeString()}{" "}
            {reportText("前有效。发送新问题会放弃此方案。")}{" "}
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
