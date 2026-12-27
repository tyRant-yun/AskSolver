import { useEffect, useRef, useState, type ReactNode } from "react";
import { z } from "zod";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { pairedHistory, type PairedJob } from "../../../../contracts/research-paired-report";
import { experimentVersion } from "../../../../contracts/research-opponent";
import { OpponentStudy } from "./OpponentStudy";
import { pairedVersion } from "../../../../contracts/research-paired";
import { downloadText } from "../../../shared/download";
import { PairedComparison, pairedMarkdown } from "./PairedComparison";
import { PairedEditor, Preflight } from "./PairedEditor";
import { HelpButton, LockHelp, LockHelpPanel, LockNotice } from "./LockHelp";
import { usePairedJob } from "./use-paired-job";
import { initialSheet, makePairedPlan, pathLabel, tr, type Settings, type Sheet } from "./paired-model";
import { message, research, statuses } from "./research";
import "./paired-lock.css";

const capabilities = z.object({
  lock: z.object({ paired: z.object({ version: z.literal(pairedVersion), opponentProtocol: z.string().optional() }).optional() }).nullable(),
  operations: z.array(z.string()),
});
type History = z.infer<typeof pairedHistory>;
type EntryProps = { view: ArchivedStudyView; fallback: (choose?: () => void, opponent?:()=>void) => ReactNode; river: boolean };
const jobStatus = (s: PairedJob["status"]) => tr(statuses[s], s);
const bySource = (list: History, id: string) => list.filter(x => x.version === pairedVersion && x.referenceStudyId === id);

