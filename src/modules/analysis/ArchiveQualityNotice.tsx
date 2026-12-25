import type { WorkbenchQuality } from "../../../contracts/study-quality";
import { useProductLocale } from "../../i18n/product-locale";
import "./archive-quality-notice.css";

export function ArchiveQualityNotice({
  quality,
}: {
  quality?: WorkbenchQuality;
}) {
  const { locale } = useProductLocale();
  const en = locale === "en";
  if (quality?.state === "met") return null;
  if (!quality || quality.state === "unknown")
    return (
      <div className="rl-archive-quality" data-quality="unknown" role="status">
        {en
          ? "Solution quality not confirmed · no complete assessment"
          : "求解质量未确认 · 缺少完整评估"}
      </div>
    );
  const reason =
    quality.stop === "time"
      ? en
        ? "Time limit"
        : "训练时间上限"
      : quality.stop === "rounds"
        ? en
          ? "Iteration limit"
          : "迭代上限"
        : quality.stop === "target"
          ? en
            ? "Solver target stop"
            : "求解器目标停止"
          : en
            ? "Stop reason unavailable"
            : "未记录停止原因";
  // Do not round distinct values to the same displayed percentage.
  const places =
    Math.abs(quality.actualPct - quality.targetPct) < 0.001 ? 6 : 3;
  const pct = (n: number) =>
    n > 0 && n < 10 ** -places
      ? n.toPrecision(3) + "%"
      : n.toFixed(places) + "%";
  return (
    <div className="rl-archive-quality" data-quality="unmet" role="status">
      <strong>
        {en ? "Approximate solve · Target not met" : "粗解 · 未达目标"}
      </strong>
      <span>
        Half NashConv {pct(quality.actualPct)}{" "}
        {en ? "(root pot)" : "（根节点底池）"}
      </span>
      <span>
        {en ? "Target" : "目标"} {pct(quality.targetPct)}
      </span>
      <span>
        {reason} ·{" "}
        {quality.basis === "training"
          ? en
            ? "Training score"
            : "训练评估"
          : en
            ? "Physical score"
            : "策略复算"}
      </span>
    </div>
  );
}
