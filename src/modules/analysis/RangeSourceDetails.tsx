import { useEffect, useState } from "react";
import { setupLabel } from "../../i18n/study-setup";
import { hasSnapshot, sourceSummary } from "./studio-favorites";
import { sceneFromDraft } from "./studio-handoff";
import { tr } from "./studio-scene";
import { archiveHint } from "./studio-archive-origin";
import type { StudyDraft } from "./study-templates";

/** Verify the explicit input only when the user inspects its origin. Avoid
 * decompressing a complete line on every brush movement in the study editor. */
export function RangeSourceDetails({ draft }: { draft: StudyDraft }) {
  const { oop, ip, preflopSource, preflopTableContext, pot, stack } = draft;
  const [open, show] = useState(false);
  const [status, report] = useState<{
    mode: "bound" | "changed" | "ranges";
    pot: number;
    stack: number;
    archive?: boolean;
    fees?: { ante: number; rake: number };
  }>();
  const recorded = hasSnapshot(preflopSource);
  useEffect(() => {
    if (!open || !recorded) return;
    let live = true;
    report(undefined);
    void sceneFromDraft(
      { oop, ip, preflopSource, preflopTableContext, pot, stack },
      "source-line",
    )
      .then(({ step, rangesOnly }) => {
        if (live)
          report({
            mode: rangesOnly ? "ranges" : "bound",
            pot: step.snapshot.potCbb / 100,
            stack: step.snapshot.stackCbb / 100,
            archive: step.snapshot.line === "custom" && !!archiveHint(step.snapshot.source.label),
            fees: step.plan?.costs && {
              ante: step.plan.costs.anteCbb / 100,
              rake: step.plan.costs.checkdownFeeCbb / 100,
            },
          });
      })
      .catch(() => {
        if (live) report({ mode: "changed", pot: 0, stack: 0 });
      });
    return () => {
      live = false;
    };
  }, [open, recorded, oop, ip, preflopSource, preflopTableContext, pot, stack]);
  return (
    <details onToggle={(e) => show(e.currentTarget.open)}>
      <summary>
        {preflopSource.startsWith("Range Studio")
          ? setupLabel("Range Studio · 翻前来源")
          : setupLabel("公开来源与范围交接")}
      </summary>
      {recorded && open && (
        <p role="status">
          {!status
            ? tr("正在核对原始范围…", "Verifying the original pair…")
            : status.mode === "changed"
              ? tr(
                  "当前范围或位置与原记录不符，或来源无法核实。下方仅供追溯。",
                  "Range or seat changes, or unavailable provenance. The text below is historical only.",
                )
              : status.mode === "ranges"
                ? tr(
                    "仅引用范围。来源底池和后手为 ",
                    "Ranges only. Source pot and stack ",
                  ) +
                  status.pot +
                  " / " +
                  status.stack +
                  tr(" bb，当前研究为 ", " bb. Current study ") +
                  (pot || "—") +
                  " / " +
                  (stack || "—") +
                  " bb."
                : status.archive
                  ? tr("已核对当前两席权重与金额。", "Current weights and amounts verified.")
                  : tr(
                      "两席原始权重、行动历史与金额已核对。",
                      "Verified both raw ranges, history and amounts.",
                    )}
        </p>
      )}
      {recorded && open && status?.archive && (
        <p>{tr(
          "原翻前位置未知。桌型与位置仅用于新输入，档案标识仅供追溯。",
          "Original preflop seats unknown. Table and seats apply to this new input. The archive ID is for reference only.",
        )}</p>
      )}
      {recorded && open && status?.fees && (
        <p>
          <b>{tr("无抽水翻后副本", "Unraked postflop copy")}</b>
          {tr(" · 原场景每人前注 ", " · Original ante per player ")}
          {status.fees.ante} bb
          {tr("，无人再下注时抽水 ", ", check-down rake ")}
          {status.fees.rake} bb
          {tr("。研究不计算抽水，原条件保存在双方范围场景。", ". This study does not model rake. Original terms remain in Range scenes.")}
        </p>
      )}
      <p>{sourceSummary(preflopSource)}</p>
    </details>
  );
}
