import { Contributions } from "./CoachContributions";
import { CoachChance } from "./CoachChance";
import { PhysicalRows } from "./CoachReadouts";
import { agentActionLabel as lockAction } from "./agent-action-label";
import { getProductLocale } from "../../i18n/product-locale";
import { reportText } from "../../i18n/agent-report-messages";
import { memo, useState, useEffect, useRef } from "react";
import { type Visual } from "../../../contracts/research-agent";
import { type Display, locate } from "./agent-client";
import { actionDisplayOrder, actionPaint } from "./action-colors";
import { type Focus } from "./research-focus";
import { comboHand, comboKey } from "./workbench-data";
import { evidenceTarget } from "./evidence-target";
import { CardText } from "./AgentCards";
import { AgentCopy, evidenceCopyText } from "./AgentCopy";
import {
  frequency as percent,
  archiveNumber as formatNumber,
} from "./archive-display";
import { resultEv, resultFrequency as frequency, formatProbability } from "./coach-display";
import { rawProbability } from "./probability-display";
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
  return value < 0.000001 ? value.toExponential(2) : String(Number(value.toFixed(6)));
}

// Keep adjacent action values distinguishable at normal reading precision.
// The raw receipt and the unrounded difference remain available for audit.
function actionPrecision(values: Reading[], mixed: boolean) {
  const finite = [...new Set(values.filter(measured))];
  for (let digits = 3; digits < 6; digits++) {
    const distinct = new Set(finite.map(v => formatNumber(v, "", digits))).size === finite.length;
    if (distinct && (!mixed || finite.every(n => Math.abs(n - Number(n.toFixed(digits))) < 0.0000005)))
      return digits;
  }
  return 6;
}

