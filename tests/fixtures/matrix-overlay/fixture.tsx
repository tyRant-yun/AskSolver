import { useState } from "react";
import { createRoot } from "react-dom/client";
import { HuResearchWorkbench } from "../../../src/modules/analysis/HuResearchWorkbench";
import type { ResultRow } from "../../../src/modules/analysis/ResultViews";
import { setProductLocale } from "../../../src/i18n/product-locale";
import "../../../src/styles/global.css";
import "../../../src/styles/product-workspace.css";
import "../../../src/styles/coral-theme.css";
const row=(combo:string,hand:string,share:number,equity:number|null,evBb:number|null,allocation:number[]):ResultRow=>({
 combo,hand,conditionalProbability:share,ownReachWeight:share,compatibleMass:1,allocation,equity,evBb,actionEvBb:null,availability:"available",
});
const rows=[row("AsAd","AA",.2,.25,1,[.75,.25]),row("AcAh","AA",.3,.75,3,[.25,.75]),
 row("KsKd","KK",.1,0,0,[.5,.5]),row("QsQd","QQ",.2,.4,1,[.25,.75]),row("QcQh","QQ",.2,null,null,[.5,.5])];
function App(){
 const [metric,setMetric]=useState<"strategy"|"weight"|"equity"|"ev">("strategy");
 const [overlay,setOverlay]=useState<"ev"|"equity"|null>(null);
 return <div className="riverline-hu-product product-workspace" data-fixture-overlay={overlay??"none"}>
 <button data-fixture-locale="en" onClick={()=>void setProductLocale("en")}>English</button>
 <button data-fixture-locale="zh-CN" onClick={()=>void setProductLocale("zh-CN")}>中文</button>
 <HuResearchWorkbench rows={rows} archive={{identity:"synthetic-display-fixture",notice:"Controlled display fixture",canSwitch:false,hasValues:true,requestRanges:()=>{},lineReach:{classes:{AA:.01964,KK:.0005,QQ:0,JJ:null},combos:{
 "AdAs":{status:"available",probability:.015,numerator:.015,denominator:1},
 "AcAh":{status:"available",probability:.02428,numerator:.02428,denominator:1},
 "KdKs":{status:"available",probability:.0005,numerator:.0005,denominator:1},
 "QdQs":{status:"available",probability:0,numerator:0,denominator:1},
 "QcQh":{status:"available",probability:0,numerator:0,denominator:1},
 "JdJs":{status:"unknown",probability:null},
}}}}
   path={[]} pathLabels={[]} player={0} actor={0} kind="decision" board={["2c","3d","7h"]} pot={10}
   actions={["check","Bet(50)"]} evScale={1} loading={false} hero="" metric={metric}
   onFilters={()=>{}} onMetric={setMetric} onStrategyOverlay={setOverlay} onPlayer={()=>{}} onInspect={()=>{}}
   onContinue={()=>{}} onDepth={()=>{}} reportOpen={false} onRefresh={()=>{}}/>
 </div>;
}
void setProductLocale("zh-CN").then(()=>createRoot(document.getElementById("root")!).render(<App/>));