export function PairedEntry({ view, fallback, river }: EntryProps) {
  const [paired, choose] = useState(!river);
  const [opponent, model]=useState(false);
  const [support, setSupport] = useState<{ ready: boolean; models:boolean; history: History; studies:History }>();
  const [error, setError] = useState("");
  const [retry, refresh] = useState(0);
  const policy = view.study.lockReference?.sourcePolicySha256;
  const id = view.identity;
  useEffect(() => {
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    setError("");
    void research("capabilities.get", {}, capabilities, signal).then(async caps => {
      const list = caps.operations.includes("job.list") ? await research("job.list", {}, pairedHistory, signal) : [];
      if (!signal.aborted) setSupport({ ready: !!caps.lock?.paired,
        models:caps.lock?.paired?.opponentProtocol===experimentVersion, history: bySource(list, id),
        studies:list.filter(x=>x.version===experimentVersion && x.referenceStudyId===id) });
    }).catch(e => { if (!signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, [id, retry]);
  const showModels=support && (support.models||support.studies.length) && policy
    ? ()=>model(true) : undefined;
  if (opponent && support && policy) return <OpponentStudy view={view} policy={policy} initial={support.studies}
    ready={support.models} back={()=>{model(false);choose(true);}}/>;
  if (!paired) return fallback(support && (support.ready || support.history.length) ? () => choose(true) : undefined,showModels);
  if (!support || error) return <div className="rl-lock pl-shell"><div className="rl-lock-context">
    <span role="status">{error || tr("正在核对三街能力…", "Checking three-street support…")}</span>
    {error && <button type="button" onClick={() => refresh(i => i + 1)}>{tr("重试", "Retry")}</button>}
  </div></div>;
  if ((!support.ready && !support.history.length) || !policy)
    return support.studies.length && policy
      ? <OpponentStudy view={view} policy={policy} initial={support.studies} ready={false} back={()=>choose(false)}/>
      : fallback();
  return <PairedLock view={view} policy={policy} initial={support.history} ready={support.ready}
    toLegacy={river ? () => choose(false) : undefined} toOpponent={showModels} />;
}

type Props = { view: ArchivedStudyView; policy: string; initial: History; ready: boolean; toLegacy?: () => void; toOpponent?:()=>void };
function PairedLock({ view, policy, initial, ready, toLegacy, toOpponent }: Props) {
  const id = view.identity;
  const job = usePairedJob(id, policy, view.study.path);
  const { current, busy, review, uncertain, running } = job;
  const result = current?.result;
  const [history, record] = useState(initial);
  const [historyIssue, issue] = useState("");
  const [sheets, save] = useState(() => [initialSheet()]);
  const sheet = sheets[sheets.length - 1];
  const [settings, setup] = useState<Settings>(() => ({
    studyId: id, policySha256: policy, mode: "response", rounds: "128", target: "0.01",
    root: view.study.path.slice(0, view.study.path.reduce<number>((d, x, i) => typeof x === "string" ? i + 1 : d, 0)),
  }));
  const [dirty, mark] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const editing = !job.id && !review && !uncertain;
  const state = current?.status;
  useEffect(() => { scroller.current?.scrollTo(0, 0); }, [editing, job.id, result]);
  useEffect(() => {
    if (!job.id || running) return;
    const ctrl = new AbortController();
    void research("job.list", {}, pairedHistory, ctrl.signal).then(rows => {
      if (!ctrl.signal.aborted) { record(bySource(rows, id)); issue(""); }
    }, e => { if (!ctrl.signal.aborted) issue(message(e)); });
    return () => ctrl.abort();
  }, [id, job.id, running]);
  function change(next: Sheet) {
    save(prev => [...prev.slice(-31), next]);
    job.clear();
  }
  const status = busy === "inspect" ? tr("核对策略与预算…", "Checking policy and cost…")
    : busy === "submit" ? tr("正在提交…", "Submitting…") : busy === "cancel" ? tr("正在取消…", "Cancelling…")
    : state ? jobStatus(state) : job.id ? tr("读取历史作业…", "Reading job…")
    : uncertain ? tr("提交未确认，重试将沿用原请求。", "Unconfirmed. Retry with the original request.")
    : review ? tr("已预检，确认后开始计算", "Checked. Confirm to run.")
    : dirty ? tr("请应用或清空输入后继续", "Apply or clear input first.")
    : tr("原档只读 · 100 cbb = 1 bb", "Read-only source · 100 cbb = 1 bb");
  const reset = () => { job.open(); mark(false); };
  return <LockHelp><div className="rl-lock pl-shell" data-paired-lock={pairedVersion}>
    <div className="rl-lock-context pl-heading">
      <strong>{tr("配对实验", "Paired study")}</strong>
      <span title={id}>{id.slice(0, 10)}</span>
      <select aria-label={tr("本档实验历史", "Study experiment history")} value=""
        disabled={!history.length || !!busy || running || uncertain || dirty}
        onChange={e => { if (e.target.value) job.open(e.target.value); }}>
        <option value="">{tr("本档实验历史", "History")} · {history.length}</option>
        {history.map(h => <option key={h.jobId} value={h.jobId}>{jobStatus(h.status)} · {pathLabel(h.referencePath ?? [])} · {h.jobId.slice(0, 8)}</option>)}
      </select>
      {toOpponent && <button type="button" disabled={!!busy||running||uncertain||dirty} onClick={toOpponent}>
        {tr("对手偏差研究", "Opponent study")}</button>}
      {toLegacy && <button type="button" disabled={!!busy || running || uncertain || dirty} onClick={toLegacy}>
        {tr("河牌单点存档", "River archive")}</button>}
      <HelpButton topic="paired" />
      <LockHelpPanel />
    </div>
    <div ref={scroller} className="rl-lock-scroll">
      {(historyIssue || job.warning) && <p role="alert">{historyIssue || job.warning}</p>}
      {editing ? ready ? <fieldset disabled={!!busy} className="pl-fieldset">
        <PairedEditor anchor={view} sheet={sheet} settings={settings} dirty={dirty} mark={mark}
          change={change} setup={patch => { setup(v => ({ ...v, ...patch })); job.clear(); }}
          canUndo={sheets.length > 1} undo={() => { save(prev => prev.slice(0, -1)); job.clear(); }} />
      </fieldset> : <p>{tr("三街研究模块未启用。可从历史中重开已完成的报告。", "Paired module unavailable. Reopen completed reports in history.")}</p>
        : result ? <PairedComparison key={result.jobId} result={result} />
        : job.id ? <div className="pl-run">
          <h3>{status}</h3><p>{job.id}</p>
          {current?.message && (state === "failed"
            ? <LockNotice error={current.message} /> : <p role="alert">{current.message}</p>)}
          {running ? <p>{tr("可以关闭窗口，之后从本档实验历史重开。关闭窗口不会取消作业。",
            "Reopen via this study’s history. Closing the dialog leaves the job running.")}</p>
            : <p>{tr("未登记实验结果，原档保持不变。", "No result recorded. The original stays unchanged.")}</p>}
        </div>
        : review ? <Preflight review={review} /> : <p>{status}</p>}
    </div>
    <div className="rl-lock-footer">
      <div role="status" aria-live="polite">{job.error
        ? <LockNotice error={job.error} submitted={!!job.id || uncertain} /> : status}</div>
      {result ? <>
        <button type="button" onClick={reset}>{tr("返回编辑", "Edit")}</button>
        <button type="button" className="rl-lock-primary"
          onClick={() => downloadText("asksolver-research.md", pairedMarkdown(result), "text/markdown;charset=utf-8")}>
          {tr("导出证据", "Export")}</button>
      </> : uncertain ? <>
        <button type="button" disabled={!!busy} onClick={reset}>{tr("放弃重试", "Discard")}</button>
        <button type="button" className="rl-lock-primary" disabled={!!busy || !ready} onClick={job.submit}>{tr("原请求重试", "Retry")}</button>
      </> : job.id ? <>
        <button type="button" disabled={!!busy || (running && !job.error)} onClick={reset}>{tr("返回编辑", "Edit")}</button>
        {job.error ? <button type="button" disabled={!!busy} onClick={job.clear}>{tr("重连", "Reconnect")}</button>
          : running ? <button type="button" disabled={!!busy || state === "cancelling"} onClick={job.cancel}>{tr("取消作业", "Cancel job")}</button>
            : <span />}
      </> : review ? <>
        <button type="button" disabled={!!busy} onClick={reset}>{tr("修改约束", "Edit locks")}</button>
        <button type="button" className="rl-lock-primary" disabled={!!busy} onClick={job.submit}>{tr("确认计算", "Run")}</button>
      </> : <>
        <button type="button" disabled={!!busy || dirty || (!sheet.points.length && !sheet.observe.length)}
          onClick={() => change(initialSheet())}>{tr("清空草稿", "Clear draft")}</button>
        <button type="button" className="rl-lock-primary" disabled={!ready || !!busy || dirty || !sheet.points.length}
          onClick={() => job.inspect(() => makePairedPlan(sheet, settings))}>{tr("预检成本", "Check cost")}</button>
      </>}
    </div>
  </div></LockHelp>;
}
