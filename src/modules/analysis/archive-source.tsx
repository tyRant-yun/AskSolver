import { Link, useLocation } from "react-router-dom";
import { copyCpuInput } from "./cpu-input";
import { formatEquityRealization, formatStrategyProbability } from "./probability-display";
import { ArchiveQualityNotice } from "./ArchiveQualityNotice";
import { useProbabilityUnit, rawProbability } from "./probability-display";
import { rareStudyNodeReach } from "./effective-reach";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { NodeAvailability } from "./NodeAvailability";
import type { FocusIssue } from "./node-availability";
import {ResearchLock} from "./constraints/ResearchLock";
import { OriginalLock } from "./constraints/OriginalLock";
import { lockPair } from "./constraints/lock-navigation";
import {trial} from "./compact-api";
import { useMemo, useState, type ReactNode } from "react";
import type {
  ArchivedStudyView,
  OfflineTurnView,
} from "../../../contracts/solver/offline-turn-source";
import { Dialog, Icon } from "../../shared/ui";
import {
  archiveNumber,
  frequency,
  lockAction,
  lockPath,
  scopeLabel,
  type RootMenu,
} from "./archive-display";
import "./archive-source.css";
import { CurrentPolicyValueStatus, RootPolicyValueStatus } from "./PolicyValueStatus";
import type { CurrentPolicyMetrics, RootPolicyEvaluationState } from "./policy-evaluation-client";

type Study = ArchivedStudyView["study"];
const modes: Record<Study["mode"], string> = {
  "fixed-policy": "固定策略评估",
  response: "响应实验",
  equilibrium: "均衡实验",
};
const bb = (n: number | null) => archiveNumber(n, " bb", 4);
const pair = (v: [number | null, number | null]) => v.map(bb).join(" / ");

