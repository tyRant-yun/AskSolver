import { test, expect } from "@playwright/test";

test("language switching leaves the active study and URL intact and survives reload", async ({ page }) => {
  await page.goto("/solver/real?new=1");
  const initial = page.url();
  await page.getByRole("combobox", { name: "语言", exact: true }).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang","en");
  await expect(page.getByRole("navigation", {name:"Main navigation"}).getByRole("link", {name:"Study", exact:true})).toBeVisible();
  expect(page.url()).toBe(initial);
  await page.reload();
  await expect(page.getByRole("combobox",{name:"Language",exact:true})).toHaveValue("en");
  await page.getByRole("button",{name:"Open study",exact:true}).first().click();
  const drawer=page.getByRole("dialog",{name:"Open study library",exact:true});
  await expect(drawer.getByRole("tab",{name:"Study library",exact:true})).toBeVisible();
  await drawer.getByRole("button",{name:"Close: Study library"}).click();
  await page.getByRole("combobox",{name:"Language",exact:true}).selectOption("zh-CN");
  await expect(page.locator("html")).toHaveAttribute("lang","zh-CN");
  expect(page.url()).toBe(initial);
});
