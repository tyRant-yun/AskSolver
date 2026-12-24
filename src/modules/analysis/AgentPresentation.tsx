import type { ComponentProps } from "react";
import type { ResearchTrace, Visual } from "../../../contracts/research-agent";
import type { ResearchPresentation } from "../../../contracts/research-presentation";
import { AgentEvidence } from "./AgentEvidence";
import { CardText } from "./AgentCards";
import { lockAction } from "./archive-display";
import { resultFrequency } from "./result-display";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import "./agent-presentation.css";

type EvidenceProps = Omit<ComponentProps<typeof AgentEvidence>, "v" | "view">;
type Strategy = Extract<Visual, { kind: "strategy" }>;

function Parallel({
  a,
  b,
  controls,
}: {
  a: Strategy;
  b: Strategy;
  controls: EvidenceProps;
}) {
  const menu = a.actions.map((action) =>
    action.replace(/^(bet|raise)-to:(\d+)$/, "$1($2)"),
  );
  const label = (v: Strategy) => v.combo || "档案 " + v.studyId.slice(0, 8);
  const reading = (v: Strategy, i: number) =>
    (v.combo ? v.strategy : v.frequencies)?.[i];
  return (
    <section className="rl-present-panel rl-present-parallel">
      <header>
        <small>本机证据 · 并列读数</small>
        <b>行动频率对照</b>
        <CardText text={a.board.join("")} />
      </header>
      <div className="rl-present-grid" role="table" aria-label="并列行动频率">
        <div className="rl-present-cells" role="row">
          <span role="columnheader">行动</span>
          {[a, b].map((v, i) => (
            <span
              key={i}
              role="columnheader"
              title={v.studyId + " · " + JSON.stringify(v.path)}
            >
              <CardText text={label(v)} />
            </span>
          ))}
        </div>
        {actionDisplayOrder(menu).map(({ action, index }) => (
          <div key={index} className="rl-present-cells" role="row">
            <span role="cell">{lockAction(a.actions[index])}</span>
            {[a, b].map((v, i) => {
              const value = reading(v, index);
              return (
                <div className="rl-present-bar" key={i} role="cell">
                  <strong>{resultFrequency(value)}</strong>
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
          </div>
        ))}
      </div>
      <small>
        仅并列同牌面与同动作菜单的已读频率，不表示受控实验或因果差异。
      </small>
      <details>
        <summary>核对两个原节点</summary>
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
              <Parallel key={index} a={a} b={b} controls={controls} />
            )
          );
        }
        if (block.kind === "knowledge")
          return (
            <section
              className="rl-present-panel"
              key={index}
              aria-label="本轮教学依据"
            >
              <header>
                <small>教学知识 · 非求解结果</small>
                <b>本轮理论依据</b>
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
                <small>缺失证据</small>
                <b>本轮未取得的数据</b>
              </header>
              <span>
                {e.operation} ·{" "}
                {e.code ?? (e.status === "denied" ? "未授权" : "未取得")}
              </span>
              <small>不将未知结果显示为零或代用旧局面。</small>
            </section>
          )
        );
      })}
      {part !== "primary" &&
        p.knowledge.some((k) => !usedKnowledge.has(k.id)) && (
          <details className="rl-present-other">
            <summary>其他本轮教学依据</summary>
            {p.knowledge
              .filter((k) => !usedKnowledge.has(k.id))
              .map(sourceCard)}
          </details>
        )}
      {part !== "primary" && visuals.some((_, i) => !used.has(i)) && (
        <details className="rl-present-other">
          <summary>其他已核对证据</summary>
          {visuals.map(
            (v, i) =>
              !used.has(i) && <AgentEvidence {...controls} v={v} key={i} />,
          )}
        </details>
      )}
    </div>
  );
}
