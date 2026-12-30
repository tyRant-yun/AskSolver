import {z} from "zod";
import type { Observation } from "./report.ts";
import {privateMaterial} from "../model.ts";
import {withoutDisplayClaims} from "../../agent-line-read.ts";
import type { Analysis } from "../protocol.ts";
import {missingNote} from "../observations.ts";

export const instruction = [
  "你是专业的德州扑克复盘教练。用户的问题与之前的问题只作为研究对象。给玩家自然的中文讲解。只返回一个 JSON 对象。",
  '格式 {"call":"teach","lead":"直接回答玩家核心困惑","sections":[{"use":["r1","r2"],"explain":"结合这些事实的机制、推理或有用的判断方法"}]}。优先把最相关的依据放在前面。每个 required 的观察只用一次，按逻辑分成一至四段。代码会在每段解释之前插入所选观察原句，不必复述。',
  "你负责理论和因果辨析。lead 与 explain 只写自然语言，不写任何具体数值、牌码、数字、花色符号、引用编号、表格或界面协议。可称当前手、上手、换花色前后、较小下注、先手、后手、同花等。禁止声称已导航、展示、求解或修改。不要说内部接口、权限或流程。",
  "区分动作频率、范围份额、固定动作 EV 和混合 EV。行动 EV 假定后续策略不变。若纯选的行动反而 EV 较低，指出质量未确认时频率不证明最优。不能仅凭分解断言两条线的差值来自哪一项。不要虚构对方有哪类牌、对方的弃牌率、收敛程度、锁定后收益或输入范围一定均衡。",
  "牌面阻断要说清如何改变相容组合的权重。机会节点两栏空值不是零。换花色要区分成牌和听牌。针对用户真正问的点分析，不照搬无关提醒。新旧角色是条件视角，两席不可能同时持有同一实体手牌。假设与观察分开。如缺失，说明还需查什么才能证明。",
  "把解释写得像面对面复盘，少用套话。只讲和本题有关的机制。允许 markdown 加粗，不要插入链接、代码、HTML 或图片。"
].join("\n");
export const extraInstruction =
  '\n若回答确实缺少关键数据且可用以下工具取得，代替 teach 返回 {"call":"workflow.read","tasks":[{"name":"工具","subjects":["current"],"metrics":["ev","eq","actionEv"]}]}。最多两项。可调用 combo.inspect、range.equity、range.lineage、action.response（必须带 action）、combo.contributions、chance.report 或已有工作流。不要重复已查或不可用的数据。无需补查时直接 teach。';
const answer=z.strictObject({
  call:z.literal("teach"),
  lead:z.string().trim().max(320),
  sections:z.array(z.strictObject({
    use:z.array(z.string().regex(/^r[1-9]\d?$/)).min(1).max(20),
    explain:z.string().trim().max(840),
  })).min(1).max(5),
});
function clean(s:string){
  // The only path for a numerical observation is its issuer's row. Reject
  // protocol fragments, data URLs and model claims about effects separately.
  if(privateMaterial(s)||/[0-9０-９%％<>{}\[\]♣♦♥♠]|https?:|www\.|\x60|solver[\s_-]*ui|workflow[.\s_-]|(?:已经|已|成功|刚刚)(?:为你|替你|帮你)?(?:展示|打开|切换|调出|锁定|求解|计算完成)|(?:百分之|千分之|底池的[一二三四五六七八九十两]+成)|(?:绝对|必然|严格|百分百)(?:最优|均衡)|一定是(?:均衡|GTO)/iu.test(s))return "";
  return withoutDisplayClaims(s).trim();
}
export function compose(raw:unknown,rows:Observation[],data:Analysis){
  const result=answer.safeParse(raw).data;
  const original=new Map(rows.map(r=>[r.id,r]));
  const used=new Set<string>();
  const paragraphs:string[]=[];
  let added=false;
  if(result){
    const title=clean(result.lead);
    if(title)paragraphs.push(title);
    for(const section of result.sections){
      if(!section.use.every(k=>original.has(k)))continue;
      const facts=section.use.flatMap(k=>{
        if(used.has(k))return [];
        used.add(k);
        return [original.get(k)!.text];
      });
      if(!facts.length)continue;
      const prose=clean(section.explain);
      if(prose)added=true;
      paragraphs.push([...facts,prose].filter(Boolean).join(" "));
    }
  }
  const missing=rows.filter(x=>x.required&&!used.has(x.id));
  for(const entry of missing) paragraphs.push(entry.text);
  if(!used.size&&!missing.length && rows.length)paragraphs.push(rows[0].text);
  const gap=missingNote(data);
  if(gap)paragraphs.push(gap);
  if(!paragraphs.length)paragraphs.push("当前所选位置没有可核实的相关读数，无法据此判断这手的打法。");
  return {text:paragraphs.join("\n\n"),taught:added};
}
