import {useEffect,useRef,useState} from "react";
import {useProductLocale} from "../../i18n/product-locale";
import type {CoachGroupReading} from "../../../contracts/research-coach";
import type {MetricNumber} from "../../../contracts/research-harness";
import type {RangeFilter} from "../../../contracts/research-matrix";
import {CardText} from "./AgentCards";
import {isGroupSource} from "./agent-recovery";
import {locate,type Display} from "./agent-client";
import type {Focus} from "./research-focus";
import {agentActionLabel} from "./agent-action-label";
import {resultFrequency,resultEv,formatProbability} from "./coach-display";
import {useProbabilityUnit} from "./probability-display";

function combineFilter(filter:RangeFilter,en:boolean){
  if(!filter.allOf.length)return en?"All legal hands":"全部合法手牌";
  const draw:Record<string,string[]>={"direct":["直接听牌","direct draw"],"backdoor":["后门听牌","backdoor draw"],"none":["无听牌","no draw"],"made-flush":["已成花","made flush"],"made-straight":["已成顺","made straight"]};
  return filter.allOf.map(s=>{
    switch(s.kind){
      case "hand-class":return (en?"Hand class · ":"牌类 · ")+s.hands.join(", ");
      case "combos":return s.combos.join(", ");
      case "contains-card":return s.card;
      case "made":return (s.street==="flop-origin"?(en?"Flop: ":"翻牌起点："):"")+s.made;
      default:{
        const name=s.kind==="flush-draw"?(en?"Flush ":"同花"):(en?"Straight ":"顺子");
        const street=s.street==="flop-origin"?(en?" (flop origin)":"（翻牌起点）"):"";
        return name+draw[s.draw][en?1:0]+street+("suit" in s&&s.suit?" "+s.suit:"");
      }
    }
  }).join(" · ");
}
function metric(v:MetricNumber,en:boolean,kind:"frequency"|"ev"|"share"){
  if(v.state==="ready")return kind==="frequency"?resultFrequency(v.value):kind==="share"?formatProbability(v.value):resultEv(v.value,undefined," bb");
  return v.state==="deferred"?(en?"Not evaluated":"未计算"):
    v.state==="absent"?(en?"Unavailable":"无可用值"):(en?"Read failed":"读取失败");
}
export function CoachGroupEvidence({evidence,focus,display,disabled}:{
  evidence:CoachGroupReading;focus:Focus|null;display:Display;disabled:boolean;
}){
  const {locale}=useProductLocale(),en=locale==="en",t=(zh:string,en:string)=>locale==="en"?en:zh;
  useProbabilityUnit(); // render existing raw fractions whenever global %/‰ preference changes
  const {data,ref}=evidence,identity=ref.identity;
  const groups="relation" in data?[data.left,data.right]:data.groups;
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
  return <section ref={card} className="rl-evidence" data-coach-evidence={ref.receiptSha256} data-source-rendered={rendered}>
    <header className="rl-evidence-header">
      <div className="rl-evidence-kicker">
        <span>{t("已核实范围证据","Verified range evidence")}</span>
        <span className="rl-evidence-context" data-current={rendered}>{rendered?t("来源已显示","Source shown"):t("原始研究","Archived source")}</span>
      </div>
      <h3>{identity.seat===0?"OOP":"IP"} · {"relation" in data?t("范围对照","Range comparison"):t("分组范围","Range groups")}</h3>
      <CardText text={identity.board.join("")}/>
      <small>{identity.studyId.slice(0,8)} · {identity.path.length?t("行动线","Action line")+" "+identity.path.join(" / "):t("根节点","Root")}</small>
    </header>
    <div className="rl-tutor-muted">
      {t("根节点相对到达率","Relative reach from root")} {formatProbability(data.rootRelativeReach)}
      {data.sourceLineReach!==null&&<> · {t("来源行动线","Source line")} {formatProbability(data.sourceLineReach)}</>}
    </div>
    {data.proof.projection!=="exact"&&<p className="rl-tutor-muted">{t("证据覆盖不完整；下列频率只描述档内已观察范围，不能代表完整合法范围。","Incomplete or sampled coverage; frequencies describe only archived observations, not the entire legal range.")}</p>}
    {data.rootRelativeReach>0&&data.rootRelativeReach<0.001&&<small className="rl-tutor-muted">{t("此节点到达率极低；不要把它当作常见局面。","Very low node reach; not representative of common situations.")}</small>}
    {data.proof.sourceQuality==="unmet"&&<p className="rl-tutor-muted">{t("源策略全局精度未达目标。","Source strategy did not meet its global target.")}</p>}
    {data.proof.sourceQuality==="unknown"&&<p className="rl-tutor-muted">{t("源策略精度未知。","Source strategy accuracy is unknown.")}</p>}
    {data.proof.sourceQuality==="not-evaluated"&&<p className="rl-tutor-muted">{t("源策略尚未做全局精度评估。","Global accuracy has not been evaluated.")}</p>}
    {groups.map(g=><div key={g.id} className="rl-coach-group">
      <b>{combineFilter(g.filter,en)}</b>
      <span> · {g.coverage.positive} {t("有效组合","positive-reach combos")} / {g.coverage.legal} {t("合法","legal")}</span>
      {g.coverage.absentLegal>0&&<div>{g.coverage.absentLegal} {t("合法组合缺失（不能按零权重处理）","legal rows absent (not assumed zero)")}</div>}
      {g.coverage.zeroReach>0&&<small>{g.coverage.zeroReach} {t("零到达","zero reach")}</small>}
      <div>{t("已观察节点范围份额","Observed node-range share")} {metric(g.share,en,"share")}</div>
      <div>{t("组内策略 EV","Group strategy EV")} {metric(g.evBb,en,"ev")} · EQ {metric(g.equity,en,"frequency")}</div>
      {!rendered && canLocate && g.actions.length > 0 && g.actions.length <= 5 &&
        g.filter.allOf.some(s=>s.kind==="hand-class") &&
        <div data-class-frequencies>
          {t("组内频率","Within group")} · {g.actions.map(a=>
            agentActionLabel(a.action)+" "+metric(a.conditionalFrequency,en,"frequency")
          ).join(" · ")}
        </div>}
      {g.share.state==="ready"&&g.share.value>0&&g.share.value<0.001&&<small className="rl-tutor-muted">{t("范围份额极低；组内高频不代表全范围贡献高。","Very low group share; a high within-group frequency need not contribute much to the range.")}</small>}
      {rendered&&g.actions.length>0&&<div role="table" aria-label={t("分组行动频率与EV","Group action frequency and EV")} className="rl-coach-action-table">
        <div role="row" className="rl-coach-action-row"><small role="columnheader">{t("行动","Action")}</small><small role="columnheader">{t("组内频率","Within group")}</small><small role="columnheader">{t("节点频率贡献","Node contribution")}</small><small role="columnheader">{t("固定动作 EV","Fixed-action EV")}</small></div>
        {g.actions.map(a=><div role="row" className="rl-coach-action-row" key={a.action} data-action={a.action}>
          <span role="cell">{agentActionLabel(a.action)}</span>
          <span role="cell" data-group-frequency>{metric(a.conditionalFrequency,en,"frequency")}</span>
          <span role="cell" data-node-contribution>{metric(a.observedRangeContribution,en,"share")}</span>
          <span role="cell" data-fixed-action-ev>{metric(a.fixedActionEvBb,en,"ev")}</span>
        </div>)}
      </div>}
    </div>)}
    {rendered&&"relation" in data&&<div className="rl-coach-group">
      <b>{t("同节点描述性对照（非因果证明）","Same-node descriptive comparison (not causal)")}</b>
      {data.match!=="none"&&<div>{data.matchedPairs} {t("配对","matched pairs")} · {data.matchedWeight==="common-min"?t("共同最小权重","Common-min weight"):t("各自到达权重","Own reach weights")}</div>}
      {data.matchedActions.map(a=><div className="rl-tutor-row" key={a.action}>
        <span>{agentActionLabel(a.action)}</span><span>{metric(a.leftFrequency,en,"frequency")} / {metric(a.rightFrequency,en,"frequency")}</span>
      </div>)}
    </div>}
    <div className="rl-tutor-muted">{t("组内频率=组内联合到达权重下的行动频率；节点频率贡献=该组的行动权重÷节点全部已观察联合权重。两者都是概率，不是下注金额；重叠组不可直接相加。","Within group uses group-compatible joint reach; node contribution divides the group’s action-weighted mass by all observed node-compatible joint mass. Both are probabilities, not bet amounts; overlapping groups cannot be added.")}</div>
    {rendered&&<small>{t("工作台显示来源节点；上方是独立分组证据，未对矩阵应用筛选。","The underlying node is shown; the groups above are separate evidence, not an applied matrix filter.")}</small>}
    {!rendered&&canLocate&&<button type="button" disabled={disabled||!!status&&!!request.current} onClick={()=>void show()}>{t("定位来源并展开对照","Locate source and expand evidence")}</button>}
    {!canLocate&&<small>{t("此席位不是当前行动方；仅显示已核实来源摘要。","This seat is not acting; only the verified source summary is shown.")}</small>}
    {status&&<div role="status">{status}</div>}
  </section>;
}
