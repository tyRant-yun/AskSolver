import { PhysicalRows } from "./CoachReadouts";
import { agentActionLabel as lockAction } from "./agent-action-label";
import { getProductLocale } from "../../i18n/product-locale";
import { reportText } from "../../i18n/agent-report-messages";
import { memo, useState, useEffect, useRef } from "react";
import { type Visual } from "../../../contracts/research-agent";
import { type Display, locate } from "./agent-client";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import { type Focus } from "./research-focus";
import { comboKey } from "./workbench-data";
import { evidenceTarget } from "./evidence-target";
import { CardText } from "./AgentCards";
import { AgentCopy, evidenceCopyText } from "./AgentCopy";
import {
  frequency as percent,
  archiveNumber as formatNumber,
} from "./archive-display";
import { resultEv, resultFrequency as frequency } from "./result-display";
const ranks = [..."AKQJT98765432"];
const outcomeNames = () => ({
  fold: reportText("本方弃牌"),
  opponentFold: reportText("对手弃牌"),
  showdown: reportText("摊牌"),
});
type Reading = number | null | undefined;
const measured = (value: Reading): value is number =>
  value != null && Number.isFinite(value);

function exactDelta(value: number) {
  return value > 0 && value < 0.000001 ? "<0.000001" : value.toFixed(6);
}

function FrequencyCell({ value, paint }: { value: Reading; paint: string }) {
  return (
    <div className="rl-evidence-frequency">
      <span>{formatNumber(measured(value) ? value * 100 : null, "%", 1)}</span>
      {measured(value) && (
        <div className="rl-evidence-track" aria-hidden="true">
          <i
            style={{
              width: Math.max(0, Math.min(100, value * 100)) + "%",
              background: paint,
            }}
          />
        </div>
      )}
    </div>
  );
}

