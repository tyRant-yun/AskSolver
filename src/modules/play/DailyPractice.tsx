import { useEffect, useRef, useState } from "react";
import { practiceStreet } from "../../i18n/practice-messages";
import { gameCall } from "./client";
import {
  dailyPlanSchema,
  drillQuestionSchema,
  drillResultSchema,
  type DailyPlan,
  type DrillAnswer,
  type DrillMode,
  type DrillQuestion,
  type DrillResult,
} from "./practice-drills";
import type { PracticeTuning } from "./practice";
import { topicName } from "./PlayerProfile";
import { drillTitle, Feedback, Question } from "./PracticePrompt";
import type { Drill } from "./PracticeProgress";
import s from "./DailyPractice.module.css";

type Teaching = Extract<PracticeTuning, { kind: "teacher" }>;
type Props = {
  en: boolean;
  initial?: DrillQuestion;
  onReview: (id: Drill) => void;
  onPlay: (v: Teaching) => void;
  onClose: () => void;
};
function Plan({
  en,
  plan,
  start,
  busy,
  onPlay,
}: {
  en: boolean;
  plan: DailyPlan;
  start: (m: DrillMode) => void;
  busy: boolean;
  onPlay: Props["onPlay"];
}) {
  const t = (a: string, b: string) => (en ? b : a);
  const {
    today,
    next,
    focus,
    skills,
    archiveCount,
    mistakeCount,
    retryCount,
    dueCount,
  } = plan;
  const done = today.completed >= today.goal;
  const nextLabel =
    next.mode === "due"
      ? t("到期复习", "Due review")
      : next.mode === "mistake"
        ? t("复习本人失误", "Review your decision")
        : next.mode === "archive-frequency"
          ? t("原档频率", "Study frequency")
          : next.mode === "archive"
            ? t("原档选择", "Study decision")
            : next.mode === "daily" ||
                next.mode === "retry" ||
                next.mode === "mixed"
              ? t("综合练习", "Mixed session")
              : drillTitle(next.mode, en);
  const reason = {
    due: t("优先复习到期题目。", "Scheduled reviews come first."),
    mistake: t(
      "有已确认的原手失误尚未重练。",
      "A confirmed error has not been retried.",
    ),
    focus: t(
      "根据已评分样本选取相关练习。",
      "Related to your reviewed samples.",
    ),
    archive: t(
      "从本机已评分决定中选练，先核对原档。",
      "Use a graded decision, checking the original study first.",
    ),
    balance: t(
      "轮换练习次数较少的题型。",
      "Rotate through less practiced skills.",
    ),
    retry: t("重答上次错题。", "Revisit the last missed question."),
  }[next.reason];
  const target: Teaching = {
    kind: "teacher",
    street:
      focus?.topic === "river" || focus?.topic === "bluff-catch"
        ? 3
        : focus?.topic === "flop" || focus?.topic === "cbet"
          ? 1
          : 2,
    target:
      focus?.topic === "vs-raise" || focus?.topic === "check-raise"
        ? "raise"
        : "pressure",
  };
  return (
    <>
      <div className={s.summary}>
        <div>
          <div className={s.row}>
            <strong>
              {done
                ? t("今日目标已完成", "Today's goal reached")
                : t("今日已完成", "Today")}
              　{today.completed} / {today.goal}
            </strong>
            <span>{plan.day}</span>
          </div>
          <progress
            max={today.goal}
            value={Math.min(today.completed, today.goal)}
          />
          <small>
            {t("答对", "Correct")} {today.correct} · {t("不评分", "Ungraded")}{" "}
            {today.unrated} · {t("到期", "Due")} {dueCount} ·{" "}
            {t("待订正", "Missed")} {retryCount}
          </small>
        </div>
        <div>
          <strong>
            {nextLabel} · L{next.level}
          </strong>
          <p>{reason}</p>
          <button
            className={s.main}
            disabled={busy}
            onClick={() => start("daily")}
          >
            {done
              ? t("继续选练", "Keep practicing")
              : today.completed
                ? t("继续今日训练", "Continue daily plan")
                : t("开始今日训练", "Start daily plan")}
          </button>
        </div>
      </div>
      {focus ? (
        <p>
          {t("可优先复习", "Suggested review")} · {topicName(focus.topic, en)}　
          {t("可评分", "Graded")} {focus.rated} · {t("失误", "Mistakes")}{" "}
          {focus.errors} · {t("每错平均", "Mean per mistake")}{" "}
          {+focus.meanLossBb.toFixed(4)} bb
        </p>
      ) : (
        <p className={s.note}>
          {t(
            "尚无覆盖充足的重复失误，先均衡练习各题型。",
            "No recurring error with enough coverage yet. Practice a mix of skills.",
          )}
        </p>
      )}
      <div className={s.row}>
        <h3>{t("基础训练", "Fundamentals")}</h3>
        <button disabled={busy} onClick={() => start("mixed")}>
          {t("随机综合题", "Random question")}
        </button>
      </div>
      <div className={s.skills}>
        {skills.map((a) => (
          <button
            key={a.kind}
            disabled={busy}
            aria-label={drillTitle(a.kind, en)}
            onClick={() => start(a.kind)}
          >
            <span>
              {drillTitle(a.kind, en)} · L{a.level}
            </span>
            <small>
              {t("答对", "Correct")} {a.correct} / {a.completed}
              {a.due ? " · " + t("复习 ", "Due ") + a.due : ""}
            </small>
          </button>
        ))}
      </div>
      <h3>{t("原档与复习", "Studies & review")}</h3>
      <div className={s.actions}>
        {(
          [
            ["archive", t("原档选择", "Study decision"), archiveCount],
            [
              "archive-frequency",
              t("原档频率", "Study frequency"),
              archiveCount,
            ],
            ["mistake", t("复习本人失误", "Review hand errors"), mistakeCount],
            ["retry", t("错题重练", "Retry missed"), retryCount],
            ["due", t("到期复习", "Due review"), dueCount],
          ] as const
        ).map(([mode, title, n]) => (
          <button
            key={mode}
            disabled={busy || n === 0}
            onClick={() => start(mode)}
          >
            {title} · {n}
          </button>
        ))}
      </div>
      <p className={s.note}>
        {t(
          "原档题需要先完成并复盘可评分的研究练习。题目成绩单独记录，不重复计入对局画像。",
          "Study questions require graded hand reviews. Quiz results are separate from your hand profile.",
        )}
      </p>
      <div className={s.row}>
        <button disabled={busy} onClick={() => onPlay(target)}>
          {t("多街实战设置", "Set up multi-street play")}
        </button>
        <span className={s.note}>
          {t("随机翻牌 · 教学对手 · ", "Random flop · Teaching opponent · ")}
          {practiceStreet(target.street)}
          {target.target === "raise"
            ? t("加注", " raises")
            : t("施压", " pressure")}
        </span>
      </div>
      <details>
        <summary>
          {t("推荐依据与复习间隔", "Why these drills and intervals")}
        </summary>
        <p>
          {t(
            "本地规则优先到期题、未练过的原手失误和可核对原档，再按覆盖、错误次数和每错平均损失选情境。最近 4 次至少答对 3 次升至 L2，最近 8 次至少答对 7 次升至 L3。每日目标随难度从 6 题至 10 题。",
            "Local rules prioritize due reviews, untried hand errors and verified decisions. Situation suggestions use coverage, error counts and mean loss. Get 3 of the latest 4 right for L2 or 7 of 8 for L3. Daily goals range from 6 to 10.",
          )}
        </p>
        <p>
          {t(
            "错题次日复习。连续答对后间隔为 2、4、8、16 天，之后移出复习。答错重回次日。不调用外部模型，可从练习重点重置本机进度。",
            "Misses return tomorrow. Correct retries extend the interval to 2, 4, 8 and 16 days before retirement. Another miss restarts it. No external model. Reset local progress in Training focus.",
          )}
        </p>
      </details>
    </>
  );
}
export function DailyPractice({
  en,
  initial,
  onPlay,
  onReview,
  onClose,
}: Props) {
  const t = (a: string, b: string) => (en ? b : a);
  const ref = useRef<HTMLDialogElement>(null),
    body = useRef<HTMLDivElement>(null),
    lock = useRef(false);
  const [plan, setPlan] = useState<DailyPlan>(),
    [q, setQ] = useState(initial),
    [result, setResult] = useState<{ answer: DrillAnswer; r: DrillResult }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<{ id: string; key: string } | undefined>(undefined);
  const live = q && !result;
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (live) return;
    let alive = true;
    void gameCall("game_practice_plan")
      .then((v) => {
        if (alive) setPlan(dailyPlanSchema.parse(v));
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [live, result]);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [q, result]);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const start = (mode: DrillMode) =>
    void run(async () => {
      let question;
      try {
        question = await gameCall("game_drill_start", { mode });
      } catch (e) {
        question = await gameCall("game_drill_get");
        if (!question) throw e;
      }
      setQ(drillQuestionSchema.parse(question));
      setResult(undefined);
      pending.current = undefined;
    });
  const submit = (answer: DrillAnswer) =>
    void run(async () => {
      if (!q) return;
      const key = JSON.stringify([q.id, answer]);
      if (pending.current?.key !== key)
        pending.current = { id: crypto.randomUUID(), key };
      const r = drillResultSchema.parse(
        await gameCall("game_drill_answer", {
          id: q.id,
          answer,
          requestId: pending.current.id,
        }),
      );
      if (r.id !== q.id)
        throw Error(
          t(
            "题号发生变化，请重新打开",
            "Question ID changed. Reopen the drill.",
          ),
        );
      setPlan(undefined);
      setResult({ answer, r });
    });
  const back = () => {
    setQ(undefined);
    setResult(undefined);
    setError("");
  };
  const cancel = () =>
    void run(async () => {
      if (q && !result) {
        try {
          await gameCall("game_drill_cancel", { id: q.id });
        } catch (e) {
          if (await gameCall("game_drill_get")) throw e;
        }
      }
      back();
    });
  return (
    <dialog
      className={s.dialog}
      ref={ref}
      aria-label={t("今日训练", "Daily practice")}
      onCancel={(e) => {
        e.preventDefault();
        if (!live && !busy) onClose();
      }}
    >
      <header className={s.row}>
        <h2>{t("今日训练", "Daily practice")}</h2>
        {busy && <span role="status">{t("正在核对…", "Checking…")}</span>}
        {live ? (
          <button disabled={busy} onClick={cancel}>
            {t("退出本题", "Exit question")}
          </button>
        ) : (
          <button disabled={busy} onClick={onClose}>
            {t("关闭", "Close")}
          </button>
        )}
      </header>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <div className={s.body} ref={body}>
        {q ? (
          result ? (
            <>
              <Feedback
                q={q}
                result={result.r}
                answer={result.answer}
                en={en}
              />
              <div className={s.actions}>
                <button disabled={busy} onClick={back}>
                  {t("返回计划", "Back to plan")}
                </button>
                {result.r.reference && (
                  <button
                    disabled={busy}
                    onClick={() => onReview(result.r.reference!)}
                  >
                    {t("原手复盘与教练", "Hand review & coach")}
                  </button>
                )}
                {result.r.correct === false && (
                  <button disabled={busy} onClick={() => start("retry")}>
                    {t("再答一次", "Retry")}
                  </button>
                )}
                <button
                  className={s.main}
                  disabled={busy || !plan}
                  onClick={() => start("daily")}
                >
                  {t("下一题", "Next question")}
                  {plan
                    ? " · " + plan.today.completed + "/" + plan.today.goal
                    : ""}
                </button>
              </div>
            </>
          ) : (
            <Question key={q.id} {...{ en, q, submit, busy }} />
          )
        ) : plan ? (
          <Plan {...{ en, plan, start, busy, onPlay }} />
        ) : (
          !error && (
            <p role="status">{t("读取练习进度…", "Reading progress…")}</p>
          )
        )}
      </div>
    </dialog>
  );
}
