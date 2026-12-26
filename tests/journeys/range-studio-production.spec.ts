import { readFile } from "node:fs/promises";
import { parseRangeSnapshot } from "../../src/modules/analysis/studio-snapshot";
import { test, expect } from "@playwright/test";
import { expectStableControls, measureControls } from "../helpers/ui-layout";
import { blankStudio,lastPairKey,pairKey,parseStudio } from "../../src/modules/analysis/studio-session";
import { handClasses, allCombos, type RangeWeights } from "../../src/modules/study/domain";
import { capacity } from "../../src/modules/analysis/studio-line";
import { profileAllocation } from "../../src/modules/analysis/range-studio-profile";
import { allocateStudioReaction, profilePreferences } from "../../src/modules/analysis/studio-profile-settings";

test("automatic call and 3-bet are order independent until manual confirmation", async ({ page }) => {
  const data = blankStudio(["BTN", "BB"]);
  data.sizes = { stack: "100", open: "2.5", three: "10", four: "24" };
  const key = pairKey(data.pair);
  await page.addInitScript(({ key, data, lastPairKey }) => {
    localStorage.setItem(key, JSON.stringify(data));
    localStorage.setItem(lastPairKey, JSON.stringify(data.pair));
  }, { key, data, lastPairKey });
  await page.goto("/solver/real/range-studio");
  await page.locator(".product-language-select").selectOption("zh-CN");
  const stored = async () => parseStudio(await page.evaluate(k => localStorage.getItem(k)!, key)).ranges;
  const action = async (slot: "call" | "three", linked = false) => {
    const call = slot === "call";
    await page.getByRole("complementary").getByRole("button", {
      name: call ? /^BB 跟注 .*面对开池/ : /^BB 3-bet/,
    }).click();
    const click = (name: string | RegExp) => page.getByRole("button", { name, exact: true }).click();
    await click("生成范围");
    await click(call ? "凝聚防守" : "极化");
    await page.getByRole("spinbutton", { name: /目标覆盖率/ }).fill(call ? "34" : "9.6");
    await click(linked ? "应用跟注与反击" : /^应用到 BB/);
    await expect.poll(async () => Object.keys((await stored())[slot]).length).toBeGreaterThan(0);
  };
  await action("call");
  await action("three", true);
  const forward = await stored();
  for (const h of handClasses.filter(h => ["AA", "AKs", "KQs", "A5s"].includes(h.label))) {
    for (const c of h.combos) {
      expect(forward.call[c]).toBeGreaterThan(0);
      expect(forward.three[c]).toBeGreaterThan(0);
    }
  }
  await page.reload();
  await action("three");
  await action("call", true);
  expect(await stored()).toEqual(forward);

  // Even a stroke that confirms the existing 100% value protects this range.
  await page.reload();
  await action("call");
  const manual = (await stored()).call;
  await page.getByLabel("拖动批量赋权").check();
  await page.locator("[data-range-cell]").first().click();
  await action("three");
  expect((await stored()).call).toEqual(manual);
});

