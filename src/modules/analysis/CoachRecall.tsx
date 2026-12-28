import { useState } from "react";
import type { ReadingArchive } from "../../../contracts/research-recall";
import type { CoachReading } from "./coach-steps";
import { useProductLocale } from "../../i18n/product-locale";
import { StepFacts } from "./CoachReadouts";
import type { Turn } from "./agent-history";
import { coachCoverage } from "./coach-coverage";
import "./coach-recall.css";

function useText() {
  const { locale } = useProductLocale();
  return (zh: string, en: string) => (locale === "en" ? en : zh);
}

// This is a local index, not the contents of the provider context. Scope
// filtering may omit private records even from the most recent exchanges.
export function CoachIndex({
  turns,
  jump,
}: {
  turns: Turn[];
  jump: (id: number) => void;
}) {
  const t = useText(),
    [open, setOpen] = useState(false);
  if (turns.length <= 8) return null;
  const answered = turns.filter((r) => r.outcome);
  const goal = answered[0];
  if (!goal) return null;
  const pending = answered.filter((r) => r.archive?.missing.length);
  const receipts = answered.filter(
    (r) => r.archive?.facts.length || r.archive?.groups.length,
  );
  const examples = Array.from(
    new Set([goal, ...pending.slice(-2), ...receipts.slice(-2)]),
  );
  return (
    <details
      data-coach-index
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {t("本机回顾", "Local recap")} · {answered.length} {t("轮", "turns")} ·{" "}
        {receipts.length} {t("轮有读数", "with readings")}
      </summary>
      {open && (
        <>
          <small>
            {t(
              "模型最多收到最近 8 轮和早期摘要，受读取权限限制。下列原记录留在本机。",
              "The model gets up to eight recent turns plus a summary within its access scope. These originals stay local.",
            )}
          </small>
          {examples.map((r) => (
            <button
              type="button"
              key={r.id}
              data-index-turn={r.id}
              title={r.question}
              onClick={() => {
                setOpen(false);
                jump(r.id);
              }}
            >
              <b>
                {r === goal
                  ? t("最初问题", "Goal")
                  : r.archive?.missing.length
                    ? coachCoverage(r).observed
                      ? t("仅档内组合", "Observed combos")
                      : t("当时未完成", "Incomplete")
                    : t("近期证据", "Evidence")}
              </b>
              <span>{r.question}</span>
            </button>
          ))}
        </>
      )}
    </details>
  );
}

export function PastReadings({
  archive,
  observed,
  locate,
  disabled,
}: {
  archive: ReadingArchive;
  observed?: boolean;
  locate: (s: CoachReading) => void;
  disabled: boolean;
}) {
  const t = useText(),
    [open, setOpen] = useState(false);
  const { facts, groups, missing, omitted } = archive;
  return (
    <details data-past-readings onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {t("当时的读数", "Saved readings")} · {facts.length + groups.length}
        {missing.length > 0 &&
          " · " + (observed ? t("仅档内组合", "Observed combos only") : t("当时未完整核实", "Incomplete at that time"))}
      </summary>
      {open && (
        <>
          <small>
            {t(
              "来源于该轮工具回执，非当前计算。只在重新核对后用于新结论。",
              "Historical tool readings. Check the original source again before drawing a new conclusion.",
            )}
          </small>
          {!!missing.length && (
            <div>
              {observed
                ? t("当时只统计了档内可查组合，缺失组合的权重未知。", "Only observed combos were counted. Missing weights were unknown.")
                : t("当时的缺口", "Missing then") + " · " + missing.join(" · ")}
            </div>
          )}
          {!!omitted && (
            <div>
              {t("超出保存上限，未保留", "Not saved due to size limit")} ·{" "}
              {omitted}
            </div>
          )}
          {!!facts.length && (
            <StepFacts
              steps={facts}
              historical
              locate={locate}
              disabled={disabled}
            />
          )}
          {!!groups.length && (
            <small>
              {t(
                "分组详情见这轮的范围证据。",
                "See this turn’s range evidence for group details.",
              )}
            </small>
          )}
        </>
      )}
    </details>
  );
}
