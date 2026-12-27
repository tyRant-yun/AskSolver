import { useState } from "react";
import {
  topicAxes,
  type Topic,
  type TopicAxis,
  type PlayerProfile,
  type ProfileAction,
} from "./player-profile";
import { value } from "./PracticeDecision";
import type { Drill } from "./PracticeProgress";
import s from "./PracticeReview.module.css";

const labels: Record<Topic | TopicAxis | ProfileAction, [string, string]> = {
  street: ["街道", "Street"],
  decision: ["技术情境", "Situation"],
  context: ["位置与底池", "Position & pot"],
  board: ["翻牌结构", "Flop texture"],
  flop: ["翻牌", "Flop"],
  turn: ["转牌", "Turn"],
  river: ["河牌", "River"],
  unopened: ["未面对下注", "Unopened"],
  "vs-bet": ["面对下注", "Facing a bet"],
  "vs-raise": ["面对加注", "Facing a raise"],
  cbet: ["持续下注", "C-bet"],
  "check-raise": ["过牌加注", "Check-raise"],
  "double-barrel": ["二连打", "Double barrel"],
  "triple-barrel": ["三连打", "Triple barrel"],
  "bluff-catch": ["抓诈候选", "Bluff-catching candidate"],
  "thin-value": ["薄价值候选", "Thin value candidate"],
  overbet: ["可超池下注", "Overbet available"],
  "vs-overbet": ["面对超池下注", "Facing overbet"],
  probe: ["试探下注", "Probe"],
  donk: ["反主动下注", "Donk bet"],
  blocker: ["阻断敏感", "Blocker-sensitive"],
  protection: ["过牌保护候选", "Check protection candidate"],
  oop: ["不利位置", "OOP"],
  ip: ["有利位置", "IP"],
  srp: ["单加注底池", "Single-raised pot"],
  "3bp": ["3-Bet 底池", "3-bet pot"],
  "4bp": ["4-Bet 底池", "4-bet pot"],
  limped: ["跛入底池", "Limped pot"],
  deep: ["深后手 ≥120 bb", "Deep ≥120 bb"],
  middle: ["后手 40–120 bb 之间", "Between 40 and 120 bb"],
  shallow: ["浅后手 ≤40 bb", "Shallow ≤40 bb"],
  dry: ["干燥", "Dry"],
  dynamic: ["动态", "Dynamic"],
  paired: ["配对", "Paired"],
  monotone: ["单色", "Monotone"],
  bet: ["下注", "Bet"],
  raise: ["加注", "Raise"],
  check: ["过牌", "Check"],
  call: ["跟注", "Call"],
  fold: ["弃牌", "Fold"],
};
export function topicName(key: keyof typeof labels, en: boolean) {
  return labels[key][en ? 1 : 0];
}
const pct = (f: number) =>
  f === 0
    ? "0%"
    : f < 0.000001
      ? "<0.0001%"
      : f < 0.001
        ? (f * 100).toFixed(4) + "%"
        : f > 0.999 && f < 1
          ? ">99.9%"
          : (f * 100).toFixed(1) + "%";
