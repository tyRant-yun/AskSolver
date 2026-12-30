import type { z } from "zod";
import type { askAgent } from "../../contracts/research-agent.ts";
import { replyLanguageInstruction } from "../../contracts/product-locale.ts";
import type { ResearchOperation, ResearchReply } from "../../contracts/research.ts";
import { classifyCombo } from "../../src/modules/analysis/hand-classification.ts";
import { studyCombo } from "../../contracts/solver/offline-study.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";
import { specifiedTarget } from "./action-coach-coverage.ts";
import { withoutDisplayClaims } from "./agent-line-read.ts";
import { hiddenValues, limitsText, type ValuePolicy } from "./coach-value-policy.ts";
import { position, previousPosition, rangeDetail, samePosition, strategyText, type Position } from "./small-model-position.ts";
import type { TurnBudget } from "./turn-budget.ts";

type Question = z.infer<typeof askAgent>;

export const localInputBytes = 16_384;
export const localContext = {
  maxProviderInputBytes:localInputBytes,
  maxTurnProviderInputBytes:4 * localInputBytes,
};

export function shortInstructions(q:Question, rules:ValuePolicy, wantsDisplay:boolean) {
  return [
    "你是德州扑克教练。先回答疑问，结合牌力、阻断与相反打法解释取舍。事实与推测分开。无依据先问。只用本轮证据。",
    "here=提问时位置。0=OOP，1=IP。seat 是查看席，actor 才行动。行动顺序对应各数组。actorRangePct 是行动席全范围频率，combo 是实体牌，hand 是牌类。保留混合，不能互代。",
    "potPct 是下注占底池百分比，加注为超出跟注部分占跟注后底池。-to 数字单位 cbb。null 表示未核实，不能当零，不从频率猜 EV 或 EQ。quality 非 met 不说已收敛。",
    "数字由本机核对显示，文字只解释。不声称已执行、已展示。旧问题仅供指代，换位置不沿用数字。工具参数只传所列字段，研究由系统绑定。",
    "够用就答。缺证据再调一个工具。更多能力用 capabilities_get 指定 tool，下轮才能用。失败纠正参数或说明限制，不重复请求。方案仅预览，计算和锁定必须用户另行确认。",
    wantsDisplay ? "用户要展示，请调用 view_show，以 shown 回执为准。" : "本轮不要切换界面。",
    limitsText(rules), replyLanguageInstruction(q.uiLocale),
  ].filter(Boolean).join("\n");
}

export function smallQuestion(q:Question, here:Position|undefined, prior:unknown) {
  return {
    question:q.question,selection:q.selection,
    here:here?.view ?? null, previous:previousPosition(q),
    ...(q.memory ? {preferencesOnly:q.memory.slice(0,400)} : {}),
    ...(prior ? {productRead:prior} : {}),
  };
}

// Construct summaries from the checked result, never from model text, arguments,
// notebook summaries or a previous turn. Leave complex proofs to the normal
// bounded projection and host presentation. Never trim a JSON evidence object.
export function smallResult(
  name:ResearchOperation|undefined, result:ResearchReply, here:Position|undefined,
  rules:ValuePolicy, available:readonly string[], expanded?:string,
) {
  if(!result.ok) return {ok:false,code:result.code,message:result.message.slice(0,200)};
  if(name==="capabilities.get") {
    const data=result.data as {operations?:string[];studyAccess?:string};
    return {ok:true,studyAccess:data.studyAccess,requiresDesktopConfirmation:true,
      catalog:available, supported:data.operations?.map(n=>n.replace(".","_")).filter(n=>available.includes(n)),
      nextSchema:expanded,requestedToolExecuted:false};
  }
  if(name==="view.show"){
    const x = result.data as {status?:string;screen?:unknown};
    const screen=position(x.screen,rules);
    return x.status==="shown" && screen
      ? {ok:true,status:"shown",screen:screen.view,priorPosition:"question-time only"}
      : {ok:false,code:"DISPLAY_UNCONFIRMED"};
  }
  if(name!=="node.inspect" && name!=="range.report" && name!=="combo.inspect" && name!=="view.current")return;
  const p=position(result.data,rules);
  if(!p || here && (p.id.studyId!==here.id.studyId ||
      JSON.stringify(p.id.path)===JSON.stringify(here.id.path) && !samePosition(here,p)))
    return {ok:false,code:"EVIDENCE_MISMATCH"};
  if(name==="range.report"){
    const range=rangeDetail(result.data,p);
    return range ? {ok:true,range,path:p.id.path,actor:p.id.actor,actorRangePct:p.view.actorRangePct}
      : {ok:false,code:"RANGE_EVIDENCE_INCOMPLETE"};
  }
  return {ok:true,position:p.view};
}

const hasFigures = (text:string) => {
  const prose = text.normalize("NFKC")
    .replace(/(?:[2-9TJQKA][cdhs♣♦♥♠]){1,5}|[2-9TJQKA]{2}[so]?\b/gu,"");
  return /\d|[%‰]|百分之|千分之|[零一二三四五六七八九十两半]+(?:成|倍|个?盲|个?大盲)/u.test(prose);
};

