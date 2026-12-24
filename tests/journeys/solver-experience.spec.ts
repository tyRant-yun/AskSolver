import { test, expect } from "./test";
import type { StudyRecord } from "../../src/modules/analysis/study-library";
import type {
  RealCase,
  RealSpec,
  RealJob,
} from "../../src/modules/analysis/real-domain";
import type { HandSummary } from "../../src/modules/play/domain";
import type { ReviewReport } from "../../src/modules/play/review";
import type { ResultRow } from "../../src/modules/analysis/ResultViews";
import {
  parseRange,
  effectiveRange,
} from "../../src/modules/analysis/range-text";
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";

test("完整Solver：原始范围自动阻断与恢复、真实求解、聚焦、保存及来源交接", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  async function call<T>(
    tool: string,
    input: Record<string, unknown> = {},
  ): Promise<T> {
    for (let i = 0; i < 8; i++) {
      const s = await (await request.get("/api/analysis/session")).json();
      const r = await (
        await request.post("/api/analysis/call", {
          headers: { "X-Riverline-Session": s.token },
          data: {
            tool,
            input: {
              workspaceId: "local",
              expectedRevision: s.revision,
              requestId: crypto.randomUUID(),
              ...input,
            },
          },
        })
      ).json();
      if (r.code === "REVISION_CONFLICT") continue;
      expect(r.ok, JSON.stringify(r)).toBe(true);
      return r.data;
    }
    throw Error("workspace revision stayed busy");
  }
  const output = process.env.RIVERLINE_E2E_OUTPUT!,
    errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const evidence: Record<string, unknown> = {};
  const edit = page.getByLabel("研究配置面板", { exact: true });
  const work = page.getByLabel("固定解研究工作台", { exact: true });
  const matrix = work.getByLabel("真实结果矩阵", { exact: true });
  let studyId: string, normalWidth: number, focusWidth: number;
  if (process.env.RIVERLINE_EXPERIENCE_RESUME === "1") {
    const catalog = await call<{ items: { id: string; name: string }[] }>(
      "real_study_list",
    );
    const entry = catalog.items.find((s) => s.name === "入门转牌研究");
    expect(
      entry,
      "resume requires the genuine saved study from the preceding run",
    ).toBeTruthy();
    studyId = entry!.id;
    await page.goto(`/solver/real?study=${studyId}`);
    await expect(matrix.getByRole("button")).toHaveCount(169);
    normalWidth = (await matrix.boundingBox())!.width;
    await work.getByRole("button", { name: "矩阵聚焦", exact: true }).click();
    focusWidth = (await matrix.boundingBox())!.width;
    expect(focusWidth).toBeGreaterThan(normalWidth * 1.25);
    await matrix.scrollIntoViewIfNeeded();
    await page.screenshot({ path: output + "/strategy-focus-1440.png" });
    await work
      .getByRole("button", { name: "恢复组合与筛选", exact: true })
      .click();
  } else {
    await page.goto("/solver/real?new=1");
    await expect(edit).toBeVisible();
    await edit.getByText("研究模板", { exact: true }).click();
    await edit.getByRole("button", { name: /^入门 · 转牌小范围/ }).click();
    const oop = edit.getByLabel("OOP图形范围", { exact: true });
    await expect(
      edit.getByRole("button", { name: /OOP 先行动范围/ }),
    ).toContainText("输入 7 · 排除 3 · 有效 4");
    await oop.getByText("导入文本 / 我的范围预设", { exact: true }).click();
    await oop
      .getByLabel("OOP导入范围文本", { exact: true })
      .fill("AA:37.125 QhQd:50.125");
    await oop
      .getByRole("button", { name: "导入范围文本", exact: true })
      .click();
    await expect(oop).toContainText("范围文本已导入");
    await oop
      .getByLabel("范围预设名称", { exact: true })
      .fill("自动阻断原始范围");
    await oop
      .getByRole("button", { name: "保存命名范围预设", exact: true })
      .click();
    await expect(oop).toContainText("范围预设已保存至工作区");
    await edit.getByLabel("公共牌", { exact: true }).fill("2c 9h 7d 4c");
    await expect(
      edit.getByRole("button", { name: /OOP 先行动范围/ }),
    ).toContainText("输入 7 · 排除 0 · 有效 7");
    await oop
      .getByLabel("加载范围预设", { exact: true })
      .selectOption("自动阻断原始范围");
    await expect(oop).toContainText("已加载命名范围预设");
    await edit.getByLabel("公共牌", { exact: true }).fill("Ac 9h 7d 4c");
    await expect(
      edit.getByRole("button", { name: /OOP 先行动范围/ }),
    ).toContainText("输入 7 · 排除 3 · 有效 4");
    await oop
      .getByLabel("OOP导入范围文本", { exact: true })
      .fill("AcAd:37.125");
    await oop
      .getByRole("button", { name: "导入范围文本", exact: true })
      .click();
    await expect(edit.getByRole("status").last()).toContainText("双方有效范围");
    await expect(edit.getByRole("button", { name: "保存输入并预检", exact: true })).toBeDisabled();
    await oop
      .getByLabel("加载范围预设", { exact: true })
      .selectOption("自动阻断原始范围");
    await edit.getByLabel("有效后手 bb", { exact: true }).fill("8");
    // Readable full-space editing and actual width increase, not just a renamed button.
    const rangeGrid = oop.getByLabel("OOP牌类", { exact: true });
    const rangeBefore = (await rangeGrid.boundingBox())!.width;
    await oop
      .getByRole("button", { name: "范围矩阵聚焦", exact: true })
      .click();
    expect((await rangeGrid.boundingBox())!.width).toBeGreaterThan(
      rangeBefore * 1.25,
    );
    await rangeGrid.scrollIntoViewIfNeeded();
    await page.screenshot({ path: output + "/range-edit-focus-1440.png" });
    await oop
      .getByRole("button", { name: "恢复范围详情", exact: true })
      .click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.body.style.zoom = "1.25";
    });
    const overflow = await rangeGrid
      .getByRole("button")
      .evaluateAll((es) => es.some((e) => e.scrollWidth > e.clientWidth));
    expect(overflow).toBe(false);
    await page.screenshot({ path: output + "/edit-css-125.png" });
    await page.evaluate(() => {
      document.body.style.zoom = "";
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await edit.getByRole("tab", { name: "行动树与计算", exact: true }).click();
    await edit.getByLabel("转牌 OOP 下注 bb", { exact: true }).fill("0.75");
    await edit.getByLabel("河牌 OOP 下注 bb", { exact: true }).fill("0.5");
    await edit.getByLabel("河牌 IP 下注 bb", { exact: true }).fill("0.5");
    await edit
      .getByRole("button", { name: "保存输入并预检", exact: true })
      .click();
    await expect(edit.getByRole("status").last()).toContainText("预检通过");
    await edit.getByRole("button", { name: "开始分析", exact: true }).click();
    await expect(work).toBeVisible({ timeout: 30000 });
    await expect(
      work.getByText("正在读取当前节点完整范围与策略…", { exact: true }),
    ).toBeHidden({ timeout: 30000 });
    await expect(matrix.getByRole("button")).toHaveCount(169);
    normalWidth = (await matrix.boundingBox())!.width;
    await work.getByRole("button", { name: "矩阵聚焦", exact: true }).click();
    focusWidth = (await matrix.boundingBox())!.width;
    expect(focusWidth).toBeGreaterThan(normalWidth * 1.25);
    expect(
      await matrix
        .getByRole("button")
        .evaluateAll((es) =>
          es.every(
            (e) => e.clientWidth >= 34 && e.scrollWidth <= e.clientWidth,
          ),
        ),
    ).toBe(true);
    await matrix.scrollIntoViewIfNeeded();
    await page.screenshot({ path: output + "/strategy-focus-1440.png" });
    await work
      .getByRole("button", { name: "恢复组合与筛选", exact: true })
      .click();
    await matrix.getByRole("button", { name: "AA", exact: true }).click();
    await expect(
      work.getByLabel("具体组合明细", { exact: true }),
    ).toContainText("AA · 具体组合");
    await work.getByRole("tab", { name: "双方范围", exact: true }).click();
    const chart = work.getByRole("region", {
      name: "双方范围分布",
      exact: true,
    });
    await expect(
      chart.getByRole("img", { name: /权益的条件概率加权分位阶梯图/ }),
    ).toBeVisible({ timeout: 30000 });
    await chart.getByText("EV 分布", { exact: true }).click();
    await chart.getByRole("slider").fill("75");
    await chart
      .getByRole("button", { name: "定位此组合", exact: true })
      .first()
      .click();
    await chart.getByRole("button", { name: "放大曲线", exact: true }).click();
    await expect(
      chart.getByRole("button", { name: "恢复曲线布局", exact: true }),
    ).toBeVisible();
    await chart
      .getByRole("button", { name: "恢复曲线布局", exact: true })
      .click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await chart.scrollIntoViewIfNeeded();
    await page.screenshot({ path: output + "/ranges-1280.png" });
    await page.getByRole("button", { name: "保存研究", exact: true }).click();
    await expect(page).toHaveURL(/study=/);
    studyId = new URL(page.url()).searchParams.get("study")!;
  }
  const saved = await call<StudyRecord>("real_study_get", { studyId });
  expect(saved.input.view).toBeTruthy();
  expect(Object.keys(parseRange(saved.input.draft.oop))).toHaveLength(7);
  expect(
    effectiveRange(parseRange(saved.input.draft.oop), ["Ac", "9h", "7d", "4c"])
      .effectiveCount,
  ).toBe(4);
  const c = await call<RealCase>("artifact_inspect", {
    artifactId: `${saved.input.caseRef!.id}@${saved.input.caseRef!.version}`,
  });
  const input = await call<{ items: { combo: string; weight: number }[] }>(
    "range_get",
    { rangeId: `${c.ranges[0].id}@${c.ranges[0].version}`, limit: 200 },
  );
  expect(input.items.filter((v) => v.weight > 0)).toHaveLength(4);
  const q = await call<{ items: ResultRow[] }>("real_turn_solution_query", {
    solutionId: saved.input.view!.solution.id,
    path: [],
    player: 0,
    offset: 0,
    limit: 100,
  });
  const positive = q.items.filter((v) => (v.conditionalProbability ?? 0) > 0);
  expect(positive).toHaveLength(4);
  const total = 3 * 3712.5 + 5012.5;
  for (const row of positive)
    expect(row.conditionalProbability).toBeCloseTo(
      (row.hand === "AA" ? 3712.5 : 5012.5) / total,
      6,
    );
  const preset = await call<{ weights: Record<string, number> }>(
    "real_range_preset_get",
    { name: "自动阻断原始范围" },
  );
  expect(Object.keys(preset.weights)).toHaveLength(7);
  evidence.A = {
    studyId,
    caseId: c.ref.id,
    solutionId: saved.input.view!.solution.id,
    raw: 7,
    excluded: 3,
    effective: 4,
    normalWidth,
    focusWidth,
    conditionalProbabilities: positive.map((r) => ({
      combo: r.combo,
      p: r.conditionalProbability,
    })),
  };
  await page.reload();
  await expect(work).toBeVisible();
  await page.getByRole("button", { name: "修改局面", exact: true }).click();
  await expect(edit.getByLabel("OOP图形范围", { exact: true })).toContainText(
    "输入 7 · 公共牌排除 3 · 有效 4",
  );
  await edit.getByLabel("公共牌", { exact: true }).fill("2c 9h 7d 4c");
  await expect(edit.getByLabel("OOP图形范围", { exact: true })).toContainText(
    "输入 7 · 公共牌排除 0 · 有效 7",
  );
  // A genuine queued job cancellation reuses the small input, no second full solve.
  const cancelSpec = await call<RealSpec>("real_spec_create", {
    caseId: c.ref.id,
    maxSeconds: 30,
    maxIterations: 100000,
  });
  const cancelJob = await call<RealJob>("real_analysis_start", {
    specId: cancelSpec.ref.id,
  });
  await call("real_analysis_cancel", { jobId: cancelJob.ref.id });
  await expect
    .poll(
      async () =>
        (await call<RealJob>("real_analysis_get", { jobId: cancelJob.ref.id }))
          .status,
    )
    .toBe("cancelled");
  evidence.cancelledJob = cancelJob.ref.id;
  // B: actual preflop source factors and ledger; full range is preflighted only.
  await page.goto("/solver/real");
  const actions = page.getByRole("group", {
    name: "当前节点行动",
    exact: true,
  });
  await actions.getByRole("button", { name: /^加注至 2.5 bb/ }).click();
  await actions.getByRole("button", { name: "跟注", exact: true }).click();
  await page
    .getByRole("button", { name: "选择翻牌 第1张 选牌", exact: true })
    .click();
  for (const name of ["选择红桃9", "选择红桃8", "选择梅花2"])
    await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "应用选牌", exact: true }).click();
  await page.getByRole("button", { name: "带入翻后研究", exact: true }).click();
  await expect(edit.getByLabel("根底池 bb", { exact: true })).toHaveValue("5");
  await expect(edit.getByLabel("有效后手 bb", { exact: true })).toHaveValue(
    "97.5",
  );
  await expect(edit.getByLabel("OOP图形范围", { exact: true })).toContainText(
    "输入 1326 · 公共牌排除 150 · 有效 1176",
  );
  await edit
    .getByRole("button", { name: "保存输入并预检", exact: true })
    .click();
  await expect(
    edit.getByRole("button", { name: "保存输入并预检", exact: true }),
  ).toBeEnabled({ timeout: 60000 });
  evidence.B = await edit.getByRole("status").last().innerText();
  const hands = await call<HandSummary[]>("game_list");
  expect(hands.length, "a saved real hand is required").toBeGreaterThan(0);
  const h = hands.find((h) => h.complete && h.players === 2)!;
  const report = await call<ReviewReport>("game_review_report", {
    handId: h.id,
    readOnly: true,
  });
  const node = report.nodes.find((n) => n.solutionId)!;
  expect(node).toBeTruthy();
  await page.goto(
    `/hands?hand=${h.id}&decision=${node.sequence}&report=${report.reportId}`,
  );
  await expect(page.getByLabel("原手研究", { exact: true })).toContainText(
    `原决定 ${node.sequence + 1}`,
  );
  await expect(work).toBeVisible();
  await page.getByRole("link", { name: "返回本场练习", exact: true }).click();
  await expect(page).toHaveURL(
    (u) => u.pathname === "/play" && u.searchParams.get("hand") === h.id,
  );
  expect(errors).toEqual([]);
  evidence.errors = errors;
  writeFileSync(
    output + "/solver-experience.json",
    JSON.stringify(evidence, null, 2),
  );
});