const maxError=(a:RangeWeights,b:RangeWeights)=>Math.max(...allCombos.map(c=>Math.abs((a[c]??0)-(b[c]??0))));
for(const [locale,width,height] of [["zh-CN",1366,850],["en",1920,1032],["en",1000,760]] as const){
 test(`direct continuing range split, persistent parameters and user entry point (${locale} ${width})`,async({page},testInfo)=>{
  const data=blankStudio(),key=pairKey(),en=locale==="en";
  const slotContext={slot:"call" as const,sizes:data.sizes};
  const errors:string[]=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.setViewportSize({width,height});
  await page.addInitScript(({key,data})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(data));},{key,data});
  await page.goto("/ranges");
  await page.locator(".product-language-select").selectOption(locale);
  const btn=(zh:string,english:string)=>page.getByRole("button",{name:en?english:zh,exact:true});
  const stored=async()=>parseStudio(await page.evaluate(key=>localStorage.getItem(key)!,key));
  const selectCall=()=>page.getByRole("complementary").getByRole("button",{name:en?/^BB Call/:/^BB 跟注/}).click();
  const matrix=page.locator("[data-range-cell]");
  await selectCall();
  await btn("生成范围","Generate range").click();
  await btn("线性","Linear").click();
  await btn("继续范围","Continuing range").click();
  await page.getByRole("spinbutton",{name:en?/Target coverage/:/目标覆盖率/}).fill("48");
  await expect(matrix).toHaveCount(169);
  await expect(btn("拆分跟注与反击","Split call & reaction")).toBeEnabled();
  expect((await stored()).ranges).toEqual(data.ranges);
  await page.screenshot({path:testInfo.outputPath(`generation-${locale}-${width}.png`)});
  await btn("拆分跟注与反击","Split call & reaction").click();
  await btn("极化反击","Polarized reaction").click();
  await page.getByRole("spinbutton",{name:en?/Reaction share of continuing range/:/反击占继续范围/}).fill("20");
  await page.getByRole("spinbutton",{name:en?"Premium slowplay floor":"强牌慢打保底"}).fill("23");
  expect((await stored()).ranges).toEqual(data.ranges);
  await expect(btn("应用跟注与反击","Apply call & reaction")).toBeEnabled();
  await page.screenshot({path:testInfo.outputPath(`split-${locale}-${width}.png`)});
  await matrix.nth(handClasses.findIndex(h=>h.label==="AA")).click();
  await page.getByText(en?"AA · Reaction parameters":"AA · 反击参数",{exact:true}).click();
  await page.getByRole("spinbutton",{name:en?"Hand slowplay floor":"本牌慢打保底"}).fill("32");
  await expect(page.getByRole("spinbutton",{name:en?"Hand slowplay floor":"本牌慢打保底"})).toHaveValue("32");
  await expect.poll(async()=>profilePreferences((await stored()).profiles,slotContext,"reaction:polar")).toMatchObject({premiumSlowplay:23,individualSlowplay:{AA:32}});
  await page.screenshot({path:testInfo.outputPath(`parameters-${locale}-${width}.png`)});
  const totals=await page.getByRole("group",{name:en?"Continuing range split":"继续范围分拆"}).boundingBox();
  const apply=await btn("应用跟注与反击","Apply call & reaction").boundingBox();
  expect(totals).not.toBeNull();expect(apply).not.toBeNull();
  expect(totals!.y+totals!.height).toBeLessThanOrEqual(apply!.y+1);
  const geo=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,errors:[...document.querySelectorAll("[data-range-cell]")].filter(e=>e.getBoundingClientRect().width<8).length}));
  expect(geo.document).toBeLessThanOrEqual(geo.viewport);expect(geo.errors).toBe(0);
  await btn("应用跟注与反击","Apply call & reaction").click();
  const source=profileAllocation({shape:"linear",context:slotContext,capacity:capacity(data.ranges,"call",true),parentMass:1326,basis:"deck",percent:48}).weights;
  const expected=allocateStudioReaction({source,context:slotContext,shape:"polar",basis:"source",percent:20,premiumSlowplayPct:23,individualSlowplay:{AA:32}});
  await expect.poll(async()=>maxError((await stored()).ranges.call,expected.call)).toBeLessThan(1e-7);
  const applied=await stored();expect(maxError(applied.ranges.three,expected.raise)).toBeLessThan(1e-7);expect(applied.ranges.open).toEqual(data.ranges.open);
  for(const c of allCombos){expect(Math.abs((applied.ranges.call[c]??0)+(applied.ranges.three[c]??0)-(source[c]??0))).toBeLessThan(1e-7);}
  await btn("撤销范围编辑","Undo range edit").click();
  await expect.poll(async()=>(await stored()).ranges).toEqual(data.ranges);
  await btn("重做范围编辑","Redo range edit").click();
  await expect.poll(async()=>maxError((await stored()).ranges.call,expected.call)).toBeLessThan(1e-7);
  await page.reload();await selectCall();
  await btn("拆分继续范围","Split continuing range").click();
  await expect(page.getByRole("spinbutton",{name:en?"Premium slowplay floor":"强牌慢打保底"})).toHaveValue("23");
  await matrix.nth(handClasses.findIndex(h=>h.label==="AA")).click();
  await page.getByText(en?"AA · Reaction parameters":"AA · 反击参数",{exact:true}).click();
  await expect(page.getByRole("spinbutton",{name:en?"Hand slowplay floor":"本牌慢打保底"})).toHaveValue("32");
  await btn("取消预览","Cancel preview").click();
  expect((await stored()).ranges).toEqual(applied.ranges);
  expect(errors).toEqual([]);
 });
}

