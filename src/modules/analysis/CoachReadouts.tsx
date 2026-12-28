import { useEffect, useRef, useState } from "react";
import type { Visual } from "../../../contracts/research-agent";
import { useProductLocale } from "../../i18n/product-locale";
import { CardText } from "./AgentCards";
import { agentActionLabel as action } from "./agent-action-label";
import { classRows, locate, LocalMetricError, type Display } from "./agent-client";
import type { CoachReading } from "./coach-steps";
import {CoachResponse} from "./CoachResponse";
import type { PairedBrief } from "./coach-paired";
import { effectLabel, experimentQuality, observationWindow } from "./coach-paired";
import { formatProbability, resultFrequency as pct } from "./coach-display";
import { useProbabilityUnit } from "./probability-display";

function useText() {
  const { locale } = useProductLocale();
  return (zh: string, en: string) => (locale === "en" ? en : zh);
}
const short = (n: number) => String(Number(n.toPrecision(7)));
const bb = (n: number | null | undefined) =>
  n == null ? "—" : short(n) + " bb";
const seat = (s: number) => (s ? "IP" : "OOP");

// Both paths use the same reading schema. A restored receipt cannot
// claim that the corresponding workbench view is currently displayed.
export function StepFacts({ steps,historical,locate:open,disabled }: {
 steps: CoachReading[];historical?:boolean;locate?:(step:CoachReading)=>void;disabled?:boolean;
}) {
  const t = useText();
  useProbabilityUnit();
  return (
    <section className="rl-coach-read" data-local-steps aria-live={historical?"off":"polite"}>
      <b>{historical?t("原档记录","Archive record"):t("本机已核实", "Checked locally")}</b>
      {steps.map((s) => {
        const i = s.ref.identity;
        const name = s.range
          ? t("条件范围", "Reached range")
          : s.hand
            ? s.hand.combo
            : t("节点", "Node");
        const acting = s.absoluteReach > 0 && i.actor === i.seat;
        const hasHand = acting && s.hand && s.hand.jointMass > 0;
        const freq = s.hand ? hasHand && s.hand.strategy : acting && s.frequencies;
        const lead = freq && freq.length ? freq.indexOf(Math.max(...freq)) : -1;
        return (
          <details key={s.ref.receiptSha256}>
            <summary>
              {seat(i.seat)} ·{" "}
              <CardText text={name + " · " + i.board.join(" ")} /> ·{" "}
              {s.range
                ? t("有权重牌类 ", "Reached classes ") + s.range.positiveClasses
                : s.hand?.ev != null
                  ? "EV " + bb(s.hand.ev)
                  : freq && lead >= 0
                    ? action(i.actions[lead]) + " " + pct(freq[lead])
                    : t("底池 ", "Pot ") + bb(s.potBb)}
            </summary>
            <div>
              {t("精度", "Accuracy")} · {{
                "not-evaluated": t("未做全局评估", "No global evaluation"),
                met: t("全局达标", "Global target met"),
                unmet: t("全局未达标", "Global target unmet"),
                unknown: t("未知", "Unknown"),
              }[s.quality]} ·{" "}
              {t("全节点到达率（从档案根起，含发牌）", "Node reach from study root including deals")} {formatProbability(s.absoluteReach)}
            </div>
            {s.range && (
              <div>
                {t("联合权重", "Joint weight")} {short(s.range.jointMass)}
              </div>
            )}
            {s.hand && (
              <div>
                {t("本手自身权重", "Own hand weight")} {short(s.hand.reach)}
                {" · "}{t("相容对手权重", "Compatible opponent weight")} {short(s.hand.opponentMass)}
                {" · "}{t("联合权重", "Joint weight")} {short(s.hand.jointMass)}
                {s.hand.eq != null && " · EQ " + pct(s.hand.eq)}
              </div>
            )}
            {s.line?.length ? <div>{s.line.join(" → ")}</div>:null}
            {i.actor!==null && i.actor!==i.seat &&
              <small>{t("轮到","Action on")} {seat(i.actor)} · {t("当前查看席没有行动频率","No action frequencies for the viewed seat")}</small>}
            {freq && <small>{s.hand?t("本手行动频率","This hand"):t("行动方整体策略","Acting range")} · {seat(i.seat)}</small>}
            {freq && i.actions.map((a, j) => (
              <div key={a} className="rl-tutor-row">
                <span>{action(a)}</span>
                <span>
                  {pct(freq[j])}{" "}
                  {s.hand?.actionEv?.[j] != null && <>EV {bb(s.hand.actionEv[j])}</>}
                </span>
              </div>
            ))}
            <small>
              {i.studyId.slice(0, 12)} · {JSON.stringify(i.path)} ·{" "}
              {s.ref.receiptSha256.slice(0, 12)}
            </small>
            {historical&&<div>
              <small>{i.valueAvailability} · {i.archiveKind}</small>
              {open&&<button type="button" data-reading-open disabled={disabled} onClick={()=>open(s)}>
                {t("回原节点","Open source node")}</button>}
            </div>}
          </details>
        );
      })}
    </section>
  );
}

