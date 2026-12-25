/** Actual read-only public Full archive through the existing production external-study route. No solve/model calls. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { once } from "node:events";
import { chromium, type Page } from "playwright";
import { startRuntime } from "../../runtime/server.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";

const [config,out]=process.argv.slice(2).map(p=>resolve(p));
if(!config||!out||existsSync(out))throw Error("Supply public study config and fresh evidence directory");
mkdirSync(out,{recursive:true});
const digest=JSON.parse(readFileSync(config,"utf8")).archives[0].manifestSha256;
const runtime=startRuntime({studyConfig:config,directory:join(out,"profile"),frontendDirectory:resolve("dist"),serve:true,port:0});
await once(runtime.server,"listening");
const addr=runtime.server.address();assert(addr&&typeof addr==="object");
const base="http://127.0.0.1:"+addr.port, study="study-"+digest;
const route=base+"/solver/real?offlineProfile=solutions&offlineStudy="+study+"&offlinePath=0.1";
async function query(path:string,player:0|1){
 const r=await fetch(base+"/api/analysis/offline-turn?"+new URLSearchParams({profile:"solutions",board:study,path,player:String(player)}));
 if(!r.ok)throw Error(await r.text());return r.json() as Promise<{rows:{combo:string;ownReachWeight:number;compatibleMass:number;allocation:number[]|null;availability:string}[];menu:{action:string}[];publicBoard:string[];actor:number}>;
}
const report:{observations:unknown[];build?:unknown}={observations:[]};
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
function geometry(page:Page){return page.locator('[data-combo-layout="unordered-suit-pairs"]').evaluate(root=>{
 let overlaps=0,clipped=0,smallestWidth=Infinity,smallestHeight=Infinity;
 root.querySelectorAll("button[data-hand]").forEach(cell=>{
  const title=cell.querySelector("b")!;
  const r=title.getBoundingClientRect();
  if(title.scrollWidth>title.clientWidth+1)clipped++;
  cell.querySelectorAll("[data-combo-slot]").forEach(slot=>{
   const q=slot.getBoundingClientRect();
   smallestWidth=Math.min(smallestWidth,q.width);smallestHeight=Math.min(smallestHeight,q.height);
   if(Math.min(r.right,q.right)>Math.max(r.left,q.left)+.1&&Math.min(r.bottom,q.bottom)>Math.max(r.top,q.top)+.1)overlaps++;
  });
 });
 return {overlaps,clipped,smallestWidth,smallestHeight,width:document.documentElement.scrollWidth,viewport:innerWidth};
});}
try {
 report.build=await(await fetch(base+"/build.json")).json();
 const [root,opp,current]=await Promise.all([query("",0),query("",1),query("0.1",0)]);
 assert.equal(current.actor,0);
 const board=new Set(current.publicBoard);
 function legal(c:string){return !board.has(c.slice(0,2))&&!board.has(c.slice(2));}
 const oracle=Object.fromEntries(root.rows.filter(r=>legal(r.combo)).map(r=>{
  const own=new Set([r.combo.slice(0,2),r.combo.slice(2)]);
  const d=r.ownReachWeight*opp.rows.filter(o=>legal(o.combo)&&!own.has(o.combo.slice(0,2))&&!own.has(o.combo.slice(2))).reduce((n,o)=>n+o.ownReachWeight,0);
  const now=current.rows.find(c=>comboKey(c.combo)===comboKey(r.combo));
  return [comboKey(r.combo),d>0&&now?now.compatibleMass/d:null];
 }));
 const exe=process.env.ASKSOLVER_ACCEPTANCE_CHROMIUM??["/tmp/chromium","/usr/bin/chromium","C:/Program Files/Google/Chrome/Application/chrome.exe"].find(existsSync);
 browser=await chromium.launch({executablePath:exe,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote"]});
 const page=await browser.newPage({viewport:{width:1366,height:850}}); const errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 for(const locale of ["zh-CN","en"]){
  await page.goto(base+"/solver/real");
  await page.evaluate((l)=>localStorage.setItem("asksolver.ui.locale.v1",l),locale);
  for(const [width,height] of [[1366,850],[1920,1032],[1000,760]]){
   await page.setViewportSize({width,height}); await page.goto(route);
   const control=page.locator(".hu-matrix-metric");await control.waitFor();
   await control.selectOption("strategy");
   assert.equal(await page.locator('[data-matrix-metric="strategy"][data-combo-layout]').count(),0,"ordinary class matrix unchanged");
   await control.selectOption("strategy-slots");
   const matrix=page.locator('[data-combo-layout="unordered-suit-pairs"]');await matrix.waitFor();
   assert.equal(await matrix.locator("button[data-hand]").count(),169);
   const keys=await matrix.locator("[data-combo-slot]").evaluateAll(es=>es.map(e=>(e as HTMLElement).dataset.comboSlot!));
   assert.equal(new Set(keys.map(comboKey)).size,1326);
   const viewport=await geometry(page);assert.equal(viewport.overlaps,0);assert.equal(viewport.clipped,0);assert.ok(viewport.smallestWidth>2&&viewport.smallestHeight>2,JSON.stringify(viewport));assert.ok(viewport.width<=viewport.viewport+1,JSON.stringify(viewport));
   for(const row of current.rows.filter(r=>r.allocation)){
    const slot=keys.find(c=>comboKey(c)===comboKey(row.combo));assert(slot);
    const cell=matrix.locator('[data-combo-slot="'+slot+'"]');
    assert.equal(await cell.getAttribute("data-slot-status"),"strategy");
    assert.deepEqual(JSON.parse(await cell.getAttribute("data-raw-strategy")??"[]"),row.allocation);
    const drawn=await cell.locator("[data-combo-action]").evaluateAll(es=>Object.fromEntries(es.map(e=>[(e as HTMLElement).dataset.comboAction,Number.parseFloat((e as HTMLElement).style.width)/100])));
    for(const [index,action] of current.menu.entries())assert.ok(Math.abs((drawn[action.action]??0)-(row.allocation?.[index]??0))<1e-6,JSON.stringify({row,drawn,action}));
   }
   const keyPair = keys.find(c=>comboKey(c)===comboKey("KsAd"))!;
   await matrix.locator('[data-combo-slot="'+keyPair+'"]').click();
   await page.waitForFunction(key=>document.querySelector(".hu-combo-values strong[title]")?.getAttribute("title")===key ||
     document.querySelector(".hu-combo-values strong[title]")?.getAttribute("title")===key.slice(2)+key.slice(0,2),keyPair);
   assert.equal(await matrix.locator('button[data-hand="AKo"]').getAttribute("aria-pressed"),"true");
   await page.locator('[data-suit-group-control="p-sd"]').click();
   assert.equal(await matrix.locator('[data-hand="AKo"] [data-suit-group="p-sd"]').getAttribute("data-group-muted"),null);
   assert.equal(await matrix.locator('[data-hand="AKo"] [data-suit-group="p-hc"]').getAttribute("data-group-muted"),"true");
   await page.locator('[data-suit-group-control="p-sd"]').click();
   await page.screenshot({path:join(out,`strategy-${locale}-${width}.png`)});
   await control.selectOption("line-reach");
   await matrix.locator("[data-line-reach]").first().waitFor();
   const values=await matrix.locator("[data-line-reach]").evaluateAll(es=>es.map(e=>[(e as HTMLElement).dataset.comboSlot,Number((e as HTMLElement).dataset.lineReach)]));
   for(const [combo,value] of values){assert.equal(typeof combo,"string");assert.ok(Math.abs(Number(value)-Number(oracle[comboKey(String(combo))]))<1e-10);}
   assert.equal(values.length,Object.values(oracle).filter(v=>v!==null).length);
   const observedBefore=JSON.stringify(values);
   await page.locator('[data-probability-unit]').selectOption("‰");
   assert.equal(JSON.stringify(await matrix.locator("[data-line-reach]").evaluateAll(es=>es.map(e=>[(e as HTMLElement).dataset.comboSlot,Number((e as HTMLElement).dataset.lineReach)]))),observedBefore);
   await page.locator('[data-heat-scale-toggle="local"]').click();
   assert.equal(JSON.stringify(await matrix.locator("[data-line-reach]").evaluateAll(es=>es.map(e=>[(e as HTMLElement).dataset.comboSlot,Number((e as HTMLElement).dataset.lineReach)]))),observedBefore);
   await page.locator('[data-heat-scale-toggle="absolute"]').click();
   await page.locator('[data-probability-unit]').selectOption("%");
   await page.screenshot({path:join(out,`reach-${locale}-${width}.png`)});
   const lineGeometry=await geometry(page);assert.equal(lineGeometry.overlaps,0);assert.equal(lineGeometry.clipped,0);
   report.observations.push({locale,width,height,viewport,lineGeometry,values,oracle,source:"actual public fixture"});
  }
 }
 assert.deepEqual(errors,[]);
}finally{await browser?.close();await runtime.close();writeFileSync(join(out,"acceptance.json"),JSON.stringify(report,null,2));}
