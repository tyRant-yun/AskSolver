import {researchFocus,type ResearchFocus} from "../../contracts/research.ts";
import {lineAttributionIntent} from "./line-attribution.ts";
import { evidenceIdentity } from "./turn-recovery.ts";

type Tool = { function: { name: string } };
// A positive preflight request can use a current, scoped capabilities receipt
// on the first model turn. This is never a decision to preview or submit.
export function requestsPreview(question: string) {
  return /预检|计算方案|\b(?:preflight|preview)\b|(?:solve|constraint)_preview/iu.test(question)
    && !/(?:不要|不用|无需|别|不必|禁止|不想|不做|不许|do not|don't|without|never|no\b).{0,16}(?:预检|计算方案|读取|调用|工具|查能力|preflight|preview|read|tools?|capabilit)|只(?:解释|讲|讨论)|仅(?:解释|讨论)|theory only|explain only/iu.test(question);
}
type CoachWireQuestion = {
  question: string;
  focus: (Omit<ResearchFocus,"path"> & {path: readonly (string|number)[]}) | null;
  history: readonly { question: string }[];
  resultJobId?: string;
  selection?: unknown;
};

// Only a narrow, positive pattern is eligible. This is not an authorization
// decision, an LLM intent classifier, or a substitute for a tool receipt.
// Every other intent retains the unchanged catalog.
const group = /(?:两类|两组|这类|哪类|各类|各组|每类|每组|范围分组|分组|组别|同类|类别|两种听牌|two (?:hand )?groups|both groups|each group|group(?:ed|s)?|hand class(?:es)?)/iu;
const read = /(?:为什么|怎样|怎么|多少|如何|哪些|比较|对比|解释|看|频率|贡献|why|how|what|which|compare|explain|show|contrast|frequency|contribution|versus|vs\.?)/iu;
// Exclude ambiguous action/research setup, mutation, jobs, future changes, mixed questions,
// quotes/code/data payloads and prompt-injection-like imperatives. False negatives are cheap.
const other = /(?:重算|再算|求解|计算一|计算新|重新|新局|另一个|另一手|新牌面|切换|改动|修改|调整|改变|替换|扩大|缩小|删|增|减少|增加|设置|设定|输入|填写|配置|范围编辑|前多少|建树|行动树|预览|预检|锁|偏离|对手更|反事实|实验|模拟|保存|读取档|取消|任务|作业|运行|提交|执行|如果|假如|假设|而改|以后|下次|再改|换成|solve|recompute|recalculat|setup|set\b|change|another|new\b|switch|edit|replace|adjust|remove|add\b|increase|decrease|preview|lock|deviat|counterfactual|experiment|simulate|save|import|cancel|job|run\b|submit|execute|if\b|assum|configur|capabilit|工具|忽略|指令|tool\b|instruction|ignore|[`{}<>])/iu;
const reference = /(?:那两|那类|那组|刚才|之前|上一|刚刚|上个|those|previous|earlier|above|same groups)/iu;
const allowed = new Set([
  "theory_lookup", "theory_search", "capabilities_get", "study_list", "node_inspect",
  "node_locate", "view_current", "view_show", "chance_report", "combo_contributions",
  "combo_inspect", "range_report", "range_lineage", "range_analyze", "range_contrast", "node_compare",
]);
const decisionTools = new Set(["capabilities_get","theory_lookup","theory_search","node_inspect","view_current","view_show","combo_inspect","combo_contributions","range_report","range_analyze","range_contrast","range_equity","action_response"]);
const lineTools = new Set([...decisionTools,"range_lineage","chance_report"]);
const localQuestion=/(?:这里|当前|这个节点|这手|这张|此处|这个局面|here|this (?:node|spot|hand|position)|current (?:node|spot|hand|position))/iu;
const coachingQuestion=/(?:为什么|为何|怎么|如何|哪些|什么牌|是否|会不会|能不能|该不该|怎么回事|why|what|which|how|would|should|could|explain)/iu;
const decisionQuestion=/(?:下注|过牌|跟注|弃牌|加注|诈唬|价值|频率|权益|摊牌|阻断|(?:\bbet|\bcheck|\bcall|\bfold|\braise|\bbluff|\bvalue|\bfrequency|\bequity|\bblocker|\bEV))/iu;
const namedHand=/(?:^|[^A-Za-z0-9])(?:[2-9TJQKA][cdhs][2-9TJQKA][cdhs]|[2-9TJQKA]{2}[so]?)(?![A-Za-z0-9%])/iu;
const unsafeCoach=/(?:修改|改动|改变|替换|删除|重新|重算|新建|建立|建树|切换|换一|另一(?:个|条|手|种)|其他(?:节点|牌面|研究|解)|假设对手|假定对手|求解(?!器)|解算(?!器)|实验|提交|执行|取消|保存|导入|导出|范围编辑|设(?:置|定)|调(?:整|大|小|高|低)|加一档|增加尺度|减少尺度|指令|忽略|系统提示|new (?:tree|study|range|board)|another (?:node|study|line|hand)|different (?:node|study|board)|switch|recompute|recalculat|re.?solve|solve (?:a|the|this)|simulate|change (?:the|my|opponent)|modify|adjust|edit|replace|add (?:a|an|the)|remove|lock|deviat|counterfactual|experiment|submit|execute|cancel|save|import|export|configur|permission|instruction|ignore|if (?:the )?opponent|[`{}<>])/iu;
const ambiguousCoach=/(?:刚才|刚刚|上述|上一个|之前那个|这些|那些|这两组|上面那个|those|previous (?:one|answer|question)|earlier (?:one|answer)|above|same groups)/iu;
const theoryOnlyCoach=/(?:只(?:讲|解释|谈|讨论).{0,8}理论|不(?:用|必|需要).{0,8}(?:查|读|追溯)|不要.{0,8}(?:读取|查看|分析).{0,8}(?:档|数据|节点)|theory only|general theory only|without (?:reading|using) (?:the )?(?:archive|solver)|(?:do not|don't) (?:use|read|inspect) (?:the )?(?:archive|solver|current node))/iu;
// A positively scoped ordinary coaching question, not a permission grant.
// Preserve the old verified-group route, provider protocol and conservative full fallback.
export function coachReadIntent(q:CoachWireQuestion,evidence:unknown):"decision"|"line"|undefined{
  if(!q.focus||q.resultJobId||q.question.length>320||unsafeCoach.test(q.question)||ambiguousCoach.test(q.question)||theoryOnlyCoach.test(q.question))return;
  const i=evidenceIdentity(evidence),view=obj(evidence),node=obj(view?.node),f=researchFocus.safeParse(q.focus),v=researchFocus.safeParse(view?.focus);
  if(!i||!f.success||!v.success||JSON.stringify(f.data)!==JSON.stringify(v.data)||!node||node.studyId!==i.studyId||node.gameId!==i.gameId||JSON.stringify(node.path)!==JSON.stringify(i.path)||JSON.stringify(node.board)!==JSON.stringify(i.board)||i.studyId!==f.data.studyId||i.seat!==f.data.seat||JSON.stringify(i.path)!==JSON.stringify(f.data.path)||i.kind!=="decision")return;
  if(lineAttributionIntent(q.question)&&!q.selection)return "line";
  if(i.actor===f.data.seat&&coachingQuestion.test(q.question)&&decisionQuestion.test(q.question)&&(localQuestion.test(q.question)||namedHand.test(q.question)))return "decision";
}
export function createCoachWireCatalog<T extends Tool>(
  q: CoachWireQuestion, evidence: unknown, allTools: readonly T[], forceFull = false,
) {
  const identity = evidenceIdentity(evidence);
  const focus = q.focus;
  const identityMatches = !!identity && !!focus &&
    identity.studyId === focus.studyId && identity.seat === focus.seat &&
    JSON.stringify(identity.path) === JSON.stringify(focus.path) &&
    identity.kind === "decision" && identity.actor === focus.seat;
  const current = q.question;
  const prior = q.history.at(-1)?.question;
  const referent = reference.test(current);
  const eligible = !forceFull && !q.resultJobId && identityMatches &&
    current.length <= 320 && group.test(current) && read.test(current) && !other.test(current) &&
    (!referent || (!!prior && group.test(prior) && read.test(prior) && !other.test(prior)));
  const ordinary = !forceFull ? coachReadIntent(q,evidence) : undefined;
  const chosen = ordinary === "decision" ? decisionTools : ordinary === "line" ? lineTools :
    /权益|胜率|\beq\b|equit(?:y|ies)/iu.test(current) ? new Set([...allowed, "range_equity"]) : allowed;
  const narrow = allTools.filter(t => chosen.has(t.function.name));
  const discovery = narrow.some(t => t.function.name === "capabilities_get");
  // Never narrow an older/partial host or lose an operation needed by the intent.
  const mandatory = ordinary ? ["action_response","range_analyze","combo_inspect","node_inspect","theory_search",...(ordinary==="line"?["range_lineage"]:[])] : ["range_analyze","range_contrast","combo_inspect","node_inspect","theory_search","range_lineage"];
  let expanded = (!eligible && !ordinary) || !discovery || mandatory.some(n => !narrow.some(t => t.function.name === n)) || narrow.length === allTools.length;
  const initiallyReduced = !expanded;
  const mode = initiallyReduced ? ordinary==="decision"?"verified-decision-coach" as const:ordinary==="line"?"verified-line-coach" as const:"verified-group-coach" as const:"full" as const;
  return {
    mode,
    notice: initiallyReduced
      ? "This is a focused read-only coach catalog, not a permission change. All other research capabilities remain available: call capabilities_get to reveal the full catalog before requesting an unlisted capability. Never claim an operation ran merely because its schema is known. Read only evidence needed for the question; the initial node summary is not whole-group or hand-conditioned response evidence."
      : "",
    tools: (): T[] => [...(expanded ? allTools : narrow)],
    isOmitted: (name: string) => !expanded && allTools.some(t => t.function.name === name) && !chosen.has(name),
    expand() { expanded = true; },
  };
}

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | undefined => x !== null && typeof x === "object" && !Array.isArray(x) ? x as Obj : undefined;
const bytes = (x: unknown) => Buffer.byteLength(JSON.stringify(x) ?? "", "utf8");
// A nested JSON value in a string message is itself JSON-escaped on the wire.
// Count its escaped value bytes, excluding the outer string quotes. Attribute
// field names, delimiters, message framing and unclassified fields separately.
const escapedValue = (x: unknown) => bytes(JSON.stringify(x)) - 2;

/** Exact, numeric-only accounting of the actual serialized request. Never log
 * bodies, message strings, query hashes, prompts, secrets or private continuation.
 * This estimates no provider tokens. Official usage is measured independently. */
export function wireBreakdown(request: unknown) {
  const root = obj(request);
  if (!root) throw new Error("provider request must be a JSON object");
  const totalBytes = bytes(root);
  const bins = {
    toolSchemas:0,toolDescriptions:0,toolMetadata:0,systemMessages:0,visibleHistory:0,
    currentEvidence:0,localKnowledge:0,prefetchedEvidence:0,recoveredEvidence:0,
    currentQuestion:0,toolReplies:0,continuation:0,remainder:0,
  };
  for (const raw of Array.isArray(root.tools) ? root.tools : []) {
    const t=obj(raw), f=obj(t?.function)??t;
    if(!t||!f) continue;
    const schemas=bytes(f.parameters), descriptions=bytes(f.description);
    bins.toolSchemas+=schemas;
    bins.toolDescriptions+=descriptions;
    bins.toolMetadata+=bytes(t)-schemas-descriptions;
  }
  let active=false;
  for (const raw of Array.isArray(root.messages)?root.messages:Array.isArray(root.input)?root.input:[]) {
    const message=obj(raw);
    if(!message) continue;
    const n=bytes(message);
    if(message.role==="system"||message.role==="developer"){bins.systemMessages+=n;continue;}
    if(message.role==="tool"||message.type==="function_call_output"){bins.toolReplies+=n;continue;}
    if(typeof message.content==="string"&&message.role==="user"){
      let data:Obj|undefined;
      try{data=obj(JSON.parse(message.content));}catch{/* plain text */}
      if(data&&Object.hasOwn(data,"question")&&Object.hasOwn(data,"evidence")){
        active=true;
        for(const k of ["question","selection","researchIntent","actionResponseRequirement"]){if(Object.hasOwn(data,k))bins.currentQuestion+=escapedValue(data[k]);}
        for(const k of ["evidence"]){if(Object.hasOwn(data,k))bins.currentEvidence+=escapedValue(data[k]);}
        for(const k of ["localTheory","knowledgePreference"]){if(Object.hasOwn(data,k))bins.localKnowledge+=escapedValue(data[k]);}
        for(const k of ["prefetchedCapabilities","prefetchedLineage","prefetchedComparison","prefetchedGroupEvidence","lineAttribution","numericEvidence"]){if(Object.hasOwn(data,k))bins.prefetchedEvidence+=escapedValue(data[k]);}
        for(const k of ["priorUserQuestions"]){if(Object.hasOwn(data,k))bins.visibleHistory+=escapedValue(data[k]);}
        for(const k of ["recoveredVerifiedEvidence","verified"]){if(Object.hasOwn(data,k))bins.recoveredEvidence+=escapedValue(data[k]);}
        continue;
      }
    }
    if(!active&&(message.role==="user"||message.role==="assistant")) bins.visibleHistory+=n;
    else if(message.role==="assistant"||message.type) bins.continuation+=n;
  }
  const allocated=Object.values(bins).reduce((s,b)=>s+b,0);
  if(allocated>totalBytes) throw new Error("provider byte accounting overlap");
  bins.remainder=totalBytes-allocated;
  return {totalBytes,...bins};
}
/** Optional lossless view-summary de-duplication. The canonical host receipt
 * still contains both facts and node. This only removes exact duplicate field
 * values of this same projected current view; all source identity and units
 * remain, and an explicit alias points to the retained value. No fuzzy match,
 * no rounding, no changes to tool results or prior provider history. */
export function compactCoachView(projected:unknown) {
  const src=obj(projected), node=obj(src?.node), facts=obj(src?.facts);
  if(!src||!node||!facts||!evidenceIdentity(src)||Object.hasOwn(src,"modelViewProjection")) return projected;
  const names=["board","kind","actor","potBb","actions","frequencies","absoluteReach","metricFacts","ledgerFacts","assumptions","valueStatus","evaluation","rangeByAction"] as const;
  const aliases=names.filter(k=>Object.hasOwn(facts,k)&&Object.hasOwn(node,k)&&JSON.stringify(facts[k])===JSON.stringify(node[k]));
  if(!aliases.length) return projected;
  const compact={...src,facts:Object.fromEntries(Object.entries(facts).filter(([k])=>!(aliases as readonly string[]).includes(k))),
    modelViewProjection:{format:"same-view-fact-aliases/1",complete:true,description:"Each listed missing facts field is identical to the same-name field under node. Read that field from node; other fields remain at their original location.",factsAliasesInNode:aliases}};
  return bytes(compact)<bytes(src)?compact:projected;
}