type RangeVisual = Extract<Visual, { kind: "range" }>;
export function PhysicalRows({
  v,
  hand,
  display,
  disabled,
}: {
  v: RangeVisual;
  hand: string;
  display: Display;
  disabled: boolean;
}) {
  const t = useText();
  const [data, show] = useState<Awaited<ReturnType<typeof classRows>>>();
  const [status, say] = useState("");
  const [loading, setLoading] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const { studyId, path, seat } = v;
  const g = data?.groups[0],
    c = g?.coverage;
  function stop() {
    active.current?.abort();
    active.current = null;
    setLoading(false);
    say(t("已停止本次核对。", "Stopped checking."));
  }
  async function inspect(values: boolean, combo?: string) {
    if (active.current || disabled) return;
    const ctrl = (active.current = new AbortController());
    setLoading(true);
    say(t("正在核对…", "Checking…"));
    try {
      if (combo) {
        await locate(
          { studyId, path, seat, combo, panel: "strategy" },
          display,
          ctrl.signal,
          v.board,
        );
        ctrl.signal.throwIfAborted();
        say(t("已在工作台打开 ", "Opened ") + combo);
      } else {
        const result = await classRows(
          {
            action: "inspect-class",
            studyId,
            path,
            seat,
            hand,
            board: v.board,
            values,
          },
          ctrl.signal,
        );
        ctrl.signal.throwIfAborted();
        show(result);
        say("");
      }
    } catch (error) {
      if (!ctrl.signal.aborted)
        say(
          error instanceof LocalMetricError
            ? error.message + t(" 保留已有策略，缺值不等于零。"," Strategy is retained. Missing values are not zero.")
            : combo
            ? t(
                "未确认原档、节点或手牌，请核对后再试。",
                "Could not verify the original node and cards.",
              )
            : t(
                "无法核实该档组合或数值，已保留可用证据。",
                "Could not verify this group or its values. Existing evidence is retained.",
              ),
        );
    } finally {
      if(active.current===ctrl){
        active.current = null;
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }
  }
  return (
    <section className="rl-coach-read" data-class-selection={hand}>
      <div className="rl-tutor-row">
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void inspect(false)}
        >
          {t("核对实体组合", "Check physical combos")}
        </button>
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void inspect(true)}
        >
          {t("按需读 EV / EQ", "Read EV / EQ")}
        </button>
        {loading && <button type="button" data-stop-class onClick={stop}>{t("停止","Stop")}</button>}
      </div>
      {status && <small role="status">{status}</small>}
      {g && c && data && (
        <>
          <div>
            {t("物理组合", "Physical")} {c.physical} · {t("阻断", "Blocked")}{" "}
            {c.boardBlocked} · {t("缺行", "Absent")} {c.absentLegal} ·{" "}
            {t("零到达", "Zero reach")} {c.zeroReach} · {t("正权重", "Reached")}{" "}
            {c.positive}
          </div>
          {c.absentLegal > 0 && (
            <small>
              {t(
                "原档缺行，未按零处理。",
                "Some rows are missing from the archive.",
              )}
            </small>
          )}
          <div>
            {t("按联合权重", "Joint weighted")} · EQ {pct(g.equity.value)} · EV{" "}
            {bb(g.evBb.value)}
          </div>
          {g.actions.map((a) => (
            <div className="rl-tutor-row" key={a.action}>
              <span>
                {action(a.action)} · {pct(a.conditionalFrequency.value)}
              </span>
              <span>
                {t("固定行动 EV", "Fixed-action EV")}{" "}
                {bb(a.fixedActionEvBb.value)}
              </span>
            </div>
          ))}
          <table className="rl-coach-table">
            <thead>
              <tr>
                <th>{t("正权重手牌", "Reached hand")}</th>
                <th>{t("联合权重", "Joint mass")}</th>
                <th>EQ</th>
                <th>EV / bb</th>
              </tr>
            </thead>
            <tbody>
              {g.samples.map((row) =>
                row.jointMass !== null && row.jointMass > 0 ? (
                  <tr key={row.combo}>
                    <td>
                      {row.availability === "available" || row.availability === "not-actor" ? (
                        <button
                          type="button"
                          data-locate-combo={row.combo}
                          disabled={disabled || loading}
                          onClick={() => void inspect(false, row.combo)}
                        >
                          <CardText text={row.combo} />
                        </button>
                      ) : (
                        <CardText text={row.combo} />
                      )}
                    </td>
                    <td>{short(row.jointMass)}</td>
                    <td>{pct(row.equity.value)}</td>
                    <td>
                      {row.evBb.value === null ? "—" : short(row.evBb.value)}
                    </td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
          <small>
            {t(
              "横线表示数值不可用。仅能打开行动方的实体手牌。",
              "Dashes mark unavailable values. Only the acting seat's cards can be opened.",
            )}
          </small>
          <details>
            <summary>{t("本机来源", "Local source")}</summary>
            {t("质量", "Quality")} · {data.proof.sourceQuality}
            <br />
            {studyId} · {JSON.stringify(path)}
            <div>{data.proof.querySha256}</div>
          </details>
        </>
      )}
    </section>
  );
}

export function PairedCard({ report: p,activeStudy }: { report: PairedBrief;activeStudy?:string }) {
  const t = useText();
  const bounds = p.deltaBoundsBb,
    inconclusive = !!bounds && bounds[0] <= 0 && bounds[1] >= 0;
  const label = t(
    effectLabel(p.deltaBb, bounds),
    inconclusive
      ? "Interval includes zero"
      : Math.abs(p.deltaBb) < 0.001
        ? "Under 0.001 bb, no error assigned"
        : p.deltaBb > 0
          ? "Higher in this scenario"
          : "Lower in this scenario",
  );
  const response = p.mode === "response";
  return (
    <section className="rl-coach-read" data-paired-report>
      <b>
        {response
          ? t("固定对手的最佳回应", "Best response to fixed play")
          : t("同窗配对重求", "Paired re-solve")}{" "}
        · {seat(p.responder)}
      </b>
      <div>
        <CardText text={p.rootBoard.join(" ")} /> · {t("底池", "Pot")}{" "}
        {bb(p.rootPotCbb / 100)} · {observationWindow(p.referenceRoot, t)}
      </div>
      <table className="rl-coach-table">
        <thead>
          <tr>
            <th>{seat(p.responder)}</th>
            <th>EV / bb</th>
            <th>{t("轮数", "Rounds")}</th>
            <th>{t("停止原因", "Stop")}</th>
          </tr>
        </thead>
        <tbody>
          {[p.baseline, p.locked].map((s, i) => (
            <tr key={i}>
              <td>{i ? t("受限", "Locked") : t("基线", "Baseline")}</td>
              <td>{short(s.evBb)}</td>
              <td>{s.rounds}</td>
              <td>{s.stop}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div>
        Δ {bb(p.deltaBb)}{" "}
        {bounds && "[" + bounds.map(short).join(", ") + "] bb"}
      </div>
      <small data-experiment-quality>{experimentQuality(p.qualityBasis, t)}</small>
      {!response && (
        <b>
          {p.bothMet
            ? t("两侧达标", "Both met target")
            : t("未同时达标，仅供参考", "Target unmet on at least one side")}
        </b>
      )}
      <div>
        {label} · {t("局部差不能跨步相加。", "Do not add across steps.")}
      </div>
      <CoachResponse key={p.evidenceSha256} report={p} activeStudy={activeStudy}/>
      <details>
        <summary>
          {t("锁定与回执", "Locks and receipt")} · {p.points.length}
        </summary>
        {p.points.map((n, i) => (
          <div key={i}>
            {seat(n.actor)} · {JSON.stringify(n.path)} ·{" "}
            <CardText text={n.board.join(" ")} /> · {t("待跟", "To call")}{" "}
            {bb(n.callCbb / 100)}
            <div>
              {t("组合数", "Combos")} {n.count} · {t("到达率", "Reach")}{" "}
              {pct(n.reach)}
            </div>
            {n.sample.map((a, j) => (
              <div key={j}>
                <CardText text={a.combo} /> · {action(a.action)} {pct(a.from)} →{" "}
                {pct(a.to)}
              </div>
            ))}
          </div>
        ))}
        <div>
          {t("原档", "Study")} · {p.referenceStudyId}
        </div>
        <div>
          {p.version} · {p.engineCommit}
        </div>
        <div>SHA-256 · {p.evidenceSha256}</div>
      </details>
    </section>
  );
}
