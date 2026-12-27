import { experimentPlan, experimentVersion, modelVersion, type DeviationRule, type ExperimentPlan,
  type HandRole, type OpponentPreset } from "../../../../contracts/research-opponent";
import type { OpponentResult } from "../../../../contracts/research-opponent-report";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { at, tr } from "./paired-model";

type Pair = [string,string];
export type Path = ExperimentPlan["path"];
type Recipe = Pick<DeviationRule,"action"|"change"|"filter"|"redistribute"> &
  Partial<Pick<DeviationRule,"street"|"method"|"line"|"minPot"|"maxPot">>;
type Template = {label:Pair; rule:Recipe};
const giveUp = (filter:HandRole,change:number):Recipe => ({action:"bet",filter,change,redistribute:"passive"});
const fold = (filter:HandRole):Recipe => ({action:"fold",filter,change:.12,method:"points",redistribute:"call"});
const call = (filter:HandRole):Recipe => ({action:"call",filter,change:.15,method:"points",redistribute:"fold"});
const raise = (change:number):Recipe => ({action:"raise",filter:"all",change,redistribute:"passive"});

// A preset is an editable hypothesis. The engine interprets the visible
// selector, target and redistribution, never hidden probabilities in a name.
export const templates:Record<OpponentPreset,Template> = {
  underbluff:{label:["诈唬不足","Underbluff"],rule:giveUp("bluff",-.30)},
  overbluff:{label:["诈唬过多","Overbluff"],rule:{...giveUp("bluff",.15),method:"points"}},
  overfold:{label:["弃牌过多","Overfold"],rule:fold("all")},
  overcall:{label:["跟注过多","Overcall"],rule:call("bluff-catcher")},
  underraise:{label:["加注不足","Underraise"],rule:raise(-.4)},
  overraise:{label:["加注过多","Overraise"],rule:{...raise(.1),method:"points"}},
  passive:{label:["被动打法","Passive"],rule:{...giveUp("all",-.3),action:"aggressive"}},
  overaggressive:{label:["过度激进","Overaggressive"],rule:{...giveUp("all",.35),action:"aggressive"}},
  "calling-station":{label:["弱牌爱跟","Calling station"],rule:call("weak")},
  "fit-or-fold":{label:["未中即弃","Fit or fold"],rule:fold("unimproved")},
  "fast-play":{label:["强牌快打","Fast play"],rule:{...giveUp("strong-value",.2),method:"points",action:"aggressive"}},
  "slow-play":{label:["强牌慢打","Slow play"],rule:{...giveUp("strong-value",-.5),action:"aggressive"}},
  "missed-draw-give-up":{label:["听牌未中放弃","Give up missed draws"],rule:{...giveUp("missed-bluff",-1),street:"river"}},
  "thin-value-deficit":{label:["薄价值不足","Thin value deficit"],rule:giveUp("thin-value",-.25)},
  "polarization-error":{label:["大注夹杂中等牌","Polarization error"],
    rule:{...giveUp("showdown-value",.1),method:"points",minPot:.75,action:"largest"}},
  "sizing-tell":{label:["强牌倾向大注","Sizing tell"],rule:{...giveUp("strong-value",.15),action:"largest",
    method:"points",redistribute:"smallest"}},
  "protection-bias":{label:["过度保护成牌","Protection bias"],rule:{...giveUp("protection",.12),method:"points"}},
  "river-honesty":{label:["河牌大注偏价值","River honesty"],rule:{...giveUp("bluff",-.6),street:"river",minPot:.75}},
  "delayed-aggression":{label:["延迟下注过多","Delayed aggression"],rule:{...giveUp("all",.15),method:"points",line:"delayed"}},
  custom:{label:["自定义","Custom"],rule:giveUp("all",-.1)},
};
export const meanings = [
  {label:["每手相对降三成","Each hand −30%"], change:-.3, method:"frequency", filter:"bluff"},
  {label:["总权重降三成","Mass −30%"], change:-.3, method:"mass", filter:"bluff"},
  {label:["下注中占两成","20% of bets"], change:.2, method:"share", filter:"bluff"},
  {label:["未成同花停诈唬","No missed flush bluffs"], change:-1, method:"frequency", filter:"missed-flush-bluff"},
  {label:["少用无阻挡诈唬","Fewer poor blockers"], change:-.5, method:"frequency", filter:"no-key-blocker"},
  {label:["总下注不变","Same total bets"], change:-.3, method:"swap", filter:"bluff"},
] as const;
export const roles:Record<HandRole,Pair> = {
  all:["全部可达组合","All reached hands"],nuts:["当前范围坚果","Current range nuts"],
  "strong-value":["强价值","Strong value"],"thin-value":["薄价值","Thin value"],
  "showdown-value":["摊牌价值","Showdown value"],"bluff-catcher":["抓诈唬","Bluff catcher"],
  weak:["弱牌","Weak hands"],unimproved:["未改善弱牌","Unimproved"],
  "nut-draw":["坚果同花听牌","Nut flush draw"],"weak-draw":["其他主要听牌","Other draws"],
  "missed-draw":["未完成听牌","Missed draw"],"missed-flush":["未成同花","Missed flush"],
  "missed-straight":["未成顺子","Missed straight"],bluff:["诈唬候选","Bluff candidate"],
  "missed-bluff":["未中听牌的诈唬","Missed draw bluff"],"missed-flush-bluff":["未成同花的诈唬","Missed flush bluff"],
  "missed-straight-bluff":["未成顺子的诈唬","Missed straight bluff"],
  "pure-bluff":["纯诈唬","Pure bluff"],"semi-bluff":["半诈唬","Semi-bluff"],
  "blocker-bluff":["阻挡继续牌的诈唬","Blocker bluff"],"no-key-blocker":["缺少关键阻挡的诈唬","No key blocker"],
  unblocker:["较少阻挡弃牌","Unblock folds"],protection:["需保护成牌","Protection"],
  uncertain:["分类需复查","Review classification"],
};
export const methods:Record<DeviationRule["method"],Pair> = {
  frequency:["逐手相对变化","Relative per hand"],
  mass:["所选组合的动作总权重","Selected action mass"],
  share:["动作中所选组合的目标占比","Selected share within action"],
  swap:["动作总量不变，换入价值牌","Swap with value hands"],
  points:["逐手加减百分点","Percentage points per hand"],
};
export const streetNames:Record<DeviationRule["street"],Pair> = {
  any:["所有街","All streets"],flop:["翻牌","Flop"],turn:["转牌","Turn"],river:["河牌","River"],
};
export const lineNames:Record<NonNullable<DeviationRule["line"]>,Pair> = {
  any:["任意行动线","Any line"],"checked-to":["对手过牌后","Checked to"],"check-raise":["先过牌再加注","Check-raise"],
  delayed:["前街双方过牌后","After check-through"],
};
export const actionNames:Record<string,Pair> = {
  bet:["全部下注","All bets"],raise:["全部加注","All raises"],aggressive:["所有下注和加注","All aggression"],
  largest:["最大尺度","Largest size"],smallest:["最小尺度","Smallest size"],call:["跟注","Call"],fold:["弃牌","Fold"],
  check:["过牌","Check"],passive:["过牌或跟注","Check or call"],proportional:["其他动作按原比例","Other actions pro rata"],
};

