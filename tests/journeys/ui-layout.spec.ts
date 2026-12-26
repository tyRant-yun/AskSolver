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
  });
}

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