function FrequencyCell({ value, paint }: { value: Reading; paint: string }) {
  return (
    <div className="rl-evidence-frequency" title={rawProbability(value, "%")}>
      <span>{frequency(value,1)}</span>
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

type StrategyVisual = Extract<Visual, { kind: "strategy" }>;

// Audit only the displayed receipt. Do not infer a missing solver EV, normalize
// incomplete weights, or mix this combo with class or range frequencies.
export function weightedActionEv(v: StrategyVisual) {
  const { actions, strategy, actionEv } = v;
  if (!v.combo || !strategy || !actionEv ||
      strategy.length !== actions.length || actionEv.length !== actions.length ||
      !strategy.every(measured) || !actionEv.every(measured) ||
      strategy.some(p => p < 0 || p > 1) ||
      Math.abs(strategy.reduce((sum, p) => sum + p, 0) - 1) > 1e-6) return;
  const total = strategy.reduce((sum, p, i) => sum + p * actionEv[i], 0);
  return Number.isFinite(total) ? total : undefined;
}

function StrategyAudit({ v }: { v: StrategyVisual }) {
  const weighted = weightedActionEv(v);
  const raw = (n: Reading, unit = "") => measured(n) ? String(n) + unit : "—";
  return (
    <details className="rl-evidence-audit">
      <summary>{reportText("核对原始读数与加权计算")}</summary>
      <div>{reportText("本手")} {v.combo} · EQ {raw(v.eq)} · {reportText("策略 EV")} {raw(v.ev, " bb")}</div>
      <small>{reportText("概率按 0 到 1 显示。加权值仅供复算，不能补作缺失的策略 EV。")}</small>
      {v.actions.map((action, i) => (
        <div key={i}>
          <b>{lockAction(action)}</b> · {reportText("全范围")} {raw(v.frequencies?.[i])}
          <div>{reportText("本手")} {raw(v.strategy?.[i])} × {reportText("动作 EV")} {raw(v.actionEv?.[i], " bb")}</div>
        </div>
      ))}
      <strong>{reportText("加权合计")} {weighted === undefined
        ? reportText("读数不完整或频率无效")
        : "≈ " + String(Number(weighted.toPrecision(9))) + " bb"}</strong>
    </details>
  );
}

function Strategy({
  v,
  view,
}: {
  v: StrategyVisual;
  view: "full" | "frequency" | "ev";
}) {
  const menu = v.actions.map((action) =>
    action.replace(/^(bet|raise)-to:(\d+)$/, "$1($2)"),
  );
  const indices = actionDisplayOrder(menu);
  const [filter,setFilter] = useState<"full"|"frequency"|"ev">(view);
  useEffect(()=>setFilter(view),[view]);
  const most =
    (v.combo ? v.strategy : v.frequencies)?.reduce<number>(
      (best, value, i, all) =>
        measured(value) && (best < 0 || value > (all[best] ?? -Infinity))
          ? i
          : best,
      -1,
    ) ?? -1;
  const evs = v.actions.map((_, i) => v.actionEv?.[i]);
  const complete = !!v.combo && v.actionEv?.length === v.actions.length && evs.every(measured);
  const bestEv = complete ? Math.max(...evs.filter(measured)) : undefined;
  const en = getProductLocale() === "en";
  const [compareMix, setCompareMix] = useState(false);
  const interactive = complete && !!v.strategy && !!v.frequencies;
  const activeView = interactive ? filter : view;
  const showFreq = activeView !== "ev",
    showEv = activeView !== "frequency" && !!v.combo;
  const versusMix = activeView === "ev" && complete && measured(v.ev) && compareMix;
  const digits = actionPrecision([...evs, v.ev], versusMix);
  const frequencyGap = activeView === "frequency" && v.combo && v.strategy && v.frequencies;
  const benchmark = versusMix ? v.ev : bestEv;
  return (
    <>
      <div className="rl-evidence-metrics">
        <div data-copy-evidence>
          <span>{reportText("底池")}</span>
          <b>{formatNumber(v.potBb, " bb")}</b>
        </div>
        {!v.combo && measured(v.seatEv) && (
          <div data-copy-evidence>
            <span>{reportText("范围 EV / bb")}</span>
            <b title={String(v.seatEv)}>{formatNumber(v.seatEv)}</b>
          </div>
        )}
        {v.combo && (measured(v.eq) || measured(v.ev) || complete) && (
          <>
            <div data-copy-evidence>
              <span>{reportText("手牌权益")}</span>
              <b title={rawProbability(v.eq, "%")}>{frequency(v.eq, 1)}</b>
            </div>
            <div data-copy-evidence>
              <span>{reportText("策略 EV")}</span>
              <b title={measured(v.ev) ? v.ev + " bb" : undefined}>{formatNumber(v.ev, " bb", digits)}</b>
            </div>
          </>
        )}
      </div>
      {interactive && (
        <div className="rl-policy-switch" role="group" aria-label={reportText("策略行动对照")}>
          {(["full","frequency","ev"] as const).map(key=>
            <button type="button" key={key} aria-pressed={key===activeView} onClick={()=>setFilter(key)}>
              {key==="ev"?"EV":key==="frequency"?reportText("频率"):getProductLocale()==="en"?"Compare":"对照"}
            </button>)}
        </div>
      )}
      {activeView === "ev" && complete && measured(v.ev) && (
        <div className="rl-ev-benchmark">
          <span>{en ? "Compare with" : "差值基准"}</span>
          <div role="group" aria-label={en ? "EV reference" : "EV 差值基准"}>
            <button type="button" aria-pressed={!versusMix} onClick={() => setCompareMix(false)}>
              {reportText("最高 EV")}
            </button>
            <button type="button" aria-pressed={versusMix} onClick={() => setCompareMix(true)}>
              {reportText("策略 EV")}
            </button>
          </div>
        </div>
      )}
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
          data-view={frequencyGap ? "frequency-gap" : activeView}
        >
          <span role="columnheader">{reportText("行动")}</span>
          {showFreq && <span role="columnheader">{reportText("全范围")}</span>}
          {showFreq && v.combo && (
            <span role="columnheader">{reportText("本手")}</span>
          )}
          {frequencyGap && <span role="columnheader">{en ? "Δ (pp)" : "差值 / 百分点"}</span>}
          {showEv && <span role="columnheader">{versusMix
            ? (en ? "EV · Δ vs mix / bb" : "EV · 相对策略 / bb")
            : "EV / bb"}</span>}
        </div>
        {indices.map(({ action, index: i }) => {
          const a = v.actions[i];
          const paint = actionPaint(action, menu);
          const actionValue = evs[i];
          const hand = v.strategy?.[i], range = v.frequencies?.[i];
          const gap = measured(hand) && measured(range) ? 100 * (hand - range) : undefined;
          const delta =
            measured(actionValue) && measured(benchmark)
              ? actionValue - benchmark
              : undefined;
          return (
            <div
              className="rl-evidence-action-grid rl-evidence-action"
              key={i}
              role="row"
              data-combo={!!v.combo}
              data-view={frequencyGap ? "frequency-gap" : activeView}
              data-major={activeView === "ev" ? complete && actionValue === bestEv : i === most}
            >
              <span role="cell" className="rl-evidence-action-name">
                <i style={{ background: paint }} />
                {a.startsWith("bet-to:") && v.potBb>0 && /^bet-to:\d+$/.test(a)
                  ? <span title={lockAction(a)}>{getProductLocale()==="en"?"Bet ":"下注 "}{Number((Number(a.slice(7))/v.potBb).toFixed(2))}%</span>
                  : lockAction(a)}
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
              {frequencyGap && (
                <span role="cell" className="rl-frequency-gap">
                  {gap === undefined ? "—" : gap === 0 ? "0" :
                    (gap > 0 ? "+" : "−") + formatNumber(Math.abs(gap), "", 2)}
                </span>
              )}
              {showEv && (
                <span
                  role="cell"
                  className="rl-evidence-ev"
                  title={
                    measured(evs[i]) ? evs[i] + " bb" : reportText("本条回执未提供")
                  }
                >
                  {formatNumber(evs[i], "", digits)}
                  {delta !== undefined && delta !== 0 && (
                    <small>{delta > 0 ? "+" : "−"}{exactDelta(Math.abs(delta))}</small>
                  )}
                  {delta === 0 && <small>{versusMix ? "±0" : reportText("最高 EV")}</small>}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {v.combo && (
        <div className="rl-evidence-note" data-copy-evidence>
          {reportText("本手只指上方两张牌，不代表整个牌类")} {comboHand(v.combo)}{getProductLocale() === "en" ? ". " : "。"}
          {frequencyGap && (en ? "Difference = hand frequency minus range frequency, in percentage points." : "差值为本手频率减去全范围频率，单位为百分点。")}
          {showEv && reportText("表内 EV 为固定后续策略的动作 EV，策略 EV 按本手频率加权。EQ 表示权益。")}
          {(!measured(v.ev) || !measured(v.eq) || (showEv && !complete) ||
            (showFreq && v.actions.some((_, i) => !measured(v.strategy?.[i]) || !measured(v.frequencies?.[i])))) &&
            " " + reportText("— 表示本条回执未提供，不能按零计算。")}
        </div>
      )}
      {complete && showEv && (
        <div className="rl-evidence-note" data-copy-evidence>
          {versusMix ? (en
            ? "Signed difference = action EV minus the recorded strategy EV. Later play stays fixed."
            : "正负值为行动 EV 减去本手策略 EV，后续打法保持不变。") : reportText(
            "差额按未舍入的行动 EV 与最高值计算（bb）。仅凭微差不能判定打法有误，也不能推断改策略后的均衡收益。",
          )}{" "}
        </div>
      )}
      {v.combo && <StrategyAudit v={v}/>}
      {showEv && v.contributions && <Contributions sheet={v.contributions} actionEv={v.actionEv}/>}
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
      {v.contributions && <Contributions sheet={v.contributions}/>}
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
                title={hand + " · " + formatProbability(r?.share)}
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
          {selected} {reportText("· 范围占比")} {formatProbability(row.share)} · EQ{" "}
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
        <CoachChance key={JSON.stringify([v.studyId,v.path])} v={v} display={display} disabled={disabled} edit={edit}/>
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
          v.contributionsAvailable !== false &&
          !v.parts && !v.contributions && (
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
