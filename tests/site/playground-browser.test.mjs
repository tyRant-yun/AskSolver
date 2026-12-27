// Real browser, committed static files, ephemeral loopback origin. No desktop solve, AI or public requests.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat, mkdir } from "node:fs/promises";
import { resolve, sep, extname, join } from "node:path";
import { chromium } from "playwright";
const dir=resolve("site");
const types={".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".json":"application/json",".mp4":"video/mp4",".vtt":"text/vtt",".jpg":"image/jpeg",".png":"image/png",".webp":"image/webp",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,"http://localhost"); if(!url.pathname.startsWith("/AskSolver/"))throw Error();
    const file=resolve(dir,decodeURIComponent(url.pathname.slice(11))+(url.pathname.endsWith("/")?"index.html":""));
    if(!file.startsWith(dir+sep))throw Error();
    const info=await stat(file); if(!info.isFile())throw Error();
    const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||"");
    const start=m?Number(m[1]):0,end=m&&m[2]?Math.min(Number(m[2]),info.size-1):info.size-1;
    res.writeHead(m?206:200,{"Content-Type":types[extname(file)]||"application/octet-stream","Content-Length":end-start+1,"Accept-Ranges":"bytes",...(m?{"Content-Range":`bytes ${start}-${end}/${info.size}`}:{})});
    createReadStream(file,{start,end}).on("error",()=>res.destroy()).pipe(res);
  }catch{res.writeHead(404);res.end();}
});
const checkFit=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"no page-wide horizontal spill");
test("Desktop and narrow-screen journeys through the published bilingual homepage and solved data",{timeout:120000},async t=>{
  await new Promise(res=>server.listen(0,"127.0.0.1",res)); t.after(()=>server.close());
  const root=`http://127.0.0.1:${server.address().port}/AskSolver/`;
  const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})}); t.after(()=>browser.close());
  for(const en of [false,true])for(const width of [1920,1440,390]){
    await t.test((en?"EN":"ZH")+" "+width,async()=>{
      const page=await browser.newPage({viewport:{width,height:width===390?844:width===1920?915:900},reducedMotion:"reduce"});try{
        const origin=root+(en?"en/":"");const requests=[], errors=[];
        page.on("request",r=>requests.push(r.url()));page.on("pageerror",e=>errors.push(String(e)));
        // Existing browser caches may contain legacy unversioned assets; the
        // new HTML must never request these aliases, even during navigation.
        await page.route(/\/AskSolver\/(?:home|strategy|site|sandbox|install)\.(?:css|js)(?:\?|$)/,r=>r.abort());
        await page.goto(origin,{waitUntil:"networkidle"});await checkFit(page);
        const layout=await page.evaluate(()=>({hero:getComputedStyle(document.querySelector(".hero")).display,nav:getComputedStyle(document.querySelector("#nav")).display,underline:getComputedStyle(document.querySelector("#nav a")).textDecorationLine,columns:getComputedStyle(document.querySelector(".hero")).gridTemplateColumns}));
        assert.equal(layout.hero,"grid");if(width>=1440){assert.equal(layout.nav,"flex");assert.equal(layout.underline,"none");assert.equal(layout.columns.split(" ").length,2);}
        assert(!requests.some(r=>r.endsWith(".mp4")||r.includes("/samples/")),"no film or sample download before activation");
        assert.equal(await page.locator(".hero-actions a").count(),2);
        assert.equal(await page.locator(".hero-explore a").count(),2);
        assert.equal(await page.locator(".hero-actions a").nth(1).getAttribute("href"),"https://github.com/tyRant-yun/AskSolver");
        const a=await page.locator(".hero-actions").boundingBox(),b=await page.locator(".hero-explore").boundingBox();assert(a.y+a.height<=b.y);
        if(process.env.SITE_CAPTURE_DIR){await mkdir(process.env.SITE_CAPTURE_DIR,{recursive:true});await page.screenshot({path:join(process.env.SITE_CAPTURE_DIR,`home-${en?"en":"zh"}-${width}.png`),fullPage:true});}
        if(width===390){await page.locator("#menu").focus();await page.keyboard.press("Enter");assert.equal(await page.locator("#menu").getAttribute("aria-expanded"),"true");await page.keyboard.press("Escape");assert.equal(await page.locator("#menu").getAttribute("aria-expanded"),"false");}
        const pick=page.locator('[data-hand="7s7d"]');await pick.focus();await page.keyboard.press("Enter");assert.match(await page.locator("#pocket-row").innerText(),/77.1%/);
        await page.locator("#open-hand").click();await page.locator("#result[aria-busy=false]").waitFor();assert.match(await page.locator("#result").innerText(),/77.11%/);await checkFit(page);
        if(width===390){const box=page.locator(".table-scroll").first();assert(await page.locator(".swipe-hint").first().isVisible());await box.focus();await page.keyboard.press("End");await page.keyboard.press("ArrowRight");await page.waitForFunction(()=>document.querySelector(".table-scroll").scrollLeft>0);await box.evaluate(e=>e.scrollLeft=0);}
        if(process.env.SITE_CAPTURE_DIR)await page.screenshot({path:join(process.env.SITE_CAPTURE_DIR,`study-${en?"en":"zh"}-${width}.png`),fullPage:true});
        await page.locator('select[name=compare]').selectOption("7s7h");await page.locator(".combo-controls button").click();await page.locator("#result[aria-busy=false]").waitFor();assert.match(await page.locator("#result").innerText(),/92.42%/);
        await page.locator("#language").click();await page.locator("#result[aria-busy=false]").waitFor();assert.match(page.url(),/compare=7s7h/);await page.goBack();await page.locator("#result[aria-busy=false]").waitFor();
        const go=async query=>{await page.goto(origin+"sandbox/?"+query);await page.locator("#result[aria-busy=false]").waitFor();return page.locator("#result").innerText();};
        assert.match(await go("case=bb77&node=to-turn"),/49/); assert.equal(await page.locator("#result tbody tr").count(),49);
        assert.match(await go("case=bb77&node=turn-kc"),/33.76/);assert.match(await go("case=bb77&node=turn-7h&combo=7s7h"),en?/Blocked by the board/:/被公共牌阻断/);
        assert.match(await go("case=river-lock&node=bet&view=locked"),/45.433%.*55.433%.*53.529%/);
        await page.locator("#paired summary").click();await page.getByText(/0.180915 bb/).waitFor();
        assert.match(await go("case=bb77&node=root&view=locked"),en?/unavailable/:/不能比较/);
        assert.match(await go("case=does-not-exist"),en?/outside/:/不在公开样本/);
        await page.route("**/samples/bb77-root.json",r=>r.fulfill({status:503,body:"unavailable"}));
        assert.match(await go("case=bb77"),en?/could not load/:/读取失败/);await page.unroute("**/samples/bb77-root.json");await page.locator('[role=alert] a').click();await page.locator(".combo-controls").waitFor();
        await page.goto(origin+"#film");assert.equal(await page.locator("#film-player").getAttribute("src"),null);
        const media=page.waitForRequest(r=>r.url().endsWith("ranges.mp4"));await page.locator('[data-time="8.5"]').click();await media;
        await page.waitForFunction(()=>{const e=document.querySelector("#film-player");return e.readyState>=2 && e.currentTime>=8 || !document.querySelector("#play-issue").hidden;});
        assert(await page.locator("#film-player").evaluate(v=>!v.error && v.readyState>=2 && v.currentTime>=8),"authorized film played requested cue");
        assert.deepEqual(errors,[]);
      }finally{await page.close();}
    });
  }
});
