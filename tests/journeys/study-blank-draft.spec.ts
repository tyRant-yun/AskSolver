import { test, expect } from "@playwright/test";
import { assertEnglishSurface } from "./english-surface";

test("ordinary new study starts empty and refuses an incomplete physical spot", async ({ page }) => {
  await page.goto("/solver/real?new=1");
  await page.locator(".product-language-select").selectOption("zh-CN");
  const edit=page.locator(".study-editor");
  const pot=edit.getByLabel("根底池 bb",{exact:true});
  const stack=edit.getByLabel("有效后手 bb",{exact:true});
  const board=edit.getByLabel("公共牌",{exact:true});
  await expect(pot).toHaveValue(""); await expect(stack).toHaveValue(""); await expect(board).toHaveValue("");
  await expect(pot).toHaveAttribute("required","");
  await edit.getByRole("tab",{name:"计算",exact:true}).click();
  await expect(edit.getByRole("button",{name:"保存输入并预检",exact:true})).toBeDisabled();
  await edit.getByRole("tab",{name:"局面与双方范围",exact:true}).click();
  await pot.fill("8"); await stack.fill("92"); await board.fill("2c 2c 7h");
  await expect(board).toHaveAttribute("aria-invalid","true");
  await edit.getByRole("tab",{name:"计算",exact:true}).click();
  await expect(edit.getByRole("button",{name:"保存输入并预检",exact:true})).toBeDisabled();
  await edit.getByRole("tab",{name:"局面与双方范围",exact:true}).click();
  await board.fill("2c 3d 7h");
  await expect(board).toHaveAttribute("aria-invalid","false");
  await expect(pot).toHaveAttribute("aria-invalid","false");
  await expect(stack).toHaveAttribute("aria-invalid","false");
  await edit.getByRole("tab",{name:"计算",exact:true}).click();
  await expect(edit.getByRole("button",{name:"保存输入并预检",exact:true})).toBeDisabled();
  await edit.getByRole("tab",{name:"局面与双方范围",exact:true}).click();
  for(const [seat,hand] of [["OOP","AcAd:37.125"],["IP","KhKd:100"]]) {
    await edit.locator(".study-range-switch button").filter({hasText:seat}).click();
    const raw=edit.locator(".study-range-raw:visible");
    await raw.locator("summary").click();
    await raw.locator("textarea").fill(hand);
  }
  await edit.getByRole("tab",{name:"计算",exact:true}).click();
  await expect(edit.getByRole("button",{name:"保存输入并预检",exact:true})).toBeEnabled();
  await edit.getByRole("tab",{name:"局面与双方范围",exact:true}).click();
  await page.getByRole("combobox",{name:"语言",exact:true}).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang","en");
  await expect(edit.getByLabel("Pot bb",{exact:true})).toHaveValue("8");
  await expect(edit.getByLabel("Effective stack bb",{exact:true})).toHaveValue("92");
  await expect(edit.getByLabel("Board",{exact:true})).toHaveValue("2c 3d 7h");
  await page.getByRole("combobox",{name:"Language",exact:true}).selectOption("zh-CN");
  await expect(edit.getByText("研究模板", {exact:true})).toHaveCount(0);
  await expect(board).toHaveValue("2c 3d 7h");
  await expect(pot).toHaveValue("8"); await expect(stack).toHaveValue("92");

});


