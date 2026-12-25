import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { join,resolve } from "node:path";
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
const out=resolve(process.argv[2]??"");
if(!process.argv[2])throw Error("Supply fresh evidence directory");
await mkdir(out);
const server=await createServer({server:{host:"127.0.0.1",port:0},configFile:resolve("vite.config.ts")});
await server.listen();
const address=server.httpServer?.address();
assert(address&&typeof address==="object");
const executablePath=["/usr/bin/chromium","C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:"+address.port+"/tests/fixtures/matrix-overlay/");
 const control=page.locator(".hu-matrix-metric"), matrix=page.locator('[data-matrix-role="strategy"][data-matrix-metric="strategy"]');
 const cell=(hand:string)=>matrix.locator("button").filter({has:page.locator("span").getByText(hand,{exact:true})}).first();
 await control.waitFor();assert.equal(await matrix.locator("button").count(),169);
 const gradient=()=>cell("AA").evaluate(el=>el.querySelector("[data-strategy-fill]")?.getAttribute("style") ?? el.getAttribute("style"));
 const before=await gradient();assert.ok(before?.includes("linear-gradient"));
 for(const language of ["zh-CN","en"] as const){
   await page.locator('[data-fixture-locale="'+language+'"]').click();
   await control.selectOption("strategy-eq");
   await matrix.getAttribute("data-strategy-overlay");
   assert.equal(await matrix.getAttribute("data-strategy-overlay"),"equity");
   assert.equal(await page.locator("[data-fixture-overlay]").getAttribute("data-fixture-overlay"),"equity");
   const a=cell("AA").locator("[data-matrix-eq]"),k=cell("KK").locator("[data-matrix-eq]"),q=cell("QQ").locator("[data-matrix-eq]");
   assert.match((await a.innerText()).trim(),/^55(?:\.0)?%$/);
   assert.match((await k.innerText()).trim(),/^0(?:\.0)?%$/);assert.equal(await k.getAttribute("data-metric-ready"),"true");
   assert.equal(await q.innerText(),"—");assert.equal(await q.getAttribute("data-metric-ready"),"false");
   assert.equal(await gradient(),before);
   assert.equal(await control.locator('option[value="strategy-eq"]').innerText(),language==="en"?"Strategy + EQ":"策略 + EQ");
   assert.equal(await control.locator('option[value="equity"]').innerText(),language==="en"?"EQ (Equity)":"EQ（权益）");
   await page.screenshot({path:join(out,language+"-strategy-eq.png")});
   await control.selectOption("strategy-ev");
   assert.equal(await matrix.getAttribute("data-strategy-overlay"),"ev");
   assert.equal(await gradient(),before);
   assert.equal(await cell("AA").locator("[data-matrix-ev]").innerText(),"2.20");
   assert.equal(await cell("QQ").locator("[data-matrix-ev]").innerText(),"—");
 }
 await page.setViewportSize({width:1920,height:1032});await control.selectOption("strategy-eq");
 await page.screenshot({path:join(out,"en-wide-strategy-eq.png")});
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({status:"PASS",scope:"actual HuResearchWorkbench and ResultMatrix rendered with controlled rows; not native solver/archive",cells:169,weightedEq:.55,trueZero:0,missing:null,strategyGradientPreserved:true,languages:["zh-CN","en"],errors}));
}finally{await browser.close();await server.close();}
