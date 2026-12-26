import { test, expect } from "@playwright/test";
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
