import { useState } from "react";
import { preset, role, type DeviationRule, type ExperimentPlan, type OpponentPreset } from "../../../../contracts/research-opponent";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { PhysicalPicker, label } from "./PairedPicker";
import { at, bookmark, pathLabel, rootChoices, seatLabel, spotName, tr, under } from "./paired-model";
import { actionNames, lineNames, meanings, methods, newRule, passiveProfile, pct, roles, round, streetNames, t,
  target, templates, type Path } from "./opponent-model";

export type ChangePlan=(apply:(next:ExperimentPlan)=>void)=>void;
type Props={view:ArchivedStudyView; plan:ExperimentPlan; edit:ChangePlan};
const count=(p:ExperimentPlan)=>p.rule.model.rules.length+p.rule.model.overrides.length;
const number=(x:number)=>Number.isFinite(x)?round(x,8):"";
const percent=(x:number|undefined)=>x===undefined?"":number(100*x);
const clip=(x:number,n:number)=>Math.min(Math.max(x,0),n-1);
const actionText=(a:string)=>actionNames[a]?t(actionNames[a]):label(a);
const opt=(a:string)=><option key={a} value={a}>{actionText(a)}</option>;

function RuleEditor({r,view,plan,edit,index}:{r:DeviationRule;index:number}&Props) {
  const replace=(rule:DeviationRule)=>edit(p=>{p.rule.model.rules[index]=rule;});
  const patch=(value:Partial<DeviationRule>)=>replace({...r,...value});
  const choose=(name:OpponentPreset)=>edit(p=>{
    const m=p.rule.model;
    if (m.rules.length===1 && (!m.name || Object.values(templates).some(x=>x.label.includes(m.name)))) m.name=t(templates[name].label);
    m.rules[index]=newRule(name,r.id,r.path);
  });
  const options=Object.keys(actionNames);
  const concrete=[...new Set([...view.study.actions,r.action,r.redistribute].filter(x=>x.includes("-to:")))];
  const specific=at(plan.path,view.study.path);
  return <section className="ol-rule">
    <div className="ol-fields">
      <label>{tr("偏差模板","Behavior")}
        <select data-model="preset" value={r.preset} onChange={e=>choose(e.target.value as OpponentPreset)}>
          {preset.options.map(x=><option key={x} value={x}>{t(templates[x].label)}</option>)}
        </select>
      </label>
      <label>{tr("适用位置","Where")}
        <select value={r.path?"path":"window"} onChange={e=>{
          const next={...r};
          if(e.target.value==="path")next.path=plan.path;
          else delete next.path;
          replace(next);
        }}>
          <option value="path">{r.path?pathLabel(r.path):tr("当前检查点","Inspected node")}</option>
          <option value="window">{tr("整个观察窗口","Whole window")}</option>
        </select>
      </label>
    </div>
    {r.preset==="underbluff" && <div className="ol-pills" aria-label={tr("诈唬不足的定义","Underbluff definitions")}>
      {meanings.map(({label:title,change,method,filter})=>
        <button type="button" key={title[1]} onClick={()=>patch({change,method,filter})}
          aria-pressed={r.method===method && r.filter===filter && r.change===change}>{t(title)}</button>)}
    </div>}
    <div className="ol-fields">
      <label>{tr("街道","Street")}
        <select value={r.street} onChange={e=>patch({street:e.target.value as DeviationRule["street"]})}>
          {Object.entries(streetNames).map(([v,x])=><option key={v} value={v}>{t(x)}</option>)}
        </select>
      </label>
      <label>{tr("行动条件","Prior action")}
        <select value={r.line??"any"} onChange={e=>patch({line:e.target.value as DeviationRule["line"]})}>
          {Object.entries(lineNames).map(([v,x])=><option key={v} value={v}>{t(x)}</option>)}
        </select>
      </label>
      <label>{tr("筛选组合","Hand role")}
        <select data-model="role" value={r.filter} onChange={e=>patch({filter:e.target.value as DeviationRule["filter"]})}>
          {role.options.map(x=><option key={x} value={x}>{t(roles[x])}</option>)}
        </select>
      </label>
      <label>{tr("改变动作","Target action")}
        <select value={r.action} onChange={e=>patch({action:e.target.value})}>
          {options.slice(0,-2).map(opt)}{concrete.map(opt)}
        </select>
      </label>
      <label>{tr("变化方式","Definition")}
        <select data-model="method" value={r.method} onChange={e=>{
          const method=e.target.value as DeviationRule["method"];
          patch({method,change:method==="share"?.2:method==="points"?.1:-.3});
        }}>
          {Object.entries(methods).map(([v,x])=><option key={v} value={v}>{t(x)}</option>)}
        </select>
      </label>
      <label>{tr("余额分配或来源","Move to or from")}
        <select value={r.redistribute} onChange={e=>patch({redistribute:e.target.value})}>
          {options.map(opt)}{concrete.map(opt)}
        </select>
      </label>
    </div>
    <div className="ol-strength">
      <label>{r.method==="share"?tr("目标占比","Target share"):tr("最大强度时","Full strength")}
        <input type="number" step="any" min={r.method==="share"?0:-100} max={["share","points"].includes(r.method)?100:400}
          value={percent(r.change)} onChange={e=>patch({change:e.target.valueAsNumber/100})} />
        {r.method==="points"?tr("百分点","pp"):"%"}
      </label>
      <input type="range" min={r.method==="share"?0:-100} max={["share","points"].includes(r.method)?100:400}
        step="1" value={percent(r.change)} aria-label={tr("调整强度","Adjust strength")} onChange={e=>patch({change:e.target.valueAsNumber/100})} />
    </div>
    <details open={r.minPot!==undefined||r.maxPot!==undefined||!!r.hands}>
      <summary>{tr("下注尺度和指定手牌","Size and physical combos")}</summary>
      <div className="ol-fields">
        {(["minPot","maxPot"] as const).map(k=><label key={k}>{k==="minPot"?tr("最小底池比例 %","Min pot %"):tr("最大底池比例 %","Max pot %")}
          <input type="number" step="any" min="0" placeholder={tr("不限","Any")} value={percent(r[k])}
            onChange={e=>patch({[k]:e.target.value===""?undefined:e.target.valueAsNumber/100})} />
        </label>)}
      </div>
      <p>{tr("加注按跟齐后底池的额外增量。跟注或弃牌按待跟额与下注前底池的比例。","Raises use the increment over the pot after calling. Call and fold use price over the pot before the wager.")}</p>
      <label>{tr("实体组合，用空格分开。留空按分类选取。","Physical combos, space separated. Leave blank to use the filter.")}
        <input value={r.hands?.join(" ")??""} placeholder="AcKd QhQs"
          onChange={e=>patch({hands:e.target.value?e.target.value.split(/[,，\s]/):undefined})}
          onBlur={e=>{const s=e.target.value.trim();if(s!==e.target.value||s.includes("  ")) patch({hands:s?s.split(/\s+/):undefined});}} />
      </label>
      {!specific&&<p>{tr("具体金额取自入口菜单。其他节点可从行动线绑定正确金额。","Concrete sizes use the entry menu. Bind another node’s amount from its action line.")}</p>}
    </details>
  </section>;
}

