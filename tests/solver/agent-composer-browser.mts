import {strict as assert} from "node:assert";
import {mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {join,resolve} from "node:path";
import {createServer} from "vite";
import {chromium} from "@playwright/test";
assert(process.argv[2],"Supply fresh evidence directory");
const out=resolve(process.argv[2]);await mkdir(out);
const server=await createServer({server:{host:"127.0.0.1",port:0},configFile:resolve("vite.config.ts")});
await server.listen();
const address=server.httpServer?.address();assert(address&&typeof address==="object");
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE??["/usr/lib/chromium/chromium","C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
 browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1000,height:850}}),errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",route=>{const u=new URL(route.request().url());return ["127.0.0.1","localhost"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?route.continue():route.abort();});
 await page.goto("http://127.0.0.1:"+address.port+"/tests/fixtures/agent-composer/");
 const toolbar=page.locator("[data-composer-toolbar]"),input=page.locator(".rl-composer-input"),state=page.locator("output[data-fixture-sent]");
 await toolbar.waitFor();
 const geometry=async()=>toolbar.evaluate(el=>{
   const box=el.getBoundingClientRect(),children=Array.from(el.children).map(c=>c.getBoundingClientRect());
   return {singleRow:children.every(c=>c.top>=box.top-1&&c.bottom<=box.bottom+1&&c.left>=box.left-1&&c.right<=box.right+1),height:box.height,children:children.length};
 });
 for(const language of ["zh-CN","en"]){
  await page.locator('[data-fixture-locale="'+language+'"]').click();
  await page.waitForFunction(l=>document.documentElement.lang===l,language);
  for(const width of [440,330]){
   await page.locator('[data-fixture-width="'+width+'"]').click();
   await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
   const geom=await geometry();assert(geom.singleRow&&geom.height<40&&geom.children===4,JSON.stringify(geom));
   const buttons=toolbar.locator("button");assert.equal(await buttons.count(),3);
   assert.equal(await buttons.first().getAttribute("aria-label"),language==="en"?"Select cards":"选牌");
   await buttons.first().click();assert.equal(await state.getAttribute("data-fixture-cards"),"true");
   await buttons.first().click();assert.equal(await state.getAttribute("data-fixture-cards"),"false");
   await buttons.nth(1).click();assert.equal(await buttons.nth(1).getAttribute("aria-expanded"),"true");
   await buttons.nth(1).click();assert.equal(await buttons.nth(1).getAttribute("aria-expanded"),"false");
   assert.equal(await toolbar.getByRole("button",{name:language==="en"?"Send ↑":"发送 ↑"}).isDisabled(),true);
   const before=await input.boundingBox();const scrollBefore=await page.locator("[data-fixture-response]").boundingBox();
   await input.fill("First line\nSecond line\nThird line\nFourth line\nFifth line");
   const expanded=await input.boundingBox(),scrollAfter=await page.locator("[data-fixture-response]").boundingBox();
   assert(before&&expanded&&scrollBefore&&scrollAfter&&expanded.height>before.height&&expanded.height<=140&&scrollAfter.height<scrollBefore.height);
   await input.fill("Question");
   await input.press("Shift+Enter");assert((await input.inputValue()).includes("\n"));
   await input.press("Escape");assert.equal(await state.getAttribute("data-fixture-suggestions"),"false");
   await input.fill("IME");
   await input.dispatchEvent("compositionstart");await input.press("Enter");
   assert.equal(await state.getAttribute("data-fixture-sent"),String(width===440?(language==="zh-CN"?0:2):(language==="zh-CN"?1:3)));
   await input.dispatchEvent("compositionend");
   await input.press("Enter");
   assert.equal(await toolbar.locator("[data-composer-mode=stop]").count(),1);
   assert.equal(await toolbar.locator("select").isDisabled(),true);
   assert((await geometry()).singleRow);
   await page.screenshot({path:join(out,language+"-"+width+"-running.png")});
   await toolbar.locator("[data-composer-mode=stop]").click();
   assert.equal(await toolbar.locator("[data-composer-mode=send]").count(),1);
   assert.equal(await toolbar.locator("select").isDisabled(),false);
   await toolbar.locator("select").selectOption("high");
   assert.equal(await state.getAttribute("data-fixture-effort"),"high");
   await page.screenshot({path:join(out,language+"-"+width+"-idle.png")});
  }
 }
 await page.locator("[data-fixture-configured]").click();
 assert.equal(await toolbar.locator("[data-composer-mode=configure]").count(),1);
 assert.equal(await toolbar.locator("select").isDisabled(),true);
 assert((await geometry()).singleRow);
 await toolbar.locator("[data-composer-mode=configure]").click();
 assert.equal(await state.getAttribute("data-fixture-settings"),"1");
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({passed:true,scope:"actual component; controlled state; zero provider or solve calls",sizes:[440,330],languages:["zh-CN","en"]}));
}finally{await browser?.close();await server.close();}