// Defence in depth for the open-ended fallback only. These are rejection
// rules, never proof that arbitrary natural language is true. The closed
// workflow renders facts itself and never depends on this screen.
function unsupportedAssertion(text:string, here:Position|undefined) {
  const t=text.normalize("NFKC").replace(/\s+/gu,"");
  // Bare rank pairs are ambiguous in prose ("65" can be a frequency).
  // Only mask card-shaped tokens before rejecting unverified digits.
  const cards=t.replace(/[♣♦♥♠]/gu,s=>"cdhs"["♣♦♥♠".indexOf(s)]);
  if (/\d/u.test(cards.replace(/[2-9TJQKA][cdhs]|[2-9TJQKA]{2}[so]\b/gu,""))) return true;
  for(const [pair] of cards.matchAll(/(?:[2-9TJQKA][cdhs]){2}/gu)){
    if(!studyCombo.safeParse(pair).success)return true;
  }
  if (/(?:唯一(?:原因|解释)|完全(?:是|因为|由)|全靠|只因|只能归因|必然是)|(?:就是|属于|已经达到|已达到|这是)(?:标准|真正的|完美)?(?:GTO|均衡)|(?:已|已经)(?:完全)?收敛/iu.test(t)) return true;
  const c=here?.view.combo;
  if (!c || !here) return false;
  const hand=classifyCombo(c.cards,here.view.board,true);
  if (!hand) return true;
  const repeated=hand.made==="一对"||hand.made==="两对"||hand.made==="三条"||hand.made==="葫芦"||hand.made==="四条";
  if (repeated && /(?:你|这手|手牌|当前组合)(?:现在|目前|牌)?(?:没(?:有)?(?:成|击中)?(?:一对|对子|对)|只是高牌)/u.test(t))return true;
  for(const match of t.matchAll(/(?:你|这手牌?|当前组合)(?:现在|目前)?(?:是|拿着|有|击中)(?:了)?(同花顺|同花(?!听)|顺子(?!听)|三条|两对|一对|四条|葫芦|高牌|顶对|超对|暗三条|明三条)/gu)){
    if (match[1]!==hand.made && !hand.details.some(d=>d.endsWith(match[1])))return true;
  }
  const range=here.view.actorRangePct;
  return !!range && !!c.strategyPct && c.strategyPct.some((v,i)=>Math.abs(v-range[i])>1e-6) &&
    /(?:打法|频率|策略|组合|这手牌?)(?:跟|和|与)(?:整个|全|总体)?范围(?:完全|一模)?(?:一样|相同|一致)/u.test(t);
}

// Mark unsupported public claims incomplete. No draft has left the host in
// this mode. The authenticated charts and the trace remain independently usable.
export function smallAnswer(
  text:string, q:Question, here:Position|undefined, rules:ValuePolicy,
  budget:TurnBudget, changed:boolean, wantsDisplay:boolean, ordinary:boolean,
) {
  const en=q.uiLocale==="en";
  const target=specifiedTarget(q);
  const sameTarget=!target || target.kind==="combo" && !!here?.focus?.combo &&
    comboKey(target.combo)===comboKey(here.focus.combo) ||
    target.kind==="hand" && target.hand===here?.focus?.hand;
  const showFacts=here && ordinary && !changed && sameTarget && !hiddenValues(rules);
  const facts=showFacts ? strategyText(here,en) : undefined;
  const clauses=withoutDisplayClaims(text).split(/(?<=[。！？\n])|(?<=[.!?])(?=\s)/u);
  // A later qualitative conclusion may rely on a rejected number. Do not
  // splice the remaining sentences back onto an unrelated verified table.
  const strict=process.env.ASKSOLVER_LOCAL_HARNESS==="grounded" && process.env.ASKSOLVER_CODE_COACH==="1";
  const unsafe = (strict && unsupportedAssertion(text,changed||!ordinary||!sameTarget?undefined:here)) || clauses.some(x=>hasFigures(x) ||
    /(?:已经?|正在|成功)(?:为你|帮你|给你)?(?:提交|启动|计算|重算|求解|锁定|取消)|\b(?:started|submitted|launched|cancelled|locked)\b/iu.test(x));
  const explanation = unsafe ? "" : clauses.join("").trim();
  const notices:string[]=[];
  if(!explanation) {
    budget.noteMissing("UNVERIFIED_MODEL_CLAIM");
    budget.markIncomplete();
    notices.push(en?"The model explanation could not be verified and was withheld.":"本轮模型解释未通过核验，已隐藏。");
  }
  if(wantsDisplay&&!changed) {
    budget.noteMissing("DISPLAY_UNCONFIRMED");
    budget.markIncomplete();
    notices.push(en?"Display not confirmed.":"本轮未确认展示目标。");
  }
  return [explanation,facts,...notices].filter(Boolean).join("\n\n");
}
