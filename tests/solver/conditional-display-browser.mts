import {strict as assert} from "node:assert";
import {mkdir} from "node:fs/promises";
import {createServer} from "vite";
import {join,resolve} from "node:path";
import {chromium} from "@playwright/test";
assert(process.argv[2],"Supply fresh evidence directory");
const out=resolve(process.argv[2]);await mkdir(out);
const server=await createServer({server:{host:"127.0.0.1",port:0},configFile:resolve("vite.config.ts")});await server.listen();
const address=server.httpServer?.address();assert(address&&typeof address==="object");
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
 const page=await browser.newPage({viewport:{width:1366,height:768}}),errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:"+address.port+"/tests/fixtures/conditional-display/");
 const matrix=page.locator('.hu-main-matrix [data-matrix-role=strategy]').first();
 const aks=matrix.locator("button").filter({has:page.getByText("AKs",{exact:true})}).first();
 await aks.click();
 const cards=page.locator("article[data-effective-reach]"),raw=page.locator("[data-effective-toggle]");
 for(const locale of ["zh-CN","en"]){
  await page.locator('[data-fixture-locale="'+locale+'"]').click();
  await page.waitForFunction(l=>document.documentElement.lang===l,locale);
  assert.equal(await cards.filter({has:page.locator("[data-suit]")}).count(),4);
  assert.equal(await cards.locator("[data-combo-paint]").count(),1);
  assert.equal(await cards.filter({has:page.locator("[data-combo-paint]")}).getAttribute("data-reach-emphasis"),"normal");
  assert.equal(await cards.locator('b:text-is("100.0%")').count(),1);
  await raw.click();
  assert.equal(await cards.locator("[data-combo-paint]").count(),4);
  assert((await cards.allTextContents()).join(" ").includes("0.000088%"));
  await raw.click();
  await page.locator("[data-fixture-cap]").click();await aks.click();
  assert.equal(await cards.locator("[data-combo-paint]").count(),4);
  assert.equal(await cards.filter({has:page.locator("[data-combo-paint]")}).count(),4);
  const subdued=cards.filter({has:page.locator("[data-combo-paint]")}).and(page.locator('article[data-reach-emphasis="low"]'));
  assert.equal(await subdued.count(),3);
  assert.equal(await cards.and(page.locator('article[data-reach-emphasis="normal"]')).count(),1);
  const painted=await subdued.first().locator("[data-combo-paint] > span").first().evaluate(el=>getComputedStyle(el).backgroundColor);
  const usual=await cards.and(page.locator('article[data-reach-emphasis="normal"]')).locator("[data-combo-paint] > span").first().evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.notEqual(painted,usual);
  await page.screenshot({path:join(out,locale+"-cap-low-reach.png")});
  await raw.click();assert.equal(await cards.and(page.locator('article[data-reach-emphasis="normal"]')).count(),4);
  await raw.click();await page.locator("[data-fixture-cap]").click();await aks.click();
 }
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({status:"PASS",scope:"actual controlled Hu workbench; no solver/user data",units:"percent",cap:"exact screenshot values and competing 40 combos",locales:["zh-CN","en"]}));
}finally{await browser?.close();await server.close();}
