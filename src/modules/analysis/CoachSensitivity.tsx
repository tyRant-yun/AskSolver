import { useState } from "react";
import { Link } from "react-router-dom";
import type { SensitivityCard } from "../../../contracts/research-sensitivity";
import type { LineNote } from "../../../contracts/research-study-note";
import { samePicks } from "../../../contracts/research-response-sheet";
import { useProductLocale } from "../../i18n/product-locale";
import { CardText } from "./AgentCards";
import { agentActionLabel as label } from "./agent-action-label";
import { resultFrequency as pct } from "./coach-display";
import { experimentQuality, observationWindow } from "./coach-paired";
import { canReviewOpponent, practiceUrl } from "./CoachResponse";

function matches(p: SensitivityCard, n: LineNote) {
  const h = n.contrast;
  if (
    !h ||
    p.actor !== n.options.opponent ||
    n.focus.studyId !== p.referenceStudyId
  )
    return false;
  const levels = [n.reduction, h.peer].sort((a, b) => a - b);
  return (
    levels[0] !== levels[1] &&
    p.variants.every((v, i) => levels[i] / 100 === v.scale) &&
    p.hero.board.length === (h.observe === "turn" ? 4 : 5) &&
    p.changes.every((c, i) => {
      const action = i ? n.options.riverAction : n.options.turnAction;
      return (
        (!action || action === c.action) &&
        (!n.options.turn || c.board[3] === n.options.turn) &&
        (!i || !n.options.river || c.board[4] === n.options.river) &&
        samePicks(c.hands, i ? n.choice.river : n.choice.turn)
      );
    })
  );
}
function bb(n: number | null | undefined) {
  if (n == null) return "—";
  if (n === 0) return "0";
  if (Math.abs(n) < 1e-8) return "≈0";
  return (n > 0 ? "+" : "") + Number(n.toPrecision(6));
}
export function CoachSensitivity({
  report: p,
  note,
  activeStudy,
  disabled,
  open,
  explain,
}: {
  report: SensitivityCard;
  note: LineNote;
  activeStudy?: string;
  disabled: boolean;
  open: (n: Pick<LineNote, "focus">, board: string[]) => void;
  explain?: (q: string, jobId: string) => void;
}) {
  const en = useProductLocale().locale === "en",
    t = (zh: string, us: string) => (en ? us : zh);
  const h = p.hero;
  const [index, select] = useState(h.actions.indexOf("call"));
  const [combo, pick] = useState(0);
  const [reveal, show] = useState(false);
  if (!matches(p, note))
    return (
      <small role="alert">
        {t(
          "保存的假设与回执不符，请回原研究。",
          "The note and report do not match. Revisit the source.",
        )}
      </small>
    );
  const same = activeStudy === p.referenceStudyId;
  const launch = same ? practiceUrl(p.referenceStudyId, h.actor) : undefined;
  const levels = p.variants.map((v) => Math.round(v.scale * 100) + "%");
  const row = p.rows[combo],
    risk = p.risk;
  const reached = p.variants.every((v) => v.observe.reach > 0);
  const gap = p.variants[1].deltaBb - p.variants[0].deltaBb;
  return (
    <section className="rl-coach-response rl-coach-read" data-sensitivity>
      <strong>
        {t("同一原档 · 两档最佳回应", "One source · two best responses")} ·{" "}
        {h.actor ? "IP" : "OOP"}
      </strong>
      <div>
        <CardText text={p.rootBoard.join(" ")} /> · {t("根底池", "Root pot")}{" "}
        {p.rootPotCbb / 100} bb · {observationWindow(p.referenceRoot, t)}
      </div>
      <small data-experiment-quality>
        {experimentQuality(p.qualityBasis, t)}
      </small>
      <table className="rl-coach-table" data-levels>
        <thead>
          <tr>
            <th>{t("减少", "Cut")}</th>
            <th>{t("回应 EV", "BR EV")}</th>
            <th>{t("比基线", "vs base")}</th>
            <th>{t("适应收益", "Adaptation")}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{t("基线", "Base")}</td>
            <td>{bb(p.baseBb)}</td>
            <td>—</td>
            <td>—</td>
          </tr>
          {p.variants.map((v, i) => (
            <tr key={levels[i]}>
              <td>{levels[i]}</td>
              <td>{bb(v.heroEvBb)}</td>
              <td>{bb(v.deltaBb)}</td>
              <td>{bb(v.exploitBb)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {t(
          "单位 bb。比基线是两次最佳回应的差，适应收益是面对同一对手改打法与保持原档打法的差。仅对给定组合和路线成立。",
          "All in bb. The baseline difference compares best responses. Adaptation compares adjusting to a fixed opponent with keeping your original play. Only the modeled hands and line apply.",
        )}
      </small>
      <div>
        {levels[0]} → {levels[1]} · {bb(gap)} bb
        {Math.abs(gap) < 0.001 &&
          " · " + t("差距很小，不判错", "Small gap, no error assigned")}
      </div>
      <div className="rl-tutor-row">
        <b>
          <CardText text={h.board.join(" ")} />
        </b>
        <select
          aria-label={t("观察动作", "Observed action")}
          value={index}
          onChange={(e) => select(Number(e.target.value))}
        >
          {h.actions.map((a, i) => (
            <option key={a} value={i}>
              {label(a)}
            </option>
          ))}
        </select>
      </div>
      <div>
        {t("底池", "Pot")} {h.potCbb / 100} bb · {t("待跟", "To call")}{" "}
        {h.callCbb / 100} bb
      </div>
      <table className="rl-coach-table" data-observed-response>
        <thead>
          <tr>
            <th>{t("减少", "Cut")}</th>
            <th>{t("到达", "Reach")}</th>
            <th>{t("范围频率", "Range")}</th>
          </tr>
        </thead>
        <tbody>
          {p.variants.map((v, i) => (
            <tr key={levels[i]}>
              <td>{levels[i]}</td>
              <td>{pct(v.observe.reach)}</td>
              <td>
                {v.observe.reach
                  ? pct(v.observe.frequencies?.[index])
                  : t("未到达", "Not reached")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!reached && (
        <div role="status">
          {t(
            "至少一档没有到达这里，不能从保留策略推断实际行动。",
            "At least one scenario never reaches this point. Its stored mix cannot establish play.",
          )}
        </div>
      )}
      {row && (
        <details data-response-hand>
          <summary>
            {t("核对实体组合", "Review physical hands")} · {p.rows.length} /{" "}
            {h.total}
          </summary>
          <div className="rl-tutor-row">
            <select
              aria-label={t("实体组合", "Physical hand")}
              value={combo}
              onChange={(e) => pick(+e.target.value)}
            >
              {p.rows.map((r, i) => (
                <option key={r.combo} value={i}>
                  {r.combo}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!same || disabled}
              data-source-combo
              onClick={() =>
                open(
                  {
                    focus: {
                      studyId: p.referenceStudyId,
                      seat: h.actor,
                      panel: "strategy",
                      path: h.path,
                      combo: row.combo,
                    },
                  },
                  h.board,
                )
              }
            >
              {t("回原档", "Source")} <CardText text={row.combo} /> ↗
            </button>
          </div>
          <table className="rl-coach-table">
            <thead>
              <tr>
                <th>
                  <CardText text={row.combo} />
                </th>
                <th>{t("联合到达", "Joint reach")}</th>
                <th>{label(h.actions[index])}</th>
                <th>EV / bb</th>
              </tr>
            </thead>
            <tbody>
              {levels.map((v, i) => (
                <tr key={v}>
                  <td>{v}</td>
                  <td>{pct(row.reach[i])}</td>
                  <td>{pct(row.scenarios[i]?.[index])}</td>
                  <td>{bb(row.actionEvBb[i]?.[index])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            {t(
              "动作 EV 与上方收益共用观察根。— 表示无读数。",
              "Action EV uses the same root as the returns above. A dash means unavailable.",
            )}{" "}
            {h.total > p.rows.length &&
              t(
                "原回执只保留了部分组合。",
                "The saved page contains only some hands.",
              )}
          </small>
        </details>
      )}
      <details data-risk>
        <summary>
          {t(
            "如果猜错了对手，会损失多少？",
            "What if I misread this opponent?",
          )}
        </summary>
        <table className="rl-coach-table">
          <thead>
            <tr>
              <th>{t("采用", "Play for")}</th>
              <th>{levels[0]}</th>
              <th>{levels[1]}</th>
              <th>{t("等权均值", "Mean")}</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["source", t("原档", "Original")],
                ["light", t("轻调", "Light")],
                ["mean", t("均值最优", "Mean BR")],
                ["robust", t("稳健", "Robust")],
              ] as const
            ).map(([k, name]) => (
              <tr key={k}>
                <td>{name}</td>
                {risk[k].returnsBb.map((v, i) => (
                  <td key={i}>{bb(v)}</td>
                ))}
                <td>{bb(risk[k].meanBb)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>
          {t(
            "列为实际对手，两档各占一半。轻调按实现权重混入 25% 均值最优策略。收益均为根 EV（bb）。",
            "Columns show actual opponents. Each counts for half. Light play mixes in 25% of the mean best response by realization weight. Returns are root EV in bb.",
          )}
        </small>
        <div>
          {t(
            "稳健打法在两档和原对手中，相对原打法的最低增益界",
            "Robust worst gain bounds vs original play, protecting both scenarios and the original opponent",
          )}{" "}
          {bb(risk.certificate.lowerBb)} … {bb(risk.certificate.upperBb)} bb
        </div>
        <small>
          {t("上下界差", "Bound gap")} {bb(risk.certificate.gapBb)} bb ·{" "}
          {t(
            "仅对这些固定策略成立，不保证实战获利。原档收敛情况须另核。",
            "Only these fixed policies are covered. No real-game guarantees. Check source convergence separately.",
          )}
        </small>
        <button
          type="button"
          aria-expanded={reveal}
          data-risk-quiz
          onClick={() => show(!reveal)}
        >
          {reveal
            ? t("收起答案", "Hide answer")
            : t(
                "试着估算两档间的误判代价，看答案",
                "Estimate the cost of choosing the wrong cut, then reveal",
              )}
        </button>
        {reveal && (
          <div role="status">
            {t("按", "Playing for ")}
            {levels[0]}
            {t(" 回应，实际为 ", " against ")}
            {levels[1]}
            {t(" 时", "")} {bb(risk.payoffsBb[0][1])} bb ·{" "}
            {t("反过来", "Reverse")} {bb(risk.payoffsBb[1][0])} bb
            <div>
              {t(
                "相对选对一档的最大损失",
                "Largest loss vs choosing correctly",
              )}{" "}
              {bb(risk.worstMistakeBb)} bb
            </div>
            {risk.worstMistakeBb < 0.001 &&
              t(
                "本例差值很小，不判定失误。",
                "Negligible here. No mistake assigned.",
              )}
          </div>
        )}
      </details>
      <details data-level-sources>
        <summary>{t("本次改动与凭据", "Changes and sources")}</summary>
        {p.changes.map((c, i) => (
          <div key={i}>
            <CardText text={c.board.join(" ")} /> · {p.actor ? "IP" : "OOP"}{" "}
            {label(c.action)} → {label("check")} ·{" "}
            {c.hands.map((s) => (
              <span key={s}>
                {" "}
                <CardText text={s} />
              </span>
            ))}
          </div>
        ))}
        <small>
          {t("原档双方照原策略", "Original play by both sides")}{" "}
          {bb(p.sourceBb)} bb
        </small>
        {[
          [t("研究", "Study"), p.referenceStudyId],
          [t("策略", "Policy"), p.referencePolicySha256],
          [t("引擎", "Engine"), p.engineCommit],
          [t("任务", "Run"), p.jobId],
          [t("凭据", "Evidence"), p.evidenceSha256],
        ].map(([k, v]) => (
          <small key={k}>
            {k} · <code>{v}</code>
          </small>
        ))}
      </details>
      {same && explain && (
        <button
          type="button"
          data-explain-levels
          disabled={disabled}
          onClick={() =>
            explain(
              t(
                "讲解这两档的回应与误判风险，说明假设和限制。",
                "Explain both responses, the risk of a wrong read, assumptions and limits.",
              ),
              p.jobId,
            )
          }
        >
          {t("请 AI 讲解两档", "Ask AI about these scenarios")}
        </button>
      )}
      {launch ? (
        <div>
          {canReviewOpponent &&
            (p.referenceRoot.length === 0 ||
              (p.referenceRoot.length === 1 &&
                typeof p.referenceRoot[0] === "number")) && (
              <small>
                {t(
                  "这份两档对照无法直接带入对局。请在修改假设时取消「一次比较两档」，选定单档，从原档起点重新预检并确认。",
                  "This two-cut comparison cannot be practiced directly. Edit the hypothesis, disable the two-cut option, then preview and confirm a single cut from study start.",
                )}
              </small>
            )}
          <Link
            className="rl-response-practice"
            to={launch}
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
      ) : (
        !same && (
          <small>
            {t(
              "已切换研究。请回原档继续。",
              "Study changed. Return to the original study to continue.",
            )}
          </small>
        )
      )}
    </section>
  );
}
