import { getProductLocale } from "../../../i18n/product-locale";
import { studyText } from "../../../i18n/study-copy";
import { useEffect, useState } from "react";
import type { z } from "zod";
import type { LockPlan } from "../../../../contracts/research";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { archiveNumber, lockAction } from "../archive-display";
import { comparisonAt } from "./lock-navigation";
import { lockContext } from "./LockEditor";
import { HelpButton } from "./LockHelp";
import { lockRate } from "./lock-rates";
import { comparison, message, research, type Result } from "./research";

const bb = (value: number | null) => archiveNumber(value, " bb", 4);
const difference = (value: number | null, unit: string) =>
  (value != null && value > 0 ? "+" : "") + archiveNumber(value, unit, 4);

function eqChange(delta: number | null) {
  const pp = delta === null ? null : delta * 100;
  const unit = studyText("pp2");
  if (pp === null || pp === 0 || Math.abs(pp) >= 0.0001) return difference(pp, unit);
  return <span title={difference(pp, unit)}>{pp > 0 ? "0 < Δ < 0.0001" : "−0.0001 < Δ < 0"}{unit}</span>;
}

function NodeComparison({ plan, studyId, root, view }: {
  plan: LockPlan;
  studyId: string;
  root: boolean;
  view: ArchivedStudyView;
}) {
  const [data, setData] = useState<z.infer<typeof comparison>>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const pair = {
      studyId: plan.studyId, path: root ? plan.root : plan.path,
      otherStudyId: studyId, otherPath: root ? [] : plan.path.slice(plan.root.length),
    };
    void research("node.compare", {
      ...pair, requireRelation:"direct-derivation",includeValues:true,
    }, comparisonAt(pair), controller.signal).then(value => {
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
  const context = root && plan.root.length < plan.path.length
    ? view.steps[plan.root.length]?.decision : lockContext(view);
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
            <th>{lockAction(action, getProductLocale(), context)}</th><td>{lockRate(before.frequencies?.[i])}</td>
            <td>{lockRate(after.frequencies?.[i])}</td>
            <td>{difference(delta.frequencyPp?.[i] ?? null, studyText("pp2"))}</td>
          </tr>)}
          {["OOP", "IP"].map((seat, i) => <tr key={seat + "-eq"}>
            <th>{seat} EQ</th><td>{lockRate(before.eq[i])}</td><td>{lockRate(after.eq[i])}</td>
            <td>{eqChange(delta.eq[i])}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p>{studyText("eachStudyUsesItsOwnActualReachA")}</p>
  </>;
}

export function LockResult({ plan, result, root, setRoot, view }: {
  plan: LockPlan; result: Result; root: boolean; setRoot: (root: boolean) => void; view: ArchivedStudyView;
}) {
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
    {target && <details className="rl-lock-target">
      <summary>{studyText("lockedNode2")} {lockAction(target.action, getProductLocale(), lockContext(view))} · {studyText("target")} <b>{lockRate(target.target)}</b>
        {" · "}{studyText("referenceWeighted")} <b>{lockRate(target.onReference)}</b>
        {" · "}{studyText("actualUnderNewReach")} <b>{lockRate(target.achieved)}</b></summary>
      <p>{getProductLocale() === "en" ? "Detailed rates in the same order" : "按上列顺序查看详细频率"} · {lockRate(target.target, true)}
        {" · "}{lockRate(target.onReference, true)}{" · "}{lockRate(target.achieved, true)}</p>
    </details>}
    {response && <p>{response.seat === 0 ? "OOP" : "IP"}{studyText("bestResponseEvRootCentered")}{" "}{bb(response.beforeBb)} → {bb(response.afterBb)}
      {" · "}{studyText("change")}<b>{difference(response.deltaBb, " bb")}</b></p>}
    <div className="rl-lock-tabs">
      <button type="button" aria-pressed={root} onClick={() => setRoot(true)}>
        {plan.path.length === plan.root.length ? studyText("compareObservationRootAndLockedNode") : studyText("compareObservationRoots")}
      </button>
      {plan.path.length !== plan.root.length &&
        <button type="button" aria-pressed={!root} onClick={() => setRoot(false)}>{studyText("compareLockedNodes")}</button>}
    </div>
    <NodeComparison key={root ? "root" : "lock"} root={root} plan={plan} studyId={result.studyId} view={view} />
  </div>;
}