export const round = (n:number,digits=6) => Number(n.toFixed(digits));
// Avoid presenting a small but genuine edge or reach as exactly zero.
function value(x:number,d:number) {
  if (x===0) return "0";
  const rounded=round(x,d);
  if (rounded!==0) return String(rounded);
  return Math.abs(x)<1e-10?"≈0":String(Number(x.toPrecision(3)));
}
export const pct = (x:number|null|undefined,d=1) => x==null?"—":value(100*x,d)+"%";
export const amount = (x:number|null|undefined,d=4) => x==null?"—":value(x,d)+" bb";
export const signed = (x:number,d=4) => (x>=1e-10?"+":"")+amount(x,d);
export const target = (r:DeviationRule) => (r.method!=="share"&&r.change>0?"+":"") +
  round(100*r.change,5)+(r.method==="points"?tr(" 个百分点"," pp"):"%");
export const t = (pair:readonly [string,string])=>tr(...pair);
export function newRule(preset:OpponentPreset,id:string,path?:Path):DeviationRule {
  return {id,preset,street:"any",method:"frequency",...templates[preset].rule,...(path?{path}:{} )};
}

export function passiveProfile():DeviationRule[] {
  return [
    {...newRule("underraise","checkraise"),street:"flop",line:"check-raise"},
    {...newRule("overcall","small"),street:"flop",filter:"all",maxPot:.4,method:"frequency"},
    {...newRule("underbluff","semi"),street:"turn",filter:"semi-bluff"},
    {...newRule("fast-play","fast"),street:"turn",action:"bet"},
    {...newRule("river-honesty","river")},
    {...newRule("thin-value-deficit","thin"),street:"river"},
  ];
}

