import {
  researchValueReason,
  type ResearchReply,
} from "../../contracts/research.ts";
import { policyFailureDetail } from "../engines/policy-hybrid-reader.ts";
import { coachMetricText } from "../../src/modules/analysis/coach-limit-text.ts";
import { policyLimitDetail, matchesPolicyLimit, type PolicyLimitDetail } from "../../contracts/solver/policy-evaluation.ts";

const simple = new Set([
  "BUSY",
  "POLICY_VALUE_TIMEOUT",
  "POLICY_VALUE_CANCELLED",
  "POLICY_VALUE_EVICTED",
  "POLICY_EQUITY_INCOMPLETE",
]);
type Failure = Extract<ResearchReply, { ok: false }>;

// Map only errors from the authenticated reader. A thrown string or an arbitrary
// "reason" property is not a worker receipt. Avoid returning err.message.
export function readerFailure(error: unknown): Failure | undefined {
  if (
    !(error instanceof Error) ||
    !("code" in error) ||
    typeof error.code !== "string"
  )
    return;
  const code = error.code;
  if (code === "POLICY_VALUE_IDENTITY")
    return { ok: false, code, message: "求值来源核对失败，请重新选择原研究。" };
  if (simple.has(code) && code !== "BUSY")
    return { ok: false, code, message: coachMetricText(code, false) };
  if (
    code !== "POLICY_VALUE_RESOURCE_LIMIT" &&
    code !== "POLICY_VALUE_UNAVAILABLE" &&
    code !== "POLICY_EQUITY_UNAVAILABLE"
  )
    return;
  const raw = policyFailureDetail(error);
  const reason =
    researchValueReason.safeParse("reason" in raw ? raw.reason : undefined)
      .data ??
    (code === "POLICY_VALUE_RESOURCE_LIMIT"
      ? "VALUE_RESOURCE_LIMIT"
      : undefined);
  // The worker has already checked the limit against the request lane.
  const parsed = policyLimitDetail.safeParse("limitDetail" in raw ? raw.limitDetail : undefined);
  const detail = parsed.success && reason && matchesPolicyLimit(reason,parsed.data)
    ? parsed.data : undefined;
  return {
    ok: false,
    code,
    ...(reason ? { reason } : {}),
    ...(detail ? { valueLimitDetail: detail } : {}),
    message: reason
      ? coachMetricText(reason, false, detail)
      : code === "POLICY_EQUITY_UNAVAILABLE"
        ? "当前档案无法独立读取权益。"
        : "当前档案估值不可用，仍可浏览策略。",
  };
}
export function numericReaderCode(f: Failure) {
  if (f.code === "POLICY_VALUE_IDENTITY") return "NUMERIC_IDENTITY_UNVERIFIED";
  if (
    f.code === "POLICY_VALUE_RESOURCE_LIMIT" ||
    f.code === "POLICY_VALUE_UNAVAILABLE" ||
    f.code === "POLICY_EQUITY_UNAVAILABLE"
  ) {
    const reason = researchValueReason.safeParse(f.reason);
    if (reason.success) return "NUMERIC_" + reason.data;
  }
  if (simple.has(f.code)) return "NUMERIC_" + f.code;
}
export function numericReaderMessage(code: string, en: boolean, detail?: PolicyLimitDetail) {
  if (!code.startsWith("NUMERIC_")) return;
  const id = code.slice(8);
  if (!simple.has(id) && !researchValueReason.safeParse(id).success) return;
  return coachMetricText(id, en, detail);
}
