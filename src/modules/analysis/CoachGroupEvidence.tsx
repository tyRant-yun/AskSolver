import {useEffect,useRef,useState} from "react";
import {useProductLocale} from "../../i18n/product-locale";
import {consistentGroupRates, readingGroups, type CoachGroupReading} from "../../../contracts/research-coach";
import type {MetricNumber} from "../../../contracts/research-harness";
import type {RangeFilter} from "../../../contracts/research-matrix";
import {CardText} from "./AgentCards";
import {isGroupSource} from "./agent-recovery";
import {locate,type Display} from "./agent-client";
import type {Focus} from "./research-focus";
import {agentActionLabel} from "./agent-action-label";
import {resultFrequency,resultEv,formatProbability} from "./coach-display";
import {useProbabilityUnit} from "./probability-display";
import type {CoachReading} from "./coach-steps";

const madeNames = {
  "high-card":"高牌", pair:"一对", "two-pair":"两对", trips:"三条", straight:"顺子",
  flush:"同花", "full-house":"葫芦", quads:"四条", "straight-flush":"同花顺",
};
function combineFilter(filter:RangeFilter,en:boolean){
  if(!filter.allOf.length)return en?"No hand filter":"不限牌型";
  const draw:Record<string,string[]>={"direct":["直接听牌","direct draw"],"backdoor":["后门听牌","backdoor draw"],"none":["无听牌","no draw"],"made-flush":["已成花","made flush"],"made-straight":["已成顺","made straight"]};
  return filter.allOf.map(s=>{
    switch(s.kind){
      case "hand-class":return (en?"Hand class · ":"牌类 · ")+s.hands.join(", ");
      case "combos":return s.combos.join(", ");
      case "contains-card":return s.card;
      case "made":return (s.street==="flop-origin"?(en?"Flop · ":"翻牌 · "):"")+(en?s.made.replaceAll("-"," "):madeNames[s.made]);
      default:{
        const name=s.kind==="flush-draw"?(en?"Flush ":"同花"):(en?"Straight ":"顺子");
        const street=s.street==="flop-origin"?(en?" (flop origin)":"（翻牌起点）"):"";
        const privateCount=s.kind==="flush-draw"&&s.privateCards!==undefined?
          (en?" · hole cards of suit ":" · 同花色底牌 ")+s.privateCards:"";
        return name+draw[s.draw][en?1:0]+street+("suit" in s&&s.suit?" "+s.suit:"")+privateCount;
      }
    }
  }).join(" · ");
}
function metric(v:MetricNumber,en:boolean,kind:"frequency"|"ev"|"share",stored=false){
  if(v.state==="ready")return kind==="frequency"?resultFrequency(v.value):kind==="share"?formatProbability(v.value):resultEv(v.value,undefined," bb");
  if(v.state==="deferred"&&stored)return en?"Not read":"本次未读取";
  return v.state==="deferred"?(en?"Not evaluated":"未计算"):
    v.state==="absent"?(en?"Unavailable":"无可用值"):(en?"Read failed":"读取失败");
}
export function CoachGroupEvidence({evidence,readings,focus,display,disabled}:{
  evidence:CoachGroupReading;readings?:CoachReading[];focus:Focus|null;display:Display;disabled:boolean;
}){
  const {locale}=useProductLocale(),en=locale==="en",t=(zh:string,en:string)=>locale==="en"?en:zh;
  useProbabilityUnit(); // render existing raw fractions whenever global %/‰ preference changes
  const {data,ref}=evidence,identity=ref.identity;
  const groups=readingGroups(evidence);
  const stored=identity.valueAvailability==="stored-deferred";
  // Read the acting range from the same checked node, never from the
  // highlighted hand, a different study, or a sum of possibly overlapping groups.
  const node=readings?.find(r=>r.absoluteReach>0 && r.absoluteReach===data.rootRelativeReach &&
    JSON.stringify(r.ref.identity)===JSON.stringify(identity) &&
    r.frequencies?.length===identity.actions.length && r.frequencies.every(p=>p>=0&&p<=1) &&
    Math.abs(r.frequencies.reduce((sum,p)=>sum+p,0)-1)<1e-6);
  const [ack,setAck]=useState(false),[status,setStatus]=useState("");
  const request=useRef<AbortController|null>(null);
  const card=useRef<HTMLElement|null>(null);
  const panel=groups.some(g=>g.filter.allOf.some(f=>f.kind==="made"||f.kind==="flush-draw"||f.kind==="straight-draw")) ? "composition" : "strategy";
  const matched=isGroupSource(focus,identity,panel);
  // If a human changes the study or selected node, the previous location is
  // historical. Returning to it manually does not resurrect our old ACK.
  useEffect(()=>{if(!matched){setAck(false);setStatus("");}},[matched]);
  useEffect(()=>()=>request.current?.abort(),[]);
  const canLocate=identity.kind==="decision"&&identity.seat===identity.actor;
  const rendered=ack&&matched;
  useEffect(()=>{if(rendered)card.current?.scrollIntoView({block:"nearest"});},[rendered]);
  async function show(){
    if(disabled||request.current||!canLocate)return;
    const c=new AbortController();request.current=c;setStatus(t("正在定位…","Locating…"));
    try{
      const f=await locate({studyId:identity.studyId,path:identity.path,seat:identity.seat,panel},display,c.signal);
      if(!isGroupSource(f,identity,panel))throw Error(t("未确认来源节点。","The source node was not confirmed."));
      setAck(true);setStatus("");
    }catch{
      if(!c.signal.aborted){setAck(false);setStatus(t("无法定位此节点；不会显示为当前筛选。","Could not locate this node; no active filter is claimed."));}
    }finally{request.current=null;}
  }
  const rows=groups.map(g=>{
    const rates=canLocate && data.rootRelativeReach>0 && consistentGroupRates(g);
    // The example must have its own observed strategy. Absent rows and
    // zero-weight hands never inherit a group average.
    const example=rates && g.filter.allOf.length && g.coverage.positive>1 && g.actions.length<=3
      ? g.samples.find(s=>s.availability==="available" && s.jointMass!==null && s.jointMass>0 &&
          s.jointMass<=g.coverage.jointMass && s.frequencies &&
          Math.abs(s.frequencies.reduce((sum,p)=>sum+p,0)-1)<1e-6)
      : undefined;
    return <div key={g.id} className="rl-coach-group">
      <b>{combineFilter(g.filter,en)}</b>
      <span> · {g.coverage.positive} {t("有效组合","positive-reach combos")} / {g.coverage.legal} {t("合法","legal")}</span>
      {!rendered && rates &&
        <div data-class-frequencies>
          {t("组内频率","Within group")} · {g.actions.map(a=>
            agentActionLabel(a.action)+" "+metric(a.conditionalFrequency,en,"frequency")
          ).join(" · ")}
        </div>}
      {example?.frequencies && <div data-combo-example={example.combo}>
        {t("单手示例","Example hand")} · <CardText text={example.combo}/> · {example.frequencies.map((p,i)=>
          agentActionLabel(identity.actions[i])+" "+resultFrequency(p)).join(" · ")}
        {example.equity.state==="ready" && ["archived-ready","fixed-policy-ready"].includes(identity.valueAvailability) &&
          " · EQ "+resultFrequency(example.equity.value)}
      </div>}
      {canLocate && !rates && g.coverage.jointMass>0 &&
        <div>{t("未能核对行动频率与分母。","Action rates and denominators could not be verified.")}</div>}
      {g.coverage.boardBlocked>0&&<div>{g.coverage.boardBlocked} {t("组合被公共牌阻断，已排除","board-blocked combos excluded")}</div>}
      {g.coverage.absentLegal>0&&<div>{g.coverage.absentLegal} {t("合法组合缺失（不能按零权重处理）","legal rows absent (not assumed zero)")}</div>}
      {g.coverage.zeroReach>0&&<div>{g.coverage.zeroReach} {t("档内组合联合到达权重为零","archived combos with zero joint reach")}</div>}
      {g.coverage.jointMass===0&&<div>{t("没有正权重组合，无法计算组内频率。","No positive weight for a within-group frequency.")}</div>}
      {(!canLocate || rates || g.coverage.jointMass===0) &&
        <div>{t("占档内可查范围","Observed node-range share")} {metric(g.share,en,"share")}</div>}
      <div>{t("组内策略 EV","Group strategy EV")} {metric(g.evBb,en,"ev",stored)} · EQ {metric(g.equity,en,"frequency",stored)}</div>
      {g.share.state==="ready"&&g.share.value>0&&g.share.value<0.001&&<small className="rl-tutor-muted">{t("范围份额极低；组内高频不代表全范围贡献高。","Very low group share; a high within-group frequency need not contribute much to the range.")}</small>}
      {rendered&&rates&&<div role="table" aria-label={t("分组行动频率与EV","Group action frequency and EV")} className="rl-coach-action-table">
        <div role="row" className="rl-coach-action-row"><small role="columnheader">{t("行动","Action")}</small><small role="columnheader">{t("组内频率","Within group")}</small><small role="columnheader">{t("节点频率贡献","Node contribution")}</small><small role="columnheader">{t("固定动作 EV","Fixed-action EV")}</small></div>
        {g.actions.map(a=><div role="row" className="rl-coach-action-row" key={a.action} data-action={a.action}>
          <span role="cell">{agentActionLabel(a.action)}</span>
          <span role="cell" data-group-frequency>{metric(a.conditionalFrequency,en,"frequency")}</span>
          <span role="cell" data-node-contribution>{metric(a.observedRangeContribution,en,"share")}</span>
          <span role="cell" data-fixed-action-ev>{metric(a.fixedActionEvBb,en,"ev",stored)}</span>
        </div>)}
      </div>}
    </div>;
  });
  return <section ref={card} className="rl-evidence" data-coach-evidence={ref.receiptSha256} data-source-rendered={rendered}>
    <header className="rl-evidence-header">
      <div className="rl-evidence-kicker">
        <span>{canLocate && groups.some(g=>g.coverage.jointMass>0 && !consistentGroupRates(g))
          ?t("频率待核对","Rates need verification")
          :t("已核实范围证据","Verified range evidence")}</span>
        <span className="rl-evidence-context" data-current={rendered}>{rendered?t("来源已显示","Source shown"):t("原始研究","Archived source")}</span>
      </div>
      <h3>{identity.seat===0?"OOP":"IP"} · {"relation" in data?t("范围对照","Range comparison"):t("分组范围","Range groups")} · <CardText text={identity.board.join("")}/></h3>
    </header>
    {canLocate && node?.frequencies && <div data-node-frequencies>
      {t("全范围","Acting range")} · {node.frequencies.map((p,i)=>agentActionLabel(identity.actions[i])+" "+resultFrequency(p)).join(" · ")}
    </div>}
    {data.proof.projection==="sampled"&&<div className="rl-tutor-muted">{t("仅为抽样结果，不能代替完整分组。","Sample only. These rates do not cover the complete group.")}</div>}
    {data.proof.projection==="incomplete"&&<div className="rl-tutor-muted">{t("证据覆盖不完整。仅统计档内可查组合，无法据此判断缺失的牌是否在模型范围外。","Coverage is limited to observed combos. Missing rows alone cannot establish exclusion from the model range.")}</div>}
    {data.rootRelativeReach>0&&data.rootRelativeReach<0.001&&<small className="rl-tutor-muted">{t("此节点到达率极低，不代表常见局面。","Very low node reach. This spot is rare.")}</small>}
    {data.proof.sourceQuality==="unmet"&&<div className="rl-tutor-muted">{t("源策略全局精度未达目标。","Source strategy did not meet its global target.")}</div>}
    {data.proof.sourceQuality==="unknown"&&<div className="rl-tutor-muted">{t("源策略精度未知。","Source strategy accuracy is unknown.")}</div>}
    {data.proof.sourceQuality==="not-evaluated"&&<div className="rl-tutor-muted">{t("源策略尚未做全局精度评估。","Global accuracy has not been evaluated.")}</div>}
    {!rendered && (groups.length>2 || identity.actions.length>5)
      ? <details><summary>{t("查看组内频率与覆盖","Within-group rates and coverage")} · {groups.length}</summary>{rows}</details>
      : rows}
    {rendered&&"relation" in data&&<div className="rl-coach-group">
      <b>{t("同节点描述性对照（非因果证明）","Same-node descriptive comparison (not causal)")}</b>
      {data.match!=="none"&&<div>{data.matchedPairs} {t("配对","matched pairs")} · {data.matchedWeight==="common-min"?t("共同最小权重","Common-min weight"):t("各自到达权重","Own reach weights")}</div>}
      {data.matchedActions.map(a=><div className="rl-tutor-row" key={a.action}>
        <span>{agentActionLabel(a.action)}</span><span>{metric(a.leftFrequency,en,"frequency")} / {metric(a.rightFrequency,en,"frequency")}</span>
      </div>)}
    </div>}
    <details className="rl-tutor-muted">
      <summary>{t("来源与统计口径","Source and denominators")} · {identity.studyId.slice(0,8)}</summary>
      <div>{identity.path.length?t("行动线","Action line")+" "+identity.path.join(" / "):t("根节点","Root")}</div>
      <div>{t("从档案根节点到这里（含发牌）","Reach from study root including deals")} {formatProbability(data.rootRelativeReach)}
        {data.sourceLineReach!==null&&<> · {t("来源行动线","Source line")} {formatProbability(data.sourceLineReach)}</>}
      </div>
      {t("组内频率看这组牌多常做这个动作，按组内联合到达权重加权。节点频率贡献用该组的行动权重除以节点全部可查联合权重。都不表示该组占下注范围的比例。重叠组不能直接相加。",
        "Within-group rates use joint reach in that group. Node contribution divides the group's action mass by all observed joint reach at the node. Neither gives the group's share of the betting range. Do not add overlapping groups.")}
    </details>
    {rendered&&<small>{t("工作台显示来源节点；上方是独立分组证据，未对矩阵应用筛选。","The underlying node is shown; the groups above are separate evidence, not an applied matrix filter.")}</small>}
    {!rendered&&canLocate&&<button type="button" disabled={disabled||!!status&&!!request.current} onClick={()=>void show()}>{t("定位来源并展开对照","Locate source and expand evidence")}</button>}
    {!canLocate&&<small>{t("此席位不是当前行动方；仅显示已核实来源摘要。","This seat is not acting; only the verified source summary is shown.")}</small>}
    {status&&<div role="status">{status}</div>}
  </section>;
}
