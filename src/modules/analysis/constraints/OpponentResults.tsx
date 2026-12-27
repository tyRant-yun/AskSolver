import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { practiceExperimentUrl } from "../../play/practice-links";
import type { ExperimentPlan } from "../../../../contracts/research-opponent";
import type { OpponentResult } from "../../../../contracts/research-opponent-report";
import { Board } from "../../../shared/ui";
import { downloadText } from "../../../shared/download";
import { label } from "./PairedPicker";
import { Figures, Pages } from "./OpponentQuote";
import { pathLabel, seatLabel, tr } from "./paired-model";
import { actionNames, amount, methods, pct, refineSweep, roles, round, signed, t, target } from "./opponent-model";

const options={
  source:["原策略","Source"],
  light:["轻度调整","Light"],
  robust:["稳健调整","Robust"],
  mean:["平均收益最优","Max mean"],
  scenario:["当前情景解","Scenario solution"],
} as const;
type Key=keyof typeof options;
const kinds=Object.keys(options) as Key[];
type Props={r:OpponentResult; revise:(p:ExperimentPlan)=>void};
const gap=(x:number)=>x===0?"0":round(x,6)||"<0.000001";
const frequency=(p:number[]|null|undefined,names:string[])=>p?p.map((x,i)=>label(names[i])+" "+pct(x,2)).join(" · "):"—";
const quality=(p:boolean|null)=>p===null?tr("精确回应","Exact BR"):p?tr("达标","Met"):tr("未达标","Not met");
const current=(r:OpponentResult,i:number)=>{
  const group=r.risk.payoffsBb[i];
  return {returnsBb:group,meanBb:group.reduce((a,x,j)=>a+x*r.risk.weights[j],0),
    worstBb:Math.min(...group),maxRegretBb:Math.max(0,...group.map((x,j)=>r.variants[j].brValueBb-x))};
};

function HeroTable({r,index,pick,revise}:{index:number;pick:Key}&Props) {
  const h=r.hero;
  if(!h)return <p>{tr("未选择应对方节点。编辑行动线并选择回应点，即可对照实体手牌和策略切换。",
    "Select a responder node in the line to compare hands and action changes.")}</p>;
  const page=(p:Partial<ExperimentPlan["rule"]["inspect"]>)=>revise({...r.plan,rule:{...r.plan.rule,inspect:{...r.plan.rule.inspect,...p}}});
  return <section>
    <div className="ol-inline">
      <h3>{seatLabel(h.actor)} · {t(options[pick])}</h3><Board cards={h.board} small/>
      <span>{pathLabel(h.path)} · {tr("待跟","To call")} {amount(h.callCbb/100,2)}</span>
    </div>
    <p>{tr("行动 EV 和到达按所选情景解。彩色列显示上方策略的逐手频率。无到达时不展示虚假收益。",
      "Reach and action EVs use the selected scenario solution. Highlighted frequencies belong to the strategy above. No EV at zero reach.")}</p>
    <div className="ol-table"><table>
      <thead><tr><th>{tr("组合","Hand")}</th><th>{tr("到达","Reach")}</th><th>{tr("原策略","Source")}</th>
        <th>{t(options[pick])}</th>{h.actions.map(a=><th key={a}>{label(a)} EV</th>)}</tr></thead>
      <tbody>{h.rows.map(x=><tr key={x.combo}>
        <th>{x.combo}</th><td>{x.blocked?tr("撞牌","Blocked"):pct(x.reach[index],6)}</td>
        <td>{x.blocked?"—":frequency(x.source,h.actions)}</td>
        <td className="ol-em">{x.blocked?"—":frequency(pick==="scenario"?x.scenarios[index]:x[pick],h.actions)}</td>
        {h.actions.map((a,i)=><td key={a}>{amount(x.actionEvBb[index]?.[i])}</td>)}
      </tr>)}</tbody>
    </table></div>
    <Pages offset={h.offset} count={h.rows.length} total={h.total} move={heroOffset=>page({heroOffset})}/>
    <details open={!!h.switchCount}>
      <summary>{tr("最先改变主要动作的实体手牌","First changes of the leading action")} · {h.switchCount}</summary>
      <p>{tr("相邻两点都有到达，最高频动作发生改变。这里只能定位区间，不推断区间内的精确临界值。",
        "Both points are reached and the most frequent action changes. An interval does not establish an exact threshold.")}</p>
      <div className="ol-pills">{h.switches.map(s=><span key={s.combo+s.low}>
        {s.combo} · {pct(s.low,4)}–{pct(s.high,4)} · {label(h.actions[s.before])} → {label(h.actions[s.after])}
      </span>)}</div>
      <Pages offset={h.switchOffset} total={h.switchCount} count={h.switches.length} move={switchOffset=>page({switchOffset})}/>
    </details>
  </section>;
}

