import { getProductLocale } from "../../../i18n/product-locale";
import { studyText } from "../../../i18n/study-copy";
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
import { Link } from "react-router-dom";
import { resumeVisit } from "../archive-visit";
import { derivedTarget } from "./lock-navigation";
import { LockEditor, initialDraft, planFor, position, referenceIssue, lockContext } from "./LockEditor";
import { HelpButton, LockHelp, LockHelpPanel, LockNotice } from "./LockHelp";
import { LockResult } from "./LockResult";
import { PairedEntry } from "./PairedLock";
import {
  job, message, preview, record, research, statuses,
  type Attempt, type Job, type Preview,
} from "./research";
import "./research-lock.css";

type Props = { view: ArchivedStudyView };

function matchesReference(view: ArchivedStudyView, decoded: boolean,
  receipt: Pick<Preview, "referencePolicy" | "referenceEncoding" | "referenceStudyId" | "referencePath" | "referencePolicySha256">) {
  if (decoded)
    return receipt.referencePolicy === "decoded" && !!receipt.referenceEncoding
      && receipt.referenceEncoding === view.study.lockReference?.encoding;
  if(view.study.lockReference?.sourcePolicySha256)
    return receipt.referencePolicy==="exact"&&receipt.referenceEncoding===view.study.lockReference.encoding&&
      receipt.referenceStudyId===view.identity&&JSON.stringify(receipt.referencePath)===JSON.stringify(view.study.path)&&
      receipt.referencePolicySha256===view.study.lockReference.sourcePolicySha256;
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
    return { error: studyText("savedJobDoesNotMatchThisNodePreview") };
  } catch {
    return { error: studyText("couldNotRestoreTheTaskRecordCheckJob") };
  }
}

function active(job: Job | undefined) {
  return !job || job.status === "queued" || job.status === "running" || job.status === "cancelling";
}

function Experiment({ view, storageKey, pair, opponent }: Props & { storageKey: string; pair?: () => void; opponent?: () => void }) {
  const [saved] = useState(() => restore(storageKey, view));
  const [draft, setDraft] = useState(() => initialDraft(view));
  const [compareRoot, setCompareRoot] = useState(true);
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
  const target = result && plan && derivedTarget(view, plan, result.studyId, compareRoot,
    resumeVisit(view.identity, view.path.join(".")));
  const en = getProductLocale() === "en";

  function remember(value?: Attempt) {
    setAttempt(value);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
      setWarning("");
    } catch {
      setWarning(studyText("cannotSaveReconnectionInformationKeepThisPanelOpen"));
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
        if (next.jobId !== id) setError(studyText("receivedAReceiptForAnotherJobReconnect"));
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
        throw Error(studyText("previewDoesNotMatchTheCurrentArchiveOr"));
      if (next.plan.referencePolicy !== request.referencePolicy || !matchesReference(view, draft.useDecoded, next))
        throw Error(studyText("previewReferenceDiffersFromTheSelectedStrategyReload"));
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
      setError(blocked || studyText("submissionReferenceDiffersFromTheCurrentArchivePreview"));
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
      if (next.jobId !== id) throw Error(studyText("cancellationReceiptDoesNotMatchTheTask"));
      setCurrent(next);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(undefined);
    }
  }

  function reset() {
    remember();
    setCompareRoot(true);
    setDraft(previous => ({ ...previous, useDecoded: false }));
    setReview(undefined);
    setCurrent(undefined);
    setError("");
  }

  const status = busy === "preview" ? studyText("checkingStrategyAndPayoffs") : busy === "submit" ? studyText("submitting")
    : busy === "cancel" ? studyText("requestingCancellation") : current ? (en ? {
      queued: "Queued", running: "Solving", cancelling: "Cancelling", cancelled: "Cancelled",
      succeeded: "Solve complete", failed: "Solve failed", interrupted: "Interrupted",
    }[current.status] : statuses[current.status])
    : id ? studyText("reconnecting") : attempt ? studyText("submissionUnconfirmed") : review ? studyText("previewPassed") : studyText("referenceArchiveIsReadOnly");
  return <LockHelp><div className="rl-lock" data-single-lock>
    <div className="rl-lock-context">
      <Board cards={view.publicBoard} small />
      <span>{view.actor === 0 ? "OOP" : "IP"}{studyText("actionPot")}{archiveNumber(view.potBb, " bb")}</span>
      <span>{studyText("lockedNode3")}{position(view, view.study.path.length)}</span>
      {opponent && <button type="button" disabled={!!busy || (!!attempt && active(current))} onClick={opponent}>
        {getProductLocale() === "en" ? "Opponent study" : "对手偏差研究"}</button>}
      {pair && <button type="button" disabled={!!busy || (!!attempt && active(current))} onClick={pair}>
        {getProductLocale() === "en" ? "Paired study" : "配对实验"}</button>}
      <HelpButton topic="guide" />
      <LockHelpPanel />
    </div>
    <div className="rl-lock-scroll" key={attempt ? "task" : "edit"}>
      {!plan ? <LockEditor view={view} draft={draft} change={patch => {
        setDraft({ ...draft, ...patch });
        setReview(undefined);
        setError("");
      }} preview={review} busy={!!busy} /> : <>
        <div className="rl-lock-progress">
          <h3>{plan.mode === "response" ? studyText("fixedOpponentBestResponse") : studyText("constrainedEquilibrium")} · {plan.rounds}{studyText("iterations3")}{decoded && <span className="rl-lock-precision">{studyText("decodedArchiveStrategy")}</span>}
          </h3>
          <p>{studyText("observationRoot2")}{position(view, plan.root.length)}{"　"}
            {plan.rule.kind === "manual" ? studyText("manuallyLocked") + Object.keys(plan.rule.rows).length + studyText("combos4")
              : (plan.rule.kind === "aggregate" ? studyText("aggregateFrequency") : studyText("allocateByEv")) + " · "
                + lockAction(plan.rule.action, getProductLocale(), lockContext(view)) + " " + (plan.rule.deltaPp > 0 ? "+" : "") + plan.rule.deltaPp + studyText("pp2")}
          </p>
          {id && <small>{studyText("job")}{id}</small>}
          {current?.message && (current.status === "failed"
            ? <LockNotice error={current.message} /> : <p>{current.message}</p>)}
          {active(current) && <p>{id ? studyText("closingThisPanelDoesNotStopTheJob")
            : studyText("noReceiptRetryTheSameSubmissionItWill")}</p>}
          {current?.status === "succeeded" && !result && <p role="alert">
            {completed ? studyText("resultDoesNotMatchTheSelectedReferenceStrategy") : studyText("jobFinishedWithoutAnOpenableDerivedArchiveReceipt")}
          </p>}
        </div>
        {result && <LockResult view={view} plan={plan} result={result} root={compareRoot} setRoot={setCompareRoot} />}
      </>}
    </div>
    <div className="rl-lock-footer">
      <div role="status" aria-live="polite">
        <b>{status}</b>
        {!error && !warning && !attempt && <span>{studyText("reachAtLockedNode")}{frequency(view.study.absoluteReach)}</span>}
        {warning && <span>{warning}</span>}
        {error && <LockNotice error={error} submitted={!!attempt} />}
      </div>
      {!attempt ? <>
        <button type="button" disabled={!!busy || !!review || !!blocked} onClick={inspect}>{studyText("previewConstraints")}</button>
        <button type="button" className="rl-lock-primary" disabled={!!busy || !review || !!blocked} onClick={submit}>{studyText("submitExperiment")}</button>
      </> : result ? <>
        <button type="button" onClick={reset}>{studyText("newExperiment")}</button>
        {target ? <Link className="rl-lock-primary" {...target}>
          <span>{studyText("openDerivedArchive")}{plan && plan.root.length < plan.path.length &&
            (compareRoot ? (en ? " · Root" : " · 观察根") : (en ? " · Lock" : " · 锁点"))}</span>
        </Link> : <span role="alert">{en ? "Node mismatch" : "节点不匹配"}</span>}
      </> : !active(current) ? <button type="button" onClick={reset}>{studyText("newExperiment")}</button>
        : id ? <>
          <button type="button" disabled={!!busy || !error} onClick={() => setError("")}>{studyText("reconnect")}</button>
          <button type="button" disabled={!!busy || current?.status === "cancelling"} onClick={cancel}>{studyText("cancelJob")}</button>
        </> : <>
          <button type="button" disabled={!!busy} onClick={reset}>{studyText("discardRetry")}</button>
          <button type="button" disabled={!!busy || !!blocked} className="rl-lock-primary" onClick={submit}>{studyText("retrySubmission")}</button>
        </>}
    </div>
  </div></LockHelp>;
}

