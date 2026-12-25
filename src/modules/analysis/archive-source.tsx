import { formatStrategyProbability } from "./probability-display";
import { ArchiveQualityNotice } from "./ArchiveQualityNotice";
import { useProbabilityUnit, rawProbability } from "./probability-display";
import { rareStudyNodeReach } from "./effective-reach";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { NodeAvailability } from "./NodeAvailability";
import type { FocusIssue } from "./node-availability";
import {ResearchLock} from "./constraints/ResearchLock";
import {trial} from "./compact-api";
import { useState, type ReactNode } from "react";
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
                <td>{formatStrategyProbability(study.eqr[i],{digits:2,allowAboveOne:true})}</td>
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
  issue,
  view,
  error,
  retry,
  reset,
  controls,
  presenting,
  openLibrary,
  children,
  local,
  equityLoading,
  equityError,metricLoading,metricError,requestValues,
}: {
  issue: FocusIssue;
  view?: OfflineTurnView;
  error?: string;
  retry: () => void;
  reset: () => void;
  controls?: ReactNode;
  presenting?: boolean;
  openLibrary?: () => void;
  children: ReactNode;
  local: boolean;
  equityLoading: boolean;
  equityError?: string;
  metricLoading?:boolean;metricError?:string;requestValues?:()=>void;
}) {
  const { t, locale } = useProductLocale();
  useProbabilityUnit();
  const [open, setOpen] = useState(false);
  // A deep link may never have rendered the root.
  const archived = view?.nonterminalEv === "ARCHIVED" ? view : undefined;
  const study = archived?.study;
  const quality = archived?.quality;
  const lock = study?.nodeLock;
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
  return (
    <section className="rl-source hu-compact-bar" aria-label={t("archiveSource")}>
      <div className="hu-compact-identity">
        <b data-policy-archive={study?.profile==="fixed-policy-lazy/1"||undefined}>{study?.profile==="fixed-policy-lazy/1"?(locale==="en"?"Policy-first · ":"策略优先 · "):""}{title}</b>
        <span className="rl-source-status" data-rare-reach={study&&study.absoluteReach!=null&&study.absoluteReach>0&&study.absoluteReach<rareStudyNodeReach||undefined} title={study?status+" · "+studyText("studyRootReachExact")+" · "+rawProbability(study.absoluteReach):status}>
          {study && !lock && study.mode === "fixed-policy" && !error
            ? t("readReach") + frequency(study.absoluteReach)
            : status}
        </span>
        {study && study.absoluteReach!=null && study.absoluteReach>0 && study.absoluteReach<rareStudyNodeReach && <small className="rl-reach-note" title={studyText("studyRootReachExact")+rawProbability(study.absoluteReach)}>{studyText("rareStudyNode")}</small>}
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
        <NodeAvailability issue={issue} />
        {!presenting && study?.profile!=="fixed-policy-lazy/1" && <ResearchLock managed={trial && !local} pending={issue === "loading"} readError={issue === "read-error"} view={archived} />}
        {!presenting && study?.profile==="fixed-policy-lazy/1" && <button type="button" disabled data-policy-lock-unavailable title={locale==="en"?"Exact policy Node Lock is not implemented yet":"完整策略档的精确节点锁定尚未接入"}>{locale==="en"?"Node Lock · unavailable":"节点锁定 · 暂未接入"}</button>}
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
        {study?.profile==="stored-values/1"&&study.valueStatus==="stored-deferred"&&(
          metricLoading?<span role="status" data-stored-values="loading">{locale==="en"?"Reading archived EV / EQ…":"正在读取已归档 EV / EQ…"}</span>:
          metricError?<button type="button" data-stored-values="error" title={metricError} onClick={requestValues}>{locale==="en"?"Retry archived values":"重读已归档价值"}</button>:null
        )}
        {study?.profile==="fixed-policy-lazy/1" && study.valueStatus==="deferred" && (
          metricLoading ? <span role="status" data-policy-values="loading">{locale==="en"?"Calculating fixed-policy values…":"正在计算固定策略价值…"}</span> :
          <button type="button" data-policy-values={metricError?"error":"deferred"} onClick={requestValues}
             title={metricError?(locale==="en"?"Values unavailable, strategy remains usable":"价值暂不可用，策略仍可浏览"):undefined}>
            {metricError?(metricError==="POLICY_VALUE_RESOURCE_LIMIT"?(locale==="en"?"Memory limit · Retry":"内存预算不足 · 重试"):metricError==="POLICY_VALUE_TIMEOUT"?(locale==="en"?"Timed out · Retry":"计算超时 · 重试"):(locale==="en"?"Retry values":"重试价值计算")):(locale==="en"?"Retry EV / EQ":"重试 EV / EQ")}
          </button>
        )}
        {study?.profile==="fixed-policy-lazy/1" && study.valueStatus==="ready" && (
          <span role="status" data-policy-values="ready" title={locale==="en"?"Fixed-policy values":"固定策略价值"}>{locale==="en"?"Values ready":"价值已就绪"}</span>
        )}        {equityLoading && <span role="status">{studyText("readingEquity")}</span>}
        {equityError && (
          <button type="button" title={equityError} onClick={retry}>
            {t("retryEquity")}
          </button>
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
        {!presenting && <a
          href={trial?"/solver/real?new=1":"/solver/real"}
          aria-label={t("returnWorkbench")}
          className="rl-study-return"
        >
          <Icon name="arrow" size={15} />
          {t("backStudy")}
        </a>}
      </div>
      {open && view && (
        <Dialog title={title} onClose={() => setOpen(false)}>
          <div className="rl-archive-info">
            {archived && <ArchiveQualityNotice quality={quality}/>}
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
