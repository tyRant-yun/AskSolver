import { expect, type Page } from "@playwright/test";
import { expectStableControls, measureControls } from "./ui-layout";

export async function verifyProductShell(page: Page) {
  const header = page.locator(".product-header");
  const nav = page.getByRole("navigation", { name: "主导航", exact: true });
  const study = nav.getByRole("link", { name: "研究", exact: true });
  const practice = nav.getByRole("link", { name: "练习", exact: true });
  const controls = {
    brand: header.getByRole("link", {
      name: "打开 AskSolver 官网",
      exact: true,
    }),
    study,
    practice,
    theme: header.getByRole("button", { name: /^外观 · / }),
  };
  const name = page.getByRole("textbox", { name: "作品名称", exact: true });
  const assertOrder = () =>
    expect(nav.getByRole("link")).toHaveText(["研究", "练习"]);
  const workspace = page.locator(".product-workspace").getByRole("main");

  await expect(study).toHaveAttribute("aria-current", "page");
  await name.fill("切换时保留的草稿");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await assertOrder();
  const before = await measureControls(controls);
  const studyBackground = await workspace.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  const mountedHeader = await header.elementHandle();
  if (!mountedHeader) throw Error("Missing product header");

  await practice.click();
  await expect(
    page.getByRole("heading", { name: "单挑练习", exact: true }),
  ).toBeVisible();
  await expect(practice).toHaveAttribute("aria-current", "page");
  await expect(study).not.toHaveAttribute("aria-current", "page");
  await assertOrder();
  const practiceLayout = await expectStableControls(
    controls,
    before,
    "切到练习",
  );
  await expect(workspace).toHaveCSS("background-color", studyBackground);
  expect(
    await header.evaluate((node, original) => node === original, mountedHeader),
  ).toBe(true);

  await controls.theme.click();
  await header.getByRole("menuitemradio", { name: "黑曜" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-product-appearance",
    "obsidian",
  );
  await study.click();
  await expect(study).toHaveAttribute("aria-current", "page");
  await expect(page.locator("html")).toHaveAttribute(
    "data-product-appearance",
    "obsidian",
  );
  await expect(name).toHaveValue("切换时保留的草稿");
  await assertOrder();
  expect(
    await header.evaluate((node, original) => node === original, mountedHeader),
  ).toBe(true);

  await controls.theme.click();
  await header.getByRole("menuitemradio", { name: "瓷白" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-product-appearance",
    "porcelain",
  );
  await controls.theme.click();
  await header.getByRole("menuitemradio", { name: "暖珊瑚" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-product-appearance",
    "coral",
  );
  const restored = await expectStableControls(controls, before, "返回研究");
  await mountedHeader.dispose();
  return { before, practice: practiceLayout, restored };
}