function Settings({plan,edit}:{plan:ExperimentPlan; edit:ChangePlan}) {
  const {scenarios,inspect}=plan.rule;
  const [a,from]=useState(0), [b,to]=useState(100), [n,steps]=useState(5);
  const regular=Number.isInteger(n)&&n>=1&&n<=25&&a>=0&&b>=a&&b<=100&&(n===1||b>a);
  return <>
    <h3>{tr("回应与扫描","Response and sweep")}</h3>
    <label>{tr("求解方式","Mode")}
      <select data-model="mode" value={plan.mode} onChange={e=>edit(p=>{
        p.mode=e.target.value as ExperimentPlan["mode"];
        p.rounds=p.mode==="response"?1:128;
      })}>
        <option value="response">{tr("对手全部固定 · 精确最佳回应","Frozen opponent · exact BR")}</option>
        <option value="equilibrium">{tr("只固定选中行 · 受限重算","Only lock selected rows · re-solve")}</option>
      </select>
    </label>
    {plan.mode==="equilibrium" && <div className="ol-fields">
      <label>{tr("每组轮数上限","Rounds per solve")}
        <input type="number" min="1" max="4096" value={number(plan.rounds)} onChange={e=>edit(p=>{p.rounds=e.target.valueAsNumber;})} />
      </label>
      <label>{tr("半 NashConv / 底池 %","Half NashConv / pot %")}
        <input type="number" step="any" min="0" value={number(plan.rule.targetPctPot)}
          onChange={e=>edit(p=>{p.rule.targetPctPot=e.target.valueAsNumber;})} />
      </label>
    </div>}
    <div className="ol-pills">{scenarios.map(({scale},i)=>
      <button type="button" aria-pressed={inspect.index===i} key={i} onClick={()=>edit(p=>{p.rule.inspect.index=i;})}>{pct(scale,3)}</button>)}</div>
    <p>{tr("点选要检查的强度。0% 不应用自动规则，100% 使用所填变动。人工覆写对所有样本生效。","Pick a strength to inspect. 0% skips automatic rules. 100% applies the full change. Manual rows apply to all samples.")}</p>
    <details>
      <summary>{tr("设置扫描区间和情景权重","Range and scenario weights")}</summary>
      <div className="ol-fields ol-three">
        <label>{tr("起点 %","Start %")}<input type="number" min="0" max="100" value={number(a)} onChange={e=>from(e.target.valueAsNumber)} /></label>
        <label>{tr("终点 %","End %")}<input type="number" min="0" max="100" value={number(b)} onChange={e=>to(e.target.valueAsNumber)} /></label>
        <label>{tr("样本数","Points")}<input type="number" min="1" max="25" value={number(n)} onChange={e=>steps(e.target.valueAsNumber)} /></label>
      </div>
      <button type="button" disabled={!regular} onClick={()=>edit(p=>{
        p.rule.scenarios=Array.from({length:n},(_,i)=>({scale:(a+i*(b-a)/Math.max(1,n-1))/100,weight:1}));
        p.rule.inspect.index=n-1;
      })}>{tr("应用等距等权扫描","Use evenly spaced points")}</button>
      <p>{tr("强度严格递增，权重大于零。单点扫描使用起点。","Strengths must increase and weights must be positive. A single point uses the start.")}</p>
      {scenarios.map((s,i)=><div className="ol-fields" key={i}>
        <label>{tr("强度","Scale")} {i+1} %
          <input type="number" min="0" max="100" step="any" value={percent(s.scale)}
            onChange={e=>edit(p=>{p.rule.scenarios[i].scale=e.target.valueAsNumber/100;})}/>
        </label>
        <label>{tr("权重","Weight")} {i+1}
          <input type="number" min="0" step="any" value={number(s.weight)}
            onChange={e=>edit(p=>{p.rule.scenarios[i].weight=e.target.valueAsNumber;})}/>
        </label>
      </div>)}
    </details>
  </>;
}

