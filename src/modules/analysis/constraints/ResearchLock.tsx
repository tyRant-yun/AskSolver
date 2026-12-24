import { useProductLocale } from "../../../i18n/product-locale";
import { ConvertPolicy } from "../NodeAvailability";
import type { SourcePosition } from "../resident-archive-route";
import type { ResidentKey } from "../gpu-adapter";
import { lockBlock, lockReasons } from "../node-availability";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { Board, Dialog, Icon } from "../../../shared/ui";
import { archiveNumber, frequency, lockAction } from "../archive-display";
import { url } from "../study-file-info";
import { LockEditor, initialDraft, planFor, position, referenceIssue } from "./LockEditor";
import { LockResult } from "./LockResult";
import {
  job, message, preview, record, research, statuses,
  type Attempt, type Job, type Preview,
} from "./research";
import "./research-lock.css";

type Props = { view: ArchivedStudyView };

function matchesReference(view: ArchivedStudyView, decoded: boolean,
  receipt: Pick<Preview, "referencePolicy" | "referenceEncoding">) {
  if (decoded)
    return receipt.referencePolicy === "decoded" && !!receipt.referenceEncoding
      && receipt.referenceEncoding === view.study.lockReference?.encoding;
  return receipt.referencePolicy !== "decoded";
}

function restore(key: string, view: ArchivedStudyView): { attempt?: Attempt; error?: string } {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return {};
    const attempt = record.parse(JSON.parse(raw));
    const plan = attempt.submission.plan;
    const issue = referenceIssue(view, plan.referencePolicy === "decoded");
    if (issue && !attempt.jobId) return { error: issue };
    if (plan.studyId === view.identity && JSON.stringify(plan.path) === JSON.stringify(view.study.path))
      return { attempt };
    return { error: "保存的任务与当前节点不匹配，请重新预览。" };
  } catch {
    return { error: "无法恢复本页的任务记录。请先检查任务状态，避免重复提交。" };
  }
}

function active(job: Job | undefined) {
  return !job || job.status === "queued" || job.status === "running" || job.status === "cancelling";
}

