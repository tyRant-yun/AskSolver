import { decimal } from "../../../../contracts/research-lesson.ts";
import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import type { Position } from "../../small-model-position.ts";
import type { Fact, Analysis } from "../protocol.ts";
import { geometry } from "../lesson-evidence.ts";
import { physical } from "./targets.ts";
import type { Anchor } from "./context.ts";
import type { Batch } from "./plan.ts";
import { WorkflowError } from "../model.ts";

const pct=(n:number)=>decimal(n)+"%";
const chips=(n:number)=>decimal(n)+" bb";
const seat=(n:number)=>n===0?"OOP":"IP";
const who=(s:string)=>s==="range"?"全范围":s;
const value=(f?:Fact)=>typeof f?.value==="number"?f.value:undefined;
const first=(a:Fact[],metric:string,action?:string)=>value(a.find(x=>x.metric===metric&&(!action||x.action===action)));
function subjectFacts(facts:Fact[],name:string){
  return facts.filter(f=>f.subject===name || physical(name)&&physical(f.subject)&&comboKey(name)===comboKey(f.subject));
}

function move(a:string,facts:Fact[]){
  const basic:Record<string,string>={check:"过牌",call:"跟注",fold:"弃牌",bet:"下注",raise:"加注"};
  if(Object.hasOwn(basic,a))return basic[a];
  const to=first(facts,"actionToBb",a),size=first(facts,"actionSizePct",a);
  const label=a.startsWith("raise")?"加注":"下注";
  return label+(size!=null?" "+pct(size)+(label==="加注"?"（跟注后底池）":" 底池"):"")+
    (to!=null?"（到 "+chips(to)+"）":a.includes("-to:")?"到 "+chips(Number(a.split(":")[1])/100):"");
}

