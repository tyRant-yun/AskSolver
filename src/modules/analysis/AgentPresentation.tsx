import { reportText } from "../../i18n/agent-report-messages";
import { useRef, type ComponentProps } from "react";
import { AgentCopy, evidenceCopyText } from "./AgentCopy";
import type { ResearchTrace, Visual } from "../../../contracts/research-agent";
import type { ResearchPresentation } from "../../../contracts/research-presentation";
import { AgentEvidence } from "./AgentEvidence";
import { readingComparison } from "../../../contracts/research-composition";
import { CardText } from "./AgentCards";
import { agentActionLabel as lockAction } from "./agent-action-label";
import { resultFrequency } from "./result-display";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import "./agent-presentation.css";

type EvidenceProps = Omit<ComponentProps<typeof AgentEvidence>, "v" | "view">;
type Strategy = Extract<Visual, { kind: "strategy" }>;

function Parallel({
  a,
  b,
  controls,
  comparison,
}: {
  a: Strategy;
  b: Strategy;
  controls: EvidenceProps;
  comparison: ReturnType<typeof readingComparison>;
}) {
  const copyRoot = useRef<HTMLElement>(null);
  const verified = comparison === "checked" || comparison === "observed";
  const menu = a.actions.map((action) =>
    action.replace(/^(bet|raise)-to:(\d+)$/, "$1($2)"),
  );
  const label = (v: Strategy, i: number) =>
    v.studyId === a.studyId && v.studyId === b.studyId
      ? v.combo || reportText("节点") + " " + (i + 1)
      : (i === 0 ? reportText("研究 1") + " " : reportText("研究 2") + " ") +
        v.studyId.slice(0, 8);
  const reading = (v: Strategy, i: number) =>
    (v.combo ? v.strategy : v.frequencies)?.[i];
  return (
    <section
      className="rl-present-panel rl-present-parallel"
      ref={copyRoot}
      data-copy-scope
    >
      <header>
        <small data-copy-evidence>
          {reportText("本机证据 ·")}{" "}
          {comparison === "checked"
            ? reportText("节点已对齐")
            : comparison === "observed"
              ? reportText("观察性对照")
              : comparison === "combos"
                ? reportText("同节点两手对照")
                : reportText("并列读数")}
        </small>
        <b data-copy-evidence>
          {a.seat ? "IP" : "OOP"}{" "}
          {a.combo ? reportText("手牌") : reportText("全范围")}
          {reportText("行动频率对照")}{" "}
          {!a.combo && (
            <small>
              {" "}
              ·{" "}
              {a.path.length
                ? reportText("行动线节点")
                : reportText("研究根节点")}
            </small>
          )}
        </b>
        <span data-copy-evidence>
          <span>{reportText("公共牌")}</span>{" "}
          <CardText text={a.board.join("")} />
        </span>
        <div className="rl-evidence-copy-line">
          <small data-copy-evidence>
            {reportText("档案")} {a.studyId.slice(0, 8)} ·{" "}
            {a.path.length
              ? reportText("第") + " " + a.path.length + " " + reportText("步")
              : reportText("根节点")}
            {a.studyId !== b.studyId &&
              " / " +
                b.studyId.slice(0, 8) +
                " · " +
                (b.path.length
                  ? reportText("第") +
                    " " +
                    b.path.length +
                    " " +
                    reportText("步")
                  : reportText("根节点"))}
          </small>
          <AgentCopy
            label="数据"
            read={() => evidenceCopyText(copyRoot.current)}
          />
        </div>
      </header>
      <div
        className="rl-present-grid"
        role="table"
        aria-label={reportText("并列行动频率")}
        data-copy-evidence
        data-delta={verified || undefined}
      >
        <div className="rl-present-cells" role="row">
          <span role="columnheader">{reportText("行动")}</span>
          {[a, b].map((v, i) => (
            <span
              key={i}
              role="columnheader"
              title={v.studyId + " · " + JSON.stringify(v.path)}
            >
              <CardText text={label(v, i)} />
            </span>
          ))}
          {verified && <span role="columnheader">{reportText("变化")}</span>}
        </div>
        {actionDisplayOrder(menu).map(({ action, index }) => (
          <div key={index} className="rl-present-cells" role="row">
            <span role="cell">{lockAction(a.actions[index])}</span>
            {[a, b].map((v, i) => {
              const value = reading(v, index);
              return (
                <div className="rl-present-bar" key={i} role="cell">
                  <strong>{resultFrequency(value)}</strong>
                  {comparison === "combos" && v.actionEv?.[index] != null && (
                    <small>EV {v.actionEv[index]?.toFixed(3)} bb</small>
                  )}
                  <i
                    aria-hidden="true"
                    style={{
                      background: actionPaint(action, menu),
                      width:
                        Number.isFinite(value) && value != null
                          ? Math.min(100, Math.max(0, value * 100)) + "%"
                          : "0%",
                    }}
                  />
                </div>
              );
            })}
            {verified &&
              (() => {
                const x = reading(a, index),
                  y = reading(b, index);
                const d =
                  x != null &&
                  y != null &&
                  Number.isFinite(x) &&
                  Number.isFinite(y)
                    ? (y - x) * 100
                    : null;
                return (
                  <strong
                    role="cell"
                    className="rl-present-delta"
                    title={d == null ? reportText("未取得频率") : d + " pp"}
                  >
                    {d == null ? "—" : (d > 0 ? "+" : "") + d.toFixed(2)}
                    {d != null && <small> pp</small>}
                  </strong>
                );
              })()}
          </div>
        ))}
        {verified &&
          a.lockTarget &&
          b.lockTarget &&
          a.lockTarget.action === b.lockTarget.action && (
            <div className="rl-present-cells" role="row">
              <span role="cell">
                {reportText("目标")}
                {lockAction(a.lockTarget.action)}
                {reportText("频率")}
              </span>
              <strong role="cell">
                {resultFrequency(a.lockTarget.target)}
              </strong>
              <strong role="cell">
                {resultFrequency(b.lockTarget.target)}
              </strong>
              <strong role="cell">
                {b.lockTarget.target > a.lockTarget.target ? "+" : ""}
                {((b.lockTarget.target - a.lockTarget.target) * 100).toFixed(2)}
                <small> pp</small>
              </strong>
            </div>
          )}
        {verified && a.seatEv != null && b.seatEv != null && (
          <div className="rl-present-cells" role="row">
            <span role="cell">{reportText("范围 EV / bb")}</span>
            <strong role="cell">{a.seatEv.toFixed(3)}</strong>
            <strong role="cell">{b.seatEv.toFixed(3)}</strong>
            <strong role="cell">
              {b.seatEv - a.seatEv > 0 ? "+" : ""}
              {(b.seatEv - a.seatEv).toFixed(3)} bb
            </strong>
          </div>
        )}
      </div>
      <small data-copy-evidence>
        {comparison === "checked"
          ? reportText(
              "已核对两档的对应节点；频率变化为研究2减研究1的百分点，不单独证明锁定的因果效果。",
            )
          : comparison === "observed"
            ? reportText(
                "两档来自同一已核实研究窗口；仅并列各自求解策略下的读数，不是受控实验或因果证明。",
              )
            : comparison === "combos"
              ? reportText(
                  "同一节点的两手牌，EV 基于各自组合及固定后续策略；频率不是概率胜负，也不证明机制成因。",
                )
              : reportText(
                  "仅并列同牌面与同动作菜单的已读频率，不表示受控实验或因果差异。",
                )}
      </small>
      <details>
        <summary>{reportText("在工作台核对两个原节点")}</summary>
        <AgentEvidence {...controls} v={a} />
        <AgentEvidence {...controls} v={b} />
      </details>
    </section>
  );
}