function Experiment({ view, storageKey }: Props & { storageKey: string }) {
  const [saved] = useState(() => restore(storageKey, view));
  const [draft, setDraft] = useState(() => initialDraft(view));
  const [review, setReview] = useState<Preview>();
  const [attempt, setAttempt] = useState<Attempt | undefined>(saved.attempt);
  const [current, setCurrent] = useState<Job>();
  const [busy, setBusy] = useState<"preview" | "submit" | "cancel">();
  const [error, setError] = useState(saved.error ?? "");
  const [warning, setWarning] = useState("");
  const pendingRequest = useRef<AbortController | null>(null);
  const pollDelay = useRef(250);
  useEffect(() => () => pendingRequest.current?.abort(), []);
  const id = attempt?.jobId;
  const plan = attempt?.submission.plan;
  const decoded = plan?.referencePolicy === "decoded";
  const blocked = referenceIssue(view, plan ? decoded : draft.useDecoded);
  const completed = current?.status === "succeeded" ? current.result : null;
  const result = completed && matchesReference(view, decoded, completed) ? completed : null;

  function remember(value?: Attempt) {
    setAttempt(value);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
      setWarning("");
    } catch {
      setWarning("浏览器无法保存重连记录，请保持面板打开。");
    }
  }

  useEffect(() => {
    if (!id || !active(current) || busy || error) {
      pollDelay.current = 250;
      return;
    }
    const controller = new AbortController();
    // Each response schedules the next poll. Reopening a saved job reads it immediately.
    const delay = current ? pollDelay.current : 0;
    const timer = window.setTimeout(() => {
      void research("job.get", { jobId: id }, job, controller.signal).then(next => {
        if (controller.signal.aborted) return;
        if (next.jobId !== id) setError("收到其他任务的回执，请重新连接。");
        else {
          pollDelay.current = Math.min(2000, delay * 2 || 250);
          setCurrent(next);
        }
      }, reason => {
        if (!controller.signal.aborted) setError(message(reason));
      });
    }, delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [id, busy, current, error]);

  async function inspect() {
    const requestController = pendingRequest.current = new AbortController();
    setBusy("preview");
    setError("");
    setReview(undefined);
    try {
      const request = planFor(view, draft);
      const next = await research("constraint.preview", request, preview, requestController.signal);
      if (requestController.signal.aborted) return;
      if (next.plan.studyId !== view.identity || JSON.stringify(next.plan.path) !== JSON.stringify(view.study.path))
        throw Error("预览与当前研究档或节点不匹配。");
      if (next.plan.referencePolicy !== request.referencePolicy || !matchesReference(view, draft.useDecoded, next))
        throw Error("预览回执与所选参考策略不一致，请重新读取研究档。");
      setReview(next);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(undefined);
    }
  }

  async function submit() {
    // Save the full original envelope before dispatch. A lost reply can only
    // be retried with the same plan, preview, intent and request identifiers.
    const pending = attempt ?? (review && {
      submission: { plan: review.plan, previewId: review.previewId, intentId: review.intentId,
        requestId: crypto.randomUUID() },
    });
    if (!pending) return;
    if (blocked || referenceIssue(view, pending.submission.plan.referencePolicy === "decoded")) {
      setError(blocked || "提交计划的参考策略与当前研究档不符，请重新预览。");
      return;
    }
    const requestController = pendingRequest.current = new AbortController();
    setError("");
    setBusy("submit");
    remember(pending);
    try {
      const next = await research("experiment.submit", pending.submission, job, requestController.signal);
      if (requestController.signal.aborted) return;
      remember({ ...pending, jobId: next.jobId });
      setCurrent(next.status === "succeeded" && !next.result ? undefined : next);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(undefined);
    }
  }

  async function cancel() {
    if (!id) return;
    const requestController = pendingRequest.current = new AbortController();
    setError("");
    setBusy("cancel");
    try {
      const next = await research("job.cancel", { jobId: id }, job, requestController.signal);
      if (next.jobId !== id) throw Error("取消回执与任务不匹配。");
      setCurrent(next);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(undefined);
    }
  }

  function reset() {
    remember();
    setDraft(previous => ({ ...previous, useDecoded: false }));
    setReview(undefined);
    setCurrent(undefined);
    setError("");
  }

  const status = busy === "preview" ? "核对策略与支付…" : busy === "submit" ? "正在提交…"
    : busy === "cancel" ? "正在请求取消…" : current ? statuses[current.status]
    : id ? "正在重连…" : attempt ? "尚未确认提交" : review ? "预览通过" : "原档只读";
  return <div className="rl-lock">
    <div className="rl-lock-context">
      <Board cards={view.publicBoard} small />
      <span>{view.actor === 0 ? "OOP" : "IP"} 行动 · 底池 {archiveNumber(view.potBb, " bb")}</span>
      <span>锁点 · {position(view, view.study.path.length)}</span>
    </div>
    <div className="rl-lock-scroll" key={attempt ? "task" : "edit"}>
      {!plan ? <LockEditor view={view} draft={draft} change={patch => {
        setDraft({ ...draft, ...patch });
        setReview(undefined);
        setError("");
      }} preview={review} busy={!!busy} /> : <>
        <div className="rl-lock-progress">
          <h3>{plan.mode === "response" ? "固定对手 · 最佳回应" : "受限均衡"} · {plan.rounds} 轮
            {decoded && <span className="rl-lock-precision"> · 存档解码策略</span>}
          </h3>
          <p>观察根 · {position(view, plan.root.length)}{"　"}
            {plan.rule.kind === "manual" ? "手工锁定 " + Object.keys(plan.rule.rows).length + " 个组合"
              : (plan.rule.kind === "aggregate" ? "总频率" : "按 EV 分配") + " · "
                + lockAction(plan.rule.action) + " " + (plan.rule.deltaPp > 0 ? "+" : "") + plan.rule.deltaPp + " 个百分点"}
          </p>
          {id && <small>任务 {id}</small>}
          {current?.message && <p>{current.message}</p>}
          {active(current) && <p>{id ? "关闭面板不会停止任务。回到这个节点可继续查看进度。"
            : "如未收到回执，请重试同一提交。重复提交将沿用本次实验意图。"}</p>}
          {current?.status === "succeeded" && !result && <p role="alert">
            {completed ? "结果与所选参考策略不一致，无法比较。" : "任务完成，未收到可打开的派生档回执。"}
          </p>}
        </div>
        {result && <LockResult plan={plan} result={result} />}
      </>}
    </div>
    <div className="rl-lock-footer">
      <div role="status" aria-live="polite">
        <b>{status}</b>
        {!error && !warning && !attempt && <span> · 锁点到达 {frequency(view.study.absoluteReach)}</span>}
        {warning && <span>{warning}</span>}
        {error && <span role="alert">{error}</span>}
      </div>
      {!attempt ? <>
        <button type="button" disabled={!!busy || !!review || !!blocked} onClick={inspect}>预览约束</button>
        <button type="button" className="rl-lock-primary" disabled={!!busy || !review || !!blocked} onClick={submit}>提交实验</button>
      </> : result ? <>
        <button type="button" onClick={reset}>新建实验</button>
        <a className="rl-lock-primary" href={url(result.studyId)}><span>打开派生档</span></a>
      </> : !active(current) ? <button type="button" onClick={reset}>新建实验</button>
        : id ? <>
          <button type="button" disabled={!!busy || !error} onClick={() => setError("")}>重新连接</button>
          <button type="button" disabled={!!busy || current?.status === "cancelling"} onClick={cancel}>取消任务</button>
        </> : <>
          <button type="button" disabled={!!busy} onClick={reset}>放弃重试</button>
          <button type="button" disabled={!!busy || !!blocked} className="rl-lock-primary" onClick={submit}>重试提交</button>
        </>}
    </div>
  </div>;
}

export function ResearchLock({ view, managed, pending = false, readError = false, convert }: { view?: ArchivedStudyView; managed:boolean; pending?:boolean; readError?:boolean; convert?:{source:ResidentKey;position:SourcePosition} }) {
  const [writing,setWriting] = useState(false);
  const en = useProductLocale().locale === "en";
  const [host, setHost] = useState<Element | null>(null);
  const key = "riverline.research.lock.v1:" + view?.identity + ":" + JSON.stringify(view?.study.path);
  const block = lockBlock(view, managed, pending, readError);
  const reason = block && lockReasons[block][en ? 1 : 0];
  return <>
    <button type="button" aria-haspopup="dialog"
      title={reason || "节点锁定 · Node Lock"}
      onClick={event => setHost(event.currentTarget.closest(".riverline-study") ?? document.body)}>
      <Icon name="sliders" size={15} />{en ? "Node Lock" : "节点锁定"}
    </button>
    {host && createPortal(
      <Dialog title={en ? "Node Lock" : "节点锁定 · Node Lock"} onClose={() => {if(!writing) setHost(null);}}>
        {view && !reason ? <Experiment key={key + JSON.stringify(view.study.lockReference)} view={view} storageKey={key} /> : <section className="resident-tools"><p role="status">{reason}</p>
          {block === "unmanaged" && convert && <ConvertPolicy {...convert} managedOnly onWriting={setWriting} />}
        </section>}
      </Dialog>, host)}
  </>;
}
