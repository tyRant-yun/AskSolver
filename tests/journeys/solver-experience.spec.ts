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
import { writeFileSync } from "node:fs";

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
    await edit.getByText("选择研究模板 / 切换起点", { exact: true }).click();
    await edit.getByRole("button", { name: /^入门 · 转牌小范围/ }).click();
    const oop = edit.getByLabel("OOP图形范围", { exact: true });
    await expect(oop).toContainText("输入 7 · 公共牌排除 3 · 有效 4");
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
    await expect(oop).toContainText("输入 7 · 公共牌排除 0 · 有效 7");
    await oop
      .getByLabel("加载范围预设", { exact: true })
      .selectOption("自动阻断原始范围");
    await expect(oop).toContainText("已加载命名范围预设");
    await edit.getByLabel("公共牌", { exact: true }).fill("Ac 9h 7d 4c");
    await expect(oop).toContainText("输入 7 · 公共牌排除 3 · 有效 4");
    await oop
      .getByLabel("OOP导入范围文本", { exact: true })
      .fill("AcAd:37.125");
    await oop
      .getByRole("button", { name: "导入范围文本", exact: true })
      .click();
    await edit
      .getByRole("button", { name: "保存输入并预检", exact: true })
      .click();
    await expect(edit.getByRole("status").last()).toContainText(
      "OOP有效范围为空",
    );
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
