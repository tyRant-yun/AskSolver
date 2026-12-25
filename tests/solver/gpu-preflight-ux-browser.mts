/** Actual production study setup/UI against controlled loopback preflight replies.
 * No GPU calculation, training, paid provider or external requests. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { once } from "node:events";
import { startRuntime } from "../../runtime/server";
import { chromium } from "@playwright/test";

const out=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
const rt=startRuntime({directory:join(out,"profile"),workspaceId:"local",port:0,serve:true});
await once(rt.server,"listening");
const address=rt.server.address();
assert(address&&typeof address==="object");
const mb=1024**2,profiles=["s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1"];
const proof:unknown[]=[];
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE??["C:/Program Files/Google/Chrome/Application/chrome.exe","/usr/lib/chromium/chromium"].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1366,height:768},locale:"en-US"});
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 let scenario="both";
 const requests:Record<string,any>[]=[];
 await page.route("**/*",r=>{const u=new URL(r.request().url()); return ["localhost","127.0.0.1"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?r.continue():r.abort()});
 await page.route("**/api/analysis/session",async r=>r.fulfill({json:{...await(await r.fetch()).json(),residentFlop:true,residentDcfr:true,residentDirectFull:true,residentReducedSave:true,residentStorageTargets:profiles}}));
 await page.route("**/api/compact",r=>r.fulfill({json:{threads:1,entries:[],home:"fixture",cap:1,revision:"fixture",storageTargets:profiles,nativeFreeze:"physical-average-native/1"}}));
 await page.route("**/api/analysis/resident-flop",async r=>{
   const q=r.request().postDataJSON();
   if(q.op!=="plan"){assert.notEqual(q.op,"solve");return r.fulfill({json:[]});}
   requests.push(q);
   if(scenario==="unknown")return r.fulfill({status:409,json:{code:"CUDA_PREFLIGHT_DEVICE_ERROR"}});
   const userCapBytes=8000*mb, requiredBytes=(scenario==="cap"?9000:scenario==="free"?7000:scenario==="pass"?1000:11000)*mb;
   const cudaFreeBytes=(scenario==="cap"?14000:scenario==="free"?6500:scenario==="pass"?9000:7600)*mb;
   const nvmlFreeBytes=cudaFreeBytes+128*mb,reserveBytes=512*mb;
   const effectiveAvailableBytes=Math.min(userCapBytes,cudaFreeBytes-reserveBytes);
   const vram={userCapBytes,cudaFreeBytes,nvmlFreeBytes,reserveBytes,estimatedGpuBufferBytes:requiredBytes-384*mb,runtimeMarginBytes:384*mb,requiredBytes,effectiveAvailableBytes};
   const resources=[{kind:"vram",requiredBytes,availableBytes:effectiveAvailableBytes},
    {kind:"disk",requiredBytes:500*mb,availableBytes:10000*mb}];
   return r.fulfill({json:{supported:scenario==="pass",nodes:2624418,archiveBytes:600*mb,resources,handSharing:false,layoutSavedMiB:0,
    ...(scenario==="legacy"?{}:{vram}),targetIntent:q.targetIntent}});
 });
 await page.goto("http://127.0.0.1:"+address.port+"/solver/real?new=1");
 await page.locator(".product-language-select").selectOption("zh-CN");
 await page.getByLabel("根底池 bb",{exact:true}).fill("5");
 await page.getByLabel("有效后手 bb",{exact:true}).fill("100");
 await page.getByLabel("公共牌",{exact:true}).fill("5h Jc 7c");
 for(const [seat,hand] of [["OOP","AcAd:100"],["IP","KhKd:100"]]){
  await page.locator(".study-range-switch button").filter({hasText:seat}).click();
  const raw=page.locator(".study-range-raw:visible");
  if(!(await raw.locator("textarea").isVisible()))await raw.locator("summary").click();
  await raw.locator("textarea").fill(hand);
 }
 await page.getByRole("tab",{name:"计算",exact:true}).click();
 await page.getByRole("button",{name:"GPU",exact:true}).click();
 await page.getByLabel("GPU 保存方式",{exact:true}).selectOption("compact");
 await page.getByLabel("GPU 显存上限",{exact:true}).fill("8000");
 await page.screenshot({path:join(out,"zh-CN-initial.png")});
 const boxes=page.locator(".run-gpu input[type=checkbox]");
 assert.equal(await boxes.count(),3);
 assert.deepEqual(await boxes.evaluateAll(xs=>xs.map(x=>(x as HTMLInputElement).checked)),[false,false,false]);
 async function checkGeometry(locale:string,width:number,height:number){
  await page.setViewportSize({width,height});
  const g=await boxes.evaluateAll(xs=>xs.map(x=>{
    const a=x.getBoundingClientRect(),t=x.nextElementSibling!.getBoundingClientRect();
    return {w:a.width,h:a.height,gap:t.left-a.right,center:Math.abs(t.top-a.top),overflow:x.closest("fieldset")!.scrollWidth>x.closest("fieldset")!.clientWidth+1};
  }));
  assert.equal(g.length,3);assert(g.every(x=>x.w>=14&&x.w<=20&&x.h>=14&&x.h<=20&&x.gap>=0&&x.gap<15&&!x.overflow),JSON.stringify(g));
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert(!overflow);
  proof.push({locale,width,height,checks:g,overflow});
 }
 for(const locale of ["zh-CN","en"]){
  await page.locator(".product-language-select").selectOption(locale);
  const english=locale==="en",preflight=page.getByRole("button",{name:english?"Check resources":"预检资源",exact:true});
  const run=page.locator(".gpu-actions button.cc-primary"),card=page.locator("[data-preflight-result]");
  for(const [w,h] of [[1366,768],[1920,1032],[800,900]]) {
   await checkGeometry(locale,w,h);
   scenario="both";
   await preflight.click();
   await card.getByText(english?"VRAM cap and current device memory are both insufficient":"显存上限与实际可用显存均不足",{exact:true}).waitFor();
   assert.equal(await card.getAttribute("data-preflight-result"),"blocked");
   assert.equal(await run.isDisabled(),true);
   assert.equal(await card.locator("[data-vram-metric=free] b").innerText(),"7.42 GiB");
   assert.equal(await card.locator("[data-vram-metric=deficit] b").innerText(),"3.82 GiB");
   await card.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,locale+"-"+w+"-both.png")});
  }
  for(const [kind,zh,en] of [
    ["cap","设定的显存上限不足","Configured VRAM cap is too low"],
    ["free","设备当前可用显存不足","Insufficient free device memory"],
    ["legacy","有效显存不足，具体限制未报告","Insufficient effective VRAM; limiting factor not reported"],
    ["unknown","资源预检未通过","Resource preflight blocked"],
  ]) {
   scenario=kind;await preflight.click();await card.getByText(english?en:zh,{exact:true}).waitFor();
   assert.equal(await run.isDisabled(),true);
   if(kind==="unknown"){assert.equal(await card.locator("[data-vram-metric]").count(),0);assert.match(await card.innerText(),english?/unknown/:/未知/);}
   if(kind==="legacy")assert.match(await card.locator("[data-vram-metric=free]").innerText(),english?/Not reported/:/回执未提供/);
  }
  scenario="pass";await boxes.nth(1).check();await boxes.nth(2).check();await preflight.click();
  await card.locator("[data-vram-metric=required]").waitFor();
  assert.equal(await card.getAttribute("data-preflight-result"),"pass");
  assert.equal(await run.isEnabled(),true);
  assert.deepEqual(requests.at(-1)?.targetIntent,{profile:"s3-valued-compact/1",audit:"independent-full",qualityAudit:true});
  await boxes.nth(1).uncheck();await boxes.nth(2).uncheck();
 }
 assert.deepEqual(errors,[]);
 await writeFile(join(out,"receipt.json"),JSON.stringify({status:"PASS",scope:"actual compact production UI, controlled worker replies, no real GPU execution",proof,requests:requests.map(q=>({op:q.op,request:{vramCapBytes:q.request.vramCapBytes},targetIntent:q.targetIntent})),errors},null,2));
 console.log("PASS: actual bilingual resource UX; 3 viewport sizes; 4 rejection paths; unchanged direct audit request");
}finally{await browser.close();rt.server.closeAllConnections();await new Promise<void>(r=>rt.server.close(()=>r()));}
