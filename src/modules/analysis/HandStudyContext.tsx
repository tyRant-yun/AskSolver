import { HandReportActions } from "./HandReportActions";
import { useEffect, useRef, useState } from "react";
import type { HandStudyState } from "./use-hand-study";
import { practiceReplayUrl } from "./practice-origin";
import { Board } from "../../shared/ui";
import { streetNames } from "../play/domain";
import { actionPaint as actionColor } from "./action-colors";
import { BotTheoryDetails } from "../play/BotTheoryDetails";
import { ReviewActionChart } from "../play/ReviewActionChart";
import { HeroRangeDetails } from "../play/HeroRangeDetails";
import { BotRangeDetails } from "../play/BotRangeDetails";
import { rangeStepView, rangeStepLabel } from "../play/range-step-view";
import { heroRangeDescription } from "../play/hero-range-model";
const reportTime = (iso: string) =>
  Number.isNaN(Date.parse(iso))
    ? iso
    : new Date(iso).toLocaleString("zh-CN", { hour12: false });
const kindLabel = (kind: string) =>
  ({ check: "过牌", call: "跟注", fold: "弃牌", raise: "加注至" })[kind] ??
  kind;
export function HandStudyContext({ value }: { value: HandStudyState }) {
  const [replay, setReplay] = useState(
    new URLSearchParams(location.search).has("replay"),
  );
  const { hand, snapshot, report, decision } = value;
  const currentStep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = currentStep.current;
    if (el?.parentElement) {
      const rail = el.parentElement;
      rail.scrollLeft =
        el.getBoundingClientRect().left -
        rail.getBoundingClientRect().left +
        rail.scrollLeft -
        (rail.clientWidth - el.offsetWidth) / 2;
    }
  }, [decision, hand]);
  if (!value.handId) return null;
  if (!hand)
    return (
      <section className="study-hand-context" aria-label="原手研究">
        <p role={value.error ? "alert" : "status"}>
          {value.error || "读取原手记录…"}
        </p>
      </section>
    );
  const node = report?.nodes.find((n) => n.sequence === decision),
    before = hand.complete ? snapshot : hand,
    unit = hand.sng?.bigBlind ?? 100;
  const select = (sequence: number, version?: string) =>
    value.select(sequence, version, replay);
  const event = decision === undefined ? undefined : hand.events[decision];
  const botWeights = node?.botRange?.weights;
  const steps = node?.botRange?.snapshots ?? [];
  return (
    <section className="study-hand-context" aria-label="原手研究">
      <header>
        <strong>
          原手 · 第 {hand.number} 手 · {hand.players}人
        </strong>
        <span>
          {hand.complete && replay
            ? "行动回放"
            : hand.complete
              ? `结算 ${(hand.payoffs[hand.hero] / unit).toFixed(2)} bb`
              : hand.stopped
                ? "已停止"
                : "本手未完成"}
        </span>
        <button aria-expanded={replay} onClick={() => setReplay(!replay)}>
          {replay ? "收起原手回放" : "原手行动回放"}
        </button>
        <a
          href={
            hand.players === 2 && hand.complete && decision !== undefined
              ? practiceReplayUrl(hand.id, decision)
              : `/play?hand=${hand.id}`
          }
        >
          {hand.complete ? "返回本场练习" : "继续这手练习"}
        </a>
      </header>
      <nav className="study-hand-axis" aria-label="原手行动轴">
        {hand.events.map((e, i) => (
          <button
            key={i}
            ref={decision === i ? currentStep : undefined}
            aria-pressed={decision === i}
            disabled={!hand.complete || value.loading}
            onClick={() => select(i)}
          >
            <small>
              {streetNames[e.street]} ·{" "}
              {e.actor === hand.hero ? "Hero" : `对手${e.actor + 1}`}
            </small>
            <i style={{ background: actionColor(e.kind, []) }} />
            {i + 1}. {kindLabel(e.kind)}
            {e.amount ? ` ${e.amount / unit} bb` : ""}
            {hand.marks.includes(i) ? " ★" : ""}
          </button>
        ))}
      </nav>
      <div className="study-hand-selection">
        <strong>
          原决定 {decision === undefined ? "无行动" : decision + 1} ·{" "}
          {event ? kindLabel(event.kind) : ""}
        </strong>
        <span>
          {hand.complete
            ? "原手行动前状态 · 研究路径单独保留"
            : "当前公开状态；返回练习继续本手"}
        </span>
        {decision !== undefined && hand.complete && (
          <span>
            {hand.marks.includes(decision) ? "已标记疑问" : "未标记疑问"}
          </span>
        )}
        {report && (
          <label>
            历史报告
            <select
              aria-label="报告版本"
              value={report.reportId ?? ""}
              onChange={(e) => select(decision ?? 0, e.target.value)}
            >
              <option value="">当前报告</option>
              <option value={report.reportId}>
                本次固定报告 · {reportTime(report.updated)}
              </option>
              {report.previousReports
                ?.filter((r) => r.reportId !== report.reportId)
                .map((r) => (
                  <option key={r.reportId} value={r.reportId}>
                    {reportTime(r.updated)} ·{" "}
                    {r.target === "bot" ? "实际Bot条件范围" : "独立参考"}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      {value.error && <p role="alert">{value.error}</p>}
      {value.notice && <p role="status">{value.notice}</p>}
      {node && (
        <p className="study-hand-coverage">
          {node.solutionId
            ? "已有固定解 · 下方为同一研究工作台"
            : "此决定暂无固定Solver解"}{" "}
          · {node.status}
          {hand.players > 2 ? "；HU求解器不覆盖多人" : ""}
        </p>
      )}
      {!hand.complete && (
        <p>未完成手保留当前公开事实，返回练习继续后再查看完整历史分析。</p>
      )}
      {replay && !before && (
        <p role="status">
          {value.loading ? "读取行动前状态…" : "暂无行动前快照"}
        </p>
      )}
      {replay && before && (
        <div className="study-hand-replay" aria-label="原手行动前回放">
          <section className="rl-replay-facts">
            <div>
              <small>{streetNames[before.street]}</small>
              {before.board.length ? (
                <Board cards={before.board} />
              ) : (
                <b>尚未发公共牌</b>
              )}
            </div>
            <div>
              <small>行动前底池</small>
              <strong>{(before.pot / unit).toFixed(2)} bb</strong>
            </div>
            <div>
              <small>我的底牌</small>
              <Board cards={before.heroCards} />
            </div>
          </section>
          <div className="rl-replay-stacks">
            {before.stacks.map((v, i) => (
              <span key={i}>
                <b>
                  {i === hand.hero
                    ? "我"
                    : hand.players === 2
                      ? "对手"
                      : `对手${i + 1}`}
                </b>
                <span>后手 {(v / unit).toFixed(2)} bb</span>
                <span>本街 {(before.bets[i] / unit).toFixed(2)} bb</span>
              </span>
            ))}
          </div>
          <section className="rl-replay-nav">
            {hand.complete && (
              <details>
                <summary>手后实际底牌</summary>
                {(hand.trainingRevealed ?? hand.revealed).map((cards, i) =>
                  cards.length === 2 ? (
                    <span key={i}>
                      {i === hand.hero ? "Hero" : `对手${i + 1}`}{" "}
                      <Board cards={cards} small />
                    </span>
                  ) : null,
                )}
              </details>
            )}
            <button
              disabled={!hand.complete || !decision}
              onClick={() => select((decision ?? 1) - 1)}
            >
              上一原手行动
            </button>
            <button
              disabled={
                !hand.complete ||
                decision === undefined ||
                decision >= hand.events.length - 1
              }
              onClick={() => select((decision ?? 0) + 1)}
            >
              下一原手行动
            </button>
          </section>
        </div>
      )}
      {report && node && (
        <details className="study-hand-evidence">
          <summary>原决定参考 / 范围重建与报告详情</summary>
          <p>{node.reason}</p>
          <HandReportActions
            handId={hand.id}
            decision={decision ?? 0}
            report={report}
            onRefresh={() => select(decision ?? 0, "")}
          />
          <p>
            {report.target === "bot"
              ? "按当手实际Bot版本条件化"
              : "独立参考假设，不等于实际Bot范围"}{" "}
            · {heroRangeDescription(node.heroRangeModel)}
          </p>
          {node.actions && <ReviewActionChart node={node} />}
          <HeroRangeDetails report={report} node={node} hand={hand} />
          {botWeights ? (
            <BotRangeDetails
              weights={botWeights}
              board={node.board}
              title="当手对手条件范围"
            />
          ) : (
            <p>{node.botRange?.reason ?? "该决定未提供对手范围"}</p>
          )}
          {steps.length > 0 && (
            <details>
              <summary>对手逐步范围</summary>
              {steps.map((step, i) => {
                const view = rangeStepView(steps, i, node.botRange!);
                return (
                  <div key={i}>
                    <strong>
                      {rangeStepLabel(step, hand, decision ?? 0, unit)}
                    </strong>
                    <BotRangeDetails
                      weights={view.weights}
                      actionFrequencies={view.actionFrequencies}
                      board={step.board}
                      title={`步骤${i + 1}的对手范围`}
                    />
                  </div>
                );
              })}
            </details>
          )}
          <BotTheoryDetails handId={hand.id} />
          {report.preflopFlow && (
            <details>
              <summary>翻前公开行动条件范围</summary>
              {report.preflopFlow.map((step) => (
                <div key={step.sequence}>
                  <strong>
                    行动 {step.sequence + 1} ·{" "}
                    {step.modelledHero ? "Hero策略假设" : "实际Bot"} ·{" "}
                    {step.action}
                  </strong>
                  {step.weights ? (
                    <BotRangeDetails
                      weights={step.weights}
                      board={[]}
                      title={`${step.action}后的行动方范围`}
                    />
                  ) : (
                    <p>{step.reason ?? "未保存本步范围"}</p>
                  )}
                </div>
              ))}
            </details>
          )}
          <details>
            <summary>报告身份与覆盖</summary>
            <p>
              {report.reportId} · {report.status} · {report.nodes.length}个行动
            </p>
          </details>
        </details>
      )}
    </section>
  );
}