export function newExperiment(view:ArchivedStudyView,policy:string):ExperimentPlan {
  const {path,actions}=view.study;
  const root=path.slice(0,path.reduce<number>((d,x,i)=>typeof x==="string"?i+1:d,0));
  const aggressive=actions.findIndex(x=>x.includes("-to:"));
  const facing=actions.includes("fold");
  const observe=aggressive>=0?[...path,aggressive]:facing&&path.length>root.length?path.slice(0,-1):null;
  const preset=aggressive>=0?"passive":facing?"overfold":"underbluff";
  const own=newRule(preset,"r1",path);
  return {
    studyId:view.identity,path,root,mode:"response",rounds:1,
    rule:{kind:"opponent",version:experimentVersion,policySha256:policy,targetPctPot:.1,
      model:{version:modelVersion,name:t(templates[preset].label),seat:view.actor??0,conflict:"reject",rules:[own],overrides:[]},
      scenarios:[0,.25,.5,.75,1].map(scale=>({scale,weight:1})),
      observe,inspect:{index:4,offset:0}},
  };
}

export function validatePlan(raw:ExperimentPlan) {
  const q=experimentPlan.safeParse(raw);
  if (q.success) return q.data;
  const location=q.error.issues[0]?.path.join(".");
  throw Error(tr("请检查模型名称、路径、唯一组合、情景升序和参数边界。","Check model name, paths, unique combos, ascending samples and parameter limits. ") + (location?" · "+location:""));
}
// Re-encoding an untouched probability through a display percentage can
// perturb it. Only convert fields the user actually edited.
export function handDraft(original:number[],values:string[]){
  const edited=original.map((x,i)=>String(x*100)!==values[i]);
  return {
    pending:edited.some(Boolean),
    mix:original.map((x,i)=>edited[i]?(values[i]?.trim()?Number(values[i])/100:NaN):x),
  };
}

export function manual(plan:ExperimentPlan,path:Path,actions:string[],combo:string,mix:number[]|null):ExperimentPlan {
  const p=structuredClone(plan), overrides=p.rule.model.overrides;
  const pos=overrides.findIndex(x=>at(x.path,path));
  if (pos>=0&&!at(actions,overrides[pos].actions))
    throw Error(tr("动作或金额已变更，请重新预览。","Action menu changed. Preview again."));
  const d=pos<0?{path,actions,rows:{} as Record<string,number[]>}:overrides[pos];
  if(mix){
    if (mix.length!==actions.length || mix.some(v=>!Number.isFinite(v)||v<0||v>1) ||
        Math.abs(mix.reduce((a,b)=>a+b,0)-1)>=1e-10)
      throw Error(tr("每个动作都要填写，合计必须为 100%。","Enter each action. The sum must be 100%."));
    d.rows[combo]=mix;
    if(pos<0) overrides.push(d);
  } else {
    delete d.rows[combo];
    if(!Object.keys(d.rows).length && pos>=0) overrides.splice(pos,1);
  }
  return validatePlan(p);
}

export function refineSweep(r:OpponentResult):ExperimentPlan | undefined {
  // Add midpoints at observed strategy changes, keeping every original point.
  // Interpolating the output would create a fictitious action or payoff.
  const v=r.variants;
  if(v.length<2||v.length>=25) return;
  const scores=v.slice(1).map((x,i)=>{
    const a=x.observe?.frequencies, b=v[i].observe?.frequencies;
    const swing=a&&b?Math.max(...a.map((z,k)=>Math.abs(z-b[k]))):0;
    const switched=r.hero?.intervalChanges?.[i] ?? r.hero?.switches.some(x=>x.low===v[i].scale);
    return {scale:(x.scale+v[i].scale)/2, weight:Math.min(x.weight,v[i].weight)/2, i,
      score:(switched?10:0)+swing+Math.abs(x.deltaBb-v[i].deltaBb)*100/r.rootPotCbb};
  }).filter(x=>x.scale>v[x.i].scale&&x.scale<v[x.i+1].scale&&x.score>1e-12&&x.weight>=1e-9);
  const next=scores.sort((a,b)=>b.score-a.score||a.i-b.i).slice(0,Math.min(4,25-v.length));
  if(!next.length)return;
  const p=structuredClone(r.plan);
  const selected=p.rule.scenarios[p.rule.inspect.index].scale;
  // Split symmetric endpoint mass. Total weight and its first moment remain exact.
  for(const {i,weight} of next) {
    p.rule.scenarios[i].weight-=weight/2;
    p.rule.scenarios[i+1].weight-=weight/2;
  }
  p.rule.scenarios.push(...next.map(({scale,weight})=>({scale,weight})));
  p.rule.scenarios.sort((a,b)=>a.scale-b.scale);
  p.rule.inspect={index:p.rule.scenarios.findIndex(x=>x.scale===selected),offset:0};
  return validatePlan(p);
}
