import { getProductLocale } from "../../../i18n/product-locale";
import { studyText } from "../../../i18n/study-copy";
import { useEffect, useState } from "react";
import type { z } from "zod";
import type { LockPlan } from "../../../../contracts/research";
import { archiveNumber, lockAction } from "../archive-display";
import { HelpButton } from "./LockHelp";
import { lockRate } from "./lock-rates";
import { comparison, message, research, type Result } from "./research";

const bb = (value: number | null) => archiveNumber(value, " bb", 4);
const difference = (value: number | null, unit: string) =>
  (value != null && value > 0 ? "+" : "") + archiveNumber(value, unit, 4);

function NodeComparison({ plan, studyId, root }: {
  plan: LockPlan;
  studyId: string;
  root: boolean;
}) {
  const [data, setData] = useState<z.infer<typeof comparison>>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void research("node.compare", {
      studyId: plan.studyId, path: root ? plan.root : plan.path,
      otherStudyId: studyId, otherPath: root ? [] : plan.path.slice(plan.root.length),
      requireRelation:"direct-derivation",includeValues:true,
    }, comparison, controller.signal).then(value => {
      if (!controller.signal.aborted) setData(value);
    }, reason => {
      if (!controller.signal.aborted) setError(message(reason));
    });
    return () => controller.abort();
  }, [plan, studyId, root, retry]);
  if (error) return <p role="alert">{error} <button type="button"
    onClick={() => { setError(""); setRetry(retry + 1); }}>{studyText("retryComparison")}</button></p>;
  if (!data) return <p role="status">{studyText("readingReferenceAndDerivedArchives")}</p>;
  const { before, after, delta } = data;
  return <>
    <div className="rl-lock-table">
      <table aria-label={studyText("compareReferenceAndDerivedStudies")}>
        <thead><tr><th>{studyText("metric")}</th><th>{plan.referencePolicy === "decoded" ? studyText("referenceDecoded") : studyText("reference2")}</th><th>{studyText("derived")}</th><th>{studyText("change")}</th></tr></thead>
        <tbody>
          {["OOP", "IP"].map((seat, i) => <tr key={seat}>
            <th>{seat} EV</th><td>{bb(before.ev[i])}</td><td>{bb(after.ev[i])}</td>
            <td>{difference(delta.ev[i], " bb")}</td>
          </tr>)}
          {before.actions.map((action, i) => <tr key={action}>
            <th>{lockAction(action, getProductLocale())}</th><td>{lockRate(before.frequencies?.[i])}</td>
            <td>{lockRate(after.frequencies?.[i])}</td>
            <td>{difference(delta.frequencyPp?.[i] ?? null, studyText("pp2"))}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p>{studyText("eachStudyUsesItsOwnActualReachA")}</p>
  </>;
}

export function LockResult({ plan, result }: { plan: LockPlan; result: Result }) {
  const [root, setRoot] = useState(true);
  const quality = result.quality.solution;
  const response = quality.responseComparison;
  const target = quality.targets[0];
  return <div className="rl-lock-result">
    {result.referencePolicy === "decoded" && <p className="rl-lock-precision">{studyText("comparisonUsesTheDecodedArchiveStrategy")}{result.referenceEncoding}{studyText("preQuantizationValuesAreNotRecoverable")}</p>}
    <div className="rl-lock-quality">
      <div>{studyText("halfNashconvConstrained")}<HelpButton topic="result" /><strong>{archiveNumber(quality.restricted.halfNashConvPctPot, "%", 5)}</strong></div>
      <div>{studyText("afterRemovingTheLock")}<strong>{archiveNumber(quality.unlocked.halfNashConvPctPot, "%", 5)}</strong></div>
      <p>{studyText("bothAreExpressedAsSharesOfTheRoot")}{response ? studyText("constrainedDeviationOfABestResponseDoesNot") : studyText("finishingTheRequestedIterationsDoesNotGuaranteeConvergence")}</p>
    </div>
    {target && <p>{studyText("lockedNode2")}{lockAction(target.action, getProductLocale())}{studyText("target")}<b>{lockRate(target.target, true)}</b>
      {" · "}{studyText("referenceWeighted")}<b>{lockRate(target.onReference, true)}</b>
      {" · "}{studyText("actualUnderNewReach")}<b>{lockRate(target.achieved, true)}</b></p>}
    {response && <p>{response.seat === 0 ? "OOP" : "IP"}{studyText("bestResponseEvRootCentered")}{" "}{bb(response.beforeBb)} → {bb(response.afterBb)}
      {" · "}{studyText("change")}<b>{difference(response.deltaBb, " bb")}</b></p>}
    <div className="rl-lock-tabs">
      <button type="button" aria-pressed={root} onClick={() => setRoot(true)}>
        {plan.path.length === plan.root.length ? studyText("compareObservationRootAndLockedNode") : studyText("compareObservationRoots")}
      </button>
      {plan.path.length !== plan.root.length &&
        <button type="button" aria-pressed={!root} onClick={() => setRoot(false)}>{studyText("compareLockedNodes")}</button>}
    </div>
    <NodeComparison key={root ? "root" : "lock"} root={root} plan={plan} studyId={result.studyId} />
  </div>;
}
