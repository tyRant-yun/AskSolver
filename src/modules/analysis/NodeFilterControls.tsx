import {strategyShareEmphasis,strategyReachPaint,type ReachPresentation} from "./effective-reach";
import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies} from "./conditional-frequency-display";
import { formatProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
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
  value,onChange,actions,variant="default",showDraws=true,board,rows,reachPresentation,
  equityStatus,requestEquity,
}: {
  value: NodeFilters;
  onChange: (v:NodeFilters)=>void;
  actions: string[];
  variant?: "default" | "fisher";
  showDraws?: boolean;
  board?: string[];
  rows?: SourceRow[];
  reachPresentation?:ReachPresentation;
  equityStatus?: "unavailable" | "idle" | "loading" | "ready" | "error";
  requestEquity?: ()=>void;
}) {
  const raw=useRawConditionalFrequencies();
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
  function visual(rawLabel:string, selected:boolean, apply:()=>void, matches:(f:Fact)=>boolean, type:string) {
    const label = studyTerm(rawLabel);
    if (!rows) return <button key={rawLabel} type="button" aria-label={type+" "+label} aria-pressed={selected} onClick={apply}>{label}</button>;
    const data=filterPreview(facts.filter(matches).map(f=>f.row),total,actions.length);
    const percent=data.share===null?null:formatProbability(data.share,{digits:1});
    const emphasis=strategyShareEmphasis(data.share,reachPresentation?.verified===true,raw);
    const distribution=projectConditionalFrequency(data.mix,actions.length,raw);
    const summary=actionOrder.flatMap(({action,index})=>data.mix ? [actionLabel(action, undefined, getProductLocale())+" "+conditionalFrequencyLabel(distribution,index)] : []);
    return <button key={rawLabel} type="button" className="hu-filter-row" data-reach-emphasis={emphasis} aria-label={type+" "+label}
      aria-pressed={selected} onClick={apply} title={[label,
        percent===null?studyText("rangeShareUnavailable"):studyText("currentNodeRangeShare")+percent,
        ...summary].join(" · ")}>
      <span>{label}</span><small>{percent??"—"}</small>
      <i className="hu-filter-track" aria-hidden="true">
        <i data-filter-bar-width={filterPreviewWidth(data.share,normalized)}
          style={{width: 100*filterPreviewWidth(data.share,normalized)+"%"}}>
          {data.mix && actionOrder.map(({action,index})=><i key={action}
            style={{width:100*(distribution.values[index]??0)+"%",background:strategyReachPaint(actionColor(action,actions),emphasis)}}/>)}
        </i>
      </i>
    </button>;
  }
  const rowset=(content:ReactNode)=><div className={rows?"hu-filter-rowset":undefined}>{content}</div>;
  function detail(v:MadeDetail) {
    return visual(v,value.madeDetail?.includes(v)??false,
      ()=>onChange({...value,madeDetail:toggle(value.madeDetail??[],v)}),
      f=>!!f.type && f.type.details.includes(v),studyText("madeHandClasses"));
  }
  const buckets=variant==="fisher" ? fine ? fisherFineEquityBuckets : fisherEquityBuckets : equityBuckets;
  return <section aria-label={studyText("comboFilters")} className="study-filters hu-combo-filters">
    <header className="hu-filter-header">
      <h4>{studyText("comboFilters")} <span>{Object.values(value).flat().filter(v=>v!=="all").length}</span></h4>
      {rows&&<button type="button" className="hu-filter-scale" aria-pressed={normalized}
        aria-label={studyText("normalizeFilterBarsByCategory")}
        onClick={()=>setNormalized(n=>!n)}
        title={studyText("changesOnlyBarWidthNotFiltersOrPercentages")}>
        <span aria-hidden="true">{"☰"}</span> {normalized?studyText("normalized"):studyText("absoluteShare")}
      </button>}
    </header>
    {possibleHandTypes&&<fieldset>
      <legend>{studyTerm(kindLabel)}</legend>
      {rowset(<>
        {madeLabels.map(v=>visual(v,value.made.includes(v),
          ()=>onChange({...value,made:toggle(value.made,v)}),
          f=>f.type?.made===v,studyText("madeHandFilter")))}
        {variant==="fisher"&&madeDetailLabels.filter(v=>highCardLabels.has(v)).map(detail)}
      </>)}
      {variant==="fisher"&&<details>
        <summary>{studyText("pairAndTripsClasses")}</summary>
        {rowset(madeDetailLabels.filter(v=>!highCardLabels.has(v)&&v!=="中底对").map(detail))}
      </details>}
    </fieldset>}
    {showDraws&&possibleHandTypes&&<fieldset>
      <legend>{studyText("drawsAndHighCards")}</legend>
      {rowset(drawLabels.filter(v=>v!=="顺子多出路听牌" && (board===undefined||board.length===3||
        !flopOnlyDrawLabels.some(f=>f===v))).map(v=>
          visual(displayDrawFilter(v), value.draws.includes(v),()=>onChange({...value,draws:toggle(value.draws,v)}),
            f=>!!f.type&&f.type.draws.includes(v),studyText("drawFilter"))))}
    </fieldset>}
    <fieldset><legend>{studyText("holeCardSuit")}</legend>
      {(["c","d","h","s"] as const).map(v=><button key={v} type="button" data-filter-suit={v}
        aria-label={{c:studyText("clubs"),d:studyText("diamonds"),h:studyText("hearts"),s:studyText("spades")}[v]}
        aria-pressed={value.suits.includes(v)} onClick={()=>onChange({...value,suits:toggle(value.suits,v)})}>
        {{c:"♣",d:"♦",h:"♥",s:"♠"}[v]}
      </button>)}
    </fieldset>
    <fieldset><legend>{studyText("actionWithPositiveFrequency")}</legend>
      {actions.map(v=><button key={v} type="button" aria-pressed={value.actions.includes(v)}
        onClick={()=>onChange({...value,actions:toggle(value.actions,v)})}>{actionLabel(v, undefined, getProductLocale())}</button>)}
    </fieldset>
    {possibleHandTypes&&<fieldset>
      <legend>{studyText("equityEq")}</legend>
      {variant==="fisher"&&hasEq&&<button type="button" aria-pressed={fine} onClick={()=>setFine(f=>!f)}>{fine?studyText("coarseBuckets"):studyText("fineBuckets")}</button>}
      {!hasEq&&<p className="hu-filter-eq-note">{equityStatus==="loading"
        ? studyText("computingComboEquity")
        : equityStatus==="error" ? studyText("equityCalculationFailedRetry")
          : studyText("noComboEquityAtThisNodeUnknownValues")}</p>}
      {!hasEq&&requestEquity&&["idle","error"].includes(equityStatus??"")&&
        <button type="button" onClick={requestEquity}>{studyText("computeEquity")}</button>}
      {hasEq&&rowset(buckets.map(v=>visual(v.label,value.equity===v.id,()=>onChange({...value,equity:v.id}),
        f=>matchesEquityFilter(f.row.equity,v.id),studyText("equityFilter"))))}
      {hasEq&&unknown&&<p className="hu-filter-eq-note">{studyText("onlyKnownEquitiesEnterBucketsSharesStillUse")}</p>}
    </fieldset>}
    <button type="button" onClick={()=>onChange(emptyNodeFilters)}>{studyText("clearAllComboFilters")}</button>
    <p>{studyText("matchAnyWithinACategoryAndAllAcross")}</p>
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
    <div className="study-active-filters" aria-label={studyText("activeFilters")}>
      {(["made", "draws", "suits", "actions"] as const).flatMap((key) =>
        value[key].map((v) => (
          <button
            key={`${key}:${v}`}
            onClick={() =>
              onChange({ ...value, [key]: value[key].filter((x) => x !== v) })
            }
          >
            {key === "actions" ? actionLabel(v, undefined, getProductLocale()) : studyTerm(v)} ×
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
          {studyTerm(label)} ×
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