const bb = (x: number | null) => (x === null ? "—" : value(x) + " bb");
export function PlayerBreakdown({
  en,
  profile,
  onReview,
  onRepeat,
  locked,
}: {
  en: boolean;
  profile: PlayerProfile;
  onReview: (v: Drill) => void;
  onRepeat: (v: Drill) => void;
  locked: boolean;
}) {
  const [axis, setAxis] = useState<TopicAxis>(),
    [topic, setTopic] = useState<Topic>();
  const { overall, groups, legacyRated } = profile;
  if (!overall.observed) return null;
  const name = (key: keyof typeof labels) => topicName(key, en);
  const summary = groups.find((g) => g.topic === topic) ?? overall;
  const {
    rated,
    observed,
    errors,
    focus,
    support,
    meanGapBb,
    meanLossBb,
    trend,
    frequencies,
  } = summary;
  const by = (k: TopicAxis) =>
    groups.filter((g) => (topicAxes[k] as readonly Topic[]).includes(g.topic));
  const coverage = {
    none: en ? "No graded sample" : "暂无可评分样本",
    few: en
      ? "Too few or too similar to draw conclusions"
      : "数量或局面种类不足，暂不判断弱点",
    limited: en
      ? "Limited coverage · compare cautiously"
      : "覆盖有限，谨慎比较",
    broader: en ? "Broader practice sample" : "练习样本较广",
  }[support];
  const choose = (k?: TopicAxis) => {
    setAxis(k);
    setTopic(k ? by(k)[0]?.topic : undefined);
  };
  return (
    <section
      className={s.profile}
      aria-label={en ? "Practice profile" : "练习画像"}
    >
      <div
        className={s.filters}
        role="group"
        aria-label={en ? "Break down by" : "切换统计维度"}
      >
        <button aria-pressed={!axis} onClick={() => choose()}>
          {en ? "All" : "全部"}
        </button>
        {(Object.keys(topicAxes) as TopicAxis[])
          .filter((k) => by(k).length)
          .map((k) => (
            <button key={k} onClick={() => choose(k)} aria-pressed={axis === k}>
              {name(k)}
            </button>
          ))}
      </div>
      {axis && (
        <div className={s.filters} role="group" aria-label={name(axis)}>
          {by(axis).map((g) => (
            <button
              key={g.topic}
              aria-pressed={topic === g.topic}
              onClick={() => setTopic(g.topic)}
            >
              {name(g.topic)} · {g.observed}
            </button>
          ))}
        </div>
      )}
      <div className={s.result} aria-live="polite">
        <div>
          <strong>
            {topic ? name(topic) : en ? "All decisions" : "所有决定"}
          </strong>
          <span>{coverage}</span>
        </div>
        <p>
          {en ? "Observed" : "已观察"} {observed} · {en ? "Graded" : "可评分"}{" "}
          {rated} · {en ? "Distinct spots" : "不同局面"} {summary.spots} ·{" "}
          {en ? "Confirmed mistakes" : "可确认失误"} {errors}
          {rated > 0 && " (" + pct(errors / rated) + ")"}
        </p>
        {rated > 0 && (
          <p>
            {en ? "Mean EV gap" : "平均最高 EV 差"} {bb(meanGapBb)} ·{" "}
            {en ? "Mean loss per mistake" : "每错平均损失"} {bb(meanLossBb)} ·{" "}
            {en ? "In mix" : "混合内"} {summary.mixed} ·{" "}
            {en ? "Close" : "近等值"} {summary.close}
          </p>
        )}
        {trend && (
          <p>
            {en
              ? "Error rate, previous 20 → latest 20"
              : "失误率，前 20 次 → 近 20 次"}
            　{pct(trend.previous)} → {pct(trend.recent)}
          </p>
        )}
        {focus && (
          <div className={s.target}>
            <button disabled={locked} onClick={() => onReview(focus)}>
              {en ? "Review largest loss" : "复盘最大损失"} · {bb(focus.lossBb)}
            </button>
            <button disabled={locked} onClick={() => onRepeat(focus)}>
              {en ? "Retry this decision" : "重练这一步"}
            </button>
          </div>
        )}
      </div>
      {!!frequencies.length && (
        <div className={s.scrollTable}>
          <table className={s.ev}>
            <caption>
              {en
                ? "Only graded decisions offering this action count. Sizes are combined."
                : "仅计算可评分且提供该行动的机会，同类尺度合并。"}
            </caption>
            <thead>
              <tr>
                <th>{en ? "Action" : "行动"}</th>
                <th>{en ? "Offered" : "机会数"}</th>
                <th>{en ? "Chosen" : "实际频率"}</th>
                <th>{en ? "Study mean" : "原档均值"}</th>
                <th>{en ? "Difference (pp)" : "相差百分点"}</th>
              </tr>
            </thead>
            <tbody>
              {frequencies.map((f) => {
                const diff = (f.actual - f.reference) * 100;
                return (
                  <tr key={f.action}>
                    <td>{name(f.action)}</td>
                    <td>{f.opportunities}</td>
                    <td>
                      <span className={s.rail} aria-hidden>
                        <i style={{ width: f.actual * 100 + "%" }} />
                      </span>
                      {pct(f.actual)}
                    </td>
                    <td>
                      <span className={s.rail} aria-hidden>
                        <i style={{ width: f.reference * 100 + "%" }} />
                      </span>
                      {pct(f.reference)}
                    </td>
                    <td>
                      {Math.abs(diff) < 0.05
                        ? diff === 0
                          ? "0"
                          : diff > 0
                            ? "<+0.05"
                            : ">−0.05"
                        : (diff > 0 ? "+" : "") + diff.toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {legacyRated > 0 && (
        <p>
          {en
            ? "Older graded samples in the table below"
            : "下方旧版统计另含可评分样本"}{" "}
          {legacyRated}
        </p>
      )}
      <details className={s.note}>
        <summary>{en ? "How to read this profile" : "怎样看练习画像"}</summary>
        <p>
          {en
            ? "Counts reflect reviews, not all hands. Each spot includes your exact cards, board, position, action prefix and root. A gap is the difference to the highest action EV, including mixed or close decisions. Only confirmed mistakes enter mean loss. No hand totals. Categories overlap."
            : "只统计已复盘的决定。同一局面按原始条件、座位、实际底牌、公共牌和行动前缀识别。平均最高 EV 差包含混合与近等值决定，只有确认失误才计算每错平均损失。各类情境可重叠，不能跨步或跨类求和。"}
        </p>
        <p>
          {en
            ? "Coverage starts at 20 graded choices, 10 deal seeds and 5 spots. Broader needs 80, 30 and 10. Trends require two consecutive windows with sufficient variety, ordered by deal time. These describe selected practice, not overall skill."
            : "至少 20 次评分、10 个发牌种子和 5 个不同局面才作有限比较，达到 80 次、30 个种子和 10 个局面后标作覆盖较广。按发牌时间比较相邻两组各 20 次，每组至少 10 个种子和 5 个局面。仅反映选练样本。"}
        </p>
        <p>
          {en
            ? "Stack depth uses initial effective chips left. Flops with two suited cards or three ranks in a five-card straight window are dynamic. Preflop tags require a recorded line. Action tags mark opportunities."
            : "深浅按起练时有效后手划分。翻牌恰有两张同花，或三个点数落在同一五连张区间，归为动态。翻前情境只认已记录的行动线。技术类型指当时的机会。"}
        </p>
        <p>
          {en
            ? "River candidates use verified range weights. Bluff-catching means 0–50% nonzero equity facing aggression. Thin value means above 50% through 65% against calls to the most frequent bet. Protection means at least 75% equity with an OOP check. Checks and bets need at least 5% frequency. Blocker sensitivity means removing your cards changes a bet, raise or call rate by at least 3 pp. Tags do not change grading."
            : "河牌候选按原档范围与阻断计算。面对下注或加注时，胜率大于零且低于 50% 标为抓诈候选。对最常用下注的跟注范围胜率高于 50% 且不超过 65% 标为薄价值候选。不利位置胜率至少 75% 且会过牌标为保护候选。所用过牌或下注频率至少 5%。移除本人两张牌使对方下注、加注或跟注频率变化至少 3 个百分点标为阻断敏感。标签不参与评分。"}
        </p>
      </details>
    </section>
  );
}
