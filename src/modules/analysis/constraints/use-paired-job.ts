import { useEffect, useRef, useState } from "react";
import type { LockPlan } from "../../../../contracts/research";
import {
  pairedJob, pairedPreview, type PairedJob, type PairedPreview,
} from "../../../../contracts/research-paired-report";
import { message, record, research, type Attempt } from "./research";
import { tr } from "./paired-model";

type Reference = { studyId: string; policySha256: string };
const mismatch = () => Error(tr("原档或作业身份不一致，请重新打开。", "Study or job mismatch. Reopen the original study."));
const matches = (ref: Reference, plan: LockPlan) =>
  plan.studyId === ref.studyId && plan.paired?.policySha256 === ref.policySha256;
const active = (job?: PairedJob) => !job || ["queued", "running", "cancelling"].includes(job.status);

function recover(key: string, ref: Reference) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return {};
    const saved = record.parse(JSON.parse(raw));
    if (!matches(ref, saved.submission.plan)) throw mismatch();
    return { saved };
  } catch {
    return { warning: tr("无法恢复上次提交，请核对本档历史。", "Cannot restore submission. Check study history.") };
  }
}

function verify(ref: Reference, job: PairedJob, expected?: string, submitted?: Attempt) {
  const r = job.result;
  if ((expected && expected !== job.jobId) || (job.status === "succeeded") !== !!r ||
      (r && (r.jobId !== job.jobId || r.referenceStudyId !== ref.studyId ||
        r.referencePolicySha256 !== ref.policySha256 || !matches(ref, r.plan) ||
        (submitted && r.previewId !== submitted.submission.previewId)))) throw mismatch();
  return job;
}

export function usePairedJob(studyId: string, policySha256: string, entry: LockPlan["path"]) {
  const key = "asksolver.node-lock.v2:" + studyId + ":" + JSON.stringify(entry);
  const ref = { studyId, policySha256 };
  const [restored] = useState(() => recover(key, ref));
  const [warning, warn] = useState(restored.warning);
  const [attempt, setAttempt] = useState<Attempt | undefined>(restored.saved);
  const [id, setId] = useState(restored.saved?.jobId);
  const [current, setCurrent] = useState<PairedJob>();
  const [review, setReview] = useState<PairedPreview>();
  const [busy, setBusy] = useState<"inspect" | "submit" | "cancel">();
  const [error, fail] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const running = !!id && active(current);
  function remember(value?: Attempt) {
    setAttempt(value);
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
      warn(undefined);
    } catch {
      warn(tr("无法写入重连信息，请通过本档历史找回作业。", "Reconnect storage unavailable. Use study history."));
    }
  }

  useEffect(() => {
    if (!running || !id || busy || error) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await research("job.get", { jobId: id }, pairedJob, ctrl.signal);
        if (!ctrl.signal.aborted) setCurrent(verify({ studyId, policySha256 }, data, id, attempt));
      } catch (e) { if (!ctrl.signal.aborted) fail(message(e)); }
    }, current ? 350 : 0);
    return () => { ctrl.abort(); window.clearTimeout(timer); };
  }, [id, current, running, error, attempt, studyId, policySha256, busy]);

  function open(jobId?: string) {
    request.current?.abort();
    setId(jobId);
    setCurrent(undefined);
    setReview(undefined);
    remember();
    fail("");
  }
  async function send(kind: NonNullable<typeof busy>, action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const ctrl = request.current = new AbortController();
    fail("");
    setBusy(kind);
    try { await action(ctrl.signal); }
    catch (e) { if (!ctrl.signal.aborted) fail(message(e)); }
    finally {
      if (request.current === ctrl) {
        request.current = null;
        if (!ctrl.signal.aborted) setBusy(undefined);
      }
    }
  }
  function inspect(make: () => LockPlan) {
    return send("inspect", async signal => {
      const plan = make();
      const next = await research("constraint.preview", plan, pairedPreview, signal);
      signal.throwIfAborted();
      if (!matches(ref, plan) || JSON.stringify(next.plan) !== JSON.stringify(plan) ||
          next.referenceStudyId !== studyId || next.referencePolicySha256 !== policySha256) throw mismatch();
      setReview(next);
    });
  }
  function submit() {
    return send("submit", async signal => {
      const next = attempt ?? (review && { submission: { plan: review.plan, previewId: review.previewId,
        intentId: review.intentId, requestId: crypto.randomUUID() } });
      if (!next || !matches(ref, next.submission.plan)) throw mismatch();
      // Persist before sending so reconnecting never creates a second intent.
      remember(next);
      const job = verify(ref, await research("experiment.submit", next.submission, pairedJob, signal), undefined, next);
      signal.throwIfAborted();
      remember({ ...next, jobId: job.jobId });
      setId(job.jobId);
      setCurrent(job);
    });
  }
  function cancel() {
    if (id) return send("cancel", async signal => {
      const next = await research("job.cancel", { jobId: id }, pairedJob, signal);
      signal.throwIfAborted();
      setCurrent(verify(ref, next, id, attempt));
    });
  }
  return { id, review, current, busy, running, warning, error, uncertain: !!attempt && !id,
    open, inspect, submit, cancel, clear: () => fail("") };
}