function Strategy({
  v,
  view,
}: {
  v: Extract<Visual, { kind: "strategy" }>;
  view: "full" | "frequency" | "ev";
}) {
  const menu = v.actions.map((action) =>
    action.replace(/^(bet|raise)-to:(\d+)$/, "$1($2)"),
  );
  const indices = actionDisplayOrder(menu);
  const most =
    (v.strategy ?? v.frequencies)?.reduce<number>(
      (best, value, i, all) =>
        measured(value) && (best < 0 || value > (all[best] ?? -Infinity))
          ? i
          : best,
      -1,
    ) ?? -1;
  const evs = v.actions.map((_, i) => v.actionEv?.[i]);
  const complete = !!v.combo && evs.every(measured);
  const bestEv = complete ? Math.max(...evs.filter(measured)) : undefined;
  const showFreq = view !== "ev",
    showEv = view !== "frequency" && !!v.combo;
  return (
    <>
      <div className="rl-evidence-metrics">
        <div data-copy-evidence>
          <span>{reportText("底池")}</span>
          <b>{formatNumber(v.potBb, " bb")}</b>
        </div>
        {v.combo && (
          <>
            <div data-copy-evidence>
              <span>{reportText("手牌权益")}</span>
              <b>{frequency(v.eq, 1)}</b>
            </div>
            <div data-copy-evidence>
              <span>{reportText("手牌 EV")}</span>
              <b>{formatNumber(v.ev, " bb", 2)}</b>
            </div>
          </>
        )}
      </div>
      <div
        className="rl-evidence-strategy"
        role="table"
        aria-label={reportText("策略行动对照")}
        data-copy-evidence
      >
        <div
          className="rl-evidence-action-grid rl-evidence-table-head"
          role="row"
          data-combo={!!v.combo}
          data-view={view}
        >
          <span role="columnheader">{reportText("行动")}</span>
          {showFreq && <span role="columnheader">{reportText("全范围")}</span>}
          {showFreq && v.combo && (
            <span role="columnheader">{reportText("本手")}</span>
          )}
          {showEv && <span role="columnheader">EV / bb</span>}
        </div>
        {indices.map(({ action, index: i }) => {
          const a = v.actions[i];
          const paint = actionPaint(action, menu);
          const actionValue = evs[i];
          const delta =
            measured(actionValue) && bestEv !== undefined
              ? Math.max(0, bestEv - actionValue)
              : undefined;
          return (
            <div
              className="rl-evidence-action-grid rl-evidence-action"
              key={i}
              role="row"
              data-combo={!!v.combo}
              data-view={view}
              data-major={view === "ev" ? delta === 0 : i === most}
            >
              <span role="cell" className="rl-evidence-action-name">
                <i style={{ background: paint }} />
                {lockAction(a)}
              </span>
              {showFreq && (
                <span role="cell">
                  <FrequencyCell value={v.frequencies?.[i]} paint={paint} />
                </span>
              )}
              {showFreq && v.combo && (
                <span role="cell">
                  <FrequencyCell value={v.strategy?.[i]} paint={paint} />
                </span>
              )}
              {showEv && (
                <span
                  role="cell"
                  className="rl-evidence-ev"
                  title={
                    measured(evs[i]) ? evs[i] + " bb" : reportText("档案未提供")
                  }
                >
                  {formatNumber(evs[i], "", 3)}
                  {delta !== undefined && delta > 0 && (
                    <small>−{exactDelta(delta)}</small>
                  )}
                  {delta === 0 && <small>{reportText("最高 EV")}</small>}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {complete && showEv && (
        <div className="rl-evidence-note" data-copy-evidence>
          {reportText(
            "差额按未舍入的行动 EV 与最高值计算（bb）。仅凭微差不能判定打法有误，也不能推断改策略后的均衡收益。",
          )}{" "}
        </div>
      )}
      {showEv && v.parts?.length ? (
        <details className="rl-evidence-decomposition">
          <summary>{reportText("按动作和终局拆分 EV")}</summary>
          {v.parts.map((r, i) => (
            <div key={i} className="rl-tutor-row">
              <span>
                {lockAction(v.actions[r.action] ?? "")} →{" "}
                {outcomeNames()[r.outcome]}
              </span>
              <span
                title={
                  getProductLocale() === "en"
                    ? `Frequency ${percent(r.probability)} · EV contribution ${formatNumber(r.ev, " bb")}`
                    : `频率 ${percent(r.probability)} · 贡献 ${formatNumber(r.ev, " bb")}`
                }
              >
                {frequency(r.probability)} · {resultEv(r.ev, undefined, " bb")}
              </span>
            </div>
          ))}
        </details>
      ) : null}
    </>
  );
}

const Range = memo(function Range({
  v, display, disabled,
}: {
  display: Display;
  disabled: boolean;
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
                disabled={!r}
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
          {selected} {reportText("· 范围占比")} {frequency(row.share)} · EQ{" "}
          {frequency(row.eq)} · EV {resultEv(row.ev, undefined, " bb")}
        </div>
      )}
      {row&&<PhysicalRows key={JSON.stringify([v.studyId,v.path,v.board,v.seat,selected])}
        hand={selected} v={v} display={display} disabled={disabled}/>}
    </>
  );
});
export function AgentEvidence({
  v,
  display,
  edit,
  disabled,
  focus,
  view = "full",
}: {
  v: Visual;
  view?: "full" | "frequency" | "ev";
  display: Display;
  edit: (q: string) => void;
  disabled: boolean;
  focus: Focus | null;
}) {
  const copyRoot = useRef<HTMLDivElement>(null);
  const [status, say] = useState("");
  const [acknowledged,setAcknowledged]=useState(false);
  const waiting = useRef<AbortController | null>(null);
  useEffect(() => () => waiting.current?.abort(), []);
  const matched =
    v.kind !== "preview" &&
    !!focus &&
    v.studyId === focus.studyId &&
    JSON.stringify(v.path) === JSON.stringify(focus.path) &&
    (v.kind === "chance" ||
      (focus.seat === v.seat &&
        (v.kind === "range" ||
          !v.combo ||
          (!!focus.combo && comboKey(focus.combo) === comboKey(v.combo)))));
  const target = evidenceTarget(v);
  const panelMatched=matched && !!focus && focus.panel === target?.panel;
  useEffect(()=>{if(!panelMatched){setAcknowledged(false);say("");}},[panelMatched]);
  const shown = panelMatched && acknowledged;
  const pending = status === reportText("正在定位…");

  if (v.kind === "preview")
    return (
      <div className="rl-evidence">
        <b>{reportText("范围预览 · 去除公共牌阻断")}</b>
        <CardText text={v.board.join("")} />
        {v.sides.map((s, i) => (
          <div key={i} className="rl-tutor-row">
            <span>
              {i ? "IP" : "OOP"} {reportText("加权组合")}
            </span>
            <b>
              {formatNumber(s.inputWeightedCombos)} →{" "}
              {formatNumber(s.effectiveWeightedCombos)}
            </b>
          </div>
        ))}
      </div>
    );
  const evidenceBoard=v.board;
  async function show() {
    if (!target || waiting.current || shown) return;
    say(reportText("正在定位…"));
    const c = (waiting.current = new AbortController());
    try {
      await locate(target, display, c.signal, evidenceBoard);
      setAcknowledged(true);
      say(reportText("已在工作台打开"));
    } catch (e) {
      if (!c.signal.aborted)
        say(e instanceof Error ? e.message : reportText("无法展示"));
    } finally {
      waiting.current = null;
    }
  }
  return (
    <div className="rl-evidence" ref={copyRoot} data-copy-scope>
      <header className="rl-evidence-header">
        <div className="rl-evidence-kicker">
          <span>{reportText("本机证据")}</span>
          <span className="rl-evidence-context" data-current={matched}>
            {matched ? reportText("当前节点") : reportText("原节点 · 已保留")}
          </span>
          {v.kind === "strategy" && (
            <AgentCopy
              label="数据"
              read={() => evidenceCopyText(copyRoot.current)}
            />
          )}
        </div>
        <h3 data-copy-evidence>
          {v.kind === "chance"
            ? reportText("公共牌出张概率")
            : (v.seat ? "IP" : "OOP") +
              (v.kind === "range"
                ? " " + reportText("到达范围")
                : " " + reportText("行动策略"))}
        </h3>
        <div className="rl-evidence-cards">
          <div data-copy-evidence>
            <span>{reportText("公共牌")}</span>
            <CardText text={v.board.join("")} />
          </div>
          {v.kind === "strategy" && v.combo && (
            <div data-copy-evidence>
              <span>{reportText("本手")}</span>
              <CardText text={v.combo} />
            </div>
          )}
        </div>
      </header>
      {v.kind === "strategy" ? (
        <Strategy v={v} view={view} />
      ) : v.kind === "range" ? (
        <Range v={v} display={display} disabled={disabled}/>
      ) : (
        <div className="rl-chance-grid">
          {v.cards.map((c) => (
            <button
              key={c.card}
              disabled={disabled || !c.probability}
              onClick={() =>
                edit(
                  reportText("请核对档案") +
                    " " +
                    v.studyId +
                    " " +
                    reportText("路径") +
                    " " +
                    JSON.stringify(v.path) +
                    " " +
                    reportText("发出") +
                    " " +
                    c.card +
                    " " +
                    reportText("后的策略并展示。"),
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
        <span
          data-copy-evidence
          title={v.studyId + " · " + JSON.stringify(v.path)}
        >
          {reportText("本机档案 ·")} {v.studyId.slice(0, 8)} ·{" "}
          {v.path.length
            ? reportText("第") + " " + v.path.length + " " + reportText("步")
            : reportText("根节点")}
        </span>
        {target && (
          <button disabled={disabled || pending || shown} onClick={show}>
            {pending
              ? reportText("正在定位…")
              : shown
                ? reportText("已定位")
                : reportText("在工作台查看 ↗")}
          </button>
        )}
        {v.kind === "range" && !target && (
          <small>
            {reportText(
              "当前仅提供该席位的范围证据；未确认可定位的行动席矩阵。",
            )}
          </small>
        )}
        {v.kind === "strategy" &&
          v.combo &&
          v.board.length >= 4 &&
          !v.parts && (
            <button
              disabled={disabled}
              onClick={() =>
                edit(
                  reportText("请在") +
                    " " +
                    v.studyId +
                    " " +
                    reportText("路径") +
                    " " +
                    JSON.stringify(v.path) +
                    " " +
                    reportText("展示并解释") +
                    " " +
                    (v.seat ? "IP" : "OOP") +
                    " " +
                    v.combo +
                    " " +
                    reportText("的 EV 构成。"),
                )
              }
            >
              {reportText("EV 构成")}{" "}
            </button>
          )}
      </div>
      {status && status !== reportText("已在工作台打开") && !pending && (
        <div role="status">{status}</div>
      )}
    </div>
  );
}
