// Read-only release QA. Supply an isolated running product server and an existing complete flop archive.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const address = new URL(process.env.ASKSOLVER_QA_STUDY_URL ?? "about:blank");
if (!["127.0.0.1", "localhost", "[::1]"].includes(address.hostname) ||
    address.pathname !== "/solver/real" || !address.searchParams.get("offlineStudy"))
  throw Error("ASKSOLVER_QA_STUDY_URL must point to a local, existing isolated QA flop study");
const output = process.env.ASKSOLVER_QA_OUTPUT;
if (output) await mkdir(output, {recursive:true});
const userTitle = process.env.ASKSOLVER_QA_USER_TITLE;
const browser = await chromium.launch({channel: process.env.ASKSOLVER_QA_BROWSER || "chrome"});
try {
  const page = await browser.newPage({locale:"en-US", viewport:{width:1440,height:900}});
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const button = (name) => page.getByRole("button",{name,exact:true}).first();
  const language = page.locator(".product-language-select");
  const check = page.locator(".spot-current").getByRole("button",{name:"Check",exact:true});
  const evidence = [];
  async function capture(name, locator = page.locator(".rl-study-reader")) {
    const copy = await locator.evaluate(root=>{
      const visible=e=>e.getClientRects().length>0 && getComputedStyle(e).visibility !== "hidden";
      const strings=[...root.innerText.split("\n")];
      for (const el of [root,...root.querySelectorAll("[aria-label],[placeholder],[title]")])
        if (visible(el)) for (const a of ["aria-label","placeholder","title"]) strings.push(el.getAttribute(a)??"");
      return [...new Set(strings.map(s=>s.trim()).filter(s=>/\p{Script=Han}/u.test(s)))];
    });
    const residue = copy.filter(s=>s!=="中文" && (!userTitle || s!==userTitle));
    if(output) await page.screenshot({path:join(output,name+".png")});
    assert.deepEqual(residue,[],name+": untranslated UI (only exact user data is exempt)");
    evidence.push({name,url:page.url(),locale:await page.locator("html").getAttribute("lang")});
  }
  await page.goto(address.href);
  await language.selectOption("en");
  await check.waitFor();
  await capture("01-strategy");
  await button("Strategy groups").click(); await capture("13-groups"); await button("Strategy").click();
  await button("Strategy matrix height").click(); await capture("14-height-menu"); await page.keyboard.press("Escape");
  await button("Node Lock").click(); await capture("11-node-lock-flop",page.getByRole("dialog",{name:"Node Lock"})); await page.keyboard.press("Escape");
  await button("Open study").click();
  const drawer=page.getByRole("dialog").last();
  await drawer.waitFor();
  await capture("08-library",drawer);
  await page.keyboard.press("Escape");
  await button("Range details").click();
  await capture("02-details");
  await button("Strategy").click();
  await check.click(); await check.click();
  await button("View runout report").click();
  await page.getByText(/49\s*\/\s*49/).first().waitFor();
  await capture("03-report");
  await page.getByRole("button",{name:"Table",exact:true}).last().click();
  const rows=page.locator(".report-table tbody tr");
  assert.equal(await rows.count(),49);
  const fingerprint = () => rows.evaluateAll(rs=>rs.map(r=>{
    const cell=[...r.querySelectorAll("td")];
    return {card:cell[0].querySelector("button").getAttribute("aria-label"), values:cell.slice(1,6).map(el=>el.textContent), actionMix:[...cell[6].querySelectorAll(".study-action-chip")].map(el=>el.textContent.match(/[\d.]+%$/)?.[0])};
  }));
  const before=await fingerprint(); const node=page.url();
  assert.equal(new Set(before.map(r=>r.card)).size,49);
  assert.ok(before.every(r=>r.values.every(v=>v!==null&&/[0-9]/.test(v))));
  await capture("04-report-table");
  await language.selectOption("zh-CN");
  assert.deepEqual(await fingerprint(),before);
  await language.selectOption("en");
  assert.deepEqual(await fingerprint(),before);
  assert.equal(page.url(),node);
  await capture("05-report-roundtrip");
  const picker=button("Choose the next board card"); if(await picker.isVisible()) await picker.click();
  await page.locator("[data-picker-card]:not([disabled])").first().click();
  await button("EV breakdown").click();
  await page.locator(".rl-ev-results").waitFor();
  await capture("06-turn-ev");
  await button("Archive details").click(); await capture("07-archive-info");
  // The independent archive has a compact library drawer. Check the regular
  // editor's separate tabbed library and handed-off toolbar entry points too.
  await page.goto(new URL("/solver/real?new=1",address).href);
  await button("Hand history").waitFor(); await button("Hand history").click();
  await page.getByRole("dialog",{name:"HU hand history"}).getByRole("status").waitFor();
  await capture("09-hand-history",page.getByRole("dialog").last()); await page.keyboard.press("Escape");
  await page.getByText("More",{exact:true}).first().click();
  await button("Export study").waitFor(); await page.getByText("More",{exact:true}).first().click();
  await button("Open study").click();
  const library=page.getByRole("dialog").last();
  for(const [i,name] of ["Source scenarios","Templates","My studies & ranges","Find by board"].entries()){
    await library.getByRole("tab",{name,exact:true}).click();
    await capture("10-"+i+"-library-tab",library);
    if(i===0) { await library.getByRole("button",{name:"User guide",exact:true}).click(); const guide=page.getByRole("dialog",{name:"AskSolver User guide"}); await guide.getByRole("heading",{name:"Open a study or build a spot"}).waitFor(); await capture("12-user-guide",guide); await guide.getByRole("button",{name:"Close guide"}).click(); }
  }
  assert.deepEqual(errors,[]);
  if(output) await writeFile(join(output,"reader-qa.json"),JSON.stringify({evidence,rows:before.length,roundTrip:"same node, 49 card IDs, EV/EQ, chance probabilities and action frequencies"},null,2));
  console.log("PASS: 17 rendered views; 49 report rows and their values preserved by locale switching.");
} finally { await browser.close(); }
