import { useState } from "react";
import { gameCall } from "../play/client";
import type { ReviewReport, RangeProfile, ReviewTarget } from "../play/review";
/** Explicit analysis controls; selecting a record never invokes these mutations. */
export function HandReportActions({
  handId,
  decision,
  report,
  onRefresh,
}: {
  handId: string;
  decision: number;
  report: ReviewReport;
  onRefresh: () => void;
}) {
  const [profile, setProfile] = useState<RangeProfile>(report.profile),
    [target, setTarget] = useState<ReviewTarget>(report.target ?? "reference"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const historical = report.previousReports?.some(
      (r) => r.reportId === report.reportId,
    ),
    running = ["queued", "running"].includes(report.status);
  async function change(cancel: boolean) {
    setBusy(true);
    setError("");
    try {
      if (cancel) await gameCall("game_review_cancel", { handId });
      else
        await gameCall("game_review_retry", {
          handId,
          decision,
          profile,
          target,
        });
      onRefresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="study-report-actions">
      <label>
        范围先验
        <select
          value={profile}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "tight" || v === "standard" || v === "wide")
              setProfile(v);
          }}
        >
          <option value="tight">紧</option>
          <option value="standard">标准</option>
          <option value="wide">宽</option>
        </select>
      </label>
      <label>
        分析目标
        <select
          value={target}
          onChange={(e) => {
            if (e.target.value === "bot" || e.target.value === "reference")
              setTarget(e.target.value);
          }}
        >
          <option value="bot">实际Bot条件范围</option>
          <option value="reference">独立参考假设</option>
        </select>
      </label>
      <button
        disabled={busy || historical || running}
        onClick={() => void change(false)}
      >
        分析此决定
      </button>
      {running && (
        <button disabled={busy || historical} onClick={() => void change(true)}>
          取消后台分析
        </button>
      )}
      <button disabled={busy} onClick={onRefresh}>
        读取当前报告
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
