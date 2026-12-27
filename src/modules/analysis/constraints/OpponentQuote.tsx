import { useState, type ReactNode } from "react";
import type { ExperimentPlan } from "../../../../contracts/research-opponent";
import type { OpponentHand, OpponentPreview } from "../../../../contracts/research-opponent-report";
import { Board } from "../../../shared/ui";
import { size } from "../study-file-info";
import { label } from "./PairedPicker";
import { at, pathLabel, seatLabel, tr } from "./paired-model";
import { amount, handDraft, manual, pct, roles, round, t } from "./opponent-model";

type Inspect = (next:ExperimentPlan)=>void;
type Input = {hand?:string[];setHand:(values?:string[])=>void};
type Inspection = NonNullable<OpponentPreview["inspection"]>;
export function Pages({offset,total,count,move,disabled}:{offset:number;total:number;count:number;disabled?:boolean;move:(i:number)=>void}) {
  // A byte-bounded page may contain fewer than 24 rows. Remember the real
  // starts visited by this inspector, so previous and next stay reciprocal.
  const [trail,setTrail]=useState<number[]>([]);
  if(total<=count) return null;
  const next=offset+count;
  return <div className="ol-inline ol-pages">
    <button type="button" disabled={disabled||!offset} onClick={()=>{
      const prev=trail.filter(x=>x<offset);
      move(prev.at(-1)??Math.max(0,offset-count));
      setTrail(prev.slice(0,-1));
    }}>{tr("上一页","Back")}</button>
    <span>{offset+1}–{next} / {total}</span>
    <button type="button" disabled={disabled||next>=total} onClick={()=>{setTrail(xs=>[...xs.filter(x=>x<offset),offset]);move(next);}}>{tr("下一页","Next")}</button>
  </div>;
}
export function Figures({items}:{items:[string,ReactNode][]}) {
  return <dl className="ol-stats">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function Hand({r,row,d,onEdit,input}:{r:OpponentPreview;row:OpponentHand;d:Inspection;onEdit:Inspect;input:Input}) {
  const values=input.hand??row.after.map(x=>String(x*100));
  const [err,warn]=useState("");
  const nums=values.map(x=>x.trim()?Number(x):NaN);
  const total=nums.reduce((a,b)=>a+b,0);
  const change=(i:number,value:string)=>{
    const next=values.map((x,j)=>j===i?value:x);
    input.setHand(handDraft(row.after,next).pending?next:undefined);
    warn("");
  };
  function apply(remove=false) {
    try {
      onEdit(manual(r.plan,d.path,d.actions,row.combo,remove?null:handDraft(row.after,values).mix));
    } catch (e) {warn((e as Error).message);}
  }
  return <section className="ol-hand">
    <div className="ol-inline">
      <h3>{row.combo} · {row.locked?tr("锁定","Locked"):tr("未锁定","Free")}</h3>
      <span>{row.rules.join(" · ")||"—"}</span>
    </div>
    {!row.share?<p>{row.blocked?tr("与公共牌相撞","Blocked by the board"):
      tr("无正到达或无相容对手，不能锁定。","Zero reach or no compatible opponent. Cannot lock.")}</p>:<>
      <p>{row.roles.filter(x=>x!=="all").map(x=>t(roles[x])).join(" · ")||tr("可达组合","Reached hand")}</p>
      <Figures items={[
        [tr("范围占比","Range share"),pct(row.share,3)],[tr("当前领先权益","Current equity"),pct(row.currentEquity)],
        [tr("发完牌权益","Runout equity"),pct(row.equity)],["EV",amount(row.evBb)],
        [tr("落后改善","Improvement"),pct(row.improvement)],[tr("领先被反超","Vulnerability"),pct(row.vulnerability)],
        [tr("被跟后权益","When called"),pct(row.calledEquity)],[tr("继续范围权益","Vs continue"),pct(row.continueEquity)],
        [tr("移除差","Removal edge"),pct(row.blockerEdge)],[tr("对方弃牌","Opponent folds"),pct(row.foldChance)],
      ]}/>
      <p>{tr("角色、阻挡与对方回应参照原策略的","Roles and response evidence use source action")} {label(d.actions[d.actionIndex])} ·
        {tr(" 逐手覆写会固定这手在所有扫描点的完整频率。"," Manual rows fix this entire hand across all samples.")}</p>
      {d.actions.map((a,i)=><div className="ol-vector" key={a}>
        <span>{label(a)} · {pct(row.before[i],2)} → {pct(row.after[i],2)} · {amount(row.actionEvBb?.[i])}</span>
        <label><input type="number" aria-label={label(a)+" %"} min="0" max="100" step="any" value={values[i]}
          onChange={e=>change(i,e.target.value)}/>%</label>
        <button type="button" disabled={nums.some((x,j)=>i!==j&&!Number.isFinite(x))}
          onClick={()=>change(i,String(round(nums.reduce((z,x,j)=>i===j?z:z-x,100),10)))}>{tr("补足","Balance")}</button>
      </div>)}
      <div className="ol-inline">
        <span>{tr("总计","Total")} {Number.isFinite(total)?round(total,9)+"%":"—"}</span>
        {input.hand&&<button type="button" onClick={()=>{input.setHand();warn("");}}>
          {tr("放弃本手修改","Discard hand edits")}</button>}
        {row.rules.includes("manual")&&<button type="button" disabled={!!input.hand} onClick={()=>apply(true)}>{tr("移除覆写","Remove override")}</button>}
        <button type="button" onClick={()=>apply()}>{tr("应用并重审","Apply and review")}</button>
      </div>
      {err&&<p role="alert">{err}</p>}
    </>}
  </section>;
}

function Rows({r,d,review,edit,input}:{r:OpponentPreview;d:Inspection;review:Inspect;edit:Inspect;input:Input}) {
  const [combo,select]=useState("");
  const row=d.rows.find(x=>x.combo===combo);
  const page=(i:number)=>review({...r.plan,rule:{...r.plan.rule,inspect:{...r.plan.rule.inspect,offset:i}}});
  return <section>
    <div className="ol-inline"><h3>{tr("逐手约束","Physical rows")}</h3><Board cards={d.board} small/></div>
    <p>{tr("原策略权重下的聚合变化","Mix on the original reached range")} · {d.actions.map((a,i)=>
      label(a)+" "+pct(d.before[i],2)+" → "+pct(d.after[i],2)).join(" · ")}</p>
    <p>{tr("点选一行检查或覆写。修改后请先应用或放弃，再切换手牌。","Choose a hand to edit. Apply or discard changes before switching hands.")}</p>
    <div className="ol-table"><table>
      <thead><tr><th>{tr("组合","Hand")}</th><th>{tr("占比","Share")}</th><th>{tr("分类","Role")}</th>
        {d.actions.map(a=><th key={a}>{label(a)}</th>)}</tr></thead>
      <tbody>{d.rows.map(x=><tr key={x.combo} data-selected={x===row} onClick={e=>{if(!input.hand&&!e.currentTarget.closest("fieldset:disabled"))select(x.combo);}}>
        <th><button type="button" aria-pressed={x===row} disabled={!!input.hand}>{x.combo}{x.locked?" ✓":""}</button></th>
        <td>{pct(x.share,3)}</td>
        <td>{x.blocked?tr("撞牌","Blocked"):!x.share?tr("无到达","No reach"):x.roles.slice(1,3).map(y=>t(roles[y])).join(" · ")||"—"}</td>
        {x.before.map((z,j)=><td key={j}>{x.blocked?"—":pct(z,2)+" → "+pct(x.after[j],2)}</td>)}
      </tr>)}</tbody>
    </table></div>
    <Pages offset={d.offset} total={d.total} count={d.rows.length} disabled={!!input.hand} move={page}/>
    {row&&<Hand key={r.reportSha256+row.combo} r={r} d={d} row={row} onEdit={edit} input={input}/>}
  </section>;
}

export function OpponentQuote({r,review,edit,input}:{r:OpponentPreview;review:Inspect;edit:Inspect;input:Input}) {
  const {plan,cost:c,selection:s,inspection:d}=r;
  const {model,inspect,scenarios}=plan.rule;
  const totals=s.scenarios[inspect.index];
  // Preserve the original page identity. An omitted offset and an explicit zero
  // are distinct inputs to the reviewed plan, even though they show the same rows.
  const [explicitOrigin]=useState(inspect.siteOffset===0);
  const page=(k:Partial<ExperimentPlan["rule"]["inspect"]>,path:PathType=plan.path)=>{
    const target={...inspect,...k};
    if(k.siteOffset===0&&!explicitOrigin) delete target.siteOffset;
    review({...plan,path,rule:{...plan.rule,inspect:target}});
  };
  return <div className="ol-quote">
    <div className="ol-inline">
      <h3>{model.name} · {seatLabel(r.actor)}</h3><Board cards={r.rootBoard} small />
      <span>{r.mode==="response"?tr("固定对手回应","Exact response"):tr("受限重算","Constrained solve")+" × "+r.rounds}</span>
      <span>{scenarios.length} {tr("个情景","scenarios")} · CPU FP64</span>
    </div>
    <Figures items={[
      [tr("匹配节点","Matched nodes"),s.nodes+" / "+c.nodes],[tr("改变的组合行","Changed rows"),totals.affected],
      [tr("预计内存","Memory"),size(c.estimatedBytes+c.estimatedReaderBytes)],
      [tr("工作量","Work units"),c.work.toLocaleString()],[tr("终局组合对","Terminal cells"),c.terminalCells.toLocaleString()],
    ]}/>
    <p>{tr("已计入读档","Reader included")} {size(c.estimatedReaderBytes)} · {tr("报告预留","Report")} {size(c.estimatedArchiveBytes)} · VRAM 0 ·
      {tr(" 窗口外策略固定，原档保持不变。"," Earlier play is frozen. Source stays intact.")}</p>
    {r.pageReused&&<p role="status">{tr("已复核原档与资源，复用同一约束的预览页。确认后重新计算。",
      "Source and resources rechecked. This page uses the same reviewed constraints. Confirm to compute afresh.")}</p>}
    <div className="ol-pills">{scenarios.map(({scale},i)=>
      <button type="button" key={i} aria-pressed={i===inspect.index} disabled={!!input.hand} onClick={()=>page({index:i})}>{pct(scale,3)}</button>)}</div>
    <p>{tr("各规则命中行数","Rows matched by rule")} · {Object.entries(s.coverage).map(([k,v])=>k+" × "+v).join(" · ")}
      {" · "}{tr("原档不可达点","Unreached nodes")} {s.skippedUnreachable}
      {" · "}{tr("祖先锁定后不可达行","Unreachable after locks")} {totals.unreachableRows}
      {" · "}{tr("按序重叠","Composed")} {totals.composed}</p>
    {(totals.clipped>0||!totals.affected)&&<p role="alert">{totals.clipped?
      tr("实际可移频率不足，以下次数已到达边界。请核对实际频率。","Not enough transferable mass. Review the capped frequencies.")+" × "+totals.clipped:
      tr("当前强度没有改变任何组合。","No hand changes at this strength.")}</p>}
    {model.overrides.length>0&&<p>{tr("人工覆写包括 0% 情景。对照组不受覆写影响。","Manual rows include the zero point. The separate control stays untouched.")}</p>}
    <details open={!d||s.nodes>1}>
      <summary>{tr("符合条件的节点与到达","Matching nodes and reach")} · {s.nodes}</summary>
      <p>{tr("只改变模型方，暂按应对方原策略计到达。选中节点查看所有组合。","Reach here keeps the responder at source. Open a node for all its hands.")}</p>
      <div className="ol-table"><table>
        <thead><tr><th>{tr("路径","Line")}</th><th>{tr("公共牌","Board")}</th><th>{tr("底池","Pot")}</th>
          <th>{tr("变化行","Rows")}</th><th>{tr("到达","Reach")}</th></tr></thead>
        <tbody>{s.sites.map(x=><tr key={JSON.stringify(x.path)} data-selected={at(x.path,plan.path)}>
          <th><button type="button" disabled={!!input.hand} onClick={()=>page({offset:0},x.path)}>{pathLabel(x.path)}</button></th>
          <td>{x.board.join(" ")}</td><td>{amount(x.potCbb/100,2)}</td><td>{x.affected}</td>
          <td>{pct(x.referenceReach,5)} → {pct(x.modelReach,5)}</td>
        </tr>)}</tbody>
      </table></div>
      <Pages offset={s.siteOffset} total={s.nodes} count={s.sites.length} disabled={!!input.hand} move={v=>page({siteOffset:v})}/>
    </details>
    {d?<Rows r={r} d={d} review={review} edit={edit} input={input}/>:<p>{tr("检查点没有命中。请在上表选择节点。","The focus did not match. Inspect a matching node above.")}</p>}
  </div>;
}
type PathType=ExperimentPlan["path"];
