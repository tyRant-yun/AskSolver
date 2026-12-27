import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useProductLocale } from "../../i18n/product-locale";
import { gameCall } from "../play/client";
import type { TeachingTarget } from "./coach-source";
import {
  type PracticeProfile,
  type ReviewUrl,
  drillTarget,
  suggestedTopic,
  reviewRoute,
} from "./coach-drill";
import { resultFrequency } from "./coach-display";
import "./coach-drill.css";

type Schema = {
  playerProfileSchema: { parse: (x: unknown) => PracticeProfile };
};
type Labels = { topicName: (key: string, en: boolean) => string };
type Drill = { profile: PracticeProfile; name: Labels["topicName"] };

// Optional until the Practice package advertises both reader and topic
// names. Importing either of those must never itself read a profile.
const schema = import.meta.glob<Schema>("../play/player-profile.ts")[
  "../play/player-profile.ts"
];
const labels = import.meta.glob<Labels>("../play/PlayerProfile.tsx")[
  "../play/PlayerProfile.tsx"
];
const links = import.meta.glob<{ practiceReviewUrl?: ReviewUrl }>(
  "../play/practice-links.ts",
  { eager: true },
)["../play/practice-links.ts"];
export const hasDrills =
  typeof schema === "function" && typeof labels === "function";
