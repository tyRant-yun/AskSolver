/** Dense controlled matrix rendered with real HuResearchWorkbench. An alternate
 * glyph metric stresses font fallback (observed Windows widths exceed Linux).
 * Does not solve or use private archives. */
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync,existsSync} from "node:fs";
import {resolve,join} from "node:path";
import {createServer} from "vite";
import {chromium} from "@playwright/test";

const out=resolve(process.argv[2]??"");
if(!process.argv[2])throw Error("Supply fresh evidence directory");
mkdirSync(out,{recursive:false});
const server=await createServer({server:{host:"127.0.0.1",port:0},configFile:resolve("vite.config.ts")});
await server.listen();
const address=server.httpServer?.address();assert(address&&typeof address==="object");
const executablePath=process.env.ASKSOLVER_ACCEPTANCE_CHROMIUM??["/tmp/chromium","/usr/bin/chromium","C:/Program Files/Google/Chrome/Application/chrome.exe"].find(existsSync);
const report:unknown[]=[];
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote"]});
 const page=await browser.newPage({viewport:{width:1366,height:850}});const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 for(const locale of ["zh-CN","en"]){
  for(const [width,height] of [[1366,850],[1920,1032],[1000,760]]){
   await page.setViewportSize({width,height});
   await page.goto("http://127.0.0.1:"+address.port+"/tests/fixtures/matrix-overlay/?dense=1");
   await page.locator('[data-fixture-locale="'+locale+'"]').click();
   const control=page.locator(".hu-matrix-metric");await control.waitFor();
   if(await page.locator("[data-effective-toggle]").getAttribute("aria-pressed")!=="true")
    await page.locator("[data-effective-toggle]").click();
   for(const metric of ["strategy-slots","line-reach"]){
    await control.selectOption(metric);
    const matrix=page.locator('[data-combo-layout="unordered-suit-pairs"]');await matrix.waitFor();
    // All unordered two-card holdings from the 48 live cards have marks (1128).
    assert.equal(await matrix.locator('[data-combo-slot]').count(),1326);
    assert.equal(await matrix.locator(metric==="line-reach"?'[data-line-reach]':'[data-raw-strategy]').count(),1128);
    assert.equal(await matrix.locator(metric==="line-reach"?'[data-combo-slot][data-reach-band]':'[data-strategy-slot-fill]').count(),1128);
    for(const stress of [false,true]){
     const observation=await matrix.evaluate((root,stress)=>{
      let minW=Infinity,minH=Infinity,overlaps=0;const clipped:{name:string;client:number;scroll:number}[]=[];
      const titles=root.querySelectorAll<HTMLElement>("button[data-hand] > b");
      titles.forEach(t=>{
       // Broader glyph widths than bundled Linux fallback, conservatively model
       // Windows font metrics. Do not override the title's production track sizing.
       if(stress)t.style.setProperty("letter-spacing", "1px","important");else t.style.removeProperty("letter-spacing");
      });
      root.querySelectorAll("button[data-hand]").forEach(cell=>{
       const b=cell.querySelector("b")!;
       const r=b.getBoundingClientRect();
       if(b.scrollWidth>b.clientWidth+1)clipped.push({name:b.textContent??"",client:b.clientWidth,scroll:b.scrollWidth});
       cell.querySelectorAll("[data-combo-slot]").forEach(slot=>{
        const q=slot.getBoundingClientRect();
        minW=Math.min(minW,q.width);minH=Math.min(minH,q.height);
        if(Math.min(r.right,q.right)>Math.max(r.left,q.left)+.1&&Math.min(r.bottom,q.bottom)>Math.max(r.top,q.top)+.1)overlaps++;
       });
      });
      return {minW,minH,overlaps,clipped,grid:root.getBoundingClientRect().width,viewport:innerWidth,documentWidth:document.documentElement.scrollWidth};
     },stress);
     report.push({locale,width,height,metric,stress,...observation});
     if(!stress)await page.screenshot({path:join(out,`${locale}-${width}-${metric}.png`)});
    }
   }
  }
 }
 assert.deepEqual(errors,[]);
 for(const o of report as {clipped:unknown[];overlaps:number;minW:number;minH:number;documentWidth:number;viewport:number}[]){
  assert.equal(o.clipped.length,0,JSON.stringify(o));assert.equal(o.overlaps,0,JSON.stringify(o));
  assert.ok(o.minW>=3&&o.minH>=3,JSON.stringify(o));assert.ok(o.documentWidth<=o.viewport+1,JSON.stringify(o));
 }
 console.log(JSON.stringify({status:"PASS",contexts:report.length,physicalLegal:1128}));
}finally{
 writeFileSync(join(out,"geometry.json"),JSON.stringify(report,null,2));await browser?.close();await server.close();
}
