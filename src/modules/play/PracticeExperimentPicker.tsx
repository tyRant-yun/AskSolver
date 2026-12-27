import { useEffect, useRef, useState } from "react";
import { gameCall } from "./client";
import { scenarioLabel } from "./practice-experiment-text";
import type { PracticeStudyPreview } from "./practice";
import {
  modelExperimentVersion,
  type ExperimentImpact,
  type ExperimentRef,
} from "./practice-experiment";
import {
  actionText,
  money,
  seatLabel,
  value as numberText,
} from "./PracticeDecision";
import s from "./PracticeSpot.module.css";

export type ExperimentChoice = {
  jobId: string;
  ref?: ExperimentRef;
  changes?: ExperimentImpact[];
  issue?: string;
};
type Job = {
  jobId: string;
  version?: string;
  referencePath?: (number | string)[];
};
export function ExperimentPicker({
  study,
  en,
  value,
  onChange,
}: {
  study?: PracticeStudyPreview;
  en: boolean;
  value: ExperimentChoice;
  onChange: (v: ExperimentChoice) => void;
}) {
  const [jobs, setJobs] = useState<Job[]>();
  const [failed, fail] = useState(false);
  const seq = useRef(0);
  const models = study?.models;
  const id = study?.experiments ? study.root.study?.studyId : undefined;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const [{ research }, { pairedHistory }] = await Promise.all([
        import("../analysis/constraints/research"),
        import("../../../contracts/research-paired-report"),
      ]);
      if (signal.aborted) return;
      const all = await research("job.list", {}, pairedHistory, signal);
      if (!signal.aborted)
        setJobs(
          all.filter(
            (j) =>
              j.status === "succeeded" &&
              (j.version === "node-lock/2" ||
                (models && j.version === modelExperimentVersion)) &&
              j.referenceStudyId === id,
          ),
        );
    })().catch(() => {
      if (!signal.aborted) fail(true);
    });
    return () => {
      seq.current++;
      controller.abort();
    };
  }, [id, models]);
  function select(jobId: string) {
    const token = ++seq.current;
    onChange({ jobId });
    if (!jobId || !id) return;
    void gameCall<PracticeStudyPreview>("game_practice_preview", {
      studyId: id,
      experimentJobId: jobId,
    })
      .then((p) => {
        if (token !== seq.current) return;
        if (
          p.rootHash !== study?.rootHash ||
          !p.experiment ||
          p.experiment.jobId !== jobId ||
          p.changes?.length !== p.experiment.sites
        )
          throw Error("原档或实验已变更");
        onChange({ jobId, ref: p.experiment, changes: p.changes });
      })
      .catch((e: unknown) => {
        if (token === seq.current)
          onChange({
            jobId,
            issue:
              !en && e instanceof Error
                ? e.message
                : "Choose a completed response experiment from the study root. Models need a changed opponent and full coverage of one node on one page.",
          });
      });
  }
  return (
    <select
      aria-label={en ? "Opponent" : "练习对手"}
      disabled={!jobs?.length && !value.ref}
      value={value.jobId}
      onChange={(e) => select(e.target.value)}
    >
      <option value="">{en ? "Study policy" : "同档策略"}</option>
      {value.ref && !jobs?.some((j) => j.jobId === value.jobId) && (
        <option value={value.jobId}>
          {scenarioLabel(value.ref, en)} · {value.jobId.slice(0, 8)}
        </option>
      )}
      {failed && (
        <option disabled>
          {en ? "Experiment list unavailable" : "实验列表不可用"}
        </option>
      )}
      {jobs?.map((j) => (
        <option key={j.jobId} value={j.jobId}>
          {j.version === modelExperimentVersion
            ? en
              ? "Model "
              : "模型 "
            : en
              ? "Experiment "
              : "偏差实验 "}
          {j.jobId.slice(0, 8)} ·{" "}
          {j.referencePath?.length
            ? j.referencePath.join(" › ")
            : en
              ? "Root"
              : "起点"}
        </option>
      ))}
    </select>
  );
}
export function ExperimentSummary({
  choice,
  en,
}: {
  choice: ExperimentChoice;
  en: boolean;
}) {
  const exp = choice.ref;
  if (!exp) return null;
  return (
    <section
      className={s.pair}
      aria-label={en ? "Opponent changes" : "对手偏差"}
    >
      <strong>
        {seatLabel(exp.actor)} ·{" "}
        {exp.version === modelExperimentVersion
          ? scenarioLabel(exp, en)
          : en
            ? "Fixed opponent"
            : "固定偏差对手"}{" "}
        · {exp.sites}
        {en ? " nodes" : " 个节点"} · {exp.rows}
        {en ? " hand rows" : " 行组合"}
      </strong>
      <small>
        {en
          ? "Both columns use the study's original distribution. The other seat is yours. No EV grade."
          : "按原档到达权重对比行动频率。你固定在另一席，本手不评分。"}
        {exp.version === modelExperimentVersion &&
          (en
            ? " Uses the inspected scenario only. Strength scales the rule."
            : "仅练实验中已检查的情景，强度为规则缩放比例。")}
      </small>
      {choice.changes?.map((site, i) => (
        <div key={i}>
          <b>
            {site.path.length ? site.path.join(" › ") : en ? "Root" : "起点"} ·{" "}
            {site.callCbb
              ? (en ? "Facing " : "待跟 ") + money(site.callCbb)
              : en
                ? "No bet"
                : "面对过牌或首动"}
          </b>
          <div>
            {site.actions
              .map(
                (a) =>
                  actionText(a.label, en) +
                  " " +
                  numberText(100 * a.before) +
                  "% → " +
                  numberText(100 * a.after) +
                  "%",
              )
              .join("　")}
          </div>
        </div>
      ))}
    </section>
  );
}