export type Observation = {id:string;text:string;required:boolean;kind:string};
export function observations(data:Analysis,p:Position,batch:Batch,old?:Anchor) {
  const rows:Observation[]=[];
  const include=(kind:string,text:string,required=true)=>{
    if(text && !rows.some(r=>r.text===text)) rows.push({id:"r"+(rows.length+1),text,required,kind});
  };
  const {facts}=data;
  const selected=p.focus?.combo && comboKey(p.focus.combo);
  const match=(n:string)=>batch.passes.some(s=>s.plan.intent===n);
  const board=p.id.board;
  const contributions=match("ev.contributions");
  const actors=seat(p.id.seat);
  const primary=[...new Set(facts.filter(f=>["evBb","frequencyPct","eqPct","sharePct","actionEvBb"].includes(f.metric)
    && f.source.op!=="chance.report" && !f.subject.includes("@") && f.source.op!=="action.response").map(f=>f.subject))];
  const compared:{name:string;ev:number}[]=[];
  if (match("chance.compare") && p.id.kind==="chance"){
    const deals=facts.filter(f=>f.metric==="dealProbabilityPct");
    if(deals.length){
      include("deal","这里正在等发牌，双方栏位的空值不代表零胜率。按当前行动线的相容范围，"+
        deals.map(f=>f.subject+" 的发牌概率为 "+pct(Number(f.value))).join("，")+"。");
      const rates=deals.flatMap(d=>facts.filter(f=>f.subject===d.subject&&f.source.op==="chance.report"&&f.metric==="frequencyPct"));
      if(rates.length)include("conditional",rates.map(f=>f.subject+" 发出后，行动方范围"+move(f.action!,facts)+" "+pct(Number(f.value))).join("；")+"。",false);
    }
  }
  if (contributions) {
    for(const name of primary){
      const fs=subjectFacts(facts,name);
      if(first(fs,"totalContributionBb")==null)continue;
      const buckets=["opponentFold","showdown","fold"].map((k,i)=>{
        const sum=(metric:string)=>fs.filter(f=>f.metric===metric).reduce((n,f)=>n+Number(f.value),0);
        return {name:["对手弃牌","摊牌","自己弃牌"][i],ev:sum("contribution."+k+"Bb"),rate:sum("outcome."+k+"Pct")};
      });
      const ev=first(fs,"totalContributionBb")!;
      if(Math.abs(buckets.reduce((n,b)=>n+b.ev,0)-ev)>0.0001 ||
         Math.abs(buckets.reduce((n,b)=>n+b.rate,0)-100)>0.01)throw new WorkflowError("read");
      const sorted=buckets.filter(b=>b.rate>0).sort((a,b)=>b.ev-a.ev);
      include("outcomes",who(name)+" 的策略 EV 是 "+chips(ev)+"。"+
        sorted.map(b=>b.name+"占 "+pct(b.rate)+"，贡献 "+chips(b.ev)).join("；")+"。");
      if(sorted.length>1)include("net","各项已按发生概率加权。"+sorted[0].name+"贡献最高，"+sorted.at(-1)!.name+"贡献最低。",false);
    }
  }
  const changed=!!old && (old.seat!==p.id.seat || JSON.stringify(old.path)!==JSON.stringify(p.id.path) ||
    comboKey(old.combo??"")!==comboKey(selected??""));
  for(const name of primary){
    const local=subjectFacts(facts,name);
    const group=local.filter(f=>f.source.op!=="action.response");
    const combo=physical(name);
    const current=combo && comboKey(name)===selected;
    const shape=combo?geometry(name,board):undefined;
    const v=first(group,"evBb"), eq=first(group,"eqPct"),share=first(group,"sharePct");
    const label=actors+" "+who(name);
    const action=p.id.actions.filter(a=>first(group,"frequencyPct",a)!=null);
    const rates=action.map(a=>move(a,facts)+" "+pct(first(group,"frequencyPct",a)!));
    const actionEV=action.map(a=>({a,ev:first(group,"actionEvBb",a)})).filter((m):m is {a:string;ev:number}=>m.ev!=null);
    const showFrequency=match("strategy.compare")||match("values.compare");
    const details=[shape?.made,eq!=null?"权益 "+pct(eq):null,
      v!=null&&!contributions?"策略 EV "+chips(v):null,share!=null?"在本方范围中占 "+pct(share):null].filter(Boolean);
    if(combo && v!=null)compared.push({name,ev:v});
    if(details.length)include("hand",label+"，"+details.join("，")+"。",!contributions);
    if(rates.length && showFrequency){
      include("policy",label+(p.id.actions.length===1?" 只有一个可选动作，":" 的策略为 ")+rates.join("、")+"。",name!=="range"||match("strategy.compare"));
    }
    if(actionEV.length>1){
      const ordered=[...actionEV].sort((a,b)=>b.ev-a.ev);
      const best=ordered[0],worst=ordered.at(-1)!;
      const diff=best.ev-worst.ev;
      const spread=diff>1e-8?move(best.a,facts)+"比"+move(worst.a,facts)+"高 "+chips(diff):"两端读数相同";
      include("actions",label+" 在固定后续策略下，"+actionEV.map(({a,ev})=>move(a,facts)+" EV "+chips(ev)).join("，")+"。"+spread+"。");
      const pure=ordered.find(({a})=>(first(group,"frequencyPct",a)??0)>=99.999);
      if(pure && best.ev-pure.ev>0.0001)
        include("quality","存档里纯选的动作并非此处行动 EV 最高的动作。频率描述当前策略，不能单独证明最优。");
    }
    if(current && old?.combo && changed){
      const previous=subjectFacts(old.facts,old.combo);
      const oldName=seat(old.seat)+" "+old.combo;
      const oldShape=geometry(old.combo,old.board);
      const before:string[]=[];
      for(const [metric,label,format] of [["eqPct","权益",pct],["evBb","策略 EV",chips],["sharePct","范围占比",pct]] as const){
        const x=first(previous,metric), y=first(group,metric);
        if(x==null||y==null)continue;
        before.push(label+"从 "+format(x)+" 到 "+format(y)+(Math.abs(x-y)<1e-6?"（不变）":""));
      }
      if(before.length)include("previous","与上一步 "+oldName+(oldShape?"（"+oldShape.made+"）":"")+" 对比，"+before.join("，")+"。");
      if(old.seat!==p.id.seat && comboKey(old.combo)===comboKey(name))
        include("physical","这是分别假定这副牌在两席手里的条件读数。相同实体牌不能同时发给两人。");
      if(old.seat===p.id.seat && JSON.stringify(old.path)===JSON.stringify(p.id.path)){
        const shared=action.filter(a=>first(previous,"frequencyPct",a)!=null);
        if(shared.length)include("previous-policy","换牌前 "+old.combo+" 的策略为 "+shared.map(a=>move(a,facts)+" "+pct(first(previous,"frequencyPct",a)!)).join("、")+"。");
      }
    }
  }
  if(compared.length>=2){
    const [x,y]=compared.slice(0,2).sort((a,b)=>b.ev-a.ev);
    include("difference",x.ev===y.ev?"两手策略 EV 相同。":x.name+" 的策略 EV 比 "+y.name+" 高 "+chips(x.ev-y.ev)+"。");
  }
  const points=facts.filter(f=>f.metric==="equityPercentilePct");
  if(points.length)include("curve","按相容到达权重排序，"+points.map(f=>f.action!.toUpperCase()+" 为 "+pct(Number(f.value))).join("，")+"。");
  const bins=facts.filter(f=>f.metric==="equityBinSharePct"&&Number(f.value)>0);
  if(bins.length)include("bins","有权重的权益区间为 "+bins.map(f=>f.action+" 占 "+pct(Number(f.value))).join("、")+"。",false);
  const deal=facts.filter(f=>f.metric==="absoluteReachPct").at(-1);
  const line=facts.find(f=>f.metric==="actionLineReachPct");
  if(deal)include("line","自研究根节点到此处的绝对到达率为 "+pct(Number(deal.value))+"（含发牌）。");
  if(line)include("line","在已知公共牌的条件下，这条行动线的到达率为 "+pct(Number(line.value))+"。");
  const response=facts.filter(f=>f.metric==="responsePct");
  if(response.length)include("response","面对实际下注范围，对手回应为 "+response.map(f=>move(f.action!,facts)+" "+pct(Number(f.value))).join("、")+"。");
  if(p.view.callBb!=null && p.view.callBb>0 && p.view.potBb>0 && p.id.actions.includes("call") && match("values.compare")){
    const call=p.view.callBb;
    include("price","当前底池 "+chips(p.view.potBb)+"，跟注还需 "+chips(call)+"。",false);
  }
  return rows;
}
