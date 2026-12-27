import { matchesPolicyLimit, policyLimitDetail, type PolicyLimitDetail } from "../../../contracts/solver/policy-evaluation";

// A limit can concern cells, buffers, the host, or result size. Do not infer
// an allocation failure from a generic rejection, or display raw worker text.
const limits = {
  VALUE_RESOURCE_LIMIT: ["估值资源受限，当前引擎未提供具体限制。", "Evaluation resource limit reached. No specific limit was reported."],
  VALUE_LIMIT_WORKSPACE: ["估值所需的工作空间超过配置预算。", "The evaluation workspace exceeds the configured budget."],
  VALUE_LIMIT_GROUP_CELLS: ["单组计算量超过上限。请进入下游决策或发牌后的节点查看局部估值。", "One group exceeds the work limit. Open a deeper decision or a later street to evaluate its subtree."],
  VALUE_LIMIT_ATTRIBUTION_NODES: ["EV 构成所需节点超过上限。请打开后续决策或河牌节点重试。", "EV breakdown exceeds the node limit. Open a later decision or river and retry."],
  VALUE_LIMIT_TOTAL_CELLS: ["总计算量超过上限。请选择发牌后的节点单独计算。", "The total exceeds the limit. Choose a node after the deal to evaluate it separately."],
  VALUE_LIMIT_FRONTIER: ["前沿数据超出可用容量。", "Frontier data exceeds the available capacity."],
  VALUE_LIMIT_HOST: ["主机可用物理内存或提交余量低于估算需求。释放内存后可重试。", "Available memory or commit headroom is below the estimate. Free memory and retry."],
  VALUE_LIMIT_RESULT: ["两席结果超出输出大小上限。仍可读取策略和单独可用的权益。", "Both seats exceed the output limit. Strategy and separately available equity remain accessible."],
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
  POLICY_EV_INCOMPLETE: ["正权重组合缺少 EV 或行动 EV，请重试。", "EV or action EV is missing for a positive-weight hand. Retry EV."],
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

export class PolicyMetricFailure extends Error {
  readonly limitDetail?: PolicyLimitDetail;
  constructor(body: unknown) {
    super(policyMetricIssue(body));
    if (body && typeof body==="object" && "limitDetail" in body) {
      const detail=policyLimitDetail.safeParse(body.limitDetail);
      if (detail.success && matchesPolicyLimit(this.message,detail.data)) this.limitDetail=detail.data;
    }
  }
}

export function fixedPolicyLimit(code?: string | null) {
  return code==="VALUE_LIMIT_ATTRIBUTION_NODES" || code==="VALUE_LIMIT_GROUP_CELLS" || code==="VALUE_LIMIT_TOTAL_CELLS" ||
    code==="VALUE_LIMIT_RESULT" || code==="VALUE_LIMIT_FRONTIER";
}

export function policyLimitText(detail: PolicyLimitDetail | undefined, en: boolean) {
  if (!detail) return "";
  const stage={
    "flop-total":["整个翻牌树","Whole flop tree"],"flop-trunk":["翻牌主干","Flop trunk"],
    "turn-bank":["转牌组","Turn bank"],turn:["转牌","Turn"],river:["河牌","River"],
    workspace:["工作区","Workspace"],equity:["权益","Equity"],frontier:["前沿","Frontier"],
    attribution:["EV 构成","EV breakdown"],result:["结果","Result"],local:["局部","Subtree"],
  }[detail.stage][en?1:0];
  const group=detail.unit!=="nodes"&&detail.group?(en?" · group ":" · 第 ")+detail.group+(en?"":" 组"):"";
  const qty=(n:number)=>n.toLocaleString(en?"en-US":"zh-CN")+
    (detail.unit==="bytes"?" B":detail.unit==="nodes"?(en?" nodes":" 个节点"):en?" cells":" 单元");
  const approx=detail.unit!=="bytes"&&detail.partial?(en?"at least ":"至少 "):"";
  const estimate=en?"needs "+approx+qty(detail.required)+", limit "+qty(detail.limit):
    "需要"+approx+qty(detail.required)+"，上限 "+qty(detail.limit);
  return stage+group+" · "+estimate;
}

export function policyIssueText(code: string | null | undefined, en: boolean) {
  const labels: Readonly<Record<string, readonly [string, string]>> = issues;
  if (code && Object.hasOwn(labels, code)) return labels[code][en ? 1 : 0];
  return en ? "Unavailable. Strategy remains usable." : "估值暂不可用，仍可浏览策略。";
}
