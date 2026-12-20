import { useMemo, useState, type ReactNode } from "react";
import {
  classifyCombo, drawLabels, displayDrawFilter, flopOnlyDrawLabels, madeLabels,
  madeDetailLabels, type MadeDetail, emptyNodeFilters, type NodeFilters,
} from "./hand-classification";
import {
  equityBuckets, fisherEquityBuckets, fisherFineEquityBuckets,
  matchesEquityFilter,
} from "./workbench-data";
import { actionPaint as actionColor, actionDisplayOrder } from "./action-colors";
import { actionLabel } from "./action-label";
import {
  filterPreview, filterPreviewWidth, knownFilterMass, type FilterPreviewRow,
} from "./node-filter-preview";
import "./NodeFilterControls.css";

const toggle = <T extends string>(values: T[], value: T) =>
  values.includes(value) ? values.filter(v => v !== value) : [...values, value];

type SourceRow = FilterPreviewRow & { combo: string; equity: number | null };
type Fact = { row: SourceRow; type: ReturnType<typeof classifyCombo> };
const knownEquity = (row: SourceRow) =>
  Number.isFinite(row.equity) && row.equity! >= 0 && row.equity! <= 1;
const kindLabel = "牌力类型";
const fineEqIds = new Set<string>(fisherFineEquityBuckets.map(v=>v.id).filter(id=>id!=="all" && id!=="0-30" && id!=="30-50"));
const highCardLabels = new Set<string>(["A高","K高"]);
export function NodeFilterControls({
  value,onChange,actions,variant="default",showDraws=true,board,rows,
  equityStatus,requestEquity,
}: {
  value: NodeFilters;
  onChange: (v:NodeFilters)=>void;
  actions: string[];
  variant?: "default" | "fisher";
  showDraws?: boolean;
  board?: string[];
  rows?: SourceRow[];
  equityStatus?: "unavailable" | "idle" | "loading" | "ready" | "error";
  requestEquity?: ()=>void;
}) {
  const [normalized,setNormalized]=useState(false);
  const [fine,setFine]=useState(()=>fineEqIds.has(value.equity));
    const facts=useMemo<Fact[]>(()=>rows?.map(row=>({row,type: board ? classifyCombo(row.combo,board) : null}))??[],[rows,board]);
  const total=useMemo(()=>rows ? knownFilterMass(rows) : null,[rows]);
  const positive=(row:SourceRow) => (row.conditionalProbability??0)>0;
  const known=rows?.filter(row=>positive(row)&&knownEquity(row)).length??0;
  const unknown=rows?.some(row=>positive(row)&&!knownEquity(row))??false;
  const hasEq=rows===undefined || known>0;
  const possibleHandTypes=board===undefined||board.length>=3;
  const actionOrder=actionDisplayOrder(actions);
  function visual(label:string, selected:boolean, apply:()=>void, matches:(f:Fact)=>boolean, type:string) {
    if (!rows) return <button key={label} type="button" aria-label={type+" "+label} aria-pressed={selected} onClick={apply}>{label}</button>;
    const data=filterPreview(facts.filter(matches).map(f=>f.row),total,actions.length);
    const percent=data.share===null?null: data.share>0&&data.share<0.0001?"<0.01%":(100*data.share).toFixed(data.share<0.01&&data.share>0?2:1)+"%";
    const summary=actionOrder.flatMap(({action,index})=>data.mix ? [actionLabel(action)+" "+(100*data.mix[index]).toFixed(1)+"%"] : []);
    return <button key={label} type="button" className="hu-filter-row" aria-label={type+" "+label}
      aria-pressed={selected} onClick={apply} title={[label,
        percent===null?"范围占比未提供":"当前节点范围占比 "+percent,
        ...summary].join(" · ")}>
      <span>{label}</span><small>{percent??"—"}</small>
      <i className="hu-filter-track" aria-hidden="true">
        <i data-filter-bar-width={filterPreviewWidth(data.share,normalized)}
          style={{width: 100*filterPreviewWidth(data.share,normalized)+"%"}}>
          {data.mix && actionOrder.map(({action,index})=><i key={action}
            style={{width:100*data.mix![index]+"%",background:actionColor(action,actions)}}/>)}
        </i>
      </i>
    </button>;
  }
  const rowset=(content:ReactNode)=><div className={rows?"hu-filter-rowset":undefined}>{content}</div>;
  function detail(v:MadeDetail) {
    return visual(v,value.madeDetail?.includes(v)??false,
      ()=>onChange({...value,madeDetail:toggle(value.madeDetail??[],v)}),
      f=>!!f.type && f.type.details.includes(v),"成牌细分");
  }
  const buckets=variant==="fisher" ? fine ? fisherFineEquityBuckets : fisherEquityBuckets : equityBuckets;
  return <section aria-label={"组合筛选"} className="study-filters hu-combo-filters">
    <header className="hu-filter-header">
      <h4>{"组合筛选"} <span>{Object.values(value).flat().filter(v=>v!=="all").length}</span></h4>
      {rows&&<button type="button" className="hu-filter-scale" aria-pressed={normalized}
        aria-label={"按类别归一化筛选条"}
        onClick={()=>setNormalized(n=>!n)}
        title={"仅切换条形宽度，不更改筛选或百分比"}>
        <span aria-hidden="true">{"☰"}</span> {normalized?"类内满格":"绝对占比"}
      </button>}
    </header>
    {possibleHandTypes&&<fieldset>
      <legend>{kindLabel}</legend>
      {rowset(<>
        {madeLabels.map(v=>visual(v,value.made.includes(v),
          ()=>onChange({...value,made:toggle(value.made,v)}),
          f=>f.type?.made===v,"成牌筛选"))}
        {variant==="fisher"&&madeDetailLabels.filter(v=>highCardLabels.has(v)).map(detail)}
      </>)}
      {variant==="fisher"&&<details>
        <summary>{"对子与三条细分"}</summary>
        {rowset(madeDetailLabels.filter(v=>!highCardLabels.has(v)&&v!=="中底对").map(detail))}
      </details>}
    </fieldset>}
    {showDraws&&possibleHandTypes&&<fieldset>
      <legend>{"听牌与高张"}</legend>
      {rowset(drawLabels.filter(v=>v!=="顺子多出路听牌" && (board===undefined||board.length===3||
        !flopOnlyDrawLabels.some(f=>f===v))).map(v=>
          visual(displayDrawFilter(v), value.draws.includes(v),()=>onChange({...value,draws:toggle(value.draws,v)}),
            f=>!!f.type&&f.type.draws.includes(v),"听牌筛选")))}
    </fieldset>}
    <fieldset><legend>{"私牌花色"}</legend>
      {(["c","d","h","s"] as const).map(v=><button key={v} type="button" data-filter-suit={v}
        aria-label={{c:"梅花 ♣",d:"方片 ♦",h:"红桃 ♥",s:"黑桃 ♠"}[v]}
        aria-pressed={value.suits.includes(v)} onClick={()=>onChange({...value,suits:toggle(value.suits,v)})}>
        {{c:"♣",d:"♦",h:"♥",s:"♠"}[v]}
      </button>)}
    </fieldset>
    <fieldset><legend>{"行动有频率"}</legend>
      {actions.map(v=><button key={v} type="button" aria-pressed={value.actions.includes(v)}
        onClick={()=>onChange({...value,actions:toggle(value.actions,v)})}>{actionLabel(v)}</button>)}
    </fieldset>
    {possibleHandTypes&&<fieldset>
      <legend>{"权益值（EQ）"}</legend>
      {variant==="fisher"&&hasEq&&<button type="button" aria-pressed={fine} onClick={()=>setFine(f=>!f)}>{fine?"用粗档":"用细档"}</button>}
      {!hasEq&&<p className="hu-filter-eq-note">{equityStatus==="loading"
        ? "正在计算组合权益…"
        : equityStatus==="error" ? "权益计算失败，可重试。"
          : "当前节点尚无组合权益，未知值不计入任何分档。"}</p>}
      {!hasEq&&requestEquity&&["idle","error"].includes(equityStatus??"")&&
        <button type="button" onClick={requestEquity}>{"计算权益"}</button>}
      {hasEq&&rowset(buckets.map(v=>visual(v.label,value.equity===v.id,()=>onChange({...value,equity:v.id}),
        f=>matchesEquityFilter(f.row.equity,v.id),"权益筛选")))}
      {hasEq&&unknown&&<p className="hu-filter-eq-note">{"仅已知权益纳入分档；占比仍以当前节点全范围为基准。"}</p>}
    </fieldset>}
    <button type="button" onClick={()=>onChange(emptyNodeFilters)}>{"清除全部组合筛选"}</button>
    <p>{"同类任一，跨类同时满足。条形显示占当前节点范围的质量，色段是该类中的行动频率；不改变范围、权益或策略。"}</p>
  </section>;
}
export function ActiveNodeFilters({
  value,
  onChange,
}: {
  value: NodeFilters;
  onChange: (v: NodeFilters) => void;
}) {
  return (
    <div className="study-active-filters" aria-label="已启用筛选">
      {(["made", "draws", "suits", "actions"] as const).flatMap((key) =>
        value[key].map((v) => (
          <button
            key={`${key}:${v}`}
            onClick={() =>
              onChange({ ...value, [key]: value[key].filter((x) => x !== v) })
            }
          >
            {key === "actions" ? actionLabel(v) : v} ×
          </button>
        )),
      )}
      {value.madeDetail?.map((label) => (
        <button
          key={label}
          type="button"
          onClick={() =>
            onChange({
              ...value,
              madeDetail: value.madeDetail?.filter((v) => v !== label),
            })
          }
        >
          {label} ×
        </button>
      ))}
      {value.equity !== "all" && (
        <button onClick={() => onChange({ ...value, equity: "all" })}>
          EQ{" "}
          {
            [...equityBuckets, ...fisherEquityBuckets, ...fisherFineEquityBuckets].find(
              (v) => v.id === value.equity,
            )?.label
          }{" "}
          ×
        </button>
      )}
    </div>
  );
}
