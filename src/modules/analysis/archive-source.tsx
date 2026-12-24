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
        <section aria-label="锁定实验">
          {provenance.referencePolicy === "decoded" && <p>参考为量化存档中的解码策略，原始未量化策略无法还原。</p>}
          <h3>
            {modes[lock.mode]} ·{" "}
            {lock.lockedRows === undefined
              ? lock.targets.length > 0 ? "频率约束 " + lock.targets.length + " 项" : "策略约束"
              : "锁定 " + lock.lockedRows + " 行"}
          </h3>
          <p>
            目标按原参考范围设定。锁定后用同一参考范围重算，再用新到达范围计算实际频率。到达权重会改变，实际值可能偏离目标。
          </p>
          {lock.targets.length ? (
            <div className="rl-table-scroll">
              <table aria-label="锁定目标频率">
                <thead>
                  <tr>
                    <th>目标节点与动作</th>
                    <th>原频率</th>
                    <th>目标</th>
                    <th>参考范围重算</th>
                    <th>新范围实际</th>
                  </tr>
                </thead>
                <tbody>
                  {lock.targets.map((t, i) => (
                    <tr key={i}>
                      <th scope="row">
                        {lockPath(t.path, root)} → {lockAction(t.action)}
                        <small>
                          {t.kind === "plan"
                            ? "计划锁定"
                            : t.kind === "aggregate"
                              ? "聚合锁定"
                              : t.kind}{" "}
                          · 路径 {JSON.stringify(t.path)}
                        </small>
                      </th>
                      <td>{frequency(t.reference)}</td>
                      <td>{frequency(t.target)}</td>
                      <td>{frequency(t.onReference)}</td>
                      <td>{frequency(t.achieved)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>未归档逐项目标。</p>
          )}
          <p>
            <strong>半 NashConv · 占底池</strong>　受限{" "}
            {archiveNumber(lock.restricted.halfNashConvPctPot, "%", 5)}
            　解除锁定 {archiveNumber(lock.unlocked.halfNashConvPctPot, "%", 5)}
          </p>
          <p>
            受限偏差保留锁定约束。解除锁定后重新评估同一策略，原结果不能证明已达到均衡。
          </p>
        </section>
      )}
      <section aria-label="存档节点读数">
        <h3>当前节点 · 含发牌到达 {frequency(study.absoluteReach)}</h3>
        <table aria-label="双方节点读数">
          <thead>
            <tr>
              <th>座位</th>
              <th>节点 EV</th>
              <th>摊牌权益</th>
              <th>权益实现率</th>
            </tr>
          </thead>
          <tbody>
            {(["OOP", "IP"] as const).map((seat, i) => (
              <tr key={seat}>
                <th scope="row">{seat}</th>
                <td>{bb(study.evBb[i])}</td>
                <td>{frequency(study.equity[i])}</td>
                <td>{frequency(study.eqr[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {view.player === 1 ? "IP" : "OOP"} · 合法 {view.rows?.length ?? "—"}{" "}
          组合 · 被阻断 {blockedRows.length} 组合 · 有效到达{" "}
          {view.reachCombos ?? "—"} 组合
        </p>
        <p>
          逐手 EV 和动作 EV 以当前节点为起点，动作 EV
          仅对行动席提供。横线表示未归档或条件不成立。
          {!view.stacksBb && "本档未提供剩余筹码。"}
        </p>
      </section>
      <section>
        <h3>
          {scopeLabel(study.scope)} · {modes[study.mode]}
        </h3>
        <p>
          {study.scope === "complete-tree"
            ? "只读本档整棵行动树，发牌直接读取已有分支。"
            : "只覆盖本档入口及后续分支，无法回到归档前的局面。"}{" "}
          读取无需 GPU，不启动新任务。存档校验不代表求解已收敛。
        </p>
        <p>
          {[
            provenance.algorithm,
            provenance.rounds == null ? undefined : provenance.rounds + " 轮",
            provenance.nodes.toLocaleString("zh-CN") + " 节点",
            "清单 " + view.identity.slice(0, 12),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {provenance.prefix?.length ? (
          <p>归档前缀 {JSON.stringify(provenance.prefix)}</p>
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
  equityError,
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
}) {
  const { t, locale } = useProductLocale();
  const [open, setOpen] = useState(false);
  // A deep link may never have rendered the root.
  const archived = view?.nonterminalEv === "ARCHIVED" ? view : undefined;
  const study = archived?.study;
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
      ? "GPU 条件研究 · " + conditional.rounds + " 轮"
      : local
        ? "河牌局部结果"
        : view?.provenance
          ? "GPU 动态树 · " + view.provenance.rounds + " 轮"
          : t("localLibrary");
  const status = error
    ? t("readError")
    : !view
      ? t("readingArchive")
      : study
        ? "只读 · " +
          (view.kind === "terminal"
            ? "终局 EV（OOP / IP）" + pair(study.evBb)
            : (lock?.lockedRows != null
                ? "锁定 " + lock.lockedRows + " 行 · "
                : "") +
              modes[study.mode] +
              " · 到达 " +
              frequency(study.absoluteReach))
        : local
          ? "仅当前分支有效"
          : conditional
            ? "只读 · 条件转牌与河牌"
            : view.kind === "river"
              ? "河牌交接"
              : "保存至转牌";
  return (
    <section className="rl-source hu-compact-bar" aria-label={t("archiveSource")}>
      <div className="hu-compact-identity">
        <b>{title}</b>
        <span className="rl-source-status" title={status}>
          {study && !lock && study.mode === "fixed-policy" && !error
            ? t("readReach") + frequency(study.absoluteReach)
            : status}
        </span>
        {study && view?.kind === "decision" && (
          <div className="rl-node-readings" aria-label="双方节点读数摘要">
            {(["OOP", "IP"] as const).map((seat, i) => (
              <span key={seat}>
                <b>{seat}</b> EQ{" "}
                <strong>
                  {archiveNumber(
                    study.equity[i] == null ? null : study.equity[i] * 100,
                    "%",
                    2,
                  )}
                </strong>
                EV <strong>{archiveNumber(study.evBb[i], " bb", 2)}</strong>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="hu-compact-actions">
        <NodeAvailability issue={issue} />
        {!presenting && <ResearchLock managed={trial && !local} pending={issue === "loading"} readError={issue === "read-error"} view={archived} />}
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
        {equityLoading && <span role="status">读取权益…</span>}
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
              ? "锁定详情"
              : controls
                ? view.canResolveRiver
                  ? "河牌交接与重算"
                  : "河牌交接"
                : "档案详情"}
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
                    ? "翻牌 BB 过牌 → SB 过牌 → 当前条件转牌。未覆盖其他翻牌行动线。"
                    : "从已记录的转牌范围起算。"}
                </p>
                <p>逐手 EV 与权益未归档。整棵翻牌的绝对到达率未归档。</p>
                <p>
                  条件入口底池 {bb(conditional.rootPotBb)} · 半 NashConv{" "}
                  {archiveNumber(conditional.halfNashConvCbb, " cbb", 5)}
                </p>
              </>
            )}
            {view.conditionalReachSummary && (
              <p>
                从条件入口算，本方权重保留{" "}
                {frequency(view.conditionalReachSummary.ownRetention)}
                ，给定牌面后双边相容到达{" "}
                {frequency(view.conditionalReachSummary.jointGivenBoard)}。
              </p>
            )}
            {!archived && !conditional && !local && (
              <p>
                翻牌和转牌读取已保存策略。河牌局部重算只适用于选定的到达分支，需另行启动。
              </p>
            )}
            {view.actionHistory && (
              <p>
                从本档入口算，行动概率{" "}
                {frequency(view.actionHistory.actionProduct)} · 含发牌{" "}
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
