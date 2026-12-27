import { expect, type Page } from "@playwright/test";
import { expectStableControls, measureControls } from "./ui-layout";

export const studyLayoutViewports = [
  { width: 1919, height: 965 },
  { width: 1366, height: 768 },
  { width: 900, height: 820 },
];

export async function verifyStudyStepLayout(page: Page) {
  const editor = page.getByRole("region", {
    name: "研究配置面板",
    exact: true,
  });
  const step = (name: string) => editor.getByRole("tab", { name, exact: true });
  const button = (name: string) =>
    editor.getByRole("button", { name, exact: true });
  const situation = step("局面与双方范围");
  const tree = step("行动树");
  const compute = step("计算");
  const shared = {
    situation,
    tree,
    compute,
    close: button("返回工作台"),
    save: button("保存研究草稿"),
  };
  const previous = { previous: button("上一步") };

  await expect(situation).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const start = await measureControls(shared);
  const nextToTree = { next: button("设置行动树 →") };
  const nextStart = await measureControls(nextToTree);
  await nextToTree.next.click();
  await expect(tree).toHaveAttribute("aria-selected", "true");
  const treeControls = await expectStableControls(shared, start, "行动树");
  const back = await measureControls(previous);
  const nextToCompute = { next: button("计算设置 →") };
  await expectStableControls(nextToCompute, nextStart, "下一步按钮");

  await nextToCompute.next.click();
  await expect(compute).toHaveAttribute("aria-selected", "true");
  const computeControls = await expectStableControls(shared, start, "计算");
  await expectStableControls(previous, back, "计算的上一步");
  await previous.previous.click();
  await expect(tree).toHaveAttribute("aria-selected", "true");
  await expectStableControls(shared, start, "返回行动树");
  await expectStableControls(previous, back, "行动树的上一步");

  await tree.click();
  await tree.press("ArrowRight");
  await expect(compute).toBeFocused();
  await expect(compute).toHaveAttribute("aria-selected", "true");
  await expectStableControls(shared, start, "键盘切换到计算");
  await compute.press("Home");
  await expect(situation).toBeFocused();
  await expect(situation).toHaveAttribute("aria-selected", "true");
  const restored = await expectStableControls(
    shared,
    start,
    "返回局面与双方范围",
  );
  await shared.save.click();
  await expect(
    editor.getByRole("status").filter({ hasText: "需要补全或修正：" }),
  ).toBeVisible();
  await expect(
    editor.getByRole("textbox", { name: "公共牌", exact: true }),
  ).toHaveAttribute("aria-invalid", "true");
  const rejected = await expectStableControls(shared, start, "拒绝空草稿后");
  await editor.getByLabel("公共牌", { exact: true }).fill("2c 3d 7h 9s Jc");
  await editor.getByLabel("根底池 bb", { exact: true }).fill("2");
  await editor.getByLabel("有效后手 bb", { exact: true }).fill("10");
  for (const [seat, hand] of [["OOP", "AcAd:100"], ["IP", "KcKd:100"]]) {
    await editor.locator(".study-range-switch button").filter({hasText:seat}).click();
    const raw = editor.locator(".study-range-raw:visible");
    await raw.locator("summary").click();
    await raw.locator("textarea").fill(hand);
  }
  await expect(
    editor.getByRole("textbox", { name: "公共牌", exact: true }),
  ).toHaveValue("2c 3d 7h 9s Jc");
  await shared.save.click();
  await expect(
    editor.getByText("独立研究已保存；刷新或重启后可从研究库打开。"),
  ).toBeVisible();
  const saved = await expectStableControls(shared, start, "保存有效草稿后");
  return {
    start,
    tree: treeControls,
    compute: computeControls,
    restored,
    rejected,
    saved,
  };
}