function RiskTable({r,index,select}:{r:OpponentResult;index:number;select:(k:number)=>void}) {
  const risk=r.risk, list=r.variants;
  return <details>
    <summary>{tr("看错对手会损失多少","Cost of a mistaken read")} · {amount(risk.worstMistakeBb)}</summary>
    <p>{tr("行是按某一假设求得的策略，列是对手实际使用的策略。格子为相对该列精确最佳回应少赚的 bb，包含未收敛误差。颜色越深，损失越大。",
      "Rows are planned responses. Columns freeze an actual opponent. Cells show bb lost vs the column BR, including any solve gap. Darker cells lose more.")}</p>
    <div className="ol-table"><table><thead><tr><th>{tr("假设 / 实际","Plan / actual")}</th>
      {list.map(x=><th key={x.scale}>{pct(x.scale,4)}</th>)}</tr></thead>
      <tbody>{risk.payoffsBb.map((v,i)=><tr key={i} data-selected={i===index}>
        <th><button type="button" onClick={()=>select(i)}>{pct(list[i].scale,4)}</button></th>
        {v.map((x,j)=>{
          const loss=Math.max(0,list[j].brValueBb-x);
          return <td key={j} style={{backgroundColor:"rgba(212, 120, 54,"+(.5*loss/Math.max(1e-9,risk.worstMistakeBb))+")"}}
            title={amount(x,8)}>{amount(loss,5).replace(" bb","")}</td>;
        })}
      </tr>)}</tbody>
    </table></div>
  </details>;
}

function Metrics({r,index}:{r:OpponentResult;index:number}) {
  const h=1-r.actor, v=r.variants[index], a=r.baseline;
  const lower=-v.restricted.brBb[r.actor]-a.brBb[h];
  const upper=v.restricted.brBb[h]+a.brBb[r.actor];
  return <details>
    <summary>{tr("控制组、受限回应与未锁审计","Control, restricted and open audits")}</summary>
    <p>{tr("根收益相对平分已匹配底池，单位 bb。行动 EV 是该处向前的收益，两者不能直接相减。收益变化对照同口径控制组。调整收益比较同一个实际对手下当前解和原策略。",
      "Root values are bb above half the matched pot. Action EVs use the decision point. Delta compares like-for-like controls. Adaptation compares the new and original responder against the same realized opponent.")}</p>
    <div className="ol-table"><table>
      <thead><tr><th>{tr("对象","Audit")}</th><th>OOP EV</th><th>IP EV</th><th>OOP BR</th><th>IP BR</th><th>NashConv</th><th>{tr("半值 / 底池","Half / pot")}</th></tr></thead>
      <tbody>{[
        [tr("原档","Source"),r.source],[tr("控制","Control"),a],[tr("控制解除约束","Open control"),a.unrestricted],
        [tr("情景受限","Restricted"),v.restricted],[tr("情景解除约束","Open scenario"),v.unrestricted],
      ].map(([name,row])=>typeof row!=="string"&&<tr key={String(name)}>
        <th>{String(name)}</th>{[...row.evBb,...row.brBb,row.nashConvBb].map((x,i)=><td key={i}>{round(x,6)}</td>)}
        <td>{gap(row.halfNashConvPctPot)}%</td>
      </tr>)}</tbody>
    </table></div>
    <p>{tr("仅改对手","Only model changed")} {amount(v.fixedEvBb)} · {tr("原策略对实际对手","Source vs realized opponent")} {amount(v.frozenHeroEvBb)} · BR {amount(v.brValueBb)}</p>
    <p>{r.mode==="response"?tr("固定对手的受限差距为零只说明完成了最佳回应。解除约束后双方都可以调整。",
      "Zero restricted gap means the frozen-opponent response is exact. The open audit lets both players adjust."):
      tr("同条件控制与受限最优值之差的上下界","Bounds on the constrained value change")+" ["+signed(lower,6)+", "+signed(upper,6)+"] · "+quality(a.targetMet)+" / "+quality(v.targetMet)}</p>
    <p>{r.sourceKind} · {r.sourceRounds??"—"} {tr("轮","rounds")} · {r.qualityBasis} · {r.algorithm}</p>
    <p>{tr("原档","Study")} {r.referenceStudyId}<br/>{tr("约束","Constraints")} {r.constraintSha256}<br/>{tr("证据","Evidence")} {r.evidenceSha256}</p>
  </details>;
}