function StudyEvidence({
  view,
  root,
}: {
  view: ArchivedStudyView;
  root?: RootMenu;
}) {
  const { study, blockedRows } = view;
  const { nodeLock: lock, provenance } = study;
  return (
    <>
      {lock && (
        <section aria-label={studyText("nodeLockExperiment")}>
          {provenance.referencePolicy === "decoded" && <p>{studyText("referenceDecodedArchiveStrategyThePreQuantizationStrategy")}</p>}
          <h3>
            {studyTerm(modes[lock.mode])} ·{" "}
            {lock.lockedRows === undefined
              ? lock.targets.length > 0 ? studyText("frequencyConstraints") + lock.targets.length + studyText("rules") : studyText("strategyConstraints")
              : studyText("locked") + lock.lockedRows + studyText("rows")}
          </h3>
          <p>{studyText("targetsUseTheOriginalReferenceRangeCompareThe")}</p>
          {lock.targets.length ? (
            <div className="rl-table-scroll">
              <table aria-label={studyText("targetLockFrequency")}>
                <thead>
                  <tr>
                    <th>{studyText("nodeAndAction")}</th>
                    <th>{studyText("originalFrequency")}</th>
                    <th>{studyText("target")}</th>
                    <th>{studyText("referenceWeighted")}</th>
                    <th>{studyText("newReach")}</th>
                  </tr>
                </thead>
                <tbody>
                  {lock.targets.map((t, i) => (
                    <tr key={i}>
                      <th scope="row">
                        {lockPath(t.path, root, getProductLocale())} → {lockAction(t.action, getProductLocale())}
                        <small>
                          {t.kind === "plan"
                            ? studyText("plannedLock")
                            : t.kind === "aggregate"
                              ? studyText("aggregateLock")
                              : t.kind}{" "}{studyText("path")}{JSON.stringify(t.path)}
                        </small>
                      </th>
                      <td>{formatStrategyProbability(t.reference,{digits:2})}</td>
                      <td>{formatStrategyProbability(t.target,{digits:2})}</td>
                      <td>{formatStrategyProbability(t.onReference,{digits:2})}</td>
                      <td>{formatStrategyProbability(t.achieved,{digits:2})}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>{studyText("noPerTargetBreakdownWasSaved")}</p>
          )}
          <p>
            <strong>{studyText("halfNashconvOfPot")}</strong>{studyText("constrained")}{" "}
            {archiveNumber(lock.restricted.halfNashConvPctPot, "%", 5)}{studyText("locksRemoved")}{archiveNumber(lock.unlocked.halfNashConvPctPot, "%", 5)}
          </p>
          <p>{studyText("constrainedDeviationRetainsTheLocksRemovingLocksEvaluates")}</p>
        </section>
      )}
      <section aria-label={studyText("archiveNodeMetrics")}>
        <h3 title={rawProbability(study.absoluteReach)}>{studyText("currentNodeIncludingChanceReach")}{frequency(study.absoluteReach)}</h3>
        <table aria-label={studyText("nodeMetricsBySeat")}>
          <thead>
            <tr>
              <th>{studyText("seat")}</th>
              <th>{studyText("nodeEv")}</th>
              <th>{studyText("showdownEquity")}</th>
              <th>{studyText("equityRealization")}</th>
            </tr>
          </thead>
          <tbody>
            {(["OOP", "IP"] as const).map((seat, i) => (
              <tr key={seat}>
                <th scope="row">{seat}</th>
                <td>{bb(study.evBb[i])}</td>
                <td>{formatStrategyProbability(study.equity[i],{digits:2})}</td>
                <td>{formatEquityRealization(study.eqr[i],{digits:2})}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {view.player === 1 ? "IP" : "OOP"}{studyText("legal")}{view.rows?.length ?? "—"}{" "}{studyText("combosBlocked")}{blockedRows.length}{studyText("combosEffectiveReach")}{" "}
          {view.reachCombos ?? "—"}{studyText("combos2")}</p>
        <p>{studyText("handEvAndActionEvStartAtThis")}{!view.stacksBb && studyText("remainingStacksWereNotProvidedInThisArchive")}
        </p>
      </section>
      <section>
        <h3>
          {studyTerm(scopeLabel(study.scope))} · {studyTerm(modes[study.mode])}
        </h3>
        <p>
          {study.scope === "complete-tree"
            ? studyText("browseTheStoredTreeReadOnlyIncludingExisting")
            : studyText("onlyTheArchiveRootAndItsDescendantsAre")}{" "}{studyText("readingNeedsNoGpuOrNewSolveArchive")}</p>
        <p>
          {[
            provenance.algorithm,
            provenance.rounds == null ? undefined : provenance.rounds + studyText("iterations"),
            provenance.nodes.toLocaleString("zh-CN") + studyText("nodes"),
            studyText("manifest") + view.identity.slice(0, 12),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {provenance.prefix?.length ? (
          <p>{studyText("archivePrefix")}{JSON.stringify(provenance.prefix)}</p>
        ) : null}
      </section>
    </>
  );
}

export function ArchiveSource({
  position,
  issue,
  view,
  error,
  retry,
  reset,
  controls,
  presenting,
  openLibrary,
  children,
  preparation,
  local,
  equityLoading,
  restoreValues, equityError,metricLoading,metricError,requestValues,currentPolicyMetrics,requestPolicyEquity,rootEvaluation,
}: {
  position?: ReactNode;
  issue: FocusIssue;
  view?: OfflineTurnView;
  error?: string;
  retry: () => void;
  reset: () => void;
  controls?: ReactNode;
  presenting?: boolean;
  openLibrary?: () => void;
  children: ReactNode;
  preparation?: ReactNode;
  local: boolean;
  equityLoading: boolean;
  equityError?: string;
  restoreValues?:()=>void;
  metricLoading?:boolean;metricError?:string;requestValues?:()=>void;
  currentPolicyMetrics?:CurrentPolicyMetrics;requestPolicyEquity?:()=>void;rootEvaluation?:RootPolicyEvaluationState;
}) {
  const { t, locale } = useProductLocale();
  useProbabilityUnit();
  const [open, setOpen] = useState(false);
  // A deep link may never have rendered the root.
  const archived = view?.nonterminalEv === "ARCHIVED" ? view : undefined;
  const study = archived?.study;
  const quality = archived?.quality;
  const lock = study?.nodeLock;
  const original = archived && trial && !local ? lockPair(archived) : undefined;
  const saved = useLocation().state?.savedCpuInput;
  const copy = useMemo(() => trial && !local && !presenting
    ? copyCpuInput(saved, archived?.identity) : undefined,
  [saved, archived?.identity, local, presenting]);
  const first = archived?.steps[0]?.decision;
  const root: RootMenu | undefined = !lock || !archived ? undefined
    : archived.path.length
      ? first && {
          identity: archived.identity,
          menu: first.actions.map((action, index) => ({ action, index })),
          context: first,
        }
      : archived.menu && {
          identity: archived.identity,
          menu: archived.menu,
          context: {
            actor: archived.actor ?? null,
            potBb: archived.potBb,
            investedBb: archived.investedBb ?? [0, 0],
          },
        };
  const conditional = view?.conditionalStudy;
  const title = study
    ? (locale === "en" ? t(study.scope === "complete-tree" ? "completeTree" : "subtree") : scopeLabel(study.scope)) + (lock ? (locale === "en" ? " · Node lock" : " · 锁定实验") : "")
    : conditional
      ? studyText("conditionalGpuStudy") + conditional.rounds + studyText("iterations")
      : local
        ? studyText("localRiverResult")
        : view?.provenance
          ? studyText("dynamicGpuTree") + view.provenance.rounds + studyText("iterations")
          : t("localLibrary");
  const status = error
    ? t("readError")
    : !view
      ? t("readingArchive")
      : study
        ? studyText("readOnly") +
          (view.kind === "terminal"
            ? studyText("terminalEvOopIp") + pair(study.evBb)
            : (lock?.lockedRows != null
                ? studyText("locked") + lock.lockedRows + studyText("rows2")
                : "") +
              studyTerm(modes[study.mode]) +
              studyText("reach") +
              frequency(study.absoluteReach))
        : local
          ? studyText("currentBranchOnly")
          : conditional
            ? studyText("readOnlyConditionalTurnAndRiver")
            : view.kind === "river"
              ? studyText("riverHandoff")
              : studyText("storedThroughTurn");
  const policy = study?.profile === "fixed-policy-lazy/1";
  const fullTitle = (policy ? (locale === "en" ? "Policy-first · " : "策略优先 · ") : "") + title;
  const rare = study && study.absoluteReach != null && study.absoluteReach > 0 && study.absoluteReach < rareStudyNodeReach;
  const reach = study && !error && view?.kind !== "terminal";
  const reachHint = study ? status + " · " + studyText("studyRootReachExact") + rawProbability(study.absoluteReach) : status;
  return (
    <section className="rl-source hu-compact-bar" aria-label={t("archiveSource")}>
      <div className="hu-compact-identity">
        <b className="rl-archive-scope" title={fullTitle} data-policy-archive={policy || undefined}>{title}</b>
        <span className="rl-source-status" data-rare-reach={rare || undefined} title={reachHint}>
          {reach ? (locale === "en" ? "Reach " : "到达 ") + frequency(study.absoluteReach) : status}
        </span>
        {rare && <small className="rl-reach-note" title={reachHint}>{studyText("rareStudyNode")}</small>}
        {archived && !error && quality?.state!=="met" && (
          <button type="button" className="rl-quality-badge" data-quality={quality?.state??"unknown"}
            aria-haspopup="dialog" onClick={()=>setOpen(true)}
            title={quality?.state==="unmet"?(locale==="en"?"Target not met; view quality details":"未达目标，查看质量详情"):
              (locale==="en"?"Solution quality not confirmed; no complete assessment":"求解质量未确认 · 缺少完整评估")}>
            {quality?.state==="unmet"?(locale==="en"?"Target not met":"未达目标"):(locale==="en"?"Quality unconfirmed":"质量未确认")}
          </button>
        )}
        {study && view?.kind === "decision" && (
          <div className="rl-node-readings" aria-label={studyText("seatMetricsSummary")}>
            {(["OOP", "IP"] as const).map((seat, i) => (
              <span key={seat}>
                <b>{seat}</b> EQ{" "}
                <strong>
                  {formatStrategyProbability(study.equity[i],{digits:2})}
                </strong>
                EV <strong>{archiveNumber(study.evBb[i], " bb", 2)}</strong>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="hu-compact-actions">
        {restoreValues && <button type="button" data-restore-values onClick={restoreValues}>
          {locale === "en" ? "Restore previous values" : "恢复已读数值"}
        </button>}
        {!restoreValues&&study?.profile==="stored-values/1"&&study.valueStatus==="stored-deferred"&&(
          metricLoading?<span role="status" data-stored-values="loading">{locale==="en"?"Reading archived EV / EQ…":"正在读取已归档 EV / EQ…"}</span>:
          metricError?<button type="button" data-stored-values="error" title={metricError} onClick={requestValues}>{locale==="en"?"Retry archived values":"重读已归档价值"}</button>:
          requestValues && view?.kind==="decision" && <button type="button" data-stored-values="deferred" onClick={requestValues}>{locale==="en"?"Read archived EV / EQ":"读取已归档 EV / EQ"}</button>
        )}
        {!restoreValues&&policy&&currentPolicyMetrics&&requestValues&&requestPolicyEquity&&(
          <CurrentPolicyValueStatus value={currentPolicyMetrics} retryEv={requestValues} retryEq={requestPolicyEquity}/>
        )}
        {rootEvaluation&&<RootPolicyValueStatus state={rootEvaluation}/>}
        {equityLoading && <span role="status">{studyText("readingEquity")}</span>}
        {equityError && (
          <button type="button" title={equityError} onClick={retry}>
            {t("retryEquity")}
          </button>
        )}
        <NodeAvailability issue={issue} />
        {position}
        {!presenting && (original
          ? <OriginalLock key={[archived!.identity, archived!.path.join("."), archived!.player].join(":")} pair={original} />
          : <ResearchLock managed={trial && !local} pending={issue === "loading"} readError={issue === "read-error"} view={archived} />)}
        {openLibrary && (
          <button type="button" onClick={openLibrary}>
            {t("openStudy")}
          </button>
        )}
        {error && (
          <>
            <button type="button" onClick={retry}>
              {t("retry")}
            </button>
            <button type="button" onClick={reset}>
              {t("restart")}
            </button>
          </>
        )}
        {view && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            <Icon name="info" size={15} />
            {lock
              ? studyText("lockDetails")
              : controls
                ? view.canResolveRiver
                  ? studyText("riverHandoffAndReSolve")
                  : studyText("riverHandoff")
                : studyText("archiveDetails")}
          </button>
        )}
        {!presenting && <Link
          to={trial?"/solver/real?new=1":"/solver/real"}
          state={copy}
          data-copy-input={copy ? "" : undefined}
          title={copy ? (locale === "en"
            ? "Edit new inputs. The saved study stays in the library. Check resources again before solving."
            : "编辑新输入，原解保留在研究库。再次求解前须重新预检。") : undefined}
          aria-label={copy ? undefined : t("returnWorkbench")}
          className="rl-study-return"
        >
          <Icon name="arrow" size={15} />
          {copy ? (locale === "en" ? "Edit a copy" : "编辑副本") : t("backStudy")}
        </Link>}
      </div>
      {open && view && (
        <Dialog title={fullTitle} onClose={() => setOpen(false)}>
          <div className="rl-archive-info">
            {archived && <p>{status}</p>}
            {archived && <ArchiveQualityNotice quality={quality}/>}
            {preparation}
            {rootEvaluation && <RootPolicyValueStatus state={rootEvaluation} inArchive />}
            {archived && (
              <StudyEvidence
                view={archived}
                root={root?.identity === view.identity ? root : undefined}
              />
            )}
            {controls}
            {conditional && (
              <>
                <p>
                  {conditional.flopPrefix === "check-check"
                    ? studyText("flopBbChecksSbChecksThenTheConditional")
                    : studyText("startsWithTheStoredTurnRanges")}
                </p>
                <p>{studyText("noPerHandEvOrEquityOrAbsolute")}</p>
                <p>{studyText("potAtConditionalRoot")}{bb(conditional.rootPotBb)}{studyText("halfNashconv")}{" "}
                  {archiveNumber(conditional.halfNashConvCbb, " cbb", 5)}
                </p>
              </>
            )}
            {view.conditionalReachSummary && (
              <p>{studyText("ownRetainedWeightFromTheConditionalRoot")}{" "}
                {frequency(view.conditionalReachSummary.ownRetention)}{studyText("compatibleJointReachGivenTheBoard")}{" "}
                {frequency(view.conditionalReachSummary.jointGivenBoard)}。
              </p>
            )}
            {!archived && !conditional && !local && (
              <p>{studyText("flopAndTurnUseStoredStrategiesALocal")}</p>
            )}
            {view.actionHistory && (
              <p>{studyText("actionProbabilityFromTheArchiveRoot")}{" "}
                {frequency(view.actionHistory.actionProduct)}{studyText("includingChance")}{" "}
                {frequency(view.actionHistory.fullProduct)}
              </p>
            )}
            {children}
          </div>
        </Dialog>
      )}
    </section>
  );
}
