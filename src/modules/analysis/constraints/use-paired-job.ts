import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { experimentSubmit, researchOperations, type ConstraintPlan, type LockPlan } from "../../../../contracts/research";
import { pairedJob, pairedPreview } from "../../../../contracts/research-paired-report";
import { opponentJob, opponentPreview } from "../../../../contracts/research-opponent-report";
import { message, record, research } from "./research";
import { tr } from "./paired-model";

type Reference = { studyId: string; policySha256: string };
type Quote<P> = { plan:P; intentId:string; previewId:string; referenceStudyId:string; referencePolicySha256:string };
type Saved<P> = { submission:{plan:P; intentId:string; previewId:string; requestId:string}; jobId?:string };
type State<P> = {
  jobId:string; status:string; experiment?:P;
  result?:{plan:P; jobId:string; previewId:string; referenceStudyId:string; referencePolicySha256:string};
};
const mismatch = () => Error(tr("原档或作业身份不一致，请重新打开。", "Study or job mismatch. Reopen the original study."));
const active = (job?: {status:string}) => !job || ["queued", "running", "cancelling"].includes(job.status);

// Share idempotent submissions and recovery. Each editor retains an independent,
// strict wire schema and cannot mistake the other editor's confirmation or history.
function createJobHook<Plan extends ConstraintPlan, Preview extends Quote<Plan>, Job extends State<Plan>>(
  prefix: string,
  schemas: { preview:z.ZodType<Preview>; job:z.ZodType<Job>; record:z.ZodType<Saved<Plan>> },
  matches: (ref:Reference, plan:Plan)=>boolean,
) {
  type Attempt=Saved<Plan>;
  function recover(key: string, ref: Reference) {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return {};
      const saved = schemas.record.parse(JSON.parse(raw));
      if (!matches(ref, saved.submission.plan)) throw mismatch();
      return { saved };
    } catch {
      return { warning: tr("无法恢复上次提交，请核对本档历史。", "Cannot restore submission. Check study history.") };
    }
  }

  function verify(ref: Reference, job: Job, expected?: string, submitted?: Attempt) {
    const r = job.result;
    if ((expected && expected !== job.jobId) || (job.experiment && !matches(ref,job.experiment)) || (job.status === "succeeded") !== !!r ||
        (r && (r.jobId !== job.jobId || r.referenceStudyId !== ref.studyId ||
          r.referencePolicySha256 !== ref.policySha256 || !matches(ref, r.plan) ||
          (submitted && r.previewId !== submitted.submission.previewId)))) throw mismatch();
    return job;
  }

  return function useJob(studyId: string, policySha256: string, entry: LockPlan["path"]) {
    const key = prefix + studyId + ":" + JSON.stringify(entry);
    const ref = { studyId, policySha256 };
    const [restored] = useState(() => recover(key, ref));
    const [warning, warn] = useState(restored.warning);
    const [attempt, setAttempt] = useState<Attempt | undefined>(restored.saved);
    const [id, setId] = useState(restored.saved?.jobId);
    const [current, setCurrent] = useState<Job>();
    const [review, setReview] = useState<Preview>();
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
          const data = await research("job.get", { jobId: id }, schemas.job, ctrl.signal);
          if (!ctrl.signal.aborted) setCurrent(verify({ studyId, policySha256 }, data, id, attempt));
        } catch (e) { if (!ctrl.signal.aborted) fail(message(e)); }
      }, current ? 350 : 0);
      return () => { ctrl.abort(); window.clearTimeout(timer); };
    }, [id, current, running, error, attempt, studyId, policySha256, busy]);

    function open(jobId?: string) {
      request.current?.abort();
      request.current=null;
      setBusy(undefined);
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
    function inspect(make: () => Plan) {
      return send("inspect", async signal => {
        const plan = make();
        const next = await research("constraint.preview", plan, schemas.preview, signal);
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
        const job = verify(ref, await research("experiment.submit", researchOperations["experiment.submit"].parse(next.submission), schemas.job, signal), undefined, next);
        signal.throwIfAborted();
        remember({ ...next, jobId: job.jobId });
        setId(job.jobId);
        setCurrent(job);
      });
    }
    function cancel() {
      if (id) return send("cancel", async signal => {
        const next = await research("job.cancel", { jobId: id }, schemas.job, signal);
        signal.throwIfAborted();
        setCurrent(verify(ref, next, id, attempt));
      });
    }
    function stop() {
      if(busy!=="inspect") return;
      request.current?.abort();
      request.current=null;
      setBusy(undefined);
      fail(tr("已停止预检，输入已保留。","Preview cancelled. Your inputs are unchanged."));
    }
    return { id, stop, review, current, busy, running, warning, error, uncertain: !!attempt && !id,
      open, inspect, submit, cancel, clear: () => fail("") };
  };
}

export const usePairedJob = createJobHook(
  "asksolver.node-lock.v2:",{job:pairedJob,preview:pairedPreview,record},
  (ref,plan)=>plan.studyId===ref.studyId && plan.paired?.policySha256===ref.policySha256,
);
export const useOpponentJob = createJobHook(
  "asksolver.opponent.v1:",
  {job:opponentJob,preview:opponentPreview,record:z.strictObject({submission:experimentSubmit,jobId:z.string().uuid().optional()})},
  (ref,plan)=>plan.studyId===ref.studyId && plan.rule.policySha256===ref.policySha256,
);