test("研究设置布局：完整矩阵与固定花色格不需滚动", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 606 });
  await page.goto("/solver/real?new=1");
  const editor = page.getByLabel("研究配置面板", { exact: true });
  const matrix = editor.getByLabel("OOP牌类", { exact: true });
  const viewport = editor.getByLabel("研究配置内容", { exact: true });
  const footer = editor.getByRole("button", {
    name: "保存输入并预检",
    exact: true,
  });
  await editor.getByLabel("公共牌", { exact: true }).fill("Jc Ah 6s 2d Kc");
  await expect(matrix.getByRole("button")).toHaveCount(169);
  for (const [name, rows, columns] of [
    ["AA", 2, 3],
    ["AKs", 2, 2],
    ["J6o", 3, 4],
  ] as const) {
    await matrix
      .getByRole("button", { name: "OOP " + name, exact: true })
      .click();
    const grid = editor.locator("[data-combo-columns]:visible");
    const cells = grid.getByRole("button");
    await expect(cells).toHaveCount(rows * columns);
    const rectangles = await cells.evaluateAll((buttons) =>
      buttons.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return {
          x: Math.round(x),
          y: Math.round(y),
          width,
          height,
          blocked: el.hasAttribute("data-blocked"),
        };
      }),
    );
    expect(new Set(rectangles.map((r) => r.x)).size).toBe(columns);
    expect(new Set(rectangles.map((r) => r.y)).size).toBe(rows);
    expect(rectangles.some((r) => r.blocked)).toBe(true);
    expect(rectangles.some((r) => !r.blocked)).toBe(true);
    for (const r of rectangles) {
      expect(r.width).toBeCloseTo(rectangles[0].width, 1);
      expect(r.height).toBeCloseTo(rectangles[0].height, 1);
    }
    expect(
      await viewport.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBe(0);
    await expect(matrix.getByRole("button").last()).toBeInViewport({
      ratio: 1,
    });
    await expect(cells.last()).toBeInViewport({ ratio: 1 });
    await expect(footer).toBeInViewport({ ratio: 1 });
  }
  await page.screenshot({ path: testInfo.outputPath("settings-ranges.png") });
  await editor.getByText("研究模板", { exact: true }).click();
  await editor.getByRole("button", { name: /^入门 · 转牌小范围/ }).click();
  await footer.click();
  const result = editor.getByLabel("建树与内存预检", { exact: true });
  await expect(result).toBeVisible();
  await expect(footer).toBeInViewport({ ratio: 1 });
  await result.getByRole("button", { name: "调整计算预算" }).click();
  const budget = editor.getByLabel("时间上限 秒", { exact: true });
  await expect(budget).toBeFocused();
  await expect(budget).toBeInViewport({ ratio: 1 });
  await expect(
    editor.getByLabel("转牌 OOP 下注 bb", { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    editor.getByRole("button", { name: "开始分析", exact: true }),
  ).toBeEnabled();
  await page.screenshot({
    path: testInfo.outputPath("settings-after-preflight.png"),
  });
});