test("English study setup uses real blank inputs and explicit user ranges before preflight", async ({page}, info) => {
  await page.goto("/solver/real?new=1");
  await page.locator(".product-language-select").selectOption("en");
  const panel = page.getByRole("region",{name:"Study setup panel"});
  const tab = (name: string) => panel.getByRole("tab",{name,exact:true});
  const check = async (name: string) => {
    const result = await assertEnglishSurface(panel);
    await info.attach(name+"-surface",{body:JSON.stringify(result),contentType:"application/json"});
    await info.attach(name,{body:await page.screenshot(),contentType:"image/png"});
  };
  await expect(panel.getByLabel("Study name",{exact:true})).toHaveValue("");
  for (const [field,help] of [["Pot bb","e.g. 10"],["Effective stack bb","e.g. 90"],["Board","e.g. 8h 7d 2c"]]) {
    await expect(panel.getByLabel(field,{exact:true})).toHaveValue("");
    await expect(panel.getByLabel(field,{exact:true})).toHaveAttribute("placeholder",help);
  }
  await expect(panel.locator(".study-range-switch")).toContainText("Effective 0");
  await check("01-fresh");
  await tab("Action tree").click(); await check("02-tree");
  await tab("Compute").click();
  const preflight=panel.getByRole("button",{name:"Save inputs and run preflight",exact:true});
  await expect(preflight).toBeDisabled(); await check("03-compute");
  await tab("Situation and ranges").click();
  await panel.getByLabel("Board",{exact:true}).fill("As As 2d");
  await expect(panel.getByRole("alert").first()).toContainText("duplicate");
  await check("04-invalid-board");
  await panel.getByLabel("Board",{exact:true}).fill("2c 3d 7h");
  await panel.getByLabel("Pot bb",{exact:true}).fill("8");
  await panel.getByLabel("Effective stack bb",{exact:true}).fill("92");
  for (const [seat,hand] of [["OOP","AcAd:37.125"],["IP","KhKd:100"]]) {
    await panel.locator(".study-range-switch button").filter({hasText:seat}).click();
    const raw=panel.locator(".study-range-raw:visible"); await raw.locator("summary").click();
    await expect(raw.locator("textarea")).toHaveValue(""); await raw.locator("textarea").fill(hand);
  }
  await tab("Compute").click(); await expect(preflight).toBeEnabled(); await check("05-configured");
  await tab("Situation and ranges").click();
  await panel.getByRole("button",{name:"Set from preflop action line",exact:true}).click(); await check("06-range-studio");
  await expect(panel.getByText("Study templates",{exact:true})).toHaveCount(0);

});


test("Retired template opens blank and a user draft reopens with the entered inputs; preflight never starts a solve", async ({page}, info) => {
  await page.goto("/solver/real?new=1");
  await page.locator(".product-language-select").selectOption("en");
  await page.goto("/solver/real?new=1&template=guided-river");
  const panel=page.getByRole("region",{name:"Study setup panel"});
  const board=panel.getByLabel("Board",{exact:true}), name=panel.getByLabel("Study name",{exact:true});
  await expect(panel.getByText(/This study template has been retired/)).toBeVisible();
  await expect(board).toHaveValue("");
  await expect(name).toHaveValue("");
  await board.fill("2c 3d 7h 9s Jc");
  await panel.getByLabel("Pot bb",{exact:true}).fill("2");
  await panel.getByLabel("Effective stack bb",{exact:true}).fill("10");
  for (const [seat, hand] of [["OOP","AcAd:100\nQcQd:50"],["IP","KcKd:100"]]) {
    await panel.locator(".study-range-switch button").filter({hasText:seat}).click();
    const raw=panel.locator(".study-range-raw:visible");
    await raw.locator("summary").click();
    await expect(raw.locator("textarea")).toHaveValue("");
    await raw.locator("textarea").fill(hand);
  }
  const userName="Review 研究样本";
  await name.fill(userName);
  const observed: string[]=[];
  page.on("request",req=>{if(req.url().endsWith("/api/analysis/call"))observed.push(req.postDataJSON()?.tool);});
  await panel.getByRole("button",{name:"Save draft",exact:true}).click();
  await expect(page).toHaveURL(/study=[^&]+/);
  await page.reload();
  await expect(name).toHaveValue(userName);
  await expect(board).toHaveValue("2c 3d 7h 9s Jc");
  for (const [seat, expected] of [["OOP","AcAd:100\nQcQd:50"],["IP","KcKd:100"]]) {
    await panel.locator(".study-range-switch button").filter({hasText:seat}).click();
    const raw=panel.locator(".study-range-raw:visible"); await raw.locator("summary").click();
    await expect(raw.locator("textarea")).toHaveValue(expected);
  }
  await assertEnglishSurface(panel,{userText:[userName]});
  await panel.getByRole("tab",{name:"Compute",exact:true}).click();
  const preflight = page.waitForResponse(resp=>resp.url().endsWith("/api/analysis/call") && resp.request().postDataJSON()?.tool==="real_preflight");
  await panel.getByRole("button",{name:"Save inputs and run preflight",exact:true}).click();
  const response = await preflight;
  expect(response.ok()).toBe(true);
  await info.attach("preflight-response",{body:JSON.stringify(await response.json()),contentType:"application/json"});
  await expect(panel.getByRole("button",{name:"Save inputs and run preflight",exact:true})).toBeEnabled();
  await assertEnglishSurface(panel,{userText:[userName]});
  expect(observed).toContain("real_preflight");
  expect(observed).not.toContain("real_analysis_start");
  await info.attach("09-restored-preflight",{body:await page.screenshot(),contentType:"image/png"});
});
