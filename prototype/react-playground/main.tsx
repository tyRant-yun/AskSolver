import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {Desktop,type Feature} from "./Desktop";
import {MiniStudy} from "./MiniStudy";
import {HuResearchWorkbench} from "../../src/modules/analysis/HuResearchWorkbench";
import {Icon} from "../../src/shared/ui";
import {setProductLocale,useProductLocale} from "../../src/i18n/product-locale";
import type {NodeFilters} from "../../src/modules/analysis/hand-classification";
import {emptyNodeFilters} from "../../src/modules/analysis/hand-classification";
import {postflopActionLineReachDetail} from "../../src/modules/analysis/postflop-line-reach";
import {readIndex,readNode,hasChild,rowsFor,seriesFor,actionsFor,sizeContext,typedPath,labelsFor,type CaseId,type NodePath,type FixedNode} from "./adapter";
import brand from "../../site/media/asksolver.svg";
import "../../src/styles/global.css";
import "../../src/modules/analysis/hu-workspace.css";
import "../../src/styles/appearance.css";
import "../../src/modules/analysis/research-studio.css";
import "../../src/modules/analysis/study-input.css";
import "../../src/styles/product-workspace.css";
import "../../src/modules/analysis/study-theme.css";
import "../../src/modules/analysis/study-experience.css";
import "../../src/modules/analysis/hu-controls.css";
import "../../src/modules/analysis/hu-data.css";
import "./playground.css";
const route=document.documentElement.dataset;
const release=route.release||"https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.3";
const download=route.download||"https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.3/AskSolver-0.5.3-win-x64.exe";
const initial=new URL(location.href).searchParams;
const id:CaseId="astra";
const comboCode=(value:string|null)=>value&&/^(?:[2-9TJQKA][cdhs]){2}$/i.test(value)?[...value].map((c,i)=>i%2===0?c.toUpperCase():c.toLowerCase()).join(""):undefined;
const isFormal=!!route.samples;
const updateQuery=(changes:Record<string,string|null>)=>{if(!isFormal)return;const url=new URL(location.href);for(const[k,v]of Object.entries(changes))v===null?url.searchParams.delete(k):url.searchParams.set(k,v);history.replaceState(null,"",url);};

