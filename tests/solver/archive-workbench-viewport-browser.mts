// Execute against an isolated real local product with a public archived root.
// No user profile, no new training, no provider. The caller owns stage and server.
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { join,resolve } from "node:path";
import { chromium } from "@playwright/test";
const [address,dir]=process.argv.slice(2);
assert(address&&dir,"Usage: tsx tests/solver/archive-workbench-viewport-browser.mts LOCAL_ARCHIVE_URL FRESH_EVIDENCE_DIR");
const u=new URL(address);assert(["127.0.0.1","localhost"].includes(u.hostname)&&u.pathname==="/solver/real"&&u.searchParams.has("offlineStudy"));
const out=resolve(dir);await mkdir(out);
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
try{
 const page=await browser.newPage();const errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>{const t=new URL(r.request().url());return t.hostname===u.hostname||["data:","blob:"].includes(t.protocol)?r.continue():r.abort();});
 await page.goto(address);
 await page.locator(".rl-fixed-archive .hu-main-matrix [data-matrix-role=strategy]").waitFor();
 const matrix=page.locator(".rl-fixed-archive .hu-main-matrix [data-matrix-role=strategy]").first();
 for(const lang of ["zh-CN","en"]){
  await page.locator(".product-language-select").selectOption(lang);
  await page.waitForFunction(l=>document.documentElement.lang===l,lang);
  for(const [width,height] of [[1920,1032],[1366,768]]){
   await page.setViewportSize({width,height});
   await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
   assert.equal(await matrix.locator("button").count(),169);
   const bounds=await matrix.evaluate(el=>{
     const box=el.getBoundingClientRect(),cells=Array.from(el.querySelectorAll("button")).map(n=>n.getBoundingClientRect());
     return {height:box.height,bottom:box.bottom,allVisible:cells.every(c=>c.height>0&&c.top>=box.top-1&&c.bottom<=Math.min(box.bottom,innerHeight)+1),scroll:document.documentElement.scrollHeight-innerHeight};
   });
   assert(bounds.allVisible,JSON.stringify(bounds));assert(bounds.scroll<=1,JSON.stringify(bounds));
   assert.equal(await page.locator(".rl-archive-quality").count(),0);
   const badge=page.locator(".rl-quality-badge");
   if(await badge.count()){await badge.click();await page.locator(".rl-archive-quality").waitFor();await page.keyboard.press("Escape");}
   await page.screenshot({path:join(out,lang+"-"+width+"x"+height+".png")});
  }
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
