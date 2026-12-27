import { useState } from "react";
import { Link } from "react-router-dom";
import { useProductLocale } from "../../i18n/product-locale";
import { CardText } from "./AgentCards";
import {
  bypassExplanation,
  bypassesCheck,
  type PairedBrief,
} from "./coach-paired";
import { agentActionLabel } from "./agent-action-label";
import { resultFrequency } from "./coach-display";
import {
  opponentPracticeUrl,
  type LaunchExperiment,
} from "./coach-practice-link";
import "./coach-adjustment.css";

// Practice owns the route. A build without its verified launcher must not
// expose an action that drops users at an unrelated table.
type Launcher = {
  practiceStudyUrl: (id: string, hero: 0 | 1) => string;
  practiceExperimentUrl?: LaunchExperiment;
};
const entry = import.meta.glob<Launcher>("../play/practice-links.ts", {
  eager: true,
})["../play/practice-links.ts"];
export const canReviewOpponent = !!entry?.practiceExperimentUrl;
export function practiceUrl(id: string, seat: 0 | 1) {
  if (!entry?.practiceStudyUrl) return;
  const url = entry.practiceStudyUrl(id, seat);
  if (url === "/play?practiceStudy=" + id + "&hero=" + seat) return url;
}
export function CoachResponse({
  report: p,
  activeStudy,
}: {
  report: PairedBrief;
  activeStudy?: string;
}) {
  const { locale } = useProductLocale(),
    en = locale === "en";
  const t = (zh: string, english: string) => (en ? english : zh);
  const [answer, setAnswer] = useState<number>();
  if (!p.observations?.length) return null;
  const practice =
    activeStudy === p.referenceStudyId
      ? practiceUrl(p.referenceStudyId, p.responder)
      : undefined;
  const experiment = opponentPracticeUrl(
    p,
    activeStudy,
    entry?.practiceExperimentUrl,
  );
  const missing = t("未到达", "Not reached");
  const pct = (x: number | null) => (x == null ? missing : resultFrequency(x));
  const delta = (a: number, b: number) =>
    Math.abs(b - a) < 0.00001
      ? t("变化小于 0.001 个百分点", "Change under 0.001 pp")
      : (b > a ? "+" : "") + Number(((b - a) * 100).toFixed(3)) + " pp";
  const payoff = (v: number) =>
    (v > 0 ? "+" : "") + Number(v.toPrecision(6)) + " bb";
  const point = p.observations.at(-1)!;
  const truth =
    point.baseline === null || point.locked === null
      ? 2
      : Math.abs(point.locked - point.baseline) < 0.00001
        ? 1
        : 0;
  return (
    <section className="rl-coach-response" data-response-chart>
      {p.opening && (
        <div data-opening-mix>
          <strong>
            {t("回应方的首个决定", "Responder’s first decision")} ·{" "}
            {p.responder ? "IP" : "OOP"}
          </strong>
          <table className="rl-coach-table">
            <thead>
              <tr>
                <th>{t("动作", "Action")}</th>
                <th>{t("原档", "Study")}</th>
                <th>{t("基线", "Base")}</th>
                <th>{t("受限", "Locked")}</th>
              </tr>
            </thead>
            <tbody>
              {p.opening.map((row) => (
                <tr key={row.action}>
                  <td>{agentActionLabel(row.action)}</td>
                  <td>{pct(row.source)}</td>
                  <td>{pct(row.baseline)}</td>
                  <td>{pct(row.locked)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {bypassesCheck(p) && <p>{bypassExplanation(t)}</p>}
        </div>
      )}
      <div className="rl-tutor-row">
        <strong>{t("回应方的范围跟注", "Responder’s range calls")}</strong>
        <span>{p.responder ? "IP" : "OOP"}</span>
      </div>
      <small>
        {t(
          "三行分别按各自到达该节点的范围加权。到达率从观察根算起。",
          "Each row uses its own reached range. Reach is relative to the experiment root.",
        )}
      </small>
      {p.observations.map((n) => (
        <div key={JSON.stringify(n.path)} className="rl-response-node">
          <b>
            <CardText text={n.board.join(" ")} />
          </b>{" "}
          · {t("待跟", "To call")} {n.callCbb / 100} bb
          {(
            [
              [t("原档", "Study"), n.source, n.sourceReach],
              [t("基线", "Base"), n.baseline, n.baselineReach],
              [t("受限", "Locked"), n.locked, n.lockedReach],
            ] as const
          ).map(([label, v, reach], index) => (
            <div
              className="rl-response-row"
              key={label}
              data-result={index === 2 ? "locked" : undefined}
            >
              <span>{label}</span>
              <span
                className="rl-response-track"
                aria-hidden="true"
                data-missing={v === null}
              >
                {v !== null && (
                  <i style={{ width: Math.min(100, v * 100) + "%" }} />
                )}
              </span>
              <b>{pct(v)}</b>
              <small>
                {t("到达", "Reach")} {pct(reach)}
              </small>
            </div>
          ))}
          {n.baseline !== null && n.locked !== null ? (
            <div>
              {t("基线 → 受限", "Base → locked")} ·{" "}
              {delta(n.baseline, n.locked)}
              {n.baselineOnSource !== null && n.lockedOnSource !== null && (
                <details>
                  <summary>
                    {t("改按同一原档范围看", "Hold the source range fixed")}
                  </summary>
                  {pct(n.baselineOnSource)} → {pct(n.lockedOnSource)} ·{" "}
                  {delta(n.baselineOnSource, n.lockedOnSource)}
                </details>
              )}
            </div>
          ) : (
            <small>
              {t(
                "至少一侧未到达，不能说跟注比例下降，也不能按零跟注训练。",
                "At least one side never gets here. No call-rate change or zero-call lesson follows.",
              )}
            </small>
          )}
        </div>
      ))}
      {p.mode === "response" && (
        <div>
          <strong>{t("改变对手", "Change opponent")}</strong> ·{" "}
          {payoff(p.deltaBb)}
          <br />
          {t(
            "双方实验各自取最佳回应。原档打法若不调整，面对新对手为 ",
            "Each side uses its best response. Keeping your original play against the changed opponent gives ",
          )}
          {payoff(p.fixedBb)}
          {p.adaptationBb != null && (
            <>
              {" "}
              · {t("针对新对手适应收益", "Gain from adapting")}{" "}
              {payoff(p.adaptationBb)}
            </>
          )}
          .
        </div>
      )}
      <details data-study-check>
        <summary>{t("练一题 · 读懂到达", "Quick check · reach")}</summary>
        <p>
          <CardText text={point.board.join(" ")} /> ·{" "}
          {t(
            "这一步，基线与受限的跟注频率能得出什么结论？",
            "What do the two call frequencies tell you here?",
          )}
        </p>
        <div className="rl-tutor-row">
          {[
            t("有变化", "Changed"),
            t("接近不变", "Nearly unchanged"),
            t("无法比较", "Can't compare"),
          ].map((v, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={answer === i}
              onClick={() => setAnswer(i)}
            >
              {v}
            </button>
          ))}
        </div>
        {answer !== undefined && (
          <p role="status">
            {answer === truth
              ? t("判断正确。", "Correct. ")
              : t("再看两边的到达率。", "Check the two reach values. ")}
            {truth === 2
              ? t("未到达不等于弃牌。", "Not reached does not mean a fold.")
              : delta(point.baseline!, point.locked!)}
          </p>
        )}
      </details>
      {experiment ? (
        <div>
          <Link
            className="rl-response-practice"
            to={experiment}
            data-practice-experiment
          >
            {t("核对并练习本次假设", "Review this opponent in Practice")} ↗
          </Link>
          <small>
            {t(
              "练习页将重查原档与回执。核对后手动发牌，偏差对练不计分。",
              "Practice checks the study and receipt again. Deal manually after review. This exercise is ungraded.",
            )}
          </small>
        </div>
      ) : practice &&
        canReviewOpponent &&
        p.mode === "response" &&
        p.rootBoard.length === 4 &&
        p.referenceRoot.length === 1 &&
        typeof p.referenceRoot[0] === "number" &&
        p.points.length === 2 ? (
        <small>
          {t(
            "本次从转牌的第二个决定开始。要练习假设，请在转河调整时选择「从原档起点比较」，重新预检并确认。",
            "This starts at the second turn decision. To practice the hypothesis, select “Compare from study start” in the turn and river editor, preview and confirm again.",
          )}
        </small>
      ) : null}
      {practice ? (
        <div>
          <Link
            className="rl-response-practice"
            to={practice}
            data-practice-study
          >
            {t("用原档进入练习", "Practice with the original study")} ↗
          </Link>
          <small>
            {t(
              "只预选原档与回应席，不会自动发牌或加载这次假设。",
              "Preselects the source and responder. No auto-deal or opponent changes.",
            )}
          </small>
        </div>
      ) : activeStudy && activeStudy !== p.referenceStudyId ? (
        <small>
          {t(
            "请回到原档继续练习。",
            "Return to the original study to practice.",
          )}
        </small>
      ) : null}
    </section>
  );
}
