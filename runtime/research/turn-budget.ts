import type { AgentConfig } from "../../contracts/research-agent.ts";
import {
  reasoningBudget,
  reasoningChoices,
} from "../../contracts/provider-reasoning.ts";
import {
  turnBudgetReceipt,
  researchBudgetLimits,
  type TurnBudgetReceipt,
} from "../../contracts/research-budget.ts";

export type StopReason = TurnBudgetReceipt["stop"];
import {meteredUsage,type ReportedUsage} from "../../contracts/research-pricing.ts";
export type Usage = ReportedUsage;
// Deterministic, bounded routing: never spend an extra model call on classifying the request.
export function routeResearch(
  config: AgentConfig,
  question: string,
  fixedReasoning = false,
  modelInterprets = false,
) {
  const profile = config.researchBudget ?? "legacy";
  const effective: keyof typeof researchBudgetLimits =
    profile !== "auto"
      ? profile
      : modelInterprets
        ? "standard"
      : /实验|反事实|重新求解|重算|预检|建树|锁定|node.?lock|controlled|experiment|solve|多步|全部|比较.+比较/iu.test(
            question,
          )
        ? "deep"
        : /为什么|解释|比较|对比|理论|均衡|混合|剥削|归因|阻断|why|compare|explain|theory/iu.test(
              question,
            ) || question.length > 70
          ? "standard"
          : "quick";
  let applied = config.reasoning;
  // Auto may reduce a profile ceiling, never a manual per-turn effort.
  if (
    profile === "auto" &&
    !fixedReasoning &&
    applied &&
    applied !== "none" &&
    applied !== "default" &&
    applied !== "minimal"
  ) {
    const lower =
      effective === "quick"
        ? "low"
        : effective === "standard" && ["max", "xhigh"].includes(applied)
          ? "high"
          : applied;
    if (reasoningChoices(config).includes(lower)) applied = lower;
  }
  return { profile, effective, config: { ...config, reasoning: applied } };
}
const reasonText: Record<StopReason, string> = {
  answer: "模型已返回结论",
  "request-limit": "模型往返预算已到",
  "semantic-limit": "工具调用预算已到",
  "tool-round-limit": "工具往返轮数已到",
  "input-limit": "输入上下文预算已到",
  "public-text-limit": "本机文字显示上限已到",
  "local-limit": "本机读取预算已到",
  "time-limit": "研究时限已到",
  "completion-limit": "生成 token 预算已到",
  "no-progress": "重复读取未产生新证据",
  "provider-incomplete": "模型未给出完整最终答复",
  "provider-error": "模型服务异常或超时",
};
export function turnBudget(
  config: AgentConfig,
  question: string,
  clock = () => performance.now(),
  change?: (text: string) => void,
  fixedReasoning = false,
  small = false,
  modelInterprets = false,
) {
  const start = clock();
  const route = routeResearch(config, question, fixedReasoning, modelInterprets);
  const provider = reasoningBudget(route.config);
  if (small) provider.outputTokens = Math.min(provider.outputTokens, 2048);
  const limit = researchBudgetLimits[route.effective];
  const maxRequests = Math.min(config.maxModelRequests ?? limit.requests, small ? 5 : 24);
  const maxToolRounds = Math.min(config.maxToolRounds ?? maxRequests - 1, maxRequests - 1);
  const maxElapsed = Math.min(limit.elapsed, provider.turnMs);
  const maxCompletion = Math.min(294912, provider.outputTokens * maxRequests);
  // Reserving an actual request and capacity is distinct from asking the model to finish.
  // Give the first verified request room to use its normal provider
  // allowance. Keep at least a third of the turn for the answer, capped at
  // the actual per-call limit. The classic tool loop retains its old split.
  const reserveMs = Math.min(provider.requestMs, Math.floor(maxElapsed / 2),
    modelInterprets ? Math.max(Math.floor(maxElapsed / 3), maxElapsed - provider.requestMs) : maxElapsed);
  const reserveTokens = provider.outputTokens;
  let requests = 0,
    toolRounds = 0,
    semantic = 0,
    local = 0,
    reused = 0,
    omitted = 0,
    rejected = 0,
    charged = 0,
    input = 0,
    completion = 0,
    reasoning = 0;
  let knownInput = true,
    knownCompletion = true,
    knownReasoning = true,
    synthesis = false,
    stop: StopReason = "answer",
    partial = false;
  let localLimit = false,
    beforeCharge = 0,
    pending = false;
  const log: (Usage|undefined)[]=[];
  const operations = new Set<string>();
  const missingEvidence = new Set<string>();
  const providerFinishes: NonNullable<TurnBudgetReceipt["providerFinishes"]> = [];
  const providerStops: NonNullable<TurnBudgetReceipt["providerStops"]> = [];
  let finalOutputTokens: number | undefined;
  const remainingMs = () => Math.max(0, maxElapsed - (clock() - start));
  const remainingTokens = () => Math.max(0, maxCompletion - charged);
  function reason(): StopReason | undefined {
    if (localLimit || local >= limit.local) return "local-limit";
    if (semantic >= limit.semantic) return "semantic-limit";
    if (requests >= maxRequests - 1) return "request-limit";
    if (toolRounds >= maxToolRounds) return "tool-round-limit";
    if (remainingMs() <= reserveMs) return "time-limit";
    if (remainingTokens() <= reserveTokens) return "completion-limit";
  }
  // Once the evidence has been reconciled a teaching request can itself be
  // the final answer. Don't abort it early just to reserve a hypothetical
  // supplement. Request, token and elapsed ceilings remain unchanged.
  function begin(final: boolean, ceiling = provider.outputTokens, canFinish = false) {
    if (pending) throw Error("Budget request already pending");
    if (
      requests >= maxRequests ||
      remainingMs() <= 0 ||
      remainingTokens() <= 0
    )
      return undefined;
    const allowedMs = Math.min(
      provider.requestMs,
      remainingMs() - (final ? 0 : canFinish ? Math.min(1500,reserveMs) : reserveMs),
    );
    const cap = Math.min(
      provider.outputTokens, ceiling,
      remainingTokens() - (final ? 0 : reserveTokens),
    );
    if (allowedMs <= 0 || cap <= 0) return undefined;
    requests++;
    if(final) finalOutputTokens = Math.floor(cap);
    beforeCharge = cap;
    pending = true;
    return { timeoutMs: Math.floor(allowedMs), outputTokens: Math.floor(cap) };
  }
  function finish(usage?: Usage) {
    if (!pending) return;
    pending = false;
    log.push(usage);
    if (usage?.input == null) knownInput = false;
    else input += usage.input;
    if (usage?.completion == null) {
      knownCompletion = false;
      charged += beforeCharge;
    } else {
      completion += usage.completion;
      charged += usage.completion;
    }
    if (usage?.reasoning == null) knownReasoning = false;
    else reasoning += usage.reasoning;
  }
  function discardPending() {
    if (pending) {
      pending = false;
      requests--;
      if(synthesis) finalOutputTokens=undefined;
    }
  }
  function startSynthesis(why: StopReason) {
    if (synthesis) return;
    synthesis = true;
    stop = why;
    change?.("正在整理最终结论 · " + reasonText[why]);
  }
  function localRead(finalVerification = false) {
    // A final identity check after synthesis needs no additional model reserve.
    if (local >= limit.local || remainingMs() <= (finalVerification ? 0 : reserveMs)) {
      localLimit = local >= limit.local;
      return false;
    }
    local++;
    return true;
  }
  function countSemantic() {
    if (semantic >= limit.semantic || remainingMs() <= reserveMs || localLimit)
      return false;
    semantic++;
    return true;
  }
  function fallback(why: StopReason,en=false) {
    partial = true;
    stop = why;
    if(why==="provider-error"){
      const finish=providerFinishes.at(-1);
      const issue=finish==="rate-limit"?["模型服务已限流。请稍后再试","Provider rate limit reached. Try again later"]:
        finish==="auth"?["模型服务拒绝授权。请检查密钥与模型权限","Provider rejected access. Check credentials and model access"]:
        finish==="server"?["模型服务暂时不可用。请稍后再试","Provider unavailable. Try again later"]:
        finish==="protocol"?["回复格式与所选接口不符。请核对协议和模型","Check the model and response format"]:
        ["网络中断或超时，服务商可能已计费","Connection lost or timed out. The provider may have billed the request"];
      return en ? "Partial local result. "+issue[1]+". No automatic retry. "+
        (operations.size?"Review the checked sources. Missing steps remain unresolved.":"No verified results were obtained.")
        : "本机阶段性结果（不是模型结论）。"+issue[0]+"。未自动重试。"+
         (operations.size?"已核实的内容见本轮来源，缺失步骤仍待核对。":"本轮尚无足够的已核验证据。");
    }
    return (
      `本机阶段性结果（不是模型结论）：${reasonText[why]}。` +
      (operations.size
        ? `已取得 ${operations.size} 类核验结果，详见本机证据与来源。`
        : "本轮尚无足够的已核验证据。") +
      "未完成的分析、未执行的求解及未获得的数据不能视为成功；可缩小问题后继续。"
    );
  }
  function receipt(): TurnBudgetReceipt {
    return turnBudgetReceipt.parse({
      profile: route.profile,
      effective: route.effective,
      configuredEffort: config.reasoning ?? "legacy",
      effectiveEffort: route.config.reasoning ?? "legacy",
      limitRequests: maxRequests,
      ...(config.maxOutputTokens === undefined ? {} : {configuredOutputTokens:config.maxOutputTokens}),
      ...(config.maxModelRequests === undefined ? {} : {configuredModelRequests:config.maxModelRequests}),
      ...(config.maxToolRounds === undefined ? {} : {configuredToolRounds:config.maxToolRounds}),
      limitOutputTokens: provider.outputTokens,
      ...(finalOutputTokens===undefined?{}:{finalOutputTokens}),
      limitToolRounds:maxToolRounds,toolRounds,providerFinishes:[...providerFinishes],providerStops:[...providerStops],
      ...(missingEvidence.size?{missingEvidence:[...missingEvidence]}:{}),
      limitSemanticCalls: limit.semantic,
      limitLocalReads: limit.local,
      limitElapsedMs: maxElapsed,
      limitCompletionTokens: maxCompletion,
      providerRequests: requests,
      semanticCalls: semantic,
      localReads: local,
      reusedReads: reused,
      omittedReceipts: omitted,
      ...(rejected ? { rejectedToolAttempts: rejected } : {}),
      elapsedMs: Math.max(0, Math.floor(clock() - start)),
      inputTokens: knownInput&&!pending ? input : null,
      completionTokens: knownCompletion&&!pending ? completion : null,
      reasoningTokens: knownReasoning&&!pending ? reasoning : null,
      ...meteredUsage(pending?[...log,undefined]:log,config.prices),
      chargedCompletionUpperBound: charged+(pending?beforeCharge:0),
      synthesis,
      status: partial ? "partial" : "complete",
      stop,
    });
  }
  return {
    config: route.config,
    remainingMs,
    remainingTokens,
    reason,
    begin,
    finish,
    discardPending,
    startSynthesis,
    canSynthesize:()=>!pending&&!synthesis&&requests<maxRequests&&remainingMs()>0&&remainingTokens()>0,
    localRead,
    countSemantic,
    countToolRound(){
      if(synthesis || toolRounds>=maxToolRounds) return false;
      toolRounds++;
      return true;
    },
    providerFinish(kind: NonNullable<TurnBudgetReceipt["providerFinishes"]>[number],rawStop?:unknown){
      if(providerFinishes.length<maxRequests){providerFinishes.push(kind);const known=["stop","completed","tool_calls","length","incomplete","content_filter","error"] as const;providerStops.push(rawStop==null?"unknown":known.includes(rawStop as typeof known[number])?rawStop as typeof known[number]:"other");}
    },
    traceOmitted() {
      omitted++;
    },
    rejectedAttempt() {
      rejected++;
    },
    reused() {
      reused++;
    },
    verified(name: string) {
      operations.add(name);
    },
    fallback,
    // Evidence coverage is separate from the provider's actual stop reason.
    markIncomplete(why?:StopReason){partial=true;if(why)stop=why;},
    noteMissing(code:string){if(missingEvidence.size<16)missingEvidence.add(/^[A-Z_]{1,48}$/.test(code)?code:"RESEARCH_FAILED");},
    receipt,
    get hasVerified() {
      return operations.size > 0;
    },
    get synthesis() {
      return synthesis;
    },
    get stop() {
      return stop;
    },
    get requests() {
      return requests;
    },
  };
}
export type TurnBudget = ReturnType<typeof turnBudget>;