export function OpponentEditor({plan,view,edit}:Props) {
  const {model}=plan.rule;
  const [selected,pick]=useState(0), index=clip(selected,model.rules.length);
  const active=model.rules[index];
  const [cursor,navigate]=useState(()=>bookmark(view));
  function bind(path:Path,amount?:string) {
    edit(p=>{
      p.path=path;
      const r=p.rule.model.rules[index];
      if(r) {
        r.path=path;
        if(amount)r.action=amount;
      }
    });
  }
  const prefix=bookmark(view);
  const roots=rootChoices(plan.path);
  const covered=[plan.path,plan.rule.observe,...model.rules.map(r=>r.path),...model.overrides.map(o=>o.path)]
    .every(path=>!path || under(plan.root,path));
  const add=()=>{
    let i=1;
    while(model.rules.some(x=>x.id==="r"+i)) i++;
    edit(p=>{p.rule.model.rules.push(newRule("underbluff","r"+i,plan.path));});
    pick(model.rules.length);
  };
  return <div className="ol-editor">
    <section>
      <div className="ol-inline">
        <label>{tr("假设名称","Hypothesis")}
          <input maxLength={80} value={model.name} onChange={e=>edit(p=>{p.rule.model.name=e.target.value;})}/>
        </label>
        <label>{tr("对手","Opponent")}
          <select value={model.seat} disabled={!!model.overrides.length} onChange={e=>edit(p=>{
            p.rule.model.seat=Number(e.target.value) as 0|1;
            p.rule.observe=null;
          })}><option value="0">OOP</option><option value="1">IP</option></select>
        </label>
      </div>
      <div className="ol-pills">
        {model.rules.map((r,i)=>
          <button type="button" aria-pressed={index===i} key={r.id} onClick={()=>pick(i)}>
            {i+1} · {t(templates[r.preset].label)} {Number.isFinite(r.change)?target(r):"—"}
          </button>)}
        <button type="button" onClick={add} disabled={count(plan)>=64}>＋ {tr("规则","Rule")}</button>
      </div>
      {active && <>
        <RuleEditor key={active.id} r={active} index={index} view={view} plan={plan} edit={edit} />
        <div className="ol-inline">
          <span>{tr("规则","Rule")} {active.id} · {active.path?pathLabel(active.path):tr("整个窗口","Whole window")}</span>
          {index>0 && <button type="button" onClick={()=>{
            edit(p=>{
              const list=p.rule.model.rules;
              [list[index-1],list[index]]=[list[index],list[index-1]];
            });
            pick(index-1);
          }}>{tr("上移","Move up")}</button>}
          <button type="button" onClick={()=>{edit(p=>{p.rule.model.rules.splice(index,1);});pick(Math.max(0,index-1));}}>
            {tr("移除","Remove")}</button>
        </div>
      </>}
      <div className="ol-fields">
        <label>{tr("规则重叠时","Overlapping rules")}
          <select value={model.conflict} onChange={e=>edit(p=>{p.rule.model.conflict=e.target.value as typeof model.conflict;})}>
            <option value="reject">{tr("拒绝并提示","Reject and review")}</option>
            <option value="compose">{tr("按顺序叠加","Compose in order")}</option>
          </select>
        </label>
        <label>{tr("三街示例","Three-street example")}
          <button type="button" onClick={()=>{
            edit(p=>{p.rule.model.rules=passiveProfile();p.rule.model.name=tr("三街被动","Passive across streets");});
            pick(0);
          }}>{tr("用被动六条替换规则","Replace with six passive rules")}</button>
        </label>
      </div>
      <p>{tr("每条规则都要命中。用行动线检查节点并删除当前树中没有的分支。人工覆写最后生效。","Each rule must match. Review the line and remove rules for absent branches. Manual changes apply last.")}</p>
      {!!model.overrides.length&&<details open>
        <summary>{tr("人工覆写","Manual rows")} · {model.overrides.reduce((a,b)=>a+Object.keys(b.rows).length,0)}</summary>
        {model.overrides.map((o,i)=><div key={JSON.stringify(o.path)}>
          <strong>{pathLabel(o.path)}</strong>
          {Object.entries(o.rows).map(([combo,mix])=><div key={combo} className="ol-inline">
            <span>{combo} · {mix.map((x,j)=>actionText(o.actions[j])+" "+pct(x,3)).join(" · ")}</span>
            <button type="button" onClick={()=>edit(p=>{
              const list=p.rule.model.overrides;
              delete list[i].rows[combo];
              if(!Object.keys(list[i].rows).length) list.splice(i,1);
            })}>{tr("清除","Clear")}</button>
          </div>)}
        </div>)}
      </details>}
    </section>
    <aside>
      <h3>{tr("行动线与检查点","Choose a line")}</h3>
      <label>{tr("观察根 · 更早的策略固定","Window root · earlier play frozen")}
        <select value={plan.root.length} onChange={e=>edit(p=>{p.root=plan.path.slice(0,Number(e.target.value));})}>
          {roots.map(path=><option key={path.length} value={path.length}>
            {under(path,prefix.path)?spotName(prefix,path.length):pathLabel(path)}
          </option>)}
        </select>
      </label>
      {!covered && <p role="alert">{tr("请选更早的根以覆盖所有锁定点和观察点。","Select an earlier root to cover all points.")}</p>}
      <p>{seatLabel(model.seat)} · {tr("检查","Inspect")} {pathLabel(plan.path)}</p>
      <div className="ol-inline">
        <span>{tr("应对方观察","Response")} · {plan.rule.observe?pathLabel(plan.rule.observe):tr("未选","None")}</span>
        {plan.rule.observe&&<button type="button" onClick={()=>edit(p=>{p.rule.observe=null;})}>{tr("清除","Clear")}</button>}
      </div>
      <PhysicalPicker key={JSON.stringify(cursor.path)} anchor={view} cursor={cursor} navigate={navigate} dirty={false}>
        {v=>v.actor===null||v.kind!=="decision"?<p>{tr("请前往一个决策节点。","Choose a decision node.")}</p>
          :v.actor===model.seat?<div className="ol-pills">
            <button type="button" onClick={()=>edit(p=>{p.path=cursor.path;})}>{tr("仅检查此处","Inspect here")}</button>
            {active&&v.study.actions.length>1&&v.study.actions.map(a=><button type="button" key={a} onClick={()=>bind(cursor.path,a)}>
              {tr("规则改为","Bind")} {label(a)}
            </button>)}
          </div>:<button type="button" onClick={()=>edit(p=>{p.rule.observe=cursor.path;})}>
            {tr("观察此处的回应","Observe response here")}</button>}
      </PhysicalPicker>
      <Settings plan={plan} edit={edit} />
    </aside>
  </div>;
}
