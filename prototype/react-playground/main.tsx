import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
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
const release=route.release||"https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.0";
const download=route.download||"https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/AskSolver-0.5.0-win-x64.exe";
const initial=new URL(location.href).searchParams;
const defaultCase:CaseId=initial.get("case")==="river-lock"?"river-lock":"bb77";
const comboCode=(value:string|null)=>value&&/^(?:[2-9TJQKA][cdhs]){2}$/i.test(value)?[...value].map((c,i)=>i%2===0?c.toUpperCase():c.toLowerCase()).join(""):undefined;
const isFormal=!!route.samples;
const updateQuery=(changes:Record<string,string|null>)=>{if(!isFormal)return;const url=new URL(location.href);for(const[k,v]of Object.entries(changes))v===null?url.searchParams.delete(k):url.searchParams.set(k,v);history.replaceState(null,"",url);};

const deck=[..."23456789TJQKA"].flatMap(rank=>[..."cdhs"].map(suit=>rank+suit));
type Index=Awaited<ReturnType<typeof readIndex>>;
type Metric="strategy"|"weight"|"equity"|"ev";
const ignore=()=>{};
function Playground(){
  const {locale}=useProductLocale();const en=locale==="en";const t=(zh:string,e:string)=>en?e:zh;
  const [meta,setMeta]=useState<Index>();const [id,setId]=useState<CaseId>(defaultCase);
  const [node,setNode]=useState<FixedNode>();const [root,setRoot]=useState<FixedNode>();const [labels,setLabels]=useState<string[]>([]);
  const [player,setPlayer]=useState<0|1>(0);const [locked,setLocked]=useState(initial.get("view")==="locked");
  const [metric,setMetric]=useState<Metric>("strategy");const [filter,setFilter]=useState<NodeFilters>(emptyNodeFilters);const [hero,setHero]=useState(comboCode(initial.get("combo"))??(defaultCase==="bb77"?"7s7h":"AsAd"));
  const [comparison,setComparison]=useState(comboCode(initial.get("compare")));const [error,setError]=useState("");const [routeIssue,setRouteIssue]=useState("");const initialized=useRef(false);const [loading,setLoading]=useState(true);const [theme,setTheme]=useState("coral");const request=useRef(0);
  const open=useCallback(async(meta:Index,id:CaseId,path:NodePath,resetSeat=true)=>{
    const epoch=++request.current;setLoading(true);setError("");
    try{
      const [next,root]=await Promise.all([readNode(meta,id,path),readNode(meta,id,[])]);
      const label=await labelsFor(meta,next,locale);
      if(epoch!==request.current)return;
      updateQuery({case:id,node:next.key});
      setNode(next);setRoot(root);setLabels(label);if(!next.locked){setLocked(false);updateQuery({view:null});}if(resetSeat&&next.actor!==null)setPlayer(next.actor);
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
      if((initial.has("case")&&!["bb77","river-lock"].includes(initial.get("case")!))||!exported){setRouteIssue("unknown");setLocked(false);void open(meta,id,[]);return;}
      if(initial.get("view")==="locked"&&id!=="river-lock"){setLocked(false);setRouteIssue("lock");updateQuery({view:null});}
      void open(meta,id,exported.path);return;
    }
    void open(meta,id,[]);
  },[meta,id]);
  useEffect(()=>{let active=true;if(meta&&node)labelsFor(meta,node,locale).then(next=>{if(active)setLabels(next)}).catch(()=>{});return()=>{active=false}},[locale,meta,node]);
  useEffect(()=>{document.documentElement.dataset.productAppearance=theme;document.title="AskSolver · "+(en?"Fixed study preview":"在线研究体验")},[theme,en]);
  const changeCase=(next:CaseId)=>{if(next===id)return;updateQuery({case:next,node:"root",view:null,combo:null,compare:null});setRouteIssue("");setComparison(undefined);setLocked(false);setHero(next==="bb77"?"7s7h":"AsAd");setId(next);setNode(undefined);setRoot(undefined);setLabels([]);};
  const go=(path:NodePath)=>{if(meta)void open(meta,id,path)};
  const setLock=(v:boolean)=>{setLocked(v);updateQuery({view:v?"locked":null});};
  const selectCombo=(v:string)=>{setHero(v);updateQuery({combo:v});};
  const switchLanguage=()=>{if(!isFormal){void setProductLocale(en?"zh-CN":"en");return;}location.href=new URL((en?"../../sandbox/":"../en/sandbox/")+location.search+location.hash,location.href).href;};

  const series=useMemo(()=>node&&(!locked||node.locked)?seriesFor(node,locked):undefined,[node,locked]);
  const rows=useMemo(()=>node&&(!locked||node.locked)?rowsFor(node,locked,player):[],[node,locked,player]);
  const states=node&&(locked?node.locked:node.original);
  const branch=useMemo(()=>meta&&node?{
    read:async(depth:number)=>{
      const parent=await readNode(meta,id,node.path.slice(0,depth));
      if(parent.actor===null)return;
      return {actor:parent.actor,actions:actionsFor(parent),context:sizeContext(parent),availableActions:parent.actions.map((_,i)=>hasChild(meta,id,parent.path,i))};
    },replace:(depth:number,index:number)=>{const path=[...node.path.slice(0,depth),index];if(hasChild(meta,id,path.slice(0,-1),index))void open(meta,id,path);}
  }:undefined,[meta,node,id,open]);
  const deals=useMemo(()=>meta&&node&&node.kind==="chance"?deck.map(card=>({card,allowed:hasChild(meta,id,node.path,card),onPick:()=>{if(hasChild(meta,id,node.path,card))void open(meta,id,[...node.path,card]);}})):undefined,[meta,node,id,open]);
  const ranges=useMemo(()=>series&&node?.kind==="decision"?series:undefined,[series,node]);
  const archive=useMemo(()=>node&&states&&root&&meta?{
    resident:true,hasValues:true,canSwitch:true,identity:states.studyId,notice:"",
    absoluteReach:states.absoluteReach,ranges,requestRanges:ignore,
    loadLineReach:node.kind==="decision"?async()=>postflopActionLineReachDetail([rowsFor(root,locked,0),rowsFor(root,locked,1)],root.board,rowsFor(node,locked,player),node.board,player):undefined
  }:undefined,[node,states,root,locked,meta,ranges,player]);
  const available=meta&&node?node.actions.map((_,i)=>hasChild(meta,id,node.path,i)):[];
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
      <div className="demo-cases" role="group" aria-label={t("研究案例","Study case")}>
        <button aria-pressed={id==="bb77"} onClick={()=>changeCase("bb77")}>{t("BB 对 BTN · 翻牌 77","BB vs BTN · Flop 77")}</button>
        <button aria-pressed={id==="river-lock"} onClick={()=>changeCase("river-lock")}>{t("OOP 对 IP · 河牌锁点","OOP vs IP · River lock")}</button>
      </div>
      <div className="demo-shortcuts">
        <button onClick={()=>go([])} disabled={loading||!node?.path.length}>{t("起点","Root")}</button>
        {id==="bb77"?<button onClick={()=>go([1,1,"Kc",1,1,"2c"])} disabled={loading||!meta}>{t("跳转河牌","Jump to river")}</button>:<button onClick={()=>go([1])} disabled={loading||!meta}>{t("查看锁定节点","Locked node")}</button>}
        {id==="river-lock"&&node?.locked&&<div className="demo-lock" role="group" aria-label={t("锁定对比","Lock comparison")}>
          <button aria-pressed={!locked} onClick={()=>setLock(false)}>{t("原始","Original")}</button>
          <button aria-pressed={locked} onClick={()=>setLock(true)}>{t("已锁定（预计算）","Locked (precomputed)")}</button></div>}
      </div>
    </section>
    <div className="demo-info">
      <span className="demo-state">{t("固定解","Fixed solution")} · {streetName}{node?" · "+t("固定节点","Exported node"):""}</span>
      {states&&<span className="demo-numerics"><b>OOP</b> EQ {states.eq[0]==null?"—":(100*states.eq[0]).toFixed(2)+"%"} EV {states.ev[0]==null?"—":states.ev[0].toFixed(2)+" bb"}  <b>IP</b> EQ {states.eq[1]==null?"—":(100*states.eq[1]).toFixed(2)+"%"} EV {states.ev[1]==null?"—":states.ev[1].toFixed(2)+" bb"}</span>}
      {id==="river-lock"&&node?.key==="bet"&&meta?.cases[id].lock&&<span className="demo-lock-evidence">{t("IP 弃牌","IP fold")} {(100*meta.cases[id].lock!.target.reference).toFixed(2)}% → {(100*meta.cases[id].lock!.target.achieved).toFixed(2)}%</span>}
      {comparison&&<button className="demo-plain" type="button" onClick={()=>selectCombo(comparison)}>{t("查看对比组合","Inspect comparison combo")} {comparison}</button>}
      {routeIssue&&<span role="status">{routeIssue==="unknown"?t("链接指定的节点不在公开数据内，已打开案例根节点。","Linked node unavailable; showing the root instead."):t("此案例没有锁点对比。","Locked version unavailable for this case.")}</span>}
      <span className="demo-limit">{t("可浏览已导出节点，灰色行动未提供后续解。","Browse exported nodes only. Disabled actions have no exported continuation.")}</span>
    </div>
    <main className="riverline-study riverline-hu-product hu-compact-mode demo-workbench">
      {node&&archive&&states?<HuResearchWorkbench
        key={id} archive={archive} rows={rows} path={node.path.filter((x):x is number=>typeof x==="number")} turnPath={typedPath(node.path)} pathLabels={labels}
        player={player} actor={node.actor} kind={node.kind} board={node.board} pot={node.potBb}
        actions={actionsFor(node)} availableActions={available} sizeContext={sizeContext(node)} evScale={1} loading={loading} retainNodeWhileLoading
        hero={hero} metric={metric} filters={filter} onFilters={setFilter} onMetric={setMetric} onPlayer={setPlayer} onInspect={selectCombo}
        onContinue={i=>{if(meta&&hasChild(meta,id,node.path,i))go([...node.path,i]);}} onDepth={depth=>go(node.path.slice(0,depth))}
        branch={branch} reportOpen={false} publicDeal={deals} chance={node.kind==="chance"?<section className="demo-chance"><b>{t("选择下一张公牌","Choose the next board card")}</b><span>{deals?.filter(d=>d.allowed).length??0} / {node.cards?.length??0} {t("张公牌含已导出策略节点","cards have exported strategy nodes")}</span><small>{t("从行动线打开产品公牌选择器。未导出的公牌不会生成策略或 EV。","Use the native board picker in the action line. Missing branches have no invented strategy or EV.")}</small></section>:undefined} remainingStacksBb={node.remainingStacksBb} onRefresh={()=>go(node.path)}
      />:<div className="demo-loading" role="status">{error||t("正在读取经哈希校验的样本…","Loading verified sample data…")}</div>}
    </main>
    <footer className="demo-footer">
      <span>{t("仅展示预计算研究；不能在线求解、编辑范围或调用 AI。","Precomputed research only; no online solve, range editing or AI calls.")}</span>
      {meta&&<small title={meta.product+" / "+meta.core}>{t("0.5.0 候选解样本","0.5.0 candidate data")} · {meta.product.slice(0,8)} / {meta.core.slice(0,8)}</small>}{meta&&<a href={meta.cases[id].source} target="_blank" rel="noreferrer">{t("来源与求解记录 ↗","Source & solve receipt ↗")}</a>}
      {error&&<span role="alert">{t("读取失败：","Read failed: ")}{error} <button onClick={()=>location.reload()}>{t("重试","Retry")}</button></span>}
      <a href={release}>{t("桌面版：自定义求解与 AI 教练 ↗","Desktop: custom solves & AI Coach ↗")}</a>
    </footer>
  </div>;
}
const embedded=initial.get("embed")==="1";
if(embedded)document.documentElement.dataset.nativeEmbed="true";
createRoot(document.getElementById("root")!).render(embedded?<MiniStudy/>:<Playground/>);