const deck=[..."23456789TJQKA"].flatMap(rank=>[..."cdhs"].map(suit=>rank+suit));
type Index=Awaited<ReturnType<typeof readIndex>>;
type Metric="strategy"|"weight"|"equity"|"ev";
const ignore=()=>{};
function Playground(){
  const {locale}=useProductLocale();const en=locale==="en";const t=(zh:string,e:string)=>en?e:zh;
  const [meta,setMeta]=useState<Index>();const [feature,show]=useState<Feature>();
  const [node,setNode]=useState<FixedNode>();const [root,setRoot]=useState<FixedNode>();const [labels,setLabels]=useState<string[]>([]);
  const [player,setPlayer]=useState<0|1>(0);
  const [metric,setMetric]=useState<Metric>("strategy");const [filter,setFilter]=useState<NodeFilters>(emptyNodeFilters);const [hero,setHero]=useState(comboCode(initial.get("combo"))??"7s7h");
  const [comparison,setComparison]=useState(comboCode(initial.get("compare")));const [error,setError]=useState("");const [routeIssue,setRouteIssue]=useState("");const initialized=useRef(false);const [loading,setLoading]=useState(true);const [theme,setTheme]=useState("coral");const request=useRef(0);
  const open=useCallback(async(meta:Index,id:CaseId,path:NodePath,resetSeat=true)=>{
    const epoch=++request.current;setLoading(true);setError("");
    try{
      const [next,root]=await Promise.all([readNode(meta,id,path),readNode(meta,id,[])]);
      const label=await labelsFor(meta,next,locale);
      if(epoch!==request.current)return;
      updateQuery({case:id,node:next.key});
      setNode(next);setRoot(root);setLabels(label);if(resetSeat&&next.actor!==null)setPlayer(next.actor);
      setFilter(emptyNodeFilters);setMetric("strategy");setLoading(false);
    }catch(e){if(epoch===request.current){setError(String(e));setLoading(false);}}
  },[locale]);
  useEffect(()=>{let alive=true;const lang=isFormal?null:new URL(location.href).searchParams.get("lang");
    if(lang==="en"||lang==="zh-CN")void setProductLocale(lang);
    readIndex().then(m=>{if(alive)setMeta(m)}).catch(e=>{if(alive){setError(String(e));setLoading(false);}});
    return()=>{alive=false};
  },[]);
  useEffect(()=>{if(!meta)return;
    if(!initialized.current){initialized.current=true;const key=initial.get("node")??"root";const exported=Object.hasOwn(meta.cases[id].paths,key)?meta.cases[id].paths[key]:undefined;
      if(initial.get("from")==="archive"||(initial.has("case")&&initial.get("case")!==id)||initial.has("view")||!exported){
        setRouteIssue("unknown");setHero("7s7h");setComparison(undefined);updateQuery({from:null,view:null,combo:null,compare:null});void open(meta,id,[]);return;
      }
      void open(meta,id,exported.path);return;
    }
    void open(meta,id,[]);
  },[meta,id]);
  useEffect(()=>{let active=true;if(meta&&node)labelsFor(meta,node,locale).then(next=>{if(active)setLabels(next)}).catch(()=>{});return()=>{active=false}},[locale,meta,node]);
  useEffect(()=>{document.documentElement.dataset.productAppearance=theme;document.title="AskSolver · "+(en?"Fixed study preview":"在线研究体验")},[theme,en]);
  const go=(path:NodePath)=>{if(meta)void open(meta,id,path)};
  const selectCombo=(v:string)=>{setHero(v);updateQuery({combo:v});};
  const switchLanguage=()=>{if(!isFormal){void setProductLocale(en?"zh-CN":"en");return;}location.href=new URL((en?"../../sandbox/":"../en/sandbox/")+location.search+location.hash,location.href).href;};

  const series=useMemo(()=>node?seriesFor(node):undefined,[node]);
  const rows=useMemo(()=>node?rowsFor(node,player):[],[node,player]);
  const states=node?.original;
  const branch=useMemo(()=>meta&&node?{
    read:async(depth:number)=>{
      const parent=await readNode(meta,id,node.path.slice(0,depth));
      if(parent.actor===null)return;
      return {actor:parent.actor,actions:actionsFor(parent),context:sizeContext(parent),availableActions:parent.actions.map(()=>true)};
    },replace:async(depth:number,index:number)=>{const parent=await readNode(meta,id,node.path.slice(0,depth));follow(parent,index)}
  }:undefined,[meta,node,id,open,loading]);
  const deals=useMemo(()=>meta&&node&&node.kind==="chance"?deck.map(card=>({card,allowed:!node.board.includes(card),onPick:()=>{if(hasChild(meta,id,node.path,card))void open(meta,id,[...node.path,card]);else show("branch");}})):undefined,[meta,node,id,open]);
  const ranges=useMemo(()=>series&&node?.kind==="decision"?series:undefined,[series,node]);
  const archive=useMemo(()=>node&&states&&root&&meta?{
    trialEv:()=> <div className="demo-upsell"><button type="button" className="demo-plain" onClick={()=>show("ev")}>{t("在桌面版拆解 EV","Explore EV breakdown on desktop")} ↗</button></div>,resident:true,hasValues:true,canSwitch:true,identity:states.studyId,notice:"",
    absoluteReach:states.absoluteReach,ranges,requestRanges:ignore,
    loadLineReach:node.kind==="decision"?async()=>postflopActionLineReachDetail([rowsFor(root,0),rowsFor(root,1)],root.board,rowsFor(node,player),node.board,player):undefined
  }:undefined,[node,states,root,meta,ranges,player]);
  const follow=(from:FixedNode,i:number)=>{
    if(!meta||loading)return;
    if(hasChild(meta,id,from.path,i)){go([...from.path,i]);return}
    const action=from.actions[i];
    if(action==="fold"||action==="call"&&from.moves[i].allIn)show("end");
    else if(from.board.length===4&&(action==="call"||action==="check"&&from.actor===1))show("river");
    else show("branch");
  };
  const [turns,setTurns]=useState<FixedNode>();
  const reportPath=node?.kind==="chance"?node.path:[1,1];
  const reportKey=JSON.stringify(reportPath);
  useEffect(()=>{if(!meta)return;let live=true;setTurns(undefined);
    readNode(meta,id,JSON.parse(reportKey)).then(v=>{if(live)setTurns(v)}).catch(e=>{if(live)setError(String(e))});
    return ()=>{live=false}
  },[meta,reportKey]);
  const jump=(key:string,combo="7s7h")=>{if(!meta)return;setRouteIssue("");selectCombo(combo);go(meta.cases.astra.paths[key].path)};
  const streetName=node&&node.board.length===5?t("河牌","River"):node&&node.board.length===4?t("转牌","Turn"):t("翻牌","Flop");
  return <div className="demo-shell">
    <header className="demo-header">
      <a href={en?"https://tyrant-yun.github.io/AskSolver/en/":"https://tyrant-yun.github.io/AskSolver/"} className="demo-brand"><img src={brand} alt=""/>AskSolver</a>
      <span className="demo-active"><Icon name="grid" size={16}/>{t("研究","Research")}</span>
      <span className="demo-readonly">{t("固定解 · 在线体验","Fixed solution · Online preview")}</span>
      <div className="demo-header-right">
        <button type="button" className="demo-plain" onClick={switchLanguage}>{en?"中文":"English"}</button>
        <select className="demo-theme" aria-label={t("外观","Appearance")} value={theme} onChange={e=>setTheme(e.target.value)}>
          <option value="coral">{t("暖珊瑚","Coral")}</option><option value="porcelain">{t("素白","Porcelain")}</option><option value="obsidian">{t("曜石","Obsidian")}</option>
        </select>
        <a className="demo-download" href={download} aria-label={route.withdrawn==="true"?t("安装状态","Installation status"):t("下载桌面版","Download desktop")}><Icon name="download" size={17}/>{route.withdrawn==="true"?t("安装状态","Installation status"):t("下载桌面版","Download desktop")}</a>
      </div>
    </header>
    <section className="demo-studybar">
      <div className="demo-cases" role="group" aria-label={t("行动线","Action line")}>
        <strong>HU 3-bet · 20 bb</strong>
        <button onClick={()=>jump("root")} aria-pressed={node?.key==="root"}>{t("翻牌","Flop")} Q♠ 8♥ 4♦</button>
        <button onClick={()=>jump("1-1")} aria-pressed={node?.key==="1-1"}>{t("选转牌","Deal turn")}</button>
        <button onClick={()=>jump("1-1-ac")} aria-pressed={node?.key==="1-1-ac"}>A♣ · 77</button>
        <button onClick={()=>jump("1-1-ac-0-2")} aria-pressed={node?.key==="1-1-ac-0-2"}>{t("过牌后面对满池","Check vs pot")}</button>
        <button onClick={()=>show("river")}>{t("河牌","River")} ↗</button>
      </div>
      <div className="demo-shortcuts">
        <button onClick={()=>show("solve")}>＋ {t("新建求解","New solve")}</button>
        <button onClick={()=>show("lock")}>Node Lock ↗</button>
        <button onClick={()=>show("coach")}>{t("AI 教练","AI coach")} ↗</button>
      </div>
    </section>
    <Desktop feature={feature} close={()=>show(undefined)}/>
    <div className="demo-info">
      <span className="demo-state">{t("固定解","Fixed solution")} · {streetName}{node?" · "+t("固定节点","Exported node"):""}</span>
      {states&&<span className="demo-numerics"><b>OOP</b> EQ {states.eq[0]==null?"—":(100*states.eq[0]).toFixed(2)+"%"} EV {states.ev[0]==null?"—":states.ev[0].toFixed(2)+" bb"}  <b>IP</b> EQ {states.eq[1]==null?"—":(100*states.eq[1]).toFixed(2)+"%"} EV {states.ev[1]==null?"—":states.ev[1].toFixed(2)+" bb"}</span>}
      {comparison&&<button className="demo-plain" type="button" onClick={()=>selectCombo(comparison)}>{t("查看对比组合","Inspect comparison combo")} {comparison}</button>}
      {routeIssue&&<span role="status">{t("原链接已更新，已返回当前牌局的翻牌。","That link has changed. Showing the current flop.")}</span>}
      <span className="demo-limit">{t("BB 对 BTN · 有效后手 90 bb · 河牌与自定义求解在桌面版","BB vs BTN · 90 bb effective · River and custom solves on desktop")}</span>
    </div>
    <main className="riverline-study riverline-hu-product hu-compact-mode demo-workbench">
      {node&&archive&&states?<HuResearchWorkbench
        key={id} archive={archive} rows={rows} path={node.path.filter((x):x is number=>typeof x==="number")} turnPath={typedPath(node.path)} pathLabels={labels}
        player={player} actor={node.actor} kind={node.kind} board={node.board} pot={node.potBb}
        actions={actionsFor(node)} availableActions={node.actions.map(()=>true)} sizeContext={sizeContext(node)} evScale={1} loading={loading} retainNodeWhileLoading
        hero={hero} metric={metric} filters={filter} onFilters={setFilter} onMetric={setMetric} onPlayer={setPlayer} onInspect={selectCombo}
        onContinue={i=>follow(node,i)} onDepth={depth=>go(node.path.slice(0,depth))}
        branch={branch} reportOpen={false} report={<div className="demo-report"><strong>{t("转牌 · BB 全范围下注频率","Turn · BB range bet frequency")}</strong>
<p>{node.kind==="chance"?labels.join(" → "):t("翻牌下注 33% 底池 → 跟注","Flop bet 33% pot → Call")}</p>
{turns?.cards?.map(c=><button className="demo-plain" key={c.card} onClick={()=>meta&&hasChild(meta,id,turns.path,c.card)?go([...turns.path,c.card]):show("branch")}>
<b>{c.card[0]+"♣♦♥♠"["cdhs".indexOf(c.card[1])]}</b> {((1-c.frequencies[0])*100).toFixed(1)}%</button>)}</div>} publicDeal={deals} chance={node.kind==="chance"?<section className="demo-chance"><b>{t("选择下一张公牌","Choose the next board card")}</b><span>{node.cards?.filter(c=>meta&&hasChild(meta,id,node.path,c.card)).length??0} / {node.cards?.length??0} {t("张公牌含已导出策略节点","cards have exported strategy nodes")}</span><small>{t("从行动线打开产品公牌选择器。未导出的公牌不会生成策略或 EV。","Use the native board picker in the action line. Missing branches have no invented strategy or EV.")}</small></section>:undefined} remainingStacksBb={node.remainingStacksBb} onRefresh={()=>go(node.path)}
      />:<div className="demo-loading" role="status">{error||t("正在读取经哈希校验的样本…","Loading verified sample data…")}</div>}
    </main>
    <footer className="demo-footer">
      <span>{t("仅展示预计算研究；不能在线求解、编辑范围或调用 AI。","Precomputed research only; no online solve, range editing or AI calls.")}</span>
      {meta&&<small>Q♠ 8♥ 4♦ · {t("448 轮 · 未评估全局精度","448 iterations · Global accuracy not evaluated")}</small>}
      <a href="../quick-start/">{t("牌局参数与操作步骤","Study setup and instructions")} ↗</a>
      {error&&<span role="alert">{t("读取失败：","Read failed: ")}{error} <button onClick={()=>location.reload()}>{t("重试","Retry")}</button></span>}
      <a href={release}>{t("桌面版：自定义求解与 AI 教练 ↗","Desktop: custom solves & AI Coach ↗")}</a>
    </footer>
  </div>;
}
const embedded=initial.get("embed")==="1";
if(embedded)document.documentElement.dataset.nativeEmbed="true";
createRoot(document.getElementById("root")!).render(embedded?<MiniStudy/>:<Playground/>);
