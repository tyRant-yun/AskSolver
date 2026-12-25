import { useState } from "react";
import { createRoot } from "react-dom/client";
import { HuResearchWorkbench } from "../../../src/modules/analysis/HuResearchWorkbench";
import type { ResultRow } from "../../../src/modules/analysis/ResultViews";
import { handClasses } from "../../../src/modules/study/domain";
import { comboKey } from "../../../src/modules/analysis/workbench-data";
import { setProductLocale } from "../../../src/i18n/product-locale";
import "../../../src/styles/global.css";
import "../../../src/styles/product-workspace.css";
import "../../../src/styles/coral-theme.css";
const row=(combo:string,hand:string,share:number,equity:number|null,evBb:number|null,allocation:number[]):ResultRow=>({
 combo,hand,conditionalProbability:share,ownReachWeight:share,compatibleMass:1,allocation,equity,evBb,actionEvBb:null,availability:"available",
});
const sparseRows=[row("AsAd","AA",.2,.25,1,[.75,.25]),row("AcAh","AA",.3,.75,3,[.25,.75]),
 row("KsKd","KK",.1,0,0,[.5,.5]),row("QsQd","QQ",.2,.4,1,[.25,.75]),row("QcQh","QQ",.2,null,null,[.5,.5])];
// A controlled high-density node; no solver or archive required. Render every
// turn-legal physical combination to stress title/slot geometry and data marks.
const dense = new URLSearchParams(location.search).has("dense");
const board = dense ? ["2c", "3d", "7h", "9s"] : ["2c", "3d", "7h"];
const legal = handClasses.flatMap(({label, combos}) => combos.filter(c => !board.includes(c.slice(0,2)) && !board.includes(c.slice(2))).map(combo => ({label, combo})));
const rows = dense ? legal.map(({label,combo},i) => row(combo,label,1/legal.length,(i%10)/10,2,[((i%7)+1)/8,(7-i%7)/8])) : sparseRows;
const denseLineReach = {
 classes:{},
 combos:Object.fromEntries(legal.map(({combo},i)=>[comboKey(combo),{status:"available" as const,probability:((i%10)+1)/100,numerator:((i%10)+1)/100,denominator:1}])),
};
function App(){
 const [metric,setMetric]=useState<"strategy"|"weight"|"equity"|"ev">("strategy");
 const [overlay,setOverlay]=useState<"ev"|"equity"|null>(null);
 return <div className="riverline-hu-product product-workspace" data-fixture-overlay={overlay??"none"}>
 <button data-fixture-locale="en" onClick={()=>void setProductLocale("en")}>English</button>
 <button data-fixture-locale="zh-CN" onClick={()=>void setProductLocale("zh-CN")}>中文</button>
 <HuResearchWorkbench rows={rows} archive={{identity:"synthetic-display-fixture",notice:"Controlled display fixture",canSwitch:false,hasValues:true,requestRanges:()=>{},lineReach:dense?denseLineReach:{classes:{AA:.01964,KK:.0005,QQ:0,JJ:null},combos:{
 "AdAs":{status:"available",probability:.015,numerator:.015,denominator:1},
 "AcAh":{status:"available",probability:.02428,numerator:.02428,denominator:1},
 "KdKs":{status:"available",probability:.0005,numerator:.0005,denominator:1},
 "QdQs":{status:"available",probability:0,numerator:0,denominator:1},
 "QcQh":{status:"available",probability:0,numerator:0,denominator:1},
 "JdJs":{status:"unknown",probability:null},
}}}}
   path={[]} pathLabels={[]} player={0} actor={0} kind="decision" board={board} pot={10}
   actions={["check","Bet(50)"]} evScale={1} loading={false} hero="" metric={metric}
   onFilters={()=>{}} onMetric={setMetric} onStrategyOverlay={setOverlay} onPlayer={()=>{}} onInspect={()=>{}}
   onContinue={()=>{}} onDepth={()=>{}} reportOpen={false} onRefresh={()=>{}}/>
 </div>;
}
void setProductLocale("zh-CN").then(()=>createRoot(document.getElementById("root")!).render(<App/>));
