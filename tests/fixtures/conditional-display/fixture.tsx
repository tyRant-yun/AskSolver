import { useState } from "react";
import { createRoot } from "react-dom/client";
import { HuResearchWorkbench } from "../../../src/modules/analysis/HuResearchWorkbench";
import type {ResultRow} from "../../../src/modules/analysis/ResultViews";
import {setProductLocale} from "../../../src/i18n/product-locale";
import "../../../src/styles/global.css";
import "../../../src/styles/product-workspace.css";
import "../../../src/styles/coral-theme.css";
const row=(combo:string,hand:string,p:number,allocation=[.99999912,.00000088]):ResultRow=>({combo,hand,conditionalProbability:p,ownReachWeight:p,compatibleMass:p*10,allocation,equity:.6516,evBb:1,actionEvBb:[1,0],availability:"available"});
const ids=["AsKs","AhKh","AcKc","AdKd"],values=[.00000289,.00000321,.00000298,.01346];
const deck='23456789TJQ'.split('').flatMap(r=>'cdhs'.split('').map(s=>r+s));
const filler=deck.flatMap((c,i)=>deck.slice(i+1).map(d=>c+d)).filter(c=>!/[237]/.test(c)).slice(0,40).map(c=>row(c,c[0]===c[2]?c[0]+c[2]:[c[0],c[2]].sort((a,b)=>'23456789TJQKA'.indexOf(b)-'23456789TJQKA'.indexOf(a)).join("")+(c[1]===c[3]?"s":"o"),.0000028));
function App(){
 const [capExhausted,setCapExhausted]=useState(false),[hero,setHero]=useState("AdKd"),[metric,setMetric]=useState<"strategy"|"weight"|"equity"|"ev">("strategy");
 const inputs=[...(capExhausted?filler:[]),...ids.map((c,i)=>row(c,"AKs",values[i]))];
 inputs.push(row("AhAd","AA",1-inputs.reduce((n,r)=>n+r.conditionalProbability!,0),[.5,.5]));
 return <div className="riverline-study riverline-hu-product hu-compact-mode" data-hu-skin="coral" data-hu-visual="day">
  <button data-fixture-locale="en" onClick={()=>void setProductLocale("en")}>English</button>
  <button data-fixture-locale="zh-CN" onClick={()=>void setProductLocale("zh-CN")}>中文</button>
  <button data-fixture-cap={capExhausted} onClick={()=>setCapExhausted(x=>!x)}>Toggle cap pressure</button>
  <HuResearchWorkbench rows={inputs} archive={{identity:"conditional-display-"+capExhausted,notice:"Controlled display fixture",canSwitch:false,hasValues:true,absoluteReach:1,requestRanges:()=>{}}}
   path={[]} pathLabels={[]} player={0} actor={0} kind="decision" board={["2c","3d","7h"]} pot={10}
   actions={["Call","Fold"]} evScale={1} loading={false} hero={hero} metric={metric}
   onFilters={()=>{}} onMetric={setMetric} onPlayer={()=>{}} onInspect={setHero}
   onContinue={()=>{}} onDepth={()=>{}} reportOpen={false} onRefresh={()=>{}}/>
 </div>;
}
void setProductLocale("zh-CN").then(()=>createRoot(document.getElementById("root")!).render(<App/>));
