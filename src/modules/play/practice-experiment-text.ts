import type { PracticeReview } from "./practice-evidence.ts";
import {
  modelExperimentVersion,
  type ExperimentRef,
  type DeviationReadout,
} from "./practice-experiment.ts";

export function scenarioLabel(ref: ExperimentRef, en: boolean) {
  if (ref.version !== modelExperimentVersion)
    return en ? "Opponent experiment" : "偏差实验";
  const strength = percent(ref.scale);
  return en
    ? `Scenario ${ref.scenario + 1} · Strength ${strength}`
    : `情景 ${ref.scenario + 1} · 强度 ${strength}`;
}

export function deviationText(kind: DeviationReadout["kind"], en: boolean) {
  const notes: Record<DeviationReadout["kind"], [string, string]> = {
    response: [
      "净 EV 依次对应原对手、偏差对手。每个行动后继续最佳回应，按开局底池均摊，单位 bb。",
      "Net EV against the original then the changed opponent, with best-response continuations. Measured in bb from an even split of the opening pot.",
    ],
    frequency: [
      "对比这手牌在原档和实验中的行动频率。",
      "Action probabilities for this hand in the study and in the experiment.",
    ],
    unchanged: [
      "实验未修改这手牌在此处的频率。",
      "The experiment leaves this hand unchanged here.",
    ],
    unavailable: [
      "无法核对原实验。只展示可验证的原档频率。",
      "Experiment unavailable. Only verified study frequencies are shown.",
    ],
    unreachable: [
      "至少一侧最佳回应未到达此组合，无法比较行动价值。",
      "At least one response did not reach this hand. No comparison is available.",
    ],
    "not-reported": [
      "实验缺少本步可核实的双侧对照。只展示原档频率。",
      "No verified comparison for this decision. Showing study frequencies.",
    ],
    deferred: [
      "已核对原档频率，尚未读取对照。",
      "Study frequencies verified. Comparison pending.",
    ],
  };
  return notes[kind][en ? 1 : 0];
}

const show = (n: number) => Number(n.toPrecision(8));
function percent(p: number) {
  return p < 1 && show(100 * p) === 100 ? ">99.999999%" : show(100 * p) + "%";
}

// Keep the coach's explanation on the same basis and in the same menu order as review.
export function experimentNotes(
  r: Pick<PracticeReview, "actions" | "experiment" | "deviation">,
  en: boolean,
  label: (name: string) => string,
): string[] {
  const d = r.deviation;
  if (!r.experiment || !d) return [];
  return [
    scenarioLabel(r.experiment, en) + " · " + deviationText(d.kind, en),
    ...r.actions.map((a, i) => {
      const source =
        label(a.label) + (en ? " · Study " : " · 原档 ") + percent(a.frequency);
      if (d.kind === "response")
        return (
          source +
          " · " +
          show(d.beforeBb[i]) +
          " → " +
          show(d.afterBb[i]) +
          " bb"
        );
      if (d.kind === "frequency")
        return source + " → " + percent(d.frequencies[i]);
      return source;
    }),
  ];
}