test("range scenarios share a reversible pair and a named study across both real entry points",async({page})=>{
 await page.setViewportSize({width:1304,height:811});
 await page.goto("/ranges");
 await page.locator(".product-language-select").selectOption("zh-CN");
 const enter=()=>page.getByRole("button",{name:"场景与收藏",exact:true}).click({timeout:4500});
 await enter();
 const d=page.getByRole("dialog",{name:"双方范围场景"});
 const button=(name:string)=>d.getByRole("button",{name,exact:true});
 const input=(name:string)=>d.getByLabel(name,{exact:true});
 await expect(input("跟注目标 %")).toHaveValue("34");
 await expect(input("3-bet 目标 %")).toHaveValue("9.6");
 await expect(d.getByLabel("OOP AA",{exact:true})).toHaveAttribute("title",/20%/);
 await input("跟注目标 %").fill("97");
 await button("更新双方范围").click();
 await expect(d.getByRole("alert")).toContainText("100%");
 await expect(button("带入新研究")).toBeDisabled();
 await input("跟注目标 %").fill("34");
 await button("更新双方范围").click();
 await d.getByLabel("OOP A5s",{exact:true}).click();
 await input("赋权 %").fill("37.125");
 await button("赋权").click();
 await expect(d.getByLabel("OOP A5s",{exact:true})).toHaveAttribute("title",/37.125%/);
 await button("交换范围").click();
 await button("撤销").click();
 await expect(d.getByLabel("OOP A5s",{exact:true})).toHaveAttribute("title",/37.125%/);
 await button("收藏与导入").click();
 await input("收藏名称").fill("BTN 34% / 9.6%");
 await button("收藏到研究库").click();
 await expect(d.getByRole("status")).toContainText("已收藏");
 await button("带入新研究").click();
 await expect(page.getByLabel("根底池 bb",{exact:true})).toHaveValue("5.5");
 await expect(page.getByLabel("有效后手 bb",{exact:true})).toHaveValue("97.5");
 await page.getByLabel("公共牌",{exact:true}).fill("Ac 9h 7d");
 await enter();
 await expect(input("行动线")).toHaveValue("srp",{timeout:2500});
 await expect(input("跟注目标 %")).toHaveValue("34");
 await expect(d.getByLabel("OOP A5s",{exact:true})).toHaveAttribute("title",/37.125%/);
 await button("关闭").click();
 await page.getByLabel("根底池 bb",{exact:true}).fill("12");
 await enter();
 await expect(input("行动线")).toHaveValue("custom");
 await button("收藏与导入").click();
 await d.getByRole("button",{name:/打开收藏 BTN 34/}).first().click();
 await expect(d.getByLabel("OOP A5s",{exact:true})).toHaveAttribute("title",/37.125%/);
 await button("仅应用双方范围").click();
 await expect(page.getByLabel("根底池 bb",{exact:true})).toHaveValue("12");
 await expect(page.getByLabel("公共牌",{exact:true})).toHaveValue("Ac 9h 7d");
 await enter();
 await input("桌型").selectOption("9max");
 await input("行动线").selectOption("squeeze");
 await button("更新双方范围").click();
 await expect(d.getByText(/BTN.*弃牌/).first()).toBeVisible();
 await button("应用场景与范围").click();
 await expect(page.getByLabel("根底池 bb",{exact:true})).toHaveValue("28");
 await expect(page.getByLabel("有效后手 bb",{exact:true})).toHaveValue("87.5");
 await expect(page.getByLabel("公共牌",{exact:true})).toHaveValue("Ac 9h 7d");
});

