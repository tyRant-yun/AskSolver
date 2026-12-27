import { expect, test } from "./test";
import {
  studyLayoutViewports,
  verifyStudyStepLayout,
} from "../helpers/study-layout";
import { expectStableControls, measureControls } from "../helpers/ui-layout";
import { verifyStudyRangeStudio } from "../helpers/study-range-studio";
import { verifyComputeOptions } from "../helpers/study-compute-options";
import { verifyProductShell } from "../helpers/product-shell";

for (const width of [1919, 900]) {
  test(`研究与练习共用固定导航（${width}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 999 });
    await page.goto("/solver/real?new=1");
    await verifyProductShell(page);
  });
}

for (const viewport of studyLayoutViewports) {
  test(`研究配置步骤的共用控件在 ${viewport.width}×${viewport.height} 无偏移`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/solver/real?new=1");
    await verifyStudyStepLayout(page);
    const launcher = page.locator(".rl-tutor-launch");
    await expect(launcher).toBeVisible();
    await expect.poll(async () => Math.round((await launcher.boundingBox())!.width)).toBe(58);
    await expect.poll(async () => Math.round((await launcher.boundingBox())!.y)).toBe(8);
  });

  test(`English setup navigation remains clickable with assistant at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/solver/real?new=1");
    await page.locator(".product-language-select").selectOption("en");
    const editor = page.getByRole("region", { name: "Study setup panel", exact: true });
    const launcher = page.locator(".rl-tutor-launch");
    await expect(launcher).toBeVisible();
    await expect.poll(async () => Math.round((await launcher.boundingBox())!.width)).toBe(58);
    await expect.poll(async () => Math.round((await launcher.boundingBox())!.y)).toBe(8);
    await expect(launcher.locator(".rl-coach-launch-label")).toBeHidden();
    await editor.getByRole("button", { name: "Configure action tree →", exact: true }).click();
    await expect(editor.getByRole("tab", { name: "Action tree", exact: true })).toHaveAttribute("aria-selected", "true");
    await editor.getByRole("button", { name: "Compute settings →", exact: true }).click();
    await expect(editor.getByRole("tab", { name: "Compute", exact: true })).toHaveAttribute("aria-selected", "true");
    await editor.getByRole("button", { name: "Back", exact: true }).click();
    await expect(editor.getByRole("tab", { name: "Action tree", exact: true })).toHaveAttribute("aria-selected", "true");
    await editor.getByRole("button", { name: "Back", exact: true }).click();
    await expect(editor.getByRole("tab", { name: "Situation and ranges", exact: true })).toHaveAttribute("aria-selected", "true");
  });
}

test("行动树切换语言时保留各街尺度并翻译设置和撤销提示", async ({ page }) => {
  await page.goto("/solver/real?new=1");
  const language = page.locator(".product-language-select");
  await language.selectOption("zh-CN");
  await page.getByLabel("公共牌", { exact: true }).fill("Ac 9h 7d");
  await page.getByRole("tab", { name: "行动树", exact: true }).click();
  const notice = page.locator(".study-tree-notice[role=status]");
  await page.getByRole("button", { name: "33% / 75%，2.5× 加注", exact: true }).click();
  await expect(notice).toHaveText("翻牌、转牌、河牌已套用：33% / 75%，2.5× 加注一次");
  await language.selectOption("en");
  await expect(notice).toHaveText("Flop, Turn, River · applied: 33% / 75%, one raise to 2.5×");
  await page.getByRole("button", { name: "Undo preset", exact: true }).click();
  await expect(notice).toHaveText("Preset undone.");
  await language.selectOption("zh-CN");
  await expect(notice).toHaveText("已撤销快捷设置。");
  await page.getByRole("button", { name: "半池，不加注", exact: true }).click();
  await page.getByLabel("河牌 加注上限", { exact: true }).selectOption("2");
  await language.selectOption("en");
  await expect(notice).toHaveText("River: both raise sizes were set to an editable 2.5x. The opening bet does not count toward the cap.");
  await language.selectOption("zh-CN");
  for (const seat of ["OOP", "IP"]) {
    await expect(page.getByLabel("河牌 " + seat + " 加注", { exact: true })).toHaveValue("2.5x");
    await expect(page.getByLabel("转牌 " + seat + " 下注", { exact: true })).toHaveValue("50%");
  }
});

test("研究配置内切换并应用 Range Studio 行动线", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/solver/real?new=1");
  await verifyStudyRangeStudio(page);
});

test("切换翻前桌型时保留 Range Studio 桌型按钮位置", async ({ page }) => {
  await page.goto("/ranges");
  const table = page.getByRole("group", { name: "翻前桌型", exact: true });
  const controls = {
    hu: table.getByRole("button", { name: "HU", exact: true }),
    sixMax: table.getByRole("button", { name: "六人桌", exact: true }),
  };
  await expect(controls.hu).toHaveAttribute("aria-pressed", "true");
  const before = await measureControls(controls);
  await controls.sixMax.click();
  await expect(controls.sixMax).toHaveAttribute("aria-pressed", "true");
  await expectStableControls(controls, before, "切换到六人桌");
});

test("研究计算 GPU 全存档字节校验的中英文布局与预检选项", async ({ page }, info) => {
  await verifyComputeOptions(page, info, "GPU");
});

if (process.env.VITE_COMPACT_TRIAL === "1") {
  test("研究计算 CPU 全存档字节校验的中英文布局与预检选项", async ({ page }, info) => {
    await verifyComputeOptions(page, info, "CPU");
  });
}
