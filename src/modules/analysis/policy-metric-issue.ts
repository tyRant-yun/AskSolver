// A limit can concern cells, buffers, the host, or result size. Do not infer
// an allocation failure from a generic rejection, or display raw worker text.
const limits = {
  VALUE_RESOURCE_LIMIT: ["估值资源受限，当前引擎未提供具体限制。", "Evaluation resource limit reached. No specific limit was reported."],
  VALUE_LIMIT_WORKSPACE: ["估值所需的工作空间超过配置预算。", "The evaluation workspace exceeds the configured budget."],
  VALUE_LIMIT_GROUP_CELLS: ["单组计算量超过上限。", "A single group exceeds the computation limit."],
  VALUE_LIMIT_TOTAL_CELLS: ["总计算量超过上限。", "The total computation exceeds the limit."],
  VALUE_LIMIT_FRONTIER: ["前沿数据超出可用容量。", "Frontier data exceeds the available capacity."],
  VALUE_LIMIT_HOST: ["主机可用物理内存或提交余量低于估算需求。", "Available physical memory or commit headroom is below the estimate."],
  VALUE_LIMIT_RESULT: ["两席结果超出输出大小上限。", "The two players’ results exceed the output size limit."],
  VALUE_ALLOCATION_FAILED: ["估值时内存分配失败。", "Memory allocation failed during evaluation."],
} as const;
const failures = {
  VALUE_HOST_SAMPLE_FAILED: ["未能读取主机资源余量。", "The host resource check failed."],
  VALUE_READ_FAILED: ["读取估值结果失败。", "Could not read evaluation results."],
} as const;
const issues = {
  ...limits, ...failures,
  BUSY: ["估值队列正忙，请稍后重试。", "The evaluator is busy. Try again shortly."],
  POLICY_VALUE_EVICTED: ["估值缓存已清理，请重新计算。", "The cached result was evicted. Recompute to continue."],
  POLICY_VALUE_CANCELLED: ["估值已取消。", "Evaluation cancelled."],
  POLICY_VALUE_TIMEOUT: ["估值超时。", "Evaluation timed out."],
  POLICY_EQUITY_INCOMPLETE: ["正权重组合缺少逐手权益，请重试。", "Equity is missing for positive-weight hands. Retry EQ."],
} as const;

export function policyMetricIssue(body: unknown): string {
  if (!body || typeof body !== "object" || !("code" in body)) return "ARCHIVE_VALUE_UNAVAILABLE";
  const {code} = body;
  const reason = "reason" in body && typeof body.reason === "string" ? body.reason : "";
  if (code === "POLICY_VALUE_RESOURCE_LIMIT")
    return Object.hasOwn(limits, reason) ? reason : "VALUE_RESOURCE_LIMIT";
  if (code === "POLICY_VALUE_UNAVAILABLE" || code === "POLICY_EQUITY_UNAVAILABLE")
    return Object.hasOwn(failures, reason) ? reason : "ARCHIVE_VALUE_UNAVAILABLE";
  if (code === "BUSY" || code === "POLICY_VALUE_EVICTED" || code === "POLICY_VALUE_TIMEOUT" || code === "POLICY_VALUE_CANCELLED")
    return code;
  return "ARCHIVE_VALUE_UNAVAILABLE";
}

export function policyIssueText(code: string | null | undefined, en: boolean) {
  const labels: Readonly<Record<string, readonly [string, string]>> = issues;
  if (code && Object.hasOwn(labels, code)) return labels[code][en ? 1 : 0];
  return en ? "Unavailable. Strategy remains usable." : "估值暂不可用，仍可浏览策略。";
}
