import { useMemo } from "react";
import { studyTerm } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { groupReadings, legalGroupCounts } from "./archive-groups";
import type { ResultRow } from "./ResultViews";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { formatStrategyProbability } from "./probability-display";
import "./archive-readiness.css";

export function ArchiveGroupReadings({
  rows,
  board,
  actions,
  sizeContext,
  filtered,
}: {
  rows: ResultRow[];
  board: string[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  filtered: boolean;
}) {
  const en = useProductLocale().locale === "en";
  const groups = useMemo(() => groupReadings(rows, board, actions.length), [rows, board, actions.length]);
  const legal = useMemo(() => (filtered ? undefined : legalGroupCounts(board)), [board, filtered]);
  const missing = en ? "Unavailable" : "未就绪";
  return (
    <div className="rl-archive-groups" data-range-readings>
      <strong>{en ? "Within each group · reached hands" : "组内行动频率 · 档内有效组合"}</strong>
      <p>
        {filtered
          ? en
            ? "Filtered hands only."
            : "仅统计当前筛选结果。"
          : en
            ? "Reached / board-legal hands. Missing hands have unknown weight."
            : "档内有效数 / 牌面合法数。缺失组合的权重未知。"}
        {en ? " Action frequencies are weighted by reach." : "行动频率按组内到达权重统计。"}
      </p>
      {!groups.length && missing}
      {groups.map((group) => (
        <section key={group.key} data-range-group={group.key}>
          <strong>
            {studyTerm(group.made)}
            {board.length < 5 &&
              (group.direct
                ? en
                  ? " · straight draw"
                  : " · 有顺听"
                : en
                  ? " · no direct straight draw"
                  : " · 无直接顺听")}{" "}
            · {group.count}
            {legal && " / " + legal.get(group.key)}
          </strong>
          <div>
            EV {group.ev === null ? missing : group.ev.toFixed(3) + " bb"} · EQ{" "}
            {group.eq === null ? missing : formatStrategyProbability(group.eq, { digits: 2 })}
          </div>
          <div>
            {group.frequencies.map((p, i) => (
              <span key={i}>
                {actionLabel(actions[i], sizeContext, en ? "en" : "zh-CN")}{" "}
                {formatStrategyProbability(p, { digits: 1 })}{" "}
              </span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
