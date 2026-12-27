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
        assert.equal(layout.hero,"grid");if(width>=1440){assert.equal(layout.nav,"flex");assert.equal(layout.underline,"none");assert.equal(await page.locator(".native-preview iframe").count(),1);}
        assert(!requests.some(r=>r.endsWith(".mp4")||(r.includes("/samples/")&&!/\/(?:index|bb77-root)\.json$/.test(r))),"only fixed root and catalog load in home preview; film and other nodes are lazy");
        assert.equal(await page.locator(".hero-actions a").count(),2);
        assert.equal(await page.locator(".hero-explore a").count(),2);
        assert.equal(await page.locator(".hero-explore a").first().getAttribute("href"),"sandbox/?case=bb77");
        assert.equal(await page.locator(".cap-card").count(),6);
        assert.match(await page.locator("#native-workbench").getAttribute("src"),/embed=1/);
        assert.equal(await page.locator(".hero-actions a").nth(1).getAttribute("href"),"https://github.com/tyRant-yun/AskSolver");
        const a=await page.locator(".hero-actions").boundingBox(),b=await page.locator(".hero-explore").boundingBox();assert(a.y+a.height<=b.y);
        const mini=page.frameLocator("#native-workbench");
        const miniMatrix=mini.locator("[data-matrix-role=strategy]");
        await miniMatrix.waitFor();assert.equal(await miniMatrix.locator("button").count(),169);
        assert.equal(await mini.locator("body").evaluate(()=>document.documentElement.scrollWidth),await mini.locator("body").evaluate(()=>innerWidth));
        assert.equal(await mini.locator("body").evaluate(()=>document.documentElement.scrollHeight),await mini.locator("body").evaluate(()=>innerHeight),"preview must not need internal scroll");
        assert.equal(await mini.locator(".rl-choices>div").count(),3);
        await mini.getByRole("combobox",{name:en?"Select suit combo":"选择花色组合"}).selectOption("7s7d");
        assert.match(await mini.locator(".rl-choices").innerText(),/77\.11%/);
        assert.match(await mini.locator(".rl-choices").innerText(),/40\.2%/);
        const full=mini.getByRole("link",{name:en?"Open full study ↗":"打开完整研究 ↗"});
        assert.match(await full.getAttribute("href"),/case=bb77&node=root&combo=7s7d/);
        await full.click();await page.locator(".hu-research-workbench").waitFor();assert.match(page.url(),/combo=7s7d/);await page.goBack();await page.locator("#native-workbench").waitFor();
        if(process.env.SITE_CAPTURE_DIR){await mkdir(process.env.SITE_CAPTURE_DIR,{recursive:true});await page.screenshot({path:join(process.env.SITE_CAPTURE_DIR,`home-${en?"en":"zh"}-${width}.png`),fullPage:true});}
        if(width===390){await page.locator("#menu").focus();await page.keyboard.press("Enter");assert.equal(await page.locator("#menu").getAttribute("aria-expanded"),"true");await page.keyboard.press("Escape");assert.equal(await page.locator("#menu").getAttribute("aria-expanded"),"false");}
        const pick=page.locator('[data-hand="7s7d"]');await pick.focus();await page.keyboard.press("Enter");assert.match(await page.locator("#pocket-row").innerText(),/77.1%/);
        await page.locator("#open-hand").click();await page.locator(".hu-research-workbench").waitFor();
        assert.match(page.url(),/combo=7s7d/);assert.equal(await page.locator('[data-matrix-role=strategy] button').count(),169);
        assert.match(await page.locator(".hu-inspector").innerText(),/47\.89%/);await checkFit(page);
        await page.getByRole("button",{name:en?"Range details":"详情",exact:true}).click();
        await page.locator("[data-matrix-role=range]").first().waitFor();
        const tables=page.locator("[data-matrix-role=range]");
        const first=await tables.first().boundingBox(), second=await tables.nth(1).boundingBox();
        assert(first.width>=210&&second.width>=210,"both matrices are readable");
        if(width===390)assert(second.y>=first.y+first.height-1,"mobile range matrices stack, not tiny side-by-side");
        if(process.env.SITE_CAPTURE_DIR)await page.screenshot({path:join(process.env.SITE_CAPTURE_DIR,`study-${en?"en":"zh"}-${width}.png`),fullPage:true});
        const go=async query=>{await page.goto(origin+"sandbox/?"+query);await page.locator(".hu-research-workbench").waitFor();return page.locator(".demo-shell").innerText();};
        await go("case=bb77&combo=7s7d&compare=7s7h");
        await page.getByRole("button",{name:/Inspect comparison combo|查看对比组合/}).click();assert.match(page.url(),/combo=7s7h/);
        await page.getByRole("button",{name:en?"中文":"English",exact:true}).click();await page.locator(".hu-research-workbench").waitFor();assert.match(page.url(),/combo=7s7h/);assert.equal(new URL(page.url()).pathname.includes("/en/"),!en);
        await go("case=bb77&node=to-turn");await page.locator(".spot-action").last().click();await page.locator('[data-picker-card="Kc"]').waitFor();assert.equal(await page.locator("[data-picker-card]:enabled").count(),49);
        await page.locator('[data-picker-card="Kc"]').click();await page.waitForURL(/node=turn-kc/);
        await page.getByText(en?"OOP EQ 59.32%":"OOP EQ 59.32%",{exact:false}).first().waitFor();
        await page.locator(".spot-current button").nth(1).click();await page.waitForURL(/node=kc-bet/);
        await page.locator(".spot-current button").nth(1).click();await page.locator('[data-picker-card="2c"]').waitFor();
        assert.equal(await page.locator("[data-picker-card]:enabled").count(),1);
        await page.locator('[data-picker-card="2c"]').click();await page.waitForURL(/node=kc-river/);
        assert.match(await go("case=river-lock&node=bet&view=locked"),/45\.43%.*53\.53%/);
        assert.equal(await page.locator(".spot-current button:disabled").count(),2);
        assert.match(await go("case=bb77&node=root&view=locked"),en?/unavailable/:/没有锁点对比/);
        assert.match(await go("case=does-not-exist"),en?/unavailable/:/不在公开数据内/);
        assert.match(await go("case=bb77&node=not-an-exported-node"),en?/unavailable/:/不在公开数据内/);
        await page.route("**/samples/bb77-root.json",r=>r.fulfill({status:503,body:"unavailable"}));
        await page.goto(origin+"sandbox/?case=bb77");await page.getByRole("alert").waitFor();await page.unroute("**/samples/bb77-root.json");await page.getByRole("button",{name:en?"Retry":"重试"}).click();await page.locator(".hu-research-workbench").waitFor();
        assert(!requests.some(r=>r.includes("/api/")||!r.startsWith(root)), "only static site requests");
        await page.goto(origin+"#film");assert.equal(await page.locator("#film-player").getAttribute("src"),null);
        const media=page.waitForRequest(r=>r.url().endsWith("ranges.mp4"));await page.locator('[data-time="8.5"]').click();await media;
        await page.waitForFunction(()=>{const e=document.querySelector("#film-player");return e.readyState>=2 && e.currentTime>=8 || !document.querySelector("#play-issue").hidden;});
        assert(await page.locator("#film-player").evaluate(v=>!v.error && v.readyState>=2 && v.currentTime>=8),"authorized film played requested cue");
        assert.deepEqual(errors,[]);
      }finally{await page.close();}
    });
  }
});
