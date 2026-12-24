// Requires independent QA builds of the actual Desktop host (RIVERLINE_QA; not a live installation).
// Usage: node scripts/smoke-desktop-locale.mjs BUILD_A/AskSolver-Locale-QA.exe BUILD_B/AskSolver-Locale-QA.exe [evidence-dir]
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const [exeA, exeB] = process.argv.slice(2, 4).map(arg => resolve(arg));
if (process.platform !== "win32" || !exeA || !exeB || exeA === exeB ||
    ![exeA,exeB].every(f => basename(f) === "AskSolver-Locale-QA.exe"))
  throw Error("Two isolated QA hosts required. Do not launch a user installation.");
const evidence = process.argv[4] && resolve(process.argv[4]);
if (evidence) await mkdir(evidence, {recursive:true});
const home = await mkdtemp(join(tmpdir(), "asksolver-locale-qa-"));
const result = [];
let clean = false;
try {
  const visit = async (exe, name, inspect, displayLanguage, userHome = home) => {
    const reservation = createServer();
    reservation.listen(0, "127.0.0.1");
    await once(reservation, "listening");
    const debug = reservation.address().port;
    await new Promise(done => reservation.close(done));
    const proc = spawn(exe, [], {cwd:dirname(exe), windowsHide:true, stdio:"ignore",
      env:{...process.env, RIVERLINE_DESKTOP_QA_HOME:userHome, RIVERLINE_DESKTOP_QA_CDP:String(debug), ASKSOLVER_QA_DISPLAY_LANGUAGE:displayLanguage ?? ""}});
    const exited = once(proc, "exit");
    let browser;
    try {
      for (let i=0;i<200;i++) {
        if (proc.exitCode !== null) throw Error("QA workbench exited: " + proc.exitCode);
        if (await fetch(`http://127.0.0.1:${debug}/json/version`).then(r=>r.ok).catch(()=>false)) break;
        await wait(150);
      }
      browser=await chromium.connectOverCDP(`http://127.0.0.1:${debug}`);
      const context=browser.contexts()[0], page=context.pages()[0] ?? await context.waitForEvent("page");
      await page.locator(".product-language-select").waitFor({state:"attached", timeout:30000});
      assert.equal(await page.evaluate(()=>!!window.chrome?.webview), true);
      const origin=new URL(page.url()).origin;
      assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
      const originalUrl = page.url();
      const snapshot = await inspect(page);
      assert.equal(page.url(), originalUrl);
      assert.equal(await page.locator("html").getAttribute("lang"), snapshot.after);
      assert.equal(await page.locator(".product-language-select").inputValue(), snapshot.after);
      if (evidence) {
        // The native QA host deliberately minimizes the WebView to avoid stealing the user's desktop.
        // Capture the identical live runtime in a visible-sized headless viewport; never call it a native screenshot.
        const camera=await chromium.launch({channel:"msedge",headless:true});
        try {
          const screen=await camera.newPage({viewport:{width:1360,height:850}});
          await screen.goto(originalUrl); await expect(screen.locator("html")).toHaveAttribute("lang",snapshot.after);
          await expect(screen.locator(".product-language-select")).toBeVisible();
          await screen.screenshot({path:join(evidence,name+"-runtime-edge.png")});
        } finally {await camera.close();}
      }
      result.push({name, origin, host:basename(dirname(exe)), ...snapshot});
    } finally {
      await writeFile(join(userHome, "close.qa"), "1");
      const code=await Promise.race([exited.then(([c])=>c), wait(12000, undefined, {ref:false}).then(()=>-99)]);
      if(code===-99){proc.kill();throw Error("QA shutdown timed out");}
      assert.equal(code,0);
    }
  };
  let first, other;
  await visit(exeA,"01-first-run",async p=>{
    first=await p.locator("html").getAttribute("data-locale-system");
    assert.ok(first==="en" || first==="zh-CN");
    other=first==="en"?"zh-CN":"en";
    await expect(p.locator("html")).toHaveAttribute("lang",first);
    await p.locator(".product-language-select").selectOption(other);
    await expect(p.locator("html")).toHaveAttribute("lang",other);
    return {before:first,after:other};
  });
  await visit(exeB,"02-new-install-path-new-port",async p=>{
    await expect(p.locator("html")).toHaveAttribute("lang",other);
    // This origin has no old localStorage key; a stale value must not win even on reload.
    assert.equal(await p.evaluate(()=>localStorage.getItem("asksolver.ui.locale.v1")),null);
    await p.evaluate(v=>localStorage.setItem("asksolver.ui.locale.v1",v),first);
    await p.reload();
    await expect(p.locator("html")).toHaveAttribute("lang",other);
    await p.locator(".product-language-select").selectOption(first);
    await expect(p.locator("html")).toHaveAttribute("lang",first);
    return {before:other,after:first};
  });
  await visit(exeA,"03-return-and-restart",async p=>{
    await expect(p.locator("html")).toHaveAttribute("lang",first);
    return {before:first,after:first};
  });
  assert.equal(new Set(result.map(v=>v.origin)).size,3);
  for (const [os, expected] of [["zh-TW","zh-CN"],["en-US","en"]]) {
    const cleanHome=join(home,"clean-"+os); await mkdir(cleanHome);
    await visit(exeA,"04-first-"+os,async p=>{
      assert.equal(await p.locator("html").getAttribute("data-locale-system"),expected);
      assert.equal(await p.locator("html").getAttribute("data-locale-choice"),"");
      await expect(p.locator("html")).toHaveAttribute("lang",expected);
      return {before:expected,after:expected,qaThreadUiCulture:os};
    },os,cleanHome);
  }
  const disk=JSON.parse(await readFile(join(home,"independent-original-hu-cpu-desktop","ui-locale.v1.json"),"utf8"));
  assert.deepEqual(disk,{schema:"asksolver.ui-locale/1",locale:first});
  console.log(JSON.stringify({webView2:true, disk, stages:result},null,2));
  if(evidence) await writeFile(join(evidence,"desktop-locale.json"),JSON.stringify({webView2:true,disk,stages:result},null,2));
  clean=true;
} finally {
  if(clean) await rm(home,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  else console.error("Failed isolated QA retained:",home);
}
