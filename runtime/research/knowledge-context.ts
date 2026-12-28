import {
  knowledgeMatches,
  knowledgeReference,
  type TheoryTopic,
} from "../../contracts/research-knowledge.ts";
import type { ResearchReply } from "../../contracts/research.ts";
import type { z } from "zod";
import {boundPublicAnswer} from "./final-answer.ts";

export type KnowledgeCall = (
  name: "theory.lookup" | "theory.search",
  input: unknown,
) => Promise<ResearchReply>;
type Ref = z.infer<typeof knowledgeReference>;

// Deterministic intent routing does not infer facts or judge answer truth.
type Context = {
  uiLocale?: "en" | "zh-CN";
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
  /** True only from authenticated service result, never the requested focus. */
  verifiedSolver?: boolean;
};
type Route =
  | {
      kind: "skip";
      reason: "opt-out" | "direct" | "unrelated" | "ambiguous-unit";
      clarification?: string;
    }
  | { kind: "explicit" | "reasoning"; topics: TheoryTopic[] };

const explicit =
  /(?:查|检索|查询|参考|依据).{0,12}(?:本地|本机|教学|知识库|理论)|知识库|本地理论|本地教学知识|本机教学参考|理论参考|local knowledge|local theory|teaching reference/i;
const optOut =
  /(?:不查|不检索|不参考)(?:本机|本地|任何)?(?:知识|理论|教学|资料)|(?:不要|不用|不需要|无需)(?:本地|本机)?(?:知识库|理论参考)|(?:不要|别|无需|不用|不必|不需要|禁止).{0,10}(?:检索|查询|查阅|查|参考|引用).{0,12}(?:知识库|本地知识|本机知识|本地教学|本地理论|理论参考|理论)|(?:don't|do not|no need to).{0,15}(?:look up|search|retrieve|consult|cite).{0,15}(?:knowledge|theory|reference)/i;
const onlyNumbers =
  /(?<!不是|并非)(?:只|仅)(?:要|看|读|报|给|提供|告诉我|显示|展示)[^？?。！!]{0,12}(?:数字|数值|数据|频率|EV|权益|结果)|(?:不需要|无需|不用|别|不要)(?:解释|分析|讲解)|(?:numbers|values|data) only|no explanation/i;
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
  ["blockers", /阻断|阻挡|花色.{0,8}(?:差异|不同)|后门同花|后门花|blocker|backdoor flush|frontdoor flush|nut blocker/i],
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
    /权益实现|权益|EQR|equity|realization|公共牌报告|公告牌报告|公牌下一张|发牌概率|合法牌|出张|转移|跨街|后续街|runout|equity realization|direct draw|backdoor draw|flop origin|future street/i,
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
function priorQuestion(context: Context, last = context.history?.at(-1)) {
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
// Percent of pot is an amount; an action percentage is a probability;
// percentage points change a probability. The numeric value itself says
// nothing about its unit (100% pot is not a pure policy).
type PercentUnit = "pot" | "frequency" | "points";
const percent = /\d+(?:[.,]\d+)?\s*(?:[%％]|percent\b)/i;
const points = /百分点|\bpp\b|\d\s*pp\b|percentage[ -]points?/i;
const potAmount =
  /\d+(?:[.,]\d+)?\s*(?:[%％]|percent\b)\s*(?:的\s*)?(?:根?底池|根池|pot\b|of\s+(?:the\s+)?pot\b)|(?:下注尺度|下注大小|下注额|下注金额|bet size|sizing)\s*(?:为|到|改成|换成|调整为|是|to|of|at)?\s*\d+(?:[.,]\d+)?\s*(?:[%％]|percent\b)/i;
const frequencyAmount =
  /(?:频率|概率|弃牌率|跟注率|下注率|加注率|防守率|frequency|probability|action mix|fold rate|call rate|bet rate)\s*(?:为|到|改成|换成|调整为|是|提高到|降到|to|of|at|is)?\s*\d+(?:[.,]\d+)?\s*(?:[%％]|percent\b)|\d+(?:[.,]\d+)?\s*(?:[%％]|percent\b)\s*(?:的?频率|的?概率|都|总是|始终|选择|选小注|选大注|of\s+(?:the\s+)?time|frequency|probability)|全频|纯策略|纯化|pure strategy|always (?:bet|call|check|fold|raise)/i;
// Unlike bets and raises, these actions have no selectable size. Require
// an action boundary so e.g. "50%跟注金额" is not treated as a policy.
const passiveAction = new RegExp(
  percent.source + String.raw`\s*(?:弃牌|跟注|过牌)(?=$|[\s，,、。！？!?；;）)]|呢|吗)`,
  "i",
);
const lockInstruction = /node.?lock|锁定|锁频/i;
// The denominator may come before the percentage ("窗口起始底池的1%").
const potFirst = new RegExp(String.raw`底池\s*的\s*` + percent.source, "i");
const labelledAmounts = new RegExp(
  [passiveAction, potAmount, potFirst, frequencyAmount].map((p) => p.source).join("|"),
  "gi",
);
function unresolvedActionPercent(q: string) {
  if (!passiveAction.test(q)) return;
  // Only locally labelled numbers are accounted for. Neither a different
  // number's unit nor a previous turn can qualify the remaining percentage.
  const rest = q.replace(labelledAmounts, " ");
  const missing = percent.exec(rest);
  if (!missing) return;
  if (/目标\s*(?:是|为)?\s*$/.test(rest.slice(0, missing.index)) && lockInstruction.test(q))
    return `请确认“目标${missing[0]}”是否指收敛目标（半 NashConv 占根底池的比例）？`;
  return `“${missing[0]}”是下注金额占底池的比例、动作频率，还是整体频率的百分点变动？请明确分母。`;
}
const sizeSubject =
  /尺度|下注大小|下注金额|底池比例|\bsizing\b|bet size|pot size|pot fraction/i;
const frequencySubject =
  /混合|无差异|正概率|纯策略|纯化|频率简化|全频|(?:行动|下注|跟注|弃牌|小注|大注|策略|组合)?频率|动作概率|弃牌率|跟注率|下注率|加注率|防守率|fold rate|call rate|bet rate|mixing|indifference|action (?:probability|frequency)|frequency|of the time|pure strategy/i;
function percentUnits(q: string, subjectOnly = false): PercentUnit[] {
  const units: PercentUnit[] = [];
  if (points.test(q)) units.push("points");
  if (potAmount.test(q)) units.push("pot");
  if (
    (frequencyAmount.test(q) || passiveAction.test(q)) &&
    !units.includes("points")
  )
    units.push("frequency");
  // A named subject can disambiguate a number even when not adjacent.
  // Do not infer the unit of an output question from its input amount:
  // "100% pot, what is frequency?" still explicitly changes the bet size.
  if (!units.length && (subjectOnly || percent.test(q))) {
    if (sizeSubject.test(q)) units.push("pot");
    if (frequencySubject.test(q)) units.push("frequency");
  }
  return units;
}
function previousPercentUnit(context: Context): PercentUnit | undefined {
  for (const turn of [...(context.history ?? [])].reverse()) {
    const q = priorQuestion(context, turn);
    if (!q || unresolvedActionPercent(q)) return undefined;
    const units = percentUnits(q, true);
    if (units.length) return units.length === 1 ? units[0] : undefined;
    // Continue only through a bare follow-up, not a topic change.
    if (
      !/^(?:那|那么|所以|然后|再|如果|假设|换成|改成|为什么|为何|what if|why|then|and|\d)/i.test(
        q,
      ) ||
      matched(q).some((topic) => topic !== "ev")
    )
      return undefined;
    if (
      !percent.test(q) &&
      !/^(?:那|那么|所以)?\s*(?:为什么|为何|why|then)[？?]?$/i.test(q)
    )
      return undefined;
  }
}
function unitTopics(
  units: PercentUnit[],
  q: string,
  prior: string,
  current: TheoryTopic[],
): TheoryTopic[] {
  if (passiveAction.test(q) && lockInstruction.test(q))
    return ["node-lock", "ev"];
  if (units.length > 1) {
    return [
      ...new Set(
        units.map((unit) =>
          unit === "pot"
            ? ("sizing" as const)
            : unit === "frequency"
              ? ("mixing" as const)
              : ("node-lock" as const),
        ),
      ),
    ].slice(0, 2);
  }
  if (units[0] === "pot")
    return ["sizing", ...(current.includes("ev") ? ["ev" as const] : [])];
  if (units[0] === "frequency") {
    const context = q + " " + prior;
    if (
      /总频率|总体|整体|对手.{0,8}(?:弃牌率|跟注率|下注率|加注率)|aggregate|opponent.{0,12}(?:fold rate|call rate|frequency)/i.test(
        context,
      ) &&
      !/单手|这个组合|该组合|每手|specific combo|individual hand/i.test(context)
    )
      return ["node-lock", "ev"];
    return ["mixing", "ev"];
  }
  if (units[0] === "points") {
    const context = q + " " + prior;
    if (
      /单手|这个组合|该组合|每手|specific combo|individual hand/i.test(context)
    )
      return ["mixing", "ev"];
    if (
      /总频率|总体|整体|范围|对手|弃牌率|锁定|零偏差|同窗|重算|原档|aggregate|opponent|fold rate|node.?lock|zero.delta/i.test(
        context,
      )
    )
      return ["node-lock", "ev"];
    return ["ev"];
  }
  return [];
}
// Spoken puzzles often include a request to open the evidence, without “why”.
function pokerPuzzle(q: string): TheoryTopic[] {
  if (
    /权益|胜率|赔率|equity|pot odds/i.test(q) &&
    /跟|弃|接|扔|满池|摊牌|call|fold|showdown/i.test(q) &&
    /明明|还要|却|反而|不是只|不就|怎么|为啥|为什么|为何|够了|why|even though|still/i.test(q)
  ) return ["realization", "pot-odds"];
  if (
    /反倒|反而|明明|却|why|stronger/i.test(q) &&
    /更大|比.{1,8}大|更强|牌力|stronger|higher/i.test(q) &&
    /跟|接|抓诈|弃|call|fold|bluff.?catch/i.test(q)
  ) return ["blockers", "realization"];
  if (/哪些|哪种|怎么选|which/i.test(q) && /没成对|没中|听牌|诈唬|bluff|unpaired|draw/i.test(q) &&
      /第二枪|满池|下注|开火|bet|barrel/i.test(q)) return ["defense", "realization"];
  if (/怎么防|怎么守|凭什么接|how.{0,10}defend/i.test(q) &&
      /满池|范围|下注|range|bet/i.test(q)) return ["defense", "pot-odds"];
  if (/过牌.{0,14}(?:靠什么|怎么|还能).{0,8}(?:赚|盈利|摊牌)|how.{0,16}check.{0,10}profit/i.test(q))
    return ["realization", "ev"];
  return [];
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
  const clarification = unresolvedActionPercent(q);
  if (clarification && (explicit.test(q) || lockInstruction.test(q)))
    return { kind: "skip", reason: "ambiguous-unit", clarification };
  const prior = priorQuestion(context);
  const units = percentUnits(q);
  const inheritedUnit =
    !units.length && percent.test(q) ? previousPercentUnit(context) : undefined;
  const resolvedUnits = units.length
    ? units
    : inheritedUnit
      ? [inheritedUnit]
      : [];
  const unitSelection = unitTopics(resolvedUnits, q, prior, current);
  if (explicit.test(q)) {
    if (percent.test(q) && !resolvedUnits.length)
      return { kind: "skip", reason: "ambiguous-unit" };
    return {
      kind: "explicit",
      topics: (unitSelection.length ? unitSelection : current).slice(0, 2),
    };
  }
  // A read/display request is not a theoretical explanation. A mixed request
  // ("打开这个节点并解释原因") still contains a reasoning clause.
  const puzzle = pokerPuzzle(q);
  const reason = puzzle.length > 0 || (
    reasons.test(q) &&
    !(
      navigation.test(q) &&
      !/为什么|为何|原因|解释|分析|原理|why|explain|reason/i.test(q)
    ));
  const scenario =
    (hypothetical.test(q) ||
      (percent.test(q) &&
        /^(?:那|那么|再|然后|then|and)?\s*\d+(?:[.,]\d+)?\s*(?:[%％]|percent)/i.test(
          q,
        ))) &&
    (!numericRead.test(q) ||
      /如果|假如|假设|换成|改成|反事实|what if|suppose|counterfactual/i.test(
        q,
      )) &&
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
  if (scenario && clarification)
    return { kind: "skip", reason: "ambiguous-unit", clarification };
  if (scenario && percent.test(q) && !resolvedUnits.length)
    return { kind: "skip", reason: "ambiguous-unit" };
  if (puzzle.length && !scenario && !unitSelection.length && !clarification)
    return { kind: "reasoning", topics: puzzle };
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
  if (
    !current.length &&
    !grounded &&
    !inherited.length &&
    !unitSelection.length
  )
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
  if (unitSelection.length) selected = unitSelection;
  if (/底池赔率|跟注赔率|盈亏平衡|pot odds/i.test(q))
    selected = [
      "pot-odds",
      ...(current.includes("defense") ? ["defense" as const] : []),
    ];
  if (/未建|树外尺度|off-tree/i.test(q) && !context.resultJobId)
    selected = ["sizing", ...(current.includes("ev") ? ["ev" as const] : [])];
  if (context.resultJobId && !current.length && !unitSelection.length)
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
          ...(primary === "ev" && points.test(question)
            ? { query: "percent-denominator" }
            : {
                intent: (context.jobComparison
                  ? question + " 零偏差对照"
                  : context.selection || matched(question).length
                    ? question
                    : [priorQuestion(context), question]
                        .filter(Boolean)
                        .join(" ")
                ).slice(-250),
              }),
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
            ...(secondary === "ev" && points.test(question)
              ? { query: "percent-denominator" }
              : specific[secondary]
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
  const en = context.uiLocale === "en";
  function citationSuffix() {
    if (!refs.size) return "";
    if(en) return (
      (incomplete ? "\n\nSome teaching references are unavailable." : "") +
      "\n\nLocal teaching references (separate from this study’s solver results) · " +
      [...refs.values()].map(r =>
        `[${r.details?.titleEn ?? r.id}](${r.source.url}) (${r.id}@${r.catalogVersion})`
      ).join(" · ")
    );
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
  function disclose(answer: string,onTruncated?:()=>void) {
    const bounded=(suffix="")=>{const result=boundPublicAnswer(answer,!/\p{Script=Han}/u.test(question),suffix);if(result.truncated)onTruncated?.();return result.text;};
    if (!requested && !refs.size) return bounded();
    if (requested && !refs.size && route.kind==="reasoning" && context.verifiedSolver) {
      const note=!en && /\p{Script=Han}/u.test(question)? "\n\n本地教学参考暂不可用；这里只陈述核实过的求解器事实，解释未得到资料支持。":"\n\nLocal teaching references are unavailable. The checked solver facts are separate from any unverified explanation.";
      return bounded(note);
    }
    if (requested && !refs.size)
      return en ? "Local teaching references were unavailable. Try a more specific topic or ask for the verified figures alone." :
        "本轮未取得本机教学参考，无法按要求提供经本地知识库核实的解释。可改用更具体的检索主题，或只读取当前已核对的数字。";
    const suffix = citationSuffix();
    return bounded(suffix);
  }
  function withoutCitations(answer: string) {
    const suffix = citationSuffix();
    return suffix && answer.endsWith(suffix)
      ? answer.slice(0, -suffix.length)
      : answer;
  }
  return {
    requested,
    clarification:
      route.kind === "skip" && route.reason === "ambiguous-unit"
        ? route.clarification ?? (
          /花色|[黑红]桃|方[块片]|梅花|[♠♥♦♣]/.test(question) &&
          /[大小]注/.test(question) && !lockInstruction.test(question)
          ? "你说的是换花色后，选这个下注尺度的次数变了，还是想改下注金额？如果是次数，我会按行动频率比较。"
          : /\p{Script=Han}/u.test(question)
          ? "这里的百分比是下注金额占底池的比例、某个动作的选择频率，还是整体频率的百分点变动？请明确分母后再分析。"
          : "Does this percentage mean bet size as a fraction of the pot, action probability, or an aggregate frequency change in percentage points? Please specify the unit.")
        : undefined,
    optedOut: route.kind === "skip" && route.reason === "opt-out",
    preference: onlyNumbers.test(question)
      ? "本轮只读已核对数字，不作理论推断。"
      : "本轮不检索本机教学知识；如果用户要求通用理论解释，明确未经本机教学核验。",
    collect,
    prefetch,
    payload,
    disclose,
    withoutCitations,
    blocked: () => requested && !refs.size && !(route.kind==="reasoning"&&context.verifiedSolver),
  };
}