export function primaryPresentationIndex(p: ResearchPresentation) {
  return p.plan.blocks.findIndex((block) => block.kind !== "knowledge");
}

export function AgentPresentation({
  p,
  trace,
  visuals,
  part = "all",
  ...controls
}: EvidenceProps & {
  p: ResearchPresentation;
  trace: ResearchTrace;
  visuals: Visual[];
  part?: "all" | "primary" | "support";
}) {
  const primary = primaryPresentationIndex(p);
  const get = (id: string) => {
    const index = p.visuals.find((b) => b.id === id)?.visualIndex;
    return index == null ? undefined : visuals[index];
  };
  const used = new Set(p.visuals.map((b) => b.visualIndex));
  const usedKnowledge = new Set(
    p.plan.blocks.flatMap((b) => (b.kind === "knowledge" ? b.ids : [])),
  );
  const sourceCard = (k: ResearchPresentation["knowledge"][number]) => (
    <div className="rl-present-source" key={k.id}>
      <a href={k.url} target="_blank" rel="noopener noreferrer">
        {k.title} ↗
      </a>
      <small title={k.entrySha256}>
        {k.catalogVersion} · {k.sourceVersion}
      </small>
    </div>
  );
  return (
    <div
      className="rl-agent-presentation"
      data-presentation-version={
        part === "support" && primary >= 0 ? undefined : "1"
      }
      data-presentation-support={part === "support" || undefined}
    >
      {part !== "support" && p.origin === "application" && (
        <small className="rl-present-origin">
          {reportText("应用按本轮核实的数据组织")}
        </small>
      )}
      {p.plan.blocks.map((block, index) => {
        if (
          (part === "primary" && index !== primary) ||
          (part === "support" && index === primary)
        )
          return null;
        if (block.kind === "evidence") {
          const v = get(block.ref);
          return (
            v && (
              <AgentEvidence
                {...controls}
                key={index}
                v={v}
                view={block.view}
              />
            )
          );
        }
        if (block.kind === "parallel") {
          const [a, b] = block.refs.map(get);
          return (
            a?.kind === "strategy" &&
            b?.kind === "strategy" && (
              <Parallel
                key={index}
                a={a}
                b={b}
                controls={controls}
                comparison={readingComparison(a, b, trace)}
              />
            )
          );
        }
        if (block.kind === "knowledge")
          return (
            <section
              className="rl-present-panel"
              key={index}
              aria-label={reportText("本轮教学依据")}
            >
              <header>
                <small>{reportText("教学知识 · 非求解结果")}</small>
                <b>{reportText("本轮理论依据")}</b>
              </header>
              {block.ids.map((id) => {
                return sourceCard(p.knowledge.find((r) => r.id === id)!);
              })}
            </section>
          );
        const e = trace.events.find(
          (r) => r.status !== "ok" && r.code === block.code,
        );
        return (
          e && (
            <section
              key={index}
              className="rl-present-panel rl-present-missing"
              role="note"
            >
              <header>
                <small>{reportText("缺失证据")}</small>
                <b>{reportText("本轮未取得的数据")}</b>
              </header>
              <span>
                {e.operation} ·{" "}
                {e.code ??
                  (e.status === "denied"
                    ? reportText("未授权")
                    : reportText("未取得"))}
              </span>
              <small>{reportText("不将未知结果显示为零或代用旧局面。")}</small>
            </section>
          )
        );
      })}
      {part !== "primary" &&
        p.knowledge.some((k) => !usedKnowledge.has(k.id)) && (
          <details className="rl-present-other">
            <summary>{reportText("其他本轮教学依据")}</summary>
            {p.knowledge
              .filter((k) => !usedKnowledge.has(k.id))
              .map(sourceCard)}
          </details>
        )}
      {part !== "primary" && visuals.some((_, i) => !used.has(i)) && (
        <details className="rl-present-other">
          <summary>{reportText("其他已核对证据")}</summary>
          {visuals.map(
            (v, i) =>
              !used.has(i) && <AgentEvidence {...controls} v={v} key={i} />,
          )}
        </details>
      )}
    </div>
  );
}
