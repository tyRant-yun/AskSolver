import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies} from "./conditional-frequency-display";
import { formatStrategyProbability } from "./probability-display";
import { formatProbability } from "./probability-display";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { Card } from "../../shared/ui";
import { comboSuitSymbols } from "./combo-slot-matrix";
import { useState } from "react";
import { actionPaint as actionColor } from "./action-colors";
import type { ChanceReportRow } from "./chance-report";

const percent = (value: number | null) =>
  value === null ? "—" : formatStrategyProbability(value,{digits:1});
const fieldLabels = {
  strategy: "策略",
  eq0: "OOP 权益",
  eq1: "IP 权益",
  ev0: "OOP EV",
  ev1: "IP EV",
} as const;
type Metric = keyof typeof fieldLabels;
type Props = {
  rows: ChanceReportRow[];
  actions: { action: string; label: string }[];
  onOpen: (card: string) => void;
};
export function HuReportPlot({ rows, actions, onOpen }: Props) {
  const raw=useRawConditionalFrequencies();
  const [selected, setSelected] = useState("");
  const [metric, setMetric] = useState<Metric>("strategy");
  const focus =
    rows.find((r) => r.card === selected) ??
    rows.find((r) => r.status === "已查询") ??
    rows[0];
  const domain = actions.map(({ action }) => action);
  const labels = new Map(actions.map(({ action, label }) => [action, label]));
  const max = Math.max(
    0.001,
    ...(metric === "ev0" || metric === "ev1"
      ? rows.map((r) => Math.abs(r[metric] ?? 0))
      : []),
  );
  const isEv = metric === "ev0" || metric === "ev1";
  const status = (r: ChanceReportRow) => {
    if (r.status !== "已查询") return r.status;
    if (metric !== "strategy")
      return r[metric] === null ? studyText("unknownValue") : "已查询";
    return r.actions.length > 0 &&
      r.actions.every(
        (a) =>
          a.frequency !== null &&
          Number.isFinite(a.frequency) &&
          a.frequency >= 0,
      ) &&
      Math.abs(r.actions.reduce((s, a) => s + (a.frequency ?? 0), 0) - 1) <=
        1e-5
      ? "已查询"
      : studyText("unknownStrategyOrNoAction");
  };
  return (
    <section aria-label={studyText("runoutReportChart")}>
      <div className="hu-report-options">
        <label>{studyText("metric")}{" "}
          <select
            aria-label={studyText("chartMetric")}
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {Object.entries(fieldLabels).map(([id, t]) => (
              <option key={id} value={id}>
                {studyTerm(t)}
              </option>
            ))}
          </select>
        </label>
        <small>
          {isEv ? studyText("evBbCenteredOnZero") : "0–100%"}
          {rows.some((row) => status(row) !== "已查询") && studyText("hatchedMissing")}
        </small>
      </div>
      {metric === "strategy" && actions.length > 0 && (
        <div className="hu-report-options" aria-label={studyText("actionLegend")}>
          {actions.map(({ action, label }) => (
            <span className="study-action-chip" key={action}>
              <i style={{ background: actionColor(action, domain) }} />
              {label}
            </span>
          ))}
        </div>
      )}
      {focus && (
        <div className="hu-report-selection" aria-label={studyText("selectedRunout")}>
          <Card card={focus.card} small />{studyText("dealProbability")}{" "}
          {formatProbability(focus.probability,{digits:1})} · OOP EQ {percent(focus.eq0)} · IP EQ{" "}
          {percent(focus.eq1)}
          {metric === "strategy" &&
            focus.actions.map((a,i) => (
              <span key={a.action}>
                {" "}
                · {labels.get(a.action) ?? a.action} {conditionalFrequencyLabel(projectConditionalFrequency(focus.actions.map(v=>v.frequency),focus.actions.length,raw),i)}
              </span>
            ))}
          <button
            type="button"
            disabled={focus.status !== "已查询"}
            onClick={() => onOpen(focus.card)}
          >{studyText("openThisBoard")}</button>
        </div>
      )}
      <div
        className={"hu-report-chart" + (isEv ? " hu-report-signed" : "")}
        style={{
          gridTemplateColumns: `repeat(${Math.max(rows.length, 1)},minmax(18px,1fr))`,
        }}
        aria-label={studyTerm(fieldLabels[metric]) + " · " + studyText("compareRunouts")}
      >
        {rows.map((r) => {
          const s = status(r);
          const display=projectConditionalFrequency(r.actions.map(a=>a.frequency),r.actions.length,raw);
          const value = metric === "strategy" ? null : r[metric];
          const h =
            value === null
              ? null
              : isEv
                ? (50 * Math.abs(value)) / max
                : 100 * value;
          const description =
            metric === "strategy"
              ? r.actions
                  .map(
                    (a,i) =>
                      (labels.get(a.action) ?? a.action) +
                      " " +
                      conditionalFrequencyLabel(display,i),
                  )
                  .join("；")
              : isEv
                ? value?.toFixed(3) + " bb"
                : percent(value);
          return (
            <button
              key={r.card}
              type="button"
              aria-label={r.card + " · " + (s === "已查询" ? description : studyTerm(s))}
              aria-pressed={focus?.card === r.card}
              title={
                r.card[0] +
                comboSuitSymbols[r.card[1]] +
                " · " +
                (s === "已查询" ? description : studyTerm(s))
              }
              onClick={() => setSelected(r.card)}
            >
              <span
                className="hu-report-bar"
                data-status={s === "已查询" ? "available" : "unavailable"}
              >
                {s === "已查询" &&
                  metric === "strategy" &&
                  r.actions.map((a,i) => (
                    <i
                      key={a.action}
                      style={{
                        height: `${100*(display.values[i]??0)}%`,
                        background: actionColor(a.action, domain),
                      }}
                    />
                  ))}
                {s === "已查询" && h !== null && (
                  <i
                    style={{
                      position: "absolute",
                      height: h + "%",
                      bottom:
                        isEv && value! < 0 ? 50 - h + "%" : isEv ? "50%" : "0",
                      background: value! < 0 ? "var(--critical)" : "var(--info)",
                    }}
                  />
                )}
              </span>
              <span className="hu-report-card-label">
                <Card card={r.card} small />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
