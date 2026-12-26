import { expect, type Page } from "@playwright/test";
import { blankStudio } from "../../src/modules/analysis/studio-session";
import { expectStableControls, measureControls } from "./ui-layout";

export async function verifyStudyRangeStudio(page: Page) {
  const editor = page.getByRole("region", {
    name: "研究配置面板",
    exact: true,
  });
  const mode = editor.getByRole("group", { name: "范围设置方式", exact: true });
  const edit = mode.getByRole("button", { name: "编辑双方范围", exact: true });
  const fromLine = mode.getByRole("button", {
    name: "从翻前行动线设置",
    exact: true,
  });
  const controls = {
    edit,
    fromLine,
    save: editor.getByRole("button", { name: "保存研究草稿", exact: true }),
    next: editor.getByRole("button", { name: "设置行动树 →", exact: true }),
    researchStep: editor.getByRole("tab", {
      name: "局面与双方范围",
      exact: true,
    }),
  };
  const builder = editor.getByRole("region", {
    name: "翻前行动线编辑",
    exact: true,
  });
  const apply = builder.getByRole("button", {
    name: "应用双方范围",
    exact: true,
  });
  const range = editor.getByLabel("OOP图形范围", { exact: true });
  const board = editor.getByRole("textbox", { name: "公共牌", exact: true });
  const pot = editor.getByLabel("根底池 bb", { exact: true });
  const stack = editor.getByLabel("有效后手 bb", { exact: true });
  const name = editor.getByLabel("作品名称", { exact: true });
  const players = editor.getByRole("group", {
    name: "编辑双方范围",
    exact: true,
  });

  await expect(
    editor.getByRole("heading", { name: "Range Studio", exact: true }),
  ).toBeVisible();
  await expect(edit).toHaveAttribute("aria-pressed", "true");
  await expect(range).toBeVisible();
  await expect(
    range.getByText("导入单方范围 JSON", { exact: true }),
  ).toBeInViewport();
  await name.fill("行动线接入验收");
  await board.fill("2c 3d 7h");
  await pot.fill("17.5");
  await stack.fill("28");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const before = await measureControls(controls);
  const originalPlayerSummary = await players.innerText();

  await fromLine.click();
  await expect(fromLine).toHaveAttribute("aria-pressed", "true");
  await expect(builder).toBeVisible();
  await expect(controls.save).toBeDisabled();
  await expect(
    builder.getByLabel("初始筹码", { exact: true }),
  ).toBeInViewport();
  await expect(range).toBeHidden();
  const actionLine = await expectStableControls(controls, before, "翻前行动线");
  const line = blankStudio(["SB", "BB"]);
  line.ranges.open = { AsAh: 3712.5, "2d2c": 5000 };
  line.ranges.call = { KsKh: 8000 };
  await builder.getByLabel("行动线文件", { exact: true }).setInputFiles({
    name: "sb-bb-qa.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ format: "riverline-6max-line/1", data: line }),
    ),
  });
  await builder
    .getByRole("dialog", { name: "导入行动线", exact: true })
    .getByRole("button", { name: "确认替换", exact: true })
    .click();
  await expect(builder.getByLabel("开池位置", { exact: true })).toHaveValue(
    "SB",
  );
  await expect(apply).toBeEnabled();

  await edit.click();
  await expect(builder).toBeHidden();
  await expect(players).toHaveText(originalPlayerSummary, {
    useInnerText: true,
  });
  await expectStableControls(controls, before, "返回编辑双方范围");

  await fromLine.click();
  await expect(builder.getByLabel("开池位置", { exact: true })).toHaveValue(
    "SB",
  );
  await expect(apply).toBeInViewport();
  await apply.click();
  await expect(edit).toBeFocused();
  await expect(controls.save).toBeEnabled();
  await expect(edit).toHaveAttribute("aria-pressed", "true");
  await expect(
    players.getByRole("button", { name: /^OOP SB 范围/ }),
  ).toContainText("输入 2 · 排除 1 · 有效 1");
  await expect(
    players.getByRole("button", { name: /^IP BB 范围/ }),
  ).toContainText("输入 1 · 排除 0 · 有效 1");
  await expect(board).toHaveValue("2c 3d 7h");
  await expect(pot).toHaveValue("17.5");
  await expect(stack).toHaveValue("28");
  await expect(name).toHaveValue("行动线接入验收");
  await expect(
    editor.getByText("Range Studio · 翻前来源", { exact: true }),
  ).toBeVisible();
  const applied = await expectStableControls(controls, before, "应用行动线后");
  return { before, actionLine, applied };
}
