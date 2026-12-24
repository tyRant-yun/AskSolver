import {
  knowledgeMatches,
  knowledgeReference,
  type TheoryTopic,
} from "../../contracts/research-knowledge.ts";
import type { ResearchReply } from "../../contracts/research.ts";
import type { z } from "zod";

export type KnowledgeCall = (
  name: "theory.lookup" | "theory.search",
  input: unknown,
) => Promise<ResearchReply>;
type Ref = z.infer<typeof knowledgeReference>;

// Deterministic intent routing does not infer facts or judge answer truth.
type Context = {
  focus?: {
    panel: string;
    studyId?: string;
    path?: readonly unknown[];
    seat?: number;
    combo?: string;
  } | null;
  selection?: unknown;
  history?: readonly { question: string; context?: string }[];
  resultJobId?: string;
  jobComparison?: boolean;
};
type Route =
  | { kind: "skip"; reason: "opt-out" | "direct" | "unrelated" }
  | { kind: "explicit" | "reasoning"; topics: TheoryTopic[] };

const explicit =
  /(?:查|检索|查询|参考|依据).{0,12}(?:本地|本机|教学|知识库|理论)|知识库|本地理论|本地教学知识|本机教学参考|理论参考|local knowledge|local theory|teaching reference/i;
const optOut =
  /(?:不查|不检索|不参考)(?:本机|本地|任何)?(?:知识|理论|教学|资料)|(?:不要|不用|不需要|无需)(?:本地|本机)?(?:知识库|理论参考)|(?:不要|别|无需|不用|不必|不需要|禁止).{0,10}(?:检索|查询|查阅|查|参考|引用).{0,12}(?:知识库|本地知识|本机知识|本地教学|本地理论|理论参考|理论)|(?:don't|do not|no need to).{0,15}(?:look up|search|retrieve|consult|cite).{0,15}(?:knowledge|theory|reference)/i;
const onlyNumbers =
  /(?:只|仅)(?:要|看|读|报|给|提供|告诉我|显示|展示).{0,12}(?:数字|数值|数据|频率|EV|权益|结果)|(?:不需要|无需|不用|别|不要)(?:解释|分析|讲解)|(?:numbers|values|data) only|no explanation/i;
const reasons =
  /为什么|为何|为啥|原因|解释|讲解|理解|原理|推导|如何|什么是|是什么意思|区别|有何不同|怎样|怎么|多少.{0,8}(?:机会|样本|观察).{0,8}(?:才|足够|可靠)|怎么(?:理解|判断|保持|做到|选择|调整|分析|算|得出|会|是)|会.{0,10}吗|是否.{0,30}(?:亏|更|合理|安全|剥削|最优|收敛|纯策略|混合)|最优吗|合理吗|安全吗|(?:哪|哪个|哪种).{0,20}(?:更好|更差|更优|合适)|why|explain|how (?:does|would|can|should)|reason|justify/i;
const hypothetical =
  /如果|假设|假如|改成|换成|变成|反事实|能否|能不能|假如|是不是|会不会|what if|suppose|counterfactual/i;
const numericRead =
  /(?:是|有|为)?多少|是多少|多大|什么数值|how (?:much|many)|what is the (?:ev|frequency|value)/i;
const navigation = /切换|打开|调出|展示|带我看|显示|show|display|switch|open/i;
const unrelated =
  /(?:计算|求解|运行).{0,8}(?:速度|性能|太慢|内存|显存)|(?:API|安装|下载|打开软件|切换界面|模型额度|付款|编码|驱动|程序错误|网络连接|权限)/i;
const topics: [TheoryTopic, RegExp][] = [
  [
    "node-lock",
    /锁定|锁频|node.?lock|受限均衡|对手建模|对手模型|过弃|underbluff|overfold|对手类型|小样本|置信区间|观察次数|观察机会|行动机会|多少.{0,4}次机会|零偏差|\+0pp|重算漂移|样本分层|摊牌偏差|策略漂移|Wilson|opponent modeling|对手.{0,8}(?:偏差|倾向|更[多少]|改变)|反事实|controlled lock/i,
  ],
  ["blockers", /阻断|阻挡|花色.{0,8}(?:差异|不同)|后门同花|后门花|blocker/i],
  [
    "mixing",
    /混合|无差异|正概率|纯策略|纯化|频率简化|全频|信息集|遗憾|CFR|平均策略|下注.{0,8}频率|维持.{0,8}频率|不被剥削|不可剥削|(?:大注.{0,18}小注|小注.{0,18}大注)|mixing|indifference|pure strategy/i,
  ],
  [
    "ev",
    /期望|动作EV|可剥削|NashConv|最佳回应|最佳响应|零和|纳什|百分点|\bpp\b|行动价值|收益|亏|收敛|显著性|\bEV\b|exploitability/i,
  ],
  ["pot-odds", /底池赔率|跟注赔率|盈亏平衡|pot odds/i],
  ["defense", /弃牌率|防守率|最低防守|MDF|防守频率|诈唬频率|半诈唬|薄价值/i],
  [
    "realization",
    /权益实现|权益|EQR|equity|realization|公共牌报告|公告牌报告|公牌下一张|发牌概率|合法牌|出张|转移|跨街|后续街|runout/i,
  ],
  [
    "sizing",
    /尺度|下注大小|下注量|未建|大注|小注|SPR|有效筹码|后手|加注到额|bet-to|raise-to|\d+\s*[%％]底池|sizing|bet size/i,
  ],
  [
    "reach",
    /范围|到达|权重|reach|range|位置|组合|分母|行动线|归一化|先行动|BB先|进攻方|单挑|多人桌|翻前最后加注者|\bIP\b|\bOOP\b|\bHU\b|6-max/i,
  ],
];
function matched(question: string) {
  return topics
    .filter(([, pattern]) => pattern.test(question))
    .map(([topic]) => topic);
}
function priorQuestion(context: Context) {
  const last = context.history?.at(-1);
  if (context.selection || !last) return "";
  // The old focus string is only an invalidation hint, never solver evidence.
  // Switching study/path/seat/hand outside chat invalidates inherited intent.
  const stored = last.context
    ?.split("\n")
    .find((line) => line.startsWith("最后定位 "));
  if (stored && context.focus?.studyId) {
    try {
      const old = JSON.parse(stored.slice("最后定位 ".length));
      const now = context.focus;
      if (
        !old ||
        old.studyId !== now.studyId ||
        JSON.stringify(old.path) !== JSON.stringify(now.path) ||
        old.seat !== now.seat ||
        old.combo !== now.combo
      )
        return "";
    } catch {
      return "";
    }
  }
  return last.question;
}
function defaults(panel?: string): TheoryTopic[] {
  if (panel === "ev") return ["ev", "realization"];
  if (panel?.includes("range")) return ["reach", "mixing"];
  if (panel?.includes("report")) return ["reach", "ev"];
  return ["mixing", "ev"];
}
export function knowledgeRoute(question: string, context: Context = {}): Route {
  const q = question.trim();
  if (optOut.test(q) || onlyNumbers.test(q))
    return { kind: "skip", reason: "opt-out" };
  const current = matched(q);
  if (explicit.test(q))
    return { kind: "explicit", topics: current.slice(0, 2) };
  // A read/display request is not a theoretical explanation. A mixed request
  // ("打开这个节点并解释原因") still contains a reasoning clause.
  const reason =
    reasons.test(q) &&
    !(
      navigation.test(q) &&
      !/为什么|为何|原因|解释|分析|原理|why|explain|reason/i.test(q)
    );
  const scenario =
    hypothetical.test(q) &&
    (!numericRead.test(q) ||
      /如果|假如|假设|反事实|what if|suppose|counterfactual/i.test(q)) &&
    (!navigation.test(q) || reason) &&
    /[？?]|呢[。！!]?\s*$|如果|假设|反事实|能否|能不能|假如|是不是|会不会|what if|suppose|counterfactual/i.test(
      q,
    );
  if (!current.length && unrelated.test(q))
    return { kind: "skip", reason: "unrelated" };
  if (!reason && !scenario)
    return {
      kind: "skip",
      reason:
        numericRead.test(q) || navigation.test(q) ? "direct" : "unrelated",
    };
  const prior = priorQuestion(context);
  const preceding = matched(prior);
  const grounded = !!(
    context.focus ||
    context.selection ||
    context.resultJobId
  );
  // Previous user intent supplies the topic, never old solver numbers or old
  // model assertions. Explicitly selected new positions get current defaults.
  const followUp =
    /^(?:那|那么|所以|然后|再|如果|假设|换成|改成|为什么|为何|what if|why|then|and)/i.test(
      q,
    );
  const inherited = followUp && !context.selection ? preceding : [];
  if (!current.length && !grounded && !inherited.length)
    return { kind: "skip", reason: "unrelated" };
  let selected = current.length
    ? current
    : inherited.length
      ? inherited
      : defaults(context.focus?.panel);
  if (
    scenario &&
    /(?:更[宽紧窄]|改变|改用|调整|修改|换.{0,6})(?:的)?(?:翻前)?范围|(?:range).{0,12}(?:wider|tighter|change)/i.test(
      q,
    )
  )
    selected = ["reach", "ev"];
  if (scenario && /(?:100\s*%|全频|纯策略|全选)/i.test(q))
    selected = ["mixing", "ev"];
  if (/底池赔率|跟注赔率|盈亏平衡|pot odds/i.test(q))
    selected = [
      "pot-odds",
      ...(current.includes("defense") ? ["defense" as const] : []),
    ];
  if (/未建|树外尺度|off-tree/i.test(q) && !context.resultJobId)
    selected = ["sizing", ...(current.includes("ev") ? ["ev" as const] : [])];
  if (context.resultJobId && !current.length)
    selected = context.jobComparison ? ["node-lock", "ev"] : ["ev", "mixing"];
  // For short action-EV comparisons, use both action frequency and precision
  // boundaries where appropriate, not all matched words.
  if (selected[0] === "mixing" && !selected.includes("ev"))
    selected = ["mixing", "ev", ...selected.slice(1)];
  return { kind: "reasoning", topics: [...new Set(selected)].slice(0, 2) };
}

export function knowledgeContext(question: string, context: Context = {}) {
  const route = knowledgeRoute(question, context);
  const requested = route.kind !== "skip";
  const refs = new Map<string, Ref>();
  let unavailable = false;
  let incomplete = false;
  function collect(reply: ResearchReply, limit = 6) {
    if (!reply.ok) {
      unavailable = true;
      incomplete = true;
      return;
    }
    const exact = knowledgeReference.safeParse(reply.data);
    const search = knowledgeMatches.safeParse(reply.data);
    const rows = exact.success
      ? [exact.data]
      : search.success
        ? search.data.results
        : [];
    if (!rows.length) incomplete = true;
    for (const r of rows) {
      const identity = r.catalogVersion + "/" + r.id;
      if (refs.size < limit || refs.has(identity)) refs.set(identity, r);
    }
  }
  async function prefetch(call: KnowledgeCall) {
    if (!requested) return;
    const [primary, secondary] = route.topics;
    // Up to three relevant references and no extra model round. The explicit
    // path keeps the exact lookup for compatibility and provenance.
    if (primary) {
      if (route.kind === "explicit")
        collect(await call("theory.lookup", { topic: primary }));
      collect(
        await call("theory.search", {
          topic: primary,
          intent: (context.jobComparison
            ? question + " 零偏差对照"
            : context.selection || matched(question).length
              ? question
              : [priorQuestion(context), question].filter(Boolean).join(" ")
          ).slice(-250),
          limit: secondary ? 2 : 3,
        }),
        secondary ? 2 : 3,
      );
      if (secondary) {
        const specific: Partial<Record<TheoryTopic, string>> = {
          ev: "global-error",
          mixing: "mixed-support",
          sizing: "off-tree-sizing",
          "node-lock": "controlled-lock",
        };
        collect(
          await call("theory.search", {
            topic: secondary,
            ...(specific[secondary]
              ? { query: specific[secondary] }
              : { intent: question.slice(0, 250) }),
            limit: 1,
          }),
          3,
        );
      }
    } else {
      collect(
        await call("theory.search", {
          query: question.trim().slice(0, 100),
          limit: 3,
        }),
      );
    }
  }
  function payload() {
    if (!requested && !refs.size) return undefined;
    return {
      status: refs.size
        ? incomplete
          ? "partial"
          : "retrieved"
        : unavailable
          ? "unavailable"
          : "not-found",
      kind: "teaching-reference-only",
      intent: route.kind,
      missing: incomplete,
      references: [...refs.values()],
      note: "先结合确切的Solver实测和检索到的理论适用条件、边界再形成结论；教学依据和caseRefs只指向公开历史资料，不是当前研究的Solver实测，pendingCaseRefs明确尚缺。只引用实际返回条目；缺失说明未查到。",
    };
  }
  function citationSuffix() {
    if (!refs.size) return "";
    return (
      (incomplete ? "\n\n部分教学依据未取得；不得视为完整核验。" : "") +
      "\n\n本机教学参考（非本档求解实测）：" +
      [...refs.values()]
        .map(
          (r) => `[${r.title}](${r.source.url})（${r.id}@${r.catalogVersion}）`,
        )
        .join("；")
    );
  }
  function disclose(answer: string) {
    if (!requested && !refs.size) return answer;
    if (requested && !refs.size)
      return "本轮未取得本机教学参考，无法按要求提供经本地知识库核实的解释。可改用更具体的检索主题，或只读取当前已核对的数字。";
    const suffix = citationSuffix();
    return answer.slice(0, 16000 - suffix.length) + suffix;
  }
  function withoutCitations(answer: string) {
    const suffix = citationSuffix();
    return suffix && answer.endsWith(suffix)
      ? answer.slice(0, -suffix.length)
      : answer;
  }
  return {
    requested,
    optedOut: route.kind === "skip" && route.reason === "opt-out",
    preference: onlyNumbers.test(question)
      ? "本轮只读已核对数字，不作理论推断。"
      : "本轮不检索本机教学知识；如果用户要求通用理论解释，明确未经本机教学核验。",
    collect,
    prefetch,
    payload,
    disclose,
    withoutCitations,
    blocked: () => requested && !refs.size,
  };
}