async function useTreeVisualBuild(page: Page) {
  const candidate = process.env.RIVERLINE_TREE_VISUAL_DIST;
  if (!candidate) return;
  const directory = resolve(candidate);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.continue();
    const file = join(
      directory,
      url.pathname.startsWith("/assets/") || url.pathname === "/build.json"
        ? url.pathname
        : "index.html",
    );
    return existsSync(file) ? route.fulfill({ path: file }) : route.continue();
  });
}

test("计算设置快捷按钮只应用当前和后续街并可撤销，不会启动解算", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 606 });
  await useTreeVisualBuild(page);
  await page.goto("/solver/real?new=1");
  const editor = page.getByLabel("研究配置面板", { exact: true });
  await editor.getByLabel("公共牌", { exact: true }).fill("Ac Kh 7d 2s");
  await editor.getByRole("tab", { name: "行动树", exact: true }).click();

  const viewport = editor.getByLabel("研究配置内容", { exact: true });
  const flop = editor.getByRole("group", { name: /翻牌\s*本次不计算/ });
  const flopBet = flop.getByLabel("翻牌 OOP 下注", { exact: true });
  const earlier = editor.getByText("先前街设置 · 本次不计算", { exact: true });
  await expect(flopBet).toBeHidden();
  await earlier.click();
  await flopBet.fill("20%,40%");
  const bet = editor.getByLabel("转牌 OOP 下注", { exact: true });
  await bet.fill("25%,75%");
  const caps = ["翻牌", "转牌", "河牌"].map((street) =>
    editor.getByLabel(street + " 加注上限", { exact: true }),
  );
  await expect(caps[0]).toHaveValue("2");
  await caps[1].selectOption("3");
  await expect(caps[1]).toHaveValue("3");
  await expect(caps[2]).toHaveValue("2");
  await editor
    .getByRole("button", { name: "33% / 75%，2.5× 加注", exact: true })
    .click();
  await expect(bet).toHaveValue("33%,75%");
  await expect(flopBet).toHaveValue("20%,40%");
  await expect(caps[0]).toHaveValue("2");
  for (const cap of caps.slice(1)) await expect(cap).toHaveValue("1");
  await expect(editor.getByLabel("河牌 IP 加注", { exact: true })).toHaveValue(
    "2.5x",
  );
  await editor
    .getByRole("button", { name: "撤销快捷设置", exact: true })
    .click();
  await expect(bet).toHaveValue("25%,75%");
  await expect(flopBet).toHaveValue("20%,40%");
  await expect(caps[0]).toHaveValue("2");
  await expect(caps[1]).toHaveValue("3");
  await expect(caps[2]).toHaveValue("2");
  await earlier.click();
  await expect(flopBet).toBeHidden();
  await caps[2].selectOption("0");
  await expect(
    editor.getByLabel("河牌 IP 加注", { exact: true }),
  ).toBeDisabled();
  await caps[2].selectOption("auto");
  await expect(
    editor.getByLabel("河牌 IP 加注", { exact: true }),
  ).toBeEnabled();
  await editor.getByRole("tab", { name: "计算", exact: true }).click();
  await editor.getByRole("button", { name: "快速试算", exact: true }).click();
  await expect(editor.getByLabel("时间上限 秒", { exact: true })).toHaveValue(
    "15",
  );
  await expect(editor.getByLabel("迭代上限", { exact: true })).toHaveValue(
    "2000",
  );
  await expect(editor.getByLabel("目标质量 %", { exact: true })).toHaveValue(
    "0.5",
  );
  await expect(
    editor.getByRole("button", { name: "开始分析", exact: true }),
  ).toBeDisabled();
  await editor.getByRole("tab", { name: "行动树", exact: true }).click();
  // On short windows the three-step editor scrolls inside its fieldset.
  // The IP controls must still be reachable without moving the footer.
  const ipRaise = editor.getByLabel("河牌 IP 加注", { exact: true });
  const next = editor.getByRole("button", { name: /计算设置/ });
  const before = await next.boundingBox();
  await ipRaise.scrollIntoViewIfNeeded();
  await expect(ipRaise).toBeInViewport({ ratio: 1 });
  await expect(next).toBeInViewport({ ratio: 1 });
  expect(await next.boundingBox()).toEqual(before);
  expect(await viewport.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(
    await viewport.evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBe(0);
  const help = editor.getByRole("button", { name: "配置说明", exact: true });
  const dialog = page.getByRole("dialog", { name: "配置说明", exact: true });
  await expect(dialog).toBeHidden();
  await help.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("目标误差是 NashConv");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
  await page.screenshot({
    path: testInfo.outputPath("tree-quick-settings.png"),
  });
});