export function ReviewLink({ target }: { target: TeachingTarget }) {
  const { locale } = useProductLocale();
  const path = reviewRoute(target, links?.practiceReviewUrl);
  return path ? (
    <Link data-return-decision to={path}>
      {locale === "en" ? "Open original decision" : "回到原局这一步"}
    </Link>
  ) : null;
}
async function readDrills(signal: AbortSignal): Promise<Drill> {
  const [validation, language] = await Promise.all([schema(), labels()]);
  signal.throwIfAborted();
  const raw = await gameCall<unknown>(
    "game_practice_profile" as Parameters<typeof gameCall>[0],
    {},
    0,
    signal,
  );
  const profile = validation.playerProfileSchema.parse(raw);
  if (
    profile.version !== "player-profile/1" ||
    typeof language.topicName !== "function"
  )
    throw Error("PRACTICE_PROFILE_VERSION");
  return { profile, name: language.topicName };
}
const pct = (p: number) => resultFrequency(p, 1);
export function CoachDrill({
  close,
  review,
  goal,
}: {
  close: () => void;
  review: (target: TeachingTarget) => void;
  goal?: (value: string) => void;
}) {
  const { locale } = useProductLocale(),
    en = locale === "en",
    t = (a: string, b: string) => (en ? b : a);
  const [data, setData] = useState<Drill>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [topic, select] = useState("");
  useEffect(() => {
    const c = new AbortController();
    void readDrills(c.signal).then(
      (d) => {
        if (c.signal.aborted) return;
        select(suggestedTopic(d.profile.groups) ?? "");
        setData(d);
      },
      () => {
        if (!c.signal.aborted) fail(true);
      },
    );
    return () => c.abort();
  }, [attempt]);
  const profile = data?.profile,
    summary =
      profile?.groups.find((g) => g.topic === topic) ?? profile?.overall;
  const pick = drillTarget(summary?.focus ?? null);
  const title =
    data && topic ? data.name(topic, en) : t("所有决定", "All decisions");
  return (
    <section
      className="rl-tutor-scroll rl-coach-drill"
      data-coach-drill
      aria-labelledby="rl-drill-title"
    >
      <header>
        <strong id="rl-drill-title">
          {t("下一步练什么", "What to practise next")}
        </strong>
        <button type="button" onClick={close}>
          {t("返回对话", "Back to chat")}
        </button>
      </header>
      <small>
        {t(
          "只在本机读取已完局的练习。画像不会送到模型或写入记忆。",
          "Reads completed practice locally. The profile stays out of model requests and memory.",
        )}
      </small>
      {failed ? (
        <div role="alert">
          {t(
            "未能核实本机练习画像。",
            "Could not verify your local practice profile.",
          )}
          <button
            type="button"
            onClick={() => {
              fail(false);
              retry((v) => v + 1);
            }}
          >
            {t("重试", "Retry")}
          </button>
        </div>
      ) : !data || !summary || !profile ? (
        <span role="status">{t("正在读取练习…", "Reading practice…")}</span>
      ) : (
        <>
          <small>
            {t("已观察", "Observed")} {profile.overall.observed} ·{" "}
            {t("可评分", "Graded")} {profile.overall.rated} ·{" "}
            {t("不同局面", "Distinct spots")} {profile.overall.spots}
            {profile.legacyRated > 0 &&
              t(" · 未分组旧记录 ", " · Older ratings excluded ") +
                profile.legacyRated}
          </small>
          {profile.overall.observed === 0 ? (
            <p>
              {t(
                "尚无可复盘的练习。请先完成一手并在练习页查看评分。",
                "No practice decisions here yet. Complete a hand and review its grades in Practice.",
              )}
            </p>
          ) : (
            <>
              <label>
                {t("复盘主题", "Review topic")}
                <select
                  data-drill-topic
                  value={topic}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">{t("所有决定", "All decisions")}</option>
                  {profile.groups.map((g) => (
                    <option value={g.topic} key={g.topic}>
                      {data.name(g.topic, en)} · {g.rated} / {g.observed}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {t(
                  "可评分 / 已观察。按练习优先级排列，主题有重叠，不可相加。",
                  "Graded / observed, in practice priority order. Overlapping topics do not add up.",
                )}
              </small>
              <section aria-live="polite" data-drill-summary>
                <b>
                  {title} · {t("可评分", "Graded")} {summary.rated}
                </b>
                <p>
                  {
                    {
                      none: t(
                        "缺少可评分决定。先核对覆盖和收敛情况。",
                        "No graded decisions. Check coverage and convergence.",
                      ),
                      few: t(
                        "样本太少或局面过于相似，先复盘单手，暂不判断弱点。",
                        "Too few or too similar to infer a weakness. Start with one decision.",
                      ),
                      limited: t(
                        "覆盖有限，先比较相同情境的选择。",
                        "Limited coverage. Compare decisions in similar spots first.",
                      ),
                      broader: t(
                        "仅代表这些练习局面。先对照策略，再重练不同牌面。",
                        "Only these practice spots are represented. Compare the strategy, then vary the board.",
                      ),
                    }[summary.support]
                  }
                </p>
                {summary.rated > 0 && (
                  <>
                    <small>
                      {t("明确失误", "Confirmed errors")} {summary.errors} ·{" "}
                      {t("混合内", "In mix")} {summary.mixed} ·{" "}
                      {t("近等值", "Close")} {summary.close}
                    </small>
                    {summary.trend && (
                      <small>
                        {t("失误率", "Error rate")} · {t("前", "Prior ")}
                        {summary.trend.size} {pct(summary.trend.previous)} →{" "}
                        {t("近", "Last ")}
                        {summary.trend.size} {pct(summary.trend.recent)}
                      </small>
                    )}
                    {summary.frequencies.length > 0 && (
                      <>
                        <table>
                          <thead>
                            <tr>
                              {[
                                t("动作", "Action"),
                                t("机会", "Spots"),
                                t("实际", "Played"),
                                t("策略", "Strategy"),
                              ].map((x) => (
                                <th key={x}>{x}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {summary.frequencies.map((f) => (
                              <tr key={f.action}>
                                <th scope="row">{data.name(f.action, en)}</th>
                                <td>{f.opportunities}</td>
                                <td>{pct(f.actual)}</td>
                                <td>{pct(f.reference)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <small>
                          {t(
                            "按每个动作可选的机会比较。频率偏差不能直接判错。",
                            "Each action has its own opportunities. A frequency difference alone is not an error.",
                          )}
                        </small>
                      </>
                    )}
                  </>
                )}
                {pick && summary.focus && (
                  <div data-drill-pick>
                    <b>
                      {t("单步最大明确损失", "Largest confirmed loss")} ·{" "}
                      {Number(summary.focus.lossBb.toPrecision(6))} bb
                    </b>
                    <button
                      data-drill-review
                      type="button"
                      className="rl-tutor-primary"
                      onClick={() => review(pick)}
                    >
                      {t("核对这一步 · 本机", "Check this decision locally")}
                    </button>
                    <ReviewLink target={pick} />
                  </div>
                )}
              </section>
              {goal && (
                <button
                  type="button"
                  data-drill-goal
                  onClick={() =>
                    goal(
                      t(
                        "训练目标：练习「" +
                          title +
                          "」，先让我选择动作，再对照混合策略和可比 EV。",
                        "Practice goal: " +
                          title +
                          ". Ask for my action before comparing the mix and available EVs.",
                      ),
                    )
                  }
                >
                  {t("起草训练目标", "Draft a practice goal")}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
