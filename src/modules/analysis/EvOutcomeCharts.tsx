import { studyTerm, studyText } from "../../i18n/study-copy";
// Preserve small signed contributions in the detailed accounting view.
import { resultEv } from "./coach-display";
import { resultFrequency } from "./result-display";
import "./HuAttributionView.css";

export const evOutcomes = [
  { label: "本方弃牌", color: "var(--outcome-fold)" },
  { label: "对手首次决定弃牌", color: "var(--outcome-first)" },
  { label: "对手随后弃牌", color: "var(--outcome-later)" },
  { label: "未新增投入摊牌", color: "var(--outcome-uninvested)" },
  { label: "被动投入摊牌", color: "var(--outcome-passive)" },
  { label: "主动投入摊牌", color: "var(--outcome-active)" },
];

export const evPercent = (value: number) => resultFrequency(value, 2);
export const evBb = (value: number) => resultEv(value, 3);

export function EvOutcomeLegend() {
  return (
    <div className="hu-ev-legend" aria-label={studyText("sixTerminalOutcomes")}>
      {evOutcomes.map(({ label, color }) => (
        <span key={label}>
          <i style={{ background: color }} />
          {studyTerm(label)}
        </span>
      ))}
    </div>
  );
}

export function EvProbabilityBar({ values }: { values: number[] }) {
  const label = evOutcomes
    .map(({ label }, i) => studyTerm(label) + " " + evPercent(values[i]))
    .join("，");
  return (
    <div className="hu-ev-prob" role="img" aria-label={studyTerm(label)} title={studyTerm(label)}>
      {evOutcomes.map(({ color, label }, i) => (
        <i
          key={label}
          style={{ width: 100 * values[i] + "%", background: color }}
        />
      ))}
    </div>
  );
}

export function evContributionExtent(values: number[]) {
  const negative = values.reduce(
    (total, value) => total + Math.max(0, -value),
    0,
  );
  const positive = values.reduce(
    (total, value) => total + Math.max(0, value),
    0,
  );
  return Math.max(negative, positive, 0.001);
}

export function EvContributionBar({
  values,
  extent = evContributionExtent(values),
}: {
  values: number[];
  extent?: number;
}) {
  const label = evOutcomes
    .map(({ label }, i) => studyTerm(label) + " " + evBb(values[i]) + " bb")
    .join("，");
  let left = 50,
    right = 50;
  return (
    <div className="hu-ev-signed" role="img" aria-label={studyTerm(label)} title={studyTerm(label)}>
      {evOutcomes.map(({ color, label }, i) => {
        const value = values[i];
        const width = (50 * Math.abs(value)) / extent;
        const start = value < 0 ? (left -= width) : right;
        if (value >= 0) right += width;
        return (
          <i
            key={label}
            style={{ left: start + "%", width: width + "%", background: color }}
          />
        );
      })}
    </div>
  );
}
