import { test,expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source";
const captured=JSON.parse(readFileSync(new URL("../fixtures/policy-ui/public-root-and-river.json",import.meta.url),"utf8")) as {rootStrategy:ArchivedStudyView;rootValues:ArchivedStudyView;childStrategy:ArchivedStudyView;childValues:ArchivedStudyView};
const digest="f".repeat(64),key="study-"+digest;
function windowView(mode:"strategy"|"values"){
  // A deterministic negative capability contract: no hybrid protocol and a
  // complete-subtree window. Numeric payload is derived from the public capture
  // for layout only; this is not a real derived-window archive/reader witness.
  const base=mode==="strategy"?captured.childStrategy:captured.childValues;
  const study={...base.study,scope:"complete-subtree",mode:"response",path:[],policyEvaluationProtocol:undefined,
    evaluation:mode==="strategy"?undefined:{...base.study.evaluation!,archiveSha256:digest}};
  return {...base,identity:digest,key,path:[],steps:[],defaultPath:[],kind:"decision",study};
}
test("derived window uses combined selected-node values only, never independent EQ or root",async({page},info)=>{
 await page.setViewportSize({width:1366,height:850});
 let values=0,eq=0,root=0,release!:()=>void;
 const pending=new Promise<void>(r=>release=r);
 await page.route("**/api/analysis/offline-turn?**",async route=>{
   const q=new URL(route.request().url()).searchParams;
   if(q.get("board")!==key)return route.continue();
   if(q.get("equity")==="1"){eq++;return route.fulfill({status:400,body:"unexpected independent equity"});}
   if(q.get("values")==="1"){values++;await pending;return route.fulfill({json:windowView("values")});}
   return route.fulfill({json:windowView("strategy")});
 });
 await page.route("**/api/analysis/policy-evaluation",route=>{root++;return route.fulfill({status:400,body:"unexpected root job"});});
 await page.goto("/solver/real?new=1&offlineStudy="+key+"&offlineProfile=solutions");
 const workbench=page.locator(".hu-research-workbench");
 await expect(workbench).toHaveAttribute("data-policy-eq","loading");
 await expect(workbench).toHaveAttribute("data-policy-ev","loading");
 expect(values).toBe(1);expect(eq).toBe(0);expect(root).toBe(0);
 await expect(page.locator("[data-root-policy-status]")).toHaveCount(0);
 await page.screenshot({path:info.outputPath("derived-window-pending.png")});
 release();await expect(workbench).toHaveAttribute("data-policy-eq","ready");await expect(workbench).toHaveAttribute("data-policy-ev","ready");
 await expect(page.locator("[data-root-policy-status]")).toHaveCount(0);
 expect(values).toBe(1);expect(eq).toBe(0);expect(root).toBe(0);
 await page.screenshot({path:info.outputPath("derived-window-ready.png")});
});