export function ResearchLock({ view, managed, pending = false, readError = false, convert }: { view?: ArchivedStudyView; managed:boolean; pending?:boolean; readError?:boolean; convert?:{source:ResidentKey;position:SourcePosition} }) {
  const [writing,setWriting] = useState(false);
  const en = useProductLocale().locale === "en";
  const [host, setHost] = useState<Element | null>(null);
  const key = "riverline.research.lock.v1:" + view?.identity + ":" + JSON.stringify(view?.study.path);
  const block = lockBlock(view, managed, pending, readError);
  const reason = block && lockReasons[block][en ? 1 : 0];
  const eligible = (!block || block === "encoding") && view?.study.policyLayout === "policy-lossless-1"
    && view.study.lockReference?.encoding === "raw-average-fp32" && view.study.lockReference.sourcePolicySha256;
  const original = (pair?: () => void, opponent?: () => void) => view && !reason
    ? <Experiment key={key + JSON.stringify(view.study.lockReference)} view={view} storageKey={key} pair={pair} opponent={opponent} />
    : <section className="resident-tools"><p role="status">{reason}</p>
      {block === "unmanaged" && convert && <ConvertPolicy {...convert} managedOnly onWriting={setWriting} />}
    </section>;
  return <>
    <button type="button" aria-haspopup="dialog"
      title={reason || studyText("nodeLock")}
      onClick={event => setHost(event.currentTarget.closest(".riverline-study") ?? document.body)}>
      <Icon name="sliders" size={15} />{en ? "Node Lock" : "节点锁定"}
    </button>
    {host && createPortal(
      <Dialog title={en ? "Node Lock" : "节点锁定 · Node Lock"} onClose={() => {if(!writing) setHost(null);}}>
        {view && eligible ? <PairedEntry key={key + eligible} view={view} river={!reason} fallback={original} /> : original()}
      </Dialog>, host)}
  </>;
}
