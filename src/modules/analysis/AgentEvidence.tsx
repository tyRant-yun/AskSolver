import { memo, useState, useEffect, useRef } from "react";
import { type Visual } from "../../../contracts/research-agent";
import { type Display, locate } from "./agent-client";
import { CardText } from "./AgentCards";
import {
  lockAction,
  frequency as percent,
  archiveNumber as formatNumber,
} from "./archive-display";
function frequency(value: number | null | undefined) {
  return value != null && value > 0 && value < 0.00001
    ? "<0.001%"
    : percent(value);
}
function archiveNumber(value: number | null | undefined, unit = "") {
  if (value && Math.abs(value) < 0.001)
    return (value < 0 ? "−0.001 < 值 < 0" : "<0.001") + unit;
  return formatNumber(value, unit);
}
const ranks = [..."AKQJT98765432"];
const outcomes = {
  fold: "本方弃牌",
  opponentFold: "对手弃牌",
  showdown: "摊牌",
};
function Strategy({ v }: { v: Extract<Visual, { kind: "strategy" }> }) {
  return (
    <>
      <div className="rl-chart-label">
        <span>动作</span>
        <span>全范围</span>
        {v.combo && (
          <>
            <span>本手</span>
            <span>EV / bb</span>
          </>
        )}
      </div>
      {v.actions.map((a, i) => {
        const f = v.strategy?.[i] ?? v.frequencies?.[i];
        return (
          <div key={a} className="rl-chart-row">
            <div className="rl-chart-label">
              <span>{lockAction(a)}</span>
              <span>{frequency(v.frequencies?.[i])}</span>
              {v.combo && (
                <>
                  <b>{frequency(v.strategy?.[i])}</b>
                  <span>{archiveNumber(v.actionEv?.[i])}</span>
                </>
              )}
            </div>
            {f != null && (
              <div className="rl-track">
                <div
                  style={{
                    width: Math.max(0, Math.min(100, f * 100)) + "%",
                    background:
                      a === "check" || a === "call"
                        ? "var(--hu-action-check)"
                        : a === "fold"
                          ? "var(--hu-action-fold)"
                          : "var(--hu-action-wager-large)",
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
      <div className="rl-tutor-muted">
        底池 {archiveNumber(v.potBb, " bb")}
        {v.combo && (
          <>
            {" "}
            · EQ {frequency(v.eq)} · EV {archiveNumber(v.ev, " bb")}
          </>
        )}
      </div>
      {v.parts && (
        <details open>
          <summary>按动作和终局拆分 EV</summary>
          {v.parts.map((r, i) => (
            <div key={i} className="rl-tutor-row">
              <span>
                {lockAction(v.actions[r.action] ?? "")} → {outcomes[r.outcome]}
              </span>
              <span
                title={`频率 ${percent(r.probability)} · 贡献 ${formatNumber(r.ev, " bb")}`}
              >
                {frequency(r.probability)} · {archiveNumber(r.ev, " bb")}
              </span>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
const Range = memo(function Range({
  v,
}: {
  v: Extract<Visual, { kind: "range" }>;
}) {
  const [selected, pick] = useState(
    Object.keys(v.classes).sort(
      (a, b) => (v.classes[b].share ?? 0) - (v.classes[a].share ?? 0),
    )[0],
  );
  const row = v.classes[selected];
  return (
    <>
      <div className="rl-range-grid">
        {ranks.flatMap((a, i) =>
          ranks.map((b, j) => {
            const hand = i === j ? a + b : i < j ? a + b + "s" : b + a + "o",
              r = v.classes[hand];
            return (
              <button
                key={hand}
                disabled={r?.share == null}
                aria-pressed={hand === selected}
                title={hand + " · " + frequency(r?.share)}
                onClick={() => pick(hand)}
                style={{
                  backgroundColor:
                    "color-mix(in srgb,var(--hu-action-call) " +
                    Math.min(90, (r?.share ?? 0) * 1500) +
                    "%,var(--study-panel))",
                }}
              >
                {hand}
              </button>
            );
          }),
        )}
      </div>
      {row && (
        <div aria-live="polite">
          {selected} · 范围占比 {frequency(row.share)} · EQ {frequency(row.eq)}{" "}
          · EV {archiveNumber(row.ev, " bb")}
        </div>
      )}
    </>
  );
});
export function AgentEvidence({
  v,
  display,
  edit,
  disabled,
}: {
  v: Visual;
  display: Display;
  edit: (q: string) => void;
  disabled: boolean;
}) {
  const [status, say] = useState("");
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);
  if (v.kind === "preview")
    return (
      <div className="rl-evidence">
        <b>范围预览 · 去除公共牌阻断</b>
        <CardText text={v.board.join("")} />
        {v.sides.map((s, i) => (
          <div key={i} className="rl-tutor-row">
            <span>{i ? "IP" : "OOP"} 加权组合</span>
            <b>
              {archiveNumber(s.inputWeightedCombos)} →{" "}
              {archiveNumber(s.effectiveWeightedCombos)}
            </b>
          </div>
        ))}
      </div>
    );
  async function show() {
    if (v.kind === "preview" || v.kind === "range" || waiting.current) return;
    say("正在定位…");
    const c = (waiting.current = new AbortController());
    try {
      await locate(
        {
          studyId: v.studyId,
          path: v.path,
          ...(v.kind === "strategy"
            ? {
                seat: v.seat,
                combo: v.combo,
                panel: v.parts ? "ev" : "strategy",
              }
            : { panel: "report" }),
        },
        display,
        c.signal,
      );
      say("已在工作台打开");
    } catch (e) {
      if (!c.signal.aborted) say(e instanceof Error ? e.message : "无法展示");
    } finally {
      waiting.current = null;
    }
  }
  return (
    <div className="rl-evidence">
      <div className="rl-tutor-row">
        <b>
          {v.kind === "chance"
            ? "发牌概率"
            : (v.seat ? "IP" : "OOP") +
              (v.kind === "range" ? " 到达范围" : " 策略")}
        </b>
        <CardText text={v.board.join("")} />
        {v.kind === "strategy" && v.combo && <CardText text={v.combo} />}
      </div>
      {v.kind === "strategy" ? (
        <Strategy v={v} />
      ) : v.kind === "range" ? (
        <Range v={v} />
      ) : (
        <div className="rl-chance-grid">
          {v.cards.map((c) => (
            <button
              key={c.card}
              disabled={disabled || !c.probability}
              onClick={() =>
                edit(
                  "请核对档案 " +
                    v.studyId +
                    " 路径 " +
                    JSON.stringify(v.path) +
                    " 发出 " +
                    c.card +
                    " 后的策略并展示。",
                )
              }
            >
              <CardText text={c.card} />
              <small>{frequency(c.probability)}</small>
            </button>
          ))}
        </div>
      )}
      <div className="rl-tutor-row rl-tutor-muted">
        <span title={v.studyId + " · " + JSON.stringify(v.path)}>
          本机档案 · {v.studyId.slice(0, 8)} ·{" "}
          {v.path.length ? "第 " + v.path.length + " 步" : "根节点"}
        </span>
        {v.kind !== "range" && (
          <button disabled={disabled || status === "正在定位…"} onClick={show}>
            工作台定位 ↗
          </button>
        )}
        {v.kind === "strategy" &&
          v.combo &&
          v.board.length >= 4 &&
          !v.parts && (
            <button
              disabled={disabled}
              onClick={() =>
                edit(
                  "请在 " +
                    v.studyId +
                    " 路径 " +
                    JSON.stringify(v.path) +
                    " 展示并解释 " +
                    (v.seat ? "IP" : "OOP") +
                    " " +
                    v.combo +
                    " 的 EV 构成。",
                )
              }
            >
              EV 构成
            </button>
          )}
      </div>
      {status && <div role="status">{status}</div>}
    </div>
  );
}