test("range scene controls remain visible and stable after changing targets or reading an error", async ({ page }, info) => {
  await page.goto("/ranges");
  await page.locator(".product-language-select").selectOption("en");
  await page.getByRole("button", { name: "Scenes & favorites", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Range scenes" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const field = (name: string) => dialog.getByLabel(name, { exact: true });
  const controls = {
    rebuild: button("Rebuild pair"),
    reset: button("Reset edits"),
    apply: button("Start a study"),
    close: button("Close"),
    mix: button("Source actions"),
  };
  for (const [width, height] of [[1304, 811], [1000, 700]]) {
    await page.setViewportSize({ width, height });
    const before = await measureControls(controls);
    const check = async () => {
      const visible = await dialog.evaluate((d) => {
        return [...d.querySelectorAll("button")].filter(b => {
          if (!["Final", "Source actions", "Rebuild pair", "Reset edits", "Start a study"].includes(b.innerText)) return false;
          const r = b.getBoundingClientRect();
          const center = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !b.contains(center) || b.scrollWidth > b.clientWidth + 1;
        }).map(b => b.textContent);
      });
      expect.soft(visible).toEqual([]);
    };
    await check();
    await controls.mix.click();
    await expect(controls.mix).toHaveAttribute("aria-pressed", "true");
    await check();
    await button("Final").click();
    await field("Call target %").fill("97");
    await controls.rebuild.click();
    await expect(dialog.getByRole("alert")).toContainText("100%");
    await check();
    await expectStableControls(controls, before, "invalid joint targets");
    await controls.reset.click();
    await field("Line").selectOption("squeeze");
    await controls.rebuild.click();
    await expect(controls.rebuild).toBeDisabled();
    await check();
    await expectStableControls(controls, before, "squeeze");
    await page.screenshot({ path: info.outputPath(`scene-squeeze-${width}.png`) });
    await button("Undo").click();
    await expect(field("Line")).toHaveValue("srp");
  }
});

test("range scene preserves imported zero weights, edit units and raw cards through snapshot recovery", async ({page}, info) => {
  await page.setViewportSize({width: 1304, height: 811});
  await page.goto("/ranges");
  await page.locator(".product-language-select").selectOption("zh-CN");
  await page.getByRole("button", { name: "场景与收藏", exact: true }).click();
  const d = page.getByRole("dialog", {name:"双方范围场景"});
  const button = (name: string) => d.getByRole("button", {name, exact: true});
  const field = (name: string) => d.getByLabel(name, {exact: true});
  const save = async (id:string) => {
    const pending = page.waitForEvent("download");
    await button("导出快照").click();
    const download = await pending;
    expect(download.suggestedFilename()).toMatch(/^AskSolver-HU-from-6max-BB-BTN-srp-range-start-100bb\.json$/);
    const path=info.outputPath(id+".json");
    await download.saveAs(path);
    return parseRangeSnapshot(await readFile(path,"utf8"));
  };
  await field("场景公牌").fill("Ac 9h 7d");
  await field("OOP A5s").click();
  await field("微调范围").selectOption("combo");
  await field("花色组合").selectOption("As5s");
  await field("赋权 %").fill("37.125");
  await button("赋权").click();
  await field("微调范围").selectOption("pairs");
  await field("微调百分点").fill("2.5");
  await button("减少权重").click();
  const first=await save("scene-export");
  expect(first.overrides.oop).toHaveLength(79);
  expect(first.oop.As5s).toBeCloseTo(3712.5, 8);
  expect(first.oop.AdAc).toBeCloseTo(1750, 8);
  expect(first.potCbb).toBe(550);
  expect(first.stackCbb).toBe(9750);
  await button("收藏与导入").click();
  await button("0–1").click();
  await field("OOP 范围文本").fill("AA:0.5, A5s:0.37125, KhKd:0.9");
  await button("导入到 OOP").click();
  const imported=await save("import-fraction");
  expect(Object.keys(imported.oop)).toHaveLength(11);
  expect(imported.oop.AsAh).toBe(5000);
  expect(imported.oop.KhKd).toBe(9000);
  await field("跟注目标 %").fill("80");
  await button("更新双方范围").click();
  const held=await save("import-held");
  await expect(d.getByText(/整席覆写包含零权重/)).toContainText("80%");
  expect(held.source.label).toContain("OOP 0-1");
  expect.soft(Object.keys(held.oop)).toHaveLength(11);
  expect.soft(held.overrides.oop).toHaveLength(1326);
  expect.soft(held.source.kind).toBe("imported");
  await button("收藏与导入").click();
  await button("0–100%").click();
  await field("OOP 范围文本").fill("AA:50, A5s:37.125, KhKd:90");
  await button("导入到 OOP").click();
  const pct=await save("import-percent");
  expect(pct.source.label).toContain("OOP 0-100%");
  expect(maxError(pct.oop,imported.oop)).toBeLessThan(1e-8);
  await field("场景公牌").fill("Ac Ac 7d");
  await expect(button("带入新研究")).toBeDisabled();
  await field("场景公牌").fill("Ac 9h 7d");
  await button("收藏与导入").click();
  await field("快照文件").setInputFiles({
    name:"bad.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify({...first,potCbb:551}))
  });
  await expect(d.getByRole("alert")).toContainText("原范围未更改");
  expect(await save("rejected")).toEqual(pct);
  await field("快照文件").setInputFiles(info.outputPath("scene-export.json"));
  await expect(d.getByRole("status")).toContainText("已载入双方");
  expect(await save("reloaded")).toEqual(first);
  await button("带入新研究").click();
  await expect(page.getByLabel("公共牌",{exact:true})).toHaveValue("Ac 9h 7d");
});