function individual(r:OpponentResult,x:number) {
  const rules=r.plan.rule.model.rules;
  if(rules.length!==1||rules[0].method==="share")return pct(x,4);
  return target({...rules[0],change:rules[0].change*x});
}

export function OpponentResults({r,revise}:Props) {
  const [index,select]=useState(r.plan.rule.inspect.index);
  const [pick,choose]=useState<Key>("scenario");
  const {variants:v,risk,hero,plan}=r, x=v[index], c=risk.certificate;
  const refine=refineSweep(r);
  const navigate=useNavigate();
  const inspect=plan.rule.inspect;
  const practice=r.mode==="response"&&!r.referenceRoot.length&&r.selection.nodes===1&&
    r.inspection?.offset===0&&r.inspection.rows.length===r.inspection.total&&
    r.selection.scenarios[index].affected>0&&!r.selection.scenarios[index].unreachableRows;
  const draw=pick==="scenario"?current(r,index):risk[pick];
  const known=r.mode==="response"||r.baseline.targetMet&&v.every(y=>y.targetMet);
  return <div className="ol-results">
    <div className="ol-inline"><h3>{plan.rule.model.name}</h3><Board cards={r.rootBoard} small/>
      <span>{tr("应对方","Responder")} {seatLabel(r.actor===0?1:0)} · {quality(x.targetMet)} · {x.rounds} {tr("轮",x.rounds===1?"round":"rounds")}</span>
    </div>
    {!known&&<p role="alert">{tr("有控制组或情景未达到目标。EV 是本次策略实算值，比较最优值时请同时看上下界。","At least one solve missed the target. EVs evaluate the returned policies. Check the bounds before interpreting optimal values.")}</p>}
    <Figures items={[
      [tr("强度","Strength"),pct(x.scale,4)],[tr("根收益","Root EV"),amount(x.heroEvBb)],
      [tr("对照变化","Vs control"),signed(x.deltaBb)],[tr("调整收益","Adaptation"),signed(x.exploitBb)],
      [tr("观察点到达","Response reach"),pct(x.observe?.reach,5)],
    ]}/>
    <div className="ol-inline">
      <label>{tr("拖动查看已算点","Browse sampled points")}
        <input type="range" min="0" max={v.length-1} value={index} disabled={v.length===1}
          onChange={e=>select(e.target.valueAsNumber)} />
      </label>
      {practice&&(index===inspect.index
        ? <button type="button" onClick={()=>navigate(practiceExperimentUrl(r.referenceStudyId,r.jobId,r.evidenceSha256))}>
            {tr("练习本情景","Practice scenario")}
          </button>
        : <button type="button" onClick={()=>revise({...plan, rule:{...plan.rule,inspect:{...inspect,index}}})}>
            {tr("改为检查此强度后再练","Inspect this strength to practice")}
          </button>)}
      {refine&&<button type="button" onClick={()=>revise(refine)}>
        {tr("加密变化区间","Refine intervals")} ＋{refine.rule.scenarios.length-v.length}
      </button>}
    </div>
    <p>{plan.rule.model.rules.map(q=>[q.id,t(roles[q.filter]),actionNames[q.action]?t(actionNames[q.action]):label(q.action),t(methods[q.method]),target(q)].join(" · ")).join(" / ")}</p>
    <div className="ol-table"><table>
      <thead><tr><th>{tr("强度","Strength")}</th><th>{tr("变化","Change")}</th><th>{tr("情景权重","Weight")}</th>
        {hero?.actions.map(a=><th key={a}>{label(a)}</th>)}
        <th>Δ EV</th><th>{tr("调整收益","Adaptation")}</th><th>{tr("质量","Quality")}</th></tr></thead>
      <tbody>{v.map((row,i)=><tr key={i} data-selected={index===i} onClick={()=>select(i)}>
        <th><button type="button" aria-pressed={index===i} onClick={()=>select(i)}>{pct(row.scale,3)}</button></th>
        <td>{individual(r,row.scale)}</td><td>{pct(risk.weights[i],3)}</td>
        {hero?.actions.map((a,j)=><td key={a}>{pct(row.observe?.frequencies?.[j],3)}</td>)}
        <td>{signed(row.deltaBb,5)}</td><td>{signed(row.exploitBb,5)}</td><td>{quality(row.targetMet)}</td>
      </tr>)}</tbody>
    </table></div>
    {r.inspection&&<p>{tr("当前情景的实际到达","Scenario reach at the focus")} {pct(x.lock.reach,5)} · {frequency(x.lock.frequencies,r.inspection.actions)}</p>}
    <p>{tr("表内频率来自应对方观察点。加密会重分邻近点权重，保持总权重和平均强度，需预检确认。小于 0.001 bb 或 0.001% 的差异本身不能证明失误。",
      "Frequencies use the response node. Refinement reweights nearby points, preserving total weight and mean strength. Review before computing. A difference below 0.001 bb or 0.001% alone does not establish a mistake.")}</p>
    <section>
      <h3>{tr("如果对手没有这么极端","When the assumption is wrong")}</h3>
      <div className="ol-pills">{kinds.map(k=><button type="button" key={k} aria-pressed={k===pick} onClick={()=>choose(k)}>{t(options[k])}</button>)}</div>
      <Figures items={[
        [tr("此策略对当前情景","Vs selected"),amount(draw.returnsBb[index])],
        [tr("加权平均","Weighted mean"),amount(draw.meanBb)],
        [tr("最差收益","Worst EV"),amount(draw.worstBb)],
        [tr("最大机会损失","Max regret"),amount(draw.maxRegretBb)],
      ]}/>
      <p>{tr("权重是主观假设。小样本请保留对手没有偏差的可能，扩大扫描区间。原策略的均衡质量见未锁审计。轻度调整将 25% 平均收益最优策略与 75% 原策略按实现权重混合。",
        "Weights are assumptions. With little evidence include no deviation and a wider interval. Check the open source audit. Light mixes 25% mean-optimal with 75% source in realization space.")}</p>
      <p>{tr("稳健方案保护原对手和指定情景，最差增益下界","Robust protects the original opponent and sampled scenarios. Guaranteed incremental floor")}
        {" "}{signed(c.lowerBb,6)} · {tr("最优上界","Upper bound")} {signed(c.upperBb,6)} · {tr("剩余差距","Gap")} {gap(c.gapBb)} bb · {c.iterations} {tr("轮","rounds")}</p>
      <p>{tr("界限只对这组已实现的对手策略有效。方案不会替换原档。","Bounds apply only to these realized opponent strategies. The original strategy stays unchanged.")}</p>
      <RiskTable r={r} index={index} select={select}/>
    </section>
    <HeroTable r={r} index={index} pick={pick} revise={revise}/>
    <Metrics r={r} index={index}/>
    <p>{tr("单次构树","One build")} {round(r.buildMs,1)} ms · {tr("分类","Classify")} {round(r.classifyMs,1)} ms ·
      {tr(" 对照"," Control")} {round(r.baselineMs,1)} ms · {tr("情景","Sweep")} {round(r.scenariosMs,1)} ms ·
      {tr(" 比较"," Compare")} {round(r.comparisonMs,1)} ms · {tr("工作进程","Worker")} {round(r.workerMs,1)} ms</p>
    <div className="ol-inline">
      <span>{tr("证据含完整计划、收益、身份与当前检查页。仅在本地保存。","Export contains the plan, payoffs, identities and inspected pages. Keep local.")}</span>
      <button type="button" onClick={()=>downloadText("opponent-plan.json",JSON.stringify(r.plan,null,2),"application/json")}>
        {tr("保存计划","Save plan")}</button>
    </div>
  </div>;
}
