import { Desktop,type Feature } from "./Desktop";
import {useEffect,useMemo,useState} from "react";
import {useProductLocale} from "../../src/i18n/product-locale";
import {ResultMatrix} from "../../src/modules/analysis/ResultViews";
import {StrategyActions} from "../../src/modules/analysis/StrategyActions";
import {rangeClasses,comboKey} from "../../src/modules/analysis/workbench-data";
import {readIndex,readNode,hasChild,actionsFor,rowsFor,sizeContext,type NodePath,type FixedNode} from "./adapter";
type Index=Awaited<ReturnType<typeof readIndex>>;
const suit:Record<string,string>={s:"♠",h:"♥",d:"♦",c:"♣"};
const cards=(v:string)=>v.match(/../g)?.map(c=>c[0]+suit[c[1]]).join(" ")??v;
const pct=(v:number|null|undefined)=>v==null?"—":(v*100).toFixed(2)+"%";
const ev=(v:number|null|undefined)=>v==null?"—":v.toFixed(2)+" bb";
export function MiniStudy(){
 const {locale}=useProductLocale();const t=(zh:string,en:string)=>locale==="en"?en:zh;
 const [feature,show]=useState<Feature>();const [meta,setMeta]=useState<Index>();const [node,setNode]=useState<FixedNode>();const [loading,setLoading]=useState(true);const [error,setError]=useState("");
 const [hero,setHero]=useState("7s7h");const [metric,setMetric]=useState<"strategy"|"equity"|"ev">("strategy");const [highlight,setHighlight]=useState<string>();
 const [selectedHand,setSelectedHand]=useState("77");
 async function open(m:Index,path:NodePath){
  setLoading(true);setError("");setHighlight(undefined);
  try{setNode(await readNode(m,"astra",path));}catch(e){setError(String(e));}finally{setLoading(false);}
 }
 useEffect(()=>{let mounted=true;readIndex().then(m=>{if(mounted){setMeta(m);void open(m,[]);}}).catch(e=>{if(mounted){setError(String(e));setLoading(false);}});return()=>{mounted=false}},[]);
 const actor=node?.actor??0,actions=useMemo(()=>node?actionsFor(node):[],[node]),rows=useMemo(()=>node&&node.kind==="decision"?rowsFor(node,actor):[],[node,actor]);
 const classes=useMemo(()=>rangeClasses(rows),[rows]);const combos=useMemo(()=>rows.filter(r=>r.hand===selectedHand&&(r.conditionalProbability??0)>0),[rows,selectedHand]);const picked=combos.find(r=>comboKey(r.combo)===comboKey(hero))??combos[0];
 const select=(hand:string)=>{setSelectedHand(hand);const first=rows.find(r=>r.hand===hand&&(r.conditionalProbability??0)>0);if(first)setHero(first.combo);};
 const full="?case=astra&node="+encodeURIComponent(node?.key??"root")+"&combo="+encodeURIComponent(picked?.combo??hero);
 const choices=actions.map((action,index)=>({action,index,frequency:node?.original.frequencies?.[index]??null}));
 const go=(step:number|string)=>{if(meta&&node&&hasChild(meta,"astra",node.path,step))void open(meta,[...node.path,step]);else if(node&&typeof step==="number")show(node.actions[step]==="fold"||node.moves[step].allIn&&node.actions[step]==="call"?"end":node.board.length===4&&["check","call"].includes(node.actions[step])?"river":"branch");};
 const exportedCards=node?.cards?.filter(c=>meta&&node&&hasChild(meta,"astra",node.path,c.card))??[];
 return <main className="mini-study" aria-label={t("交互式固定解","Interactive fixed solution")}>
  <Desktop feature={feature} close={()=>show(undefined)}/><header><b>{t("研究工作台","Research workbench")}</b><span>{t("固定解 · 只读","Fixed solution · Read-only")}</span></header>
  {!node?<div className="mini-loading" role="status">{error||t("读取公开求解数据…","Loading public solution…")}</div>:<>
  <div className="mini-board"><div className="mini-cardset">{node.board.map(c=><span key={c} data-suit={c[1]}>{cards(c)}</span>)}</div><div><b>{node.board.length===3?t("翻牌","Flop"):node.board.length===4?t("转牌","Turn"):t("河牌","River")}</b><small>{node.potBb.toFixed(2)} bb · {actor===0?"OOP":"IP"}</small></div><button onClick={()=>meta&&void open(meta,[])} disabled={!node.path.length||loading}>{t("起点","Root")}</button></div>
  {node.kind==="decision"?<div className="mini-body"><section className="mini-grid"><div className="mini-tabs"><button aria-pressed={metric==="strategy"} onClick={()=>setMetric("strategy")}>{t("策略","Strategy")}</button><button aria-pressed={metric==="equity"} onClick={()=>setMetric("equity")}>{t("权益","Equity")}</button><button aria-pressed={metric==="ev"} onClick={()=>setMetric("ev")}>EV</button></div>
  <ResultMatrix rows={rows} classes={classes} actions={actions} metric={metric} selected={selectedHand} onSelect={select} showNumbers={false} showMetricValues={false} showRawReach={false} highlightAction={highlight} disableEmpty/>
  </section><aside className="mini-inspector">
  <div className="mini-selected"><small>{t("选中手牌","Selected hand")}</small><b>{selectedHand}</b>{combos.length>0?<select aria-label={t("选择花色组合","Select suit combo")} value={picked?.combo??""} onChange={e=>setHero(e.target.value)}>{combos.map(c=><option key={c.combo} value={c.combo}>{cards(c.combo)}</option>)}</select>:<span>{t("无可达组合","No reachable combo")}</span>}</div>
  <div className="mini-stat"><span>EQ <b>{pct(picked?.equity)}</b></span><span>EV <b>{ev(picked?.evBb)}</b></span></div>
  <StrategyActions seatLabel={actor===0?"OOP":"IP"} choices={choices} actions={actions} sizeContext={sizeContext(node)} highlighted={highlight} onHighlight={setHighlight} onContinue={go} filtered={false} locked={loading} availableActions={actions.map(()=>true)} comparison={{combo:picked?.combo,frequency:i=>pct(picked?.allocation?.[i]),ev:i=>ev(picked?.actionEvBb?.[i])}}/>
  </aside></div>:<section className="mini-chance"><b>{t("选择已导出的下一张公牌","Choose an exported next card")}</b><div>{exportedCards.map(c=><button key={c.card} onClick={()=>go(c.card)} disabled={loading}>{cards(c.card)}</button>)}</div><small>{exportedCards.length} / {node.cards?.length??0} {t("张公牌有策略节点","cards have exported nodes")}</small></section>}
  </>}
  {error&&<p role="alert">{t("读取失败","Read failed")}: {error}</p>}
  <footer><small>{t("真实预计算数据，不在线求解。","Real precomputed data; no online solve.")}</small><a href={full} target="_top">{t("打开完整研究 ↗","Open full study ↗")}</a></footer>
 </main>;
}
