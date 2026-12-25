import { test,expect,type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import { comboKey } from "../../src/modules/analysis/workbench-data";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source";
import type { RootPolicyEvaluation } from "../../src/modules/analysis/policy-evaluation-client";
const publicRoot=JSON.parse(readFileSync(new URL("../fixtures/policy-ui/public-root-and-river.json",import.meta.url),"utf8")) as {rootStrategy:ArchivedStudyView;rootEquity:ArchivedStudyView;rootValues:ArchivedStudyView;rootState:RootPolicyEvaluation;childValues:ArchivedStudyView};
const child=JSON.parse(readFileSync(new URL("../fixtures/policy-ui/public-first-child.json",import.meta.url),"utf8")) as {childStrategy:ArchivedStudyView;childEquity:ArchivedStudyView;childValues:ArchivedStudyView};
const archive=publicRoot.rootStrategy.identity,key=publicRoot.rootStrategy.key;
const delayed=()=>{let release!:()=>void;const promise=new Promise<void>(r=>release=r);return {promise,release};};
const json=(r:Route,data:unknown)=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(data)});
for(const [locale,width,height] of [["zh-CN",1366,850],["en",1920,1032],["en",1000,760]] as const){
 test(`actual captured policy backend values render independent states and E1 (${locale} ${width})`,async({page},testInfo)=>{
  const en=locale==="en",rootEq=delayed(),rootEv=delayed(),childEv=delayed();
  const errors:string[]=[];page.on("pageerror",e=>errors.push(String(e)));await page.setViewportSize({width,height});
  let starts=0,rootStarted=false;
  await page.route("**/api/analysis/offline-turn?**",async route=>{
   const q=new URL(route.request().url()).searchParams;
   if(q.get("board")!==key)return route.continue();
   const path=q.get("path")??"",mode=q.get("equity")==="1"?"equity":q.get("values")==="1"?"values":"strategy";
   expect(path===""||path==="0").toBe(true);
   if(path===""&&mode==="equity")await rootEq.promise;
   if(path===""&&mode==="values")await rootEv.promise;
   if(path==="0"&&mode==="values")await childEv.promise;
   const response=path===""?(mode==="equity"?publicRoot.rootEquity:mode==="values"?publicRoot.rootValues:publicRoot.rootStrategy):
    (mode==="equity"?child.childEquity:mode==="values"?child.childValues:child.childStrategy);
   try{await json(route,{...response,study:{...response.study,policyEvaluationProtocol:"fixed-policy-hybrid/1"}});}catch{/* old position request aborted */}
  });
  await page.route("**/api/analysis/policy-evaluation",async route=>{
    const req=route.request().postDataJSON();expect(req.studyId).toBe(archive);
    if(req.action==="start-root"){starts++;rootStarted=true;}
    return json(route,{...publicRoot.rootState,status:rootStarted?"running":"idle",jobId:rootStarted?publicRoot.rootState.jobId:null,evaluatorSha256:rootStarted?publicRoot.rootState.evaluatorSha256:null,
      bankProgress:{completed:rootStarted?3:0,total:rootStarted?publicRoot.rootState.bankProgress.total:0},readiness:{equity:"deferred",ev:"deferred","action-ev":"deferred"},error:null});
  });
  await page.goto("/solver/real?new=1&offlineStudy="+key+"&offlineProfile=solutions");
  const language=page.locator(".product-language-select");if(await language.count())await language.selectOption(locale);
  const workbench=page.locator(".hu-research-workbench"),status=page.locator("[data-root-policy-status]");
  await expect(workbench).toHaveAttribute("data-policy-eq","loading");await expect(workbench).toHaveAttribute("data-policy-ev","deferred");
  await expect(status).toHaveAttribute("data-root-policy-status","running");
  await expect(page.getByRole("button",{name:en?"Node Lock":"节点锁定",exact:true})).toBeEnabled();
  const selector=page.locator("select").filter({has:page.locator('option[value="strategy-slots"]')});
  await selector.selectOption("strategy-slots");
  const slots=page.locator("[data-combo-slot]");await expect(slots).toHaveCount(1326);
  const actual=await slots.evaluateAll(nodes=>nodes.filter(n=>n.hasAttribute("data-raw-strategy")).map(n=>({combo:n.getAttribute("data-combo-slot")!,allocation:JSON.parse(n.getAttribute("data-raw-strategy")!)})));
  expect(new Set(await slots.evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-combo-slot")))).size).toBe(1326);
  const oracle=new Map(publicRoot.rootStrategy.rows!.filter(r=>r.allocation).map(r=>[comboKey(r.combo),r.allocation]));
  expect(actual.length).toBe(oracle.size);
  for(const r of actual)expect(r.allocation).toEqual(oracle.get(comboKey(r.combo)));
  await page.screenshot({path:testInfo.outputPath(`actual-policy-pending-${locale}-${width}.png`)});
  rootEq.release();await expect(workbench).toHaveAttribute("data-policy-eq","ready");await expect(workbench).toHaveAttribute("data-policy-ev","loading");
  const readings=page.locator(".rl-node-readings");
  if(await readings.isVisible()){await expect(readings).toContainText("56.08%");await expect(readings).toContainText("—");}
  await page.screenshot({path:testInfo.outputPath(`actual-policy-equity-${locale}-${width}.png`)});
  const next=page.getByRole("button",{name:en?"Check · follow this line":"过牌 · 走这条线",exact:true});
  await next.click();
  await expect(workbench).toHaveAttribute("data-policy-eq","ready");await expect(workbench).toHaveAttribute("data-policy-ev","loading");
  await expect.poll(()=>new URL(page.url()).searchParams.get("offlinePath")).toBe("0");
  rootEv.release();
  // Allow the old aborted request's resolution to settle without changing the selected child.
  await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  await expect(workbench).toHaveAttribute("data-policy-ev","loading");
  await expect.poll(()=>new URL(page.url()).searchParams.get("offlinePath")).toBe("0");
  childEv.release();await expect(workbench).toHaveAttribute("data-policy-ev","ready");
  if(await readings.isVisible())await expect(readings).toContainText("1.11 bb");
  await expect(status).toHaveAttribute("data-root-policy-status","running");expect(starts).toBe(1);
  expect(errors).toEqual([]);
  const widthActual=await page.evaluate(()=>document.documentElement.scrollWidth);expect(widthActual).toBeLessThanOrEqual(width);
  await page.screenshot({path:testInfo.outputPath(`actual-policy-ready-${locale}-${width}.png`)});
 });
}
