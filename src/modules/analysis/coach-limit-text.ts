import { z } from "zod";
import { lockLimitDetail, lockLimitText } from "../../../contracts/solver/lock-budget.ts";
import { matchesPolicyLimit, policyLimitDetail, type PolicyLimitDetail } from "../../../contracts/solver/policy-evaluation.ts";
import { policyIssueText, policyLimitText } from "./policy-metric-issue.ts";

export const coachLimit = z.object({
  ok: z.literal(false),
  message: z.string(),
  issue: z.string().max(64).optional(),
  valueLimitDetail: policyLimitDetail.optional(),
  limitDetail: lockLimitDetail.optional(),
}).refine(({issue,valueLimitDetail,limitDetail}) =>
  limitDetail ? !issue && !valueLimitDetail :
    !valueLimitDetail || (!!issue && matchesPolicyLimit(issue,valueLimitDetail))
);

export function coachLimitText(fault: z.infer<typeof coachLimit>, en: boolean) {
  if (fault.limitDetail) return lockLimitText(fault.limitDetail,en);
  if (fault.issue) return coachMetricText(fault.issue,en,fault.valueLimitDetail);
  return fault.message;
}

export function coachMetricText(id: string, en: boolean, detail?: PolicyLimitDetail) {
  // The workbench owns the reason strings and quantities. Add guidance for
  // failures whose recovery differs from a transient host shortage.
  const guide:Record<string,[string,string]>={
    VALUE_LIMIT_WORKSPACE:["检查估值预算或另看较小的后续节点。","Check the evaluation budget or inspect a smaller subtree."],
    VALUE_LIMIT_FRONTIER:["请在发牌后单独核对该分支。","Inspect the branch after the deal."],
    VALUE_HOST_SAMPLE_FAILED:["请检查本机资源监测后重试。","Check local resource monitoring before retrying."],
    VALUE_ALLOCATION_FAILED:["可等其他作业结束后重试。","Wait for active jobs to finish and retry."],
  };
  const hint=guide[id]?.[en?1:0];
  const quantity=detail&&matchesPolicyLimit(id,detail)?policyLimitText(detail,en):undefined;
  const end=id==="VALUE_LIMIT_RESULT"
    ? (en?"Missing values are not zero.":"缺值不等于零。")
    : (en?"Strategy remains available. Unverified values are unknown.":"仍可复查原策略，缺值不等于零。");
  return [policyIssueText(id,en),hint,quantity ? quantity+(en?".":"。") : undefined,end].filter(Boolean).join(en?" ":"");
}
