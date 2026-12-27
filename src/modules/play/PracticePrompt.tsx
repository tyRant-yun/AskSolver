import { useState } from "react";
import { Board, ComboCards } from "../../shared/ui";
import { practiceStreet } from "../../i18n/practice-messages";
import { money, value, actionText, seatLabel } from "./PracticeDecision";
import type {
  DrillAnswer,
  DrillKind,
  DrillQuestion,
  DrillResult,
} from "./practice-drills";
import s from "./DailyPractice.module.css";

export const drillTitle = (k: DrillKind, en: boolean) =>
  ({
    choice: en ? "Action choice" : "单手选择",
    frequency: en ? "Frequency estimate" : "频率估计",
    range: en ? "Build a calling range" : "构建跟注范围",
    sizing: en ? "Raise sizing" : "加注尺度",
    blocker: en ? "Card removal" : "阻断识别",
    adjust: en ? "Adjust to fewer bluffs" : "应对少诈唬",
  })[k];
function instruction(q: DrillQuestion, en: boolean) {
  if (q.source === "archive")
    return q.target
      ? en
        ? "Estimate the study frequency of " +
          actionText(q.target, en) +
          " for your cards."
        : "估计这两张底牌在原档选择「" + actionText(q.target, en) + "」的频率。"
      : en
        ? "Which action would you take with this hand?"
        : "在这个原档节点，你会如何行动？";
  switch (q.kind) {
    case "sizing":
      return en
        ? `Facing the first bet. Raise by ${q.sizePct}% of the pot after calling. Enter your total street commitment.`
        : `面对本街首次下注。加注幅度为跟注后底池的 ${q.sizePct}%，你要加注到多少？填写本街总投入。`;
    case "choice":
      return en
        ? "Facing a river shove with this range, do you call or fold?"
        : "对方以表中范围在河牌全下。你跟注还是弃牌？";
    case "frequency":
      return en
        ? "Given your cards, estimate how often this opponent bets. Exclude blocked holdings first."
        : "已知本人底牌，排除被阻断组合后，对手总下注频率是多少？";
    case "blocker":
      return en
        ? "Select all holdings that remove the most total weight from the given range. Count each combo once."
        : "从候选底牌中选出能阻断最多总权重的所有手牌。同一组合只扣一次。";
    case "range":
      return en
        ? "Build a calling range facing this river shove. Select every holding for which the call gains EV over folding. Exclude ties."
        : "面对表中范围的河牌全下，构建跟注范围。选出所有跟注 EV 严格高于弃牌的底牌，不选等值牌。";
    case "adjust":
      return en
        ? `A river shover reduces each bluff weight by ${q.reductionPct}%, with value unchanged. How do you respond?`
        : `河牌面对全下。假设对方把每个诈唬组合的权重减少 ${q.reductionPct}%，价值组合不变。此时应该怎样应对？`;
  }
}
function answerText(a: DrillAnswer, en: boolean) {
  if ("choice" in a) return actionText(a.choice, en);
  if ("percent" in a) return value(a.percent) + "%";
  if ("amountCbb" in a) return money(a.amountCbb);
  return a.combos.join(" · ");
}
export function Question({
  en,
  q,
  submit,
  busy,
}: {
  en: boolean;
  q: DrillQuestion;
  submit: (a: DrillAnswer) => void;
  busy: boolean;
}) {
  const [pick, setPick] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const sizing = q.kind === "sizing",
    numeric = sizing || q.kind === "frequency";
  const n = Number(pick);
  const answer: DrillAnswer | undefined = q.candidates
    ? selected.length
      ? { combos: selected }
      : undefined
    : !pick.trim()
      ? undefined
      : numeric
        ? Number.isFinite(n) && n >= 0
          ? sizing
            ? Math.abs(n * 100 - Math.round(n * 100)) < 1e-7 && n <= 20000
              ? { amountCbb: Math.round(n * 100) }
              : undefined
            : n <= 100
              ? { percent: n }
              : undefined
          : undefined
        : { choice: pick };
  const t = (a: string, b: string) => (en ? b : a);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (answer && !busy) submit(answer);
      }}
    >
      <div className={s.row}>
        <strong>
          {drillTitle(q.kind, en)} · L{q.level}
        </strong>
        <span>
          {q.source === "archive"
            ? t("本人原档 · 重新核对", "Your study · reverified")
            : t("合成题 · 无抽水", "Synthetic · no rake")}
        </span>
      </div>
      <div className={s.spot}>
        <div className={s.cards}>
          {q.hero && (
            <div>
              <small>
                {t("本人", "Hero")}
                {q.seat !== undefined ? " · " + seatLabel(q.seat) : ""}
              </small>
              <Board cards={[q.hero.slice(0, 2), q.hero.slice(2)]} small />
            </div>
          )}
          <div>
            <small>{t("公共牌", "Board")}</small>
            <Board cards={q.board} small />
          </div>
        </div>
        {(q.kind !== "blocker" && q.kind !== "frequency") ||
        q.source === "archive" ? (
          <div>
            {t("当前底池", "Current pot")} {money(q.potCbb)} ·{" "}
            {t("待跟", "To call")} {money(q.callCbb)}
            {q.stacksCbb && (
              <p>
                {t("后手", "Behind")}　OOP {money(q.stacksCbb[0])} · IP{" "}
                {money(q.stacksCbb[1])}
              </p>
            )}
            {q.betsCbb && (
              <p>
                {t("本街投入", "In this street")}　OOP {money(q.betsCbb[0])} ·
                IP {money(q.betsCbb[1])}
              </p>
            )}
          </div>
        ) : null}
        {!!q.history?.length && (
          <div>
            {q.history.map((h, i) => (
              <span key={i}>
                {i ? " → " : ""}
                {practiceStreet(h.street)} {seatLabel(h.actor)}{" "}
                {actionText(h.label, en)}
              </span>
            ))}
          </div>
        )}
      </div>
      <h3>{instruction(q, en)}</h3>
      {q.range && (
        <>
          <p className={s.note}>
            {t(
              "对方范围 · 数字表示相对权重，组合是互斥可能。",
              "Opponent range · numbers are relative weights of alternative holdings.",
            )}
          </p>
          <div className={s.holdings}>
            {q.range.map((r) => (
              <div key={r.combo}>
                <ComboCards combo={r.combo} />
                <span>
                  ×{r.units}
                  {r.betPct !== undefined ? (
                    <small>
                      {t("下注", "Bet")} {r.betPct}%
                    </small>
                  ) : r.bluff !== undefined ? (
                    <small>
                      {r.bluff ? t("诈唬", "Bluff") : t("价值", "Value")}
                    </small>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <fieldset className={s.input} disabled={busy}>
        {q.candidates ? (
          <>
            <legend>
              {t("本人底牌 · 可多选", "Hero holdings · select all that apply")}
            </legend>
            <div className={s.holdings}>
              {q.candidates.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  aria-pressed={selected.includes(c)}
                  onClick={() =>
                    setSelected(
                      selected.includes(c)
                        ? selected.filter((x) => x !== c)
                        : [...selected, c],
                    )
                  }
                >
                  <ComboCards combo={c} />
                  {selected.includes(c) ? "✓" : ""}
                </button>
              ))}
            </div>
          </>
        ) : numeric ? (
          <label>
            {sizing
              ? t("加注到", "Raise to")
              : t("估计频率", "Estimated frequency")}{" "}
            <input
              type="number"
              autoComplete="off"
              step={sizing ? "0.01" : "any"}
              min="0"
              max={sizing ? 20000 : 100}
              value={pick}
              onChange={(e) => setPick(e.target.value)}
            />
            {sizing ? " bb" : " %"}
            {q.tolerancePct !== undefined && (
              <small>
                　±{q.tolerancePct} {t("个百分点", "percentage points")}
              </small>
            )}
          </label>
        ) : (
          <div className={s.actions}>
            {q.menu?.map((a) => (
              <button
                type="button"
                key={a}
                aria-pressed={a === pick}
                onClick={() => setPick(a)}
              >
                {actionText(a, en)}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      <div className={s.row}>
        <span className={s.note}>
          {t(
            "首次提交即记录，退出未答题不计分。",
            "First submission counts. Exiting before answering is unscored.",
          )}
        </span>
        <button type="submit" className={s.main} disabled={!answer || busy}>
          {t("提交答案", "Submit answer")}
        </button>
      </div>
    </form>
  );
}

export function Feedback({
  q,
  result: r,
  answer,
  en,
}: {
  q: DrillQuestion;
  result: DrillResult;
  answer: DrillAnswer;
  en: boolean;
}) {
  const t = (a: string, b: string) => (en ? b : a);
  const price = q.callCbb / (q.potCbb + q.callCbb);
  const ratio = (f: number) => value(f * 100) + "%";
  const desc = {
    price: t(
      "按相容组合的权重计算胜率，平分底池算一半。",
      "Weight compatible hands. Ties count for half.",
    ),
    reduced: t(
      "先按题设减少诈唬权重，再用剩余权重计算胜率。仅适用于给定假设。",
      "Reduce bluff weights first, then normalize. This only applies to the stated model.",
    ),
    profitable: t(
      "每副底牌分别移除冲突组合，再比较跟注与弃牌。",
      "Remove conflicts separately for each candidate, then compare calling to folding.",
    ),
    weighted: t(
      "排除被本人底牌阻断的组合，用剩余权重乘下注频率之和除以剩余总权重。",
      "Remove blocked combos. Divide the weighted sum of bet frequencies by remaining weight.",
    ),
    removed: t(
      "对每副候选牌，统计至少有一张牌相同的组合。总阻断权重除以原始总权重。",
      "For each candidate, divide the weight of combos sharing at least one card by total weight.",
    ),
    "raise-to": t(
      "本街尚未投入，先算待跟，再把跟注后底池乘加注比例。",
      "Nothing invested on this street yet. Add the call to the raise increment on the pot after calling.",
    ),
    reference: t(
      "比较相同物理组合的原档行动频率。频率题的误差不计作对局 EV 损失。",
      "Compare the same combo in the original study. An estimation error is separate from decision EV.",
    ),
    best: t(
      "此选项在原档的行动 EV 最高。",
      "This has the highest action EV in the original study.",
    ),
    close: t(
      "与最高行动 EV 几乎相同，按近等值处理。",
      "This action is effectively tied with the highest EV.",
    ),
    "in-mix": t(
      "原档混合策略支持这一行动。数值差不足以判错，本题保留记录。",
      "This action has support in the mix. Its EV gap alone cannot establish a mistake.",
    ),
    loss: t(
      "原档有可确认的更高 EV 行动。本题成绩单列，不重复计入对局画像。",
      "The study confirms a higher-EV action. This score stays separate from hand history.",
    ),
    missing: t(
      "原档不可用或身份已变，本题不评分。请恢复同一份研究再试。",
      "The original study is unavailable or has changed. Restore it before trying again.",
    ),
    unrated: t(
      "可核对的证据不足，暂不评分。",
      "The evidence is insufficient to grade this choice.",
    ),
  }[r.reason];
  return (
    <section aria-live="polite">
      <div className={s.row}>
        <h3>
          {r.correct === null
            ? t("不评分", "Ungraded")
            : r.correct
              ? t("回答正确", "Correct")
              : t("需要复习", "Needs review")}
        </h3>
        <span>
          {drillTitle(q.kind, en)} · L{q.level}
        </span>
      </div>
      <div className={s.spot}>
        <div className={s.cards}>
          {q.hero && <ComboCards combo={q.hero} />}
          <Board cards={q.board} small />
        </div>
        <div>
          {t("你的回答", "Your answer")}　<b>{answerText(answer, en)}</b>
        </div>
        {r.expected && (
          <div>
            {t("参考答案", "Reference")}　<b>{answerText(r.expected, en)}</b>
          </div>
        )}
        {r.gapBb != null && (
          <div>
            {t("最高行动 EV 差", "Gap to highest EV")}　{value(r.gapBb)} bb
          </div>
        )}
      </div>
      <p>{desc}</p>
      {r.reason === "raise-to" && (
        <p>
          {money(q.callCbb)} + ({money(q.potCbb)} + {money(q.callCbb)}) ×{" "}
          {q.sizePct}%
        </p>
      )}
      {r.breakdown && r.reason !== "removed" && (
        <p>
          {t("跟注所需胜率", "Break-even equity")}　{money(q.callCbb)} /{" "}
          {money(q.potCbb + q.callCbb)} = {ratio(price)}
        </p>
      )}
      {r.breakdown && (
        <table>
          <thead>
            <tr>
              <th>{t("底牌", "Hand")}</th>
              <th>
                {r.reason === "removed"
                  ? t("阻断比例", "Removed")
                  : t("胜率", "Equity")}
              </th>
              {r.reason !== "removed" && (
                <th>{t("相对弃牌的跟注 EV", "Call EV vs fold")}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {r.breakdown.map((d) => (
              <tr key={d.combo}>
                <td>{d.combo}</td>
                <td>{ratio(d.share)}</td>
                {d.evBb !== undefined && <td>{value(d.evBb)} bb</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r.policy && (
        <table>
          <thead>
            <tr>
              <th>{t("原档行动", "Study action")}</th>
              <th>{t("参考频率", "Frequency")}</th>
              <th>EV</th>
            </tr>
          </thead>
          <tbody>
            {r.policy.map((a) => (
              <tr key={a.label}>
                <td>{actionText(a.label, en)}</td>
                <td>{ratio(a.frequency)}</td>
                <td>{a.evBb === null ? "—" : value(a.evBb) + " bb"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {q.range && (
        <details>
          <summary>
            {t("回看题设与组合权重", "Review the question and weights")}
          </summary>
          <p>{instruction(q, en)}</p>
          <p>
            {q.range
              .map(
                (v) =>
                  v.combo +
                  " ×" +
                  v.units +
                  (v.betPct !== undefined
                    ? " (" + v.betPct + "%)"
                    : v.bluff
                      ? t(" 诈唬", " bluff")
                      : ""),
              )
              .join(" · ")}
          </p>
        </details>
      )}
      {r.nextDue && (
        <p className={s.note}>
          {t("下次复习", "Next review")}　{r.nextDue}
        </p>
      )}
    </section>
  );
}