test("新建从翻牌，河牌只露当前街并保留早街配置", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 606 });
  await useTreeVisualBuild(page);
  await page.goto("/solver/real?new=1");
  const editor = page.getByLabel("研究配置面板", { exact: true });
  const board = editor.getByLabel("公共牌", { exact: true });
  await expect(board).toHaveValue("");
  await expect(editor.getByLabel("根底池 bb", { exact: true })).toHaveValue("");
  await expect(editor.getByLabel("有效后手 bb", { exact: true })).toHaveValue("");
  await board.fill("2c 3d 7h");
  await editor.getByLabel("根底池 bb", { exact: true }).fill("10");
  await editor.getByLabel("有效后手 bb", { exact: true }).fill("10");
  await editor.getByRole("tab", { name: "行动树与计算", exact: true }).click();
  const model = editor.getByLabel("计算模型", { exact: true });
  const advanced = editor.getByText(/^高级 ·/);
  await expect(model).toBeHidden();
  await advanced.click();
  await expect(model).toBeVisible();
  await expect(model).toHaveValue("compressed");
  await advanced.click();
  await expect(
    editor.getByRole("group", { name: /翻牌\s*起始街/ }),
  ).toBeVisible();
  await expect(editor.getByLabel("翻牌 OOP 下注", { exact: true })).toHaveValue(
    "33%,75%",
  );
  await expect(editor.getByLabel("河牌 IP 下注", { exact: true })).toHaveValue(
    "50%,100%",
  );
  const preflight = editor.getByRole("button", {
    name: "保存输入并预检",
    exact: true,
  });
  await preflight.click();
  await expect(editor.getByLabel("建树与内存预检")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("flop-default.png") });
  await editor
    .getByRole("tab", { name: "局面与双方范围", exact: true })
    .click();
  await board.fill("2c 3d 7h 9s Jc");
  await editor.getByRole("tab", { name: "行动树与计算", exact: true }).click();
  await expect(
    editor.getByRole("group", { name: /河牌\s*起始街/ }),
  ).toBeVisible();
  const earlier = editor.getByText("先前街设置 · 本次不计算", { exact: true });
  const selectedBet = editor.getByLabel("河牌 OOP 下注", { exact: true });
  const previousFlop = editor.getByLabel("翻牌 OOP 下注", { exact: true });
  const previousTurn = editor.getByLabel("转牌 OOP 下注", { exact: true });
  await expect(selectedBet).toBeVisible();
  await expect(previousFlop).toBeHidden();
  await expect(previousTurn).toBeHidden();
  await expect(selectedBet).toBeInViewport({ ratio: 1 });
  expect(
    await editor
      .getByLabel("研究配置内容", { exact: true })
      .evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBe(0);
  await page.screenshot({
    path: testInfo.outputPath("river-only-default.png"),
  });
  async function preflightRiver() {
    const result = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/analysis/call") &&
        r.request().postDataJSON()?.tool === "real_preflight",
    );
    await preflight.click();
    const reply = await (await result).json();
    expect(reply.ok, JSON.stringify(reply)).toBe(true);
    expect(reply.data.supported, JSON.stringify(reply)).toBe(true);
    await expect(editor.getByLabel("建树与内存预检")).toBeVisible();
    return reply.data.estimatedBytes;
  }
  const bytes = await preflightRiver();
  await earlier.click();
  for (const street of ["翻牌", "转牌"]) {
    const past = editor.getByRole("group", {
      name: new RegExp(street + "\\s*本次不计算"),
    });
    await expect(past).toBeVisible();
    await expect(
      past.getByLabel(street + " OOP 下注", { exact: true }),
    ).toBeEditable();
  }
  await previousFlop.fill("12%,25%,33%,60%");
  await previousTurn.fill("25%,200%");
  await expect(previousFlop).toHaveValue("12%,25%,33%,60%");
  await expect(previousTurn).toHaveValue("25%,200%");
  await earlier.click();
  expect(await preflightRiver()).toBe(bytes);
  await editor
    .getByRole("button", { name: "半池，不加注", exact: true })
    .click();
  await expect(selectedBet).toHaveValue("50%");
  await preflightRiver();
  await earlier.click();
  await expect(previousFlop).toHaveValue("12%,25%,33%,60%");
  await expect(previousTurn).toHaveValue("25%,200%");
  await earlier.click();
  await editor
    .getByRole("button", { name: "撤销快捷设置", exact: true })
    .click();
  await expect(selectedBet).toHaveValue("50%,100%");
  await editor
    .getByRole("tab", { name: "局面与双方范围", exact: true })
    .click();
  await board.fill("2c 3d");
  await editor.getByRole("tab", { name: "行动树与计算", exact: true }).click();
  await expect(editor.getByLabel("求解起始街")).toHaveText("待确认公共牌");
  await expect(selectedBet).toBeHidden();
  await editor
    .getByRole("tab", { name: "局面与双方范围", exact: true })
    .click();
  await board.fill("2c 3d 7h");
  await editor.getByRole("tab", { name: "行动树与计算", exact: true }).click();
  await expect(previousFlop).toHaveValue("12%,25%,33%,60%");
  await expect(previousTurn).toHaveValue("25%,200%");
  await advanced.click();
  await model.selectOption("general");
  await expect(model).toHaveValue("general");
  await model.selectOption("explicit");
  await expect(
    editor.getByLabel("下注与加注路径", { exact: true }),
  ).toBeVisible();
});
