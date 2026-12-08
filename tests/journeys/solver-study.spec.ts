import { test, expect, type APIRequestContext } from "./test";
import type {
  RealCase,
  RealSpec,
  RealJob,
  ResearchView,
} from "../../src/modules/analysis/real-domain";
import type { StudyRecord } from "../../src/modules/analysis/study-library";

test.setTimeout(60000);
async function call<T>(
  request: APIRequestContext,
  tool: string,
  input: Record<string, unknown> = {},
): Promise<T> {
  const session = await (await request.get("/api/analysis/session")).json();
  const result = await (
    await request.post("/api/analysis/call", {
      headers: { "X-Riverline-Session": session.token },
      data: {
        tool,
        input: {
          workspaceId: session.workspaceId,
          expectedRevision: session.revision,
          requestId: crypto.randomUUID(),
          ...input,
        },
      },
    })
  ).json();
  expect(result.ok, JSON.stringify(result)).toBe(true);
  return result.data;
}

test("独立研究：无手牌保存恢复、范围批量编辑与真实来源读取", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/solver/real");
  await page.getByLabel("研究名称", { exact: true }).fill("浏览器独立研究");
  await page.getByRole("button", { name: "保存研究", exact: true }).click();
  await expect(page).toHaveURL(/study=study-/);
  await page.reload();
  await expect(page.getByLabel("研究名称", { exact: true })).toHaveValue(
    "浏览器独立研究",
  );
  const studyId = new URL(page.url()).searchParams.get("study")!;
  const stored = await call<StudyRecord>(request, "real_study_get", {
    studyId,
  });
  expect(stored).not.toHaveProperty("origin");
  await page
    .getByRole("button", { name: "编辑范围", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "OOP范围编辑器" });
  await dialog
    .getByLabel("OOP导入范围文本", { exact: true })
    .fill("AcAd:37.125 QcQd:50.125");
  await dialog
    .getByRole("button", { name: "导入范围文本", exact: true })
    .click();
  await expect(
    dialog.getByText("范围文本已导入", { exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "复制范围到文本框", exact: true })
    .click();
  await expect(
    dialog.getByLabel("OOP导入范围文本", { exact: true }),
  ).toHaveValue(/37.125/);
  await dialog.getByLabel("OOP输入权重", { exact: true }).fill("25.125");
  await dialog.getByLabel("拖动批量赋权", { exact: true }).check();
  const aa = await dialog
    .getByRole("button", { name: "OOP AA", exact: true })
    .boundingBox();
  const aks = await dialog
    .getByRole("button", { name: "OOP AKs", exact: true })
    .boundingBox();
  expect(aa).not.toBeNull();
  expect(aks).not.toBeNull();
  await page.mouse.move(aa!.x + aa!.width / 2, aa!.y + aa!.height / 2);
  await page.mouse.down();
  await page.mouse.move(aks!.x + aks!.width / 2, aks!.y + aks!.height / 2);
  await page.mouse.up();
  await dialog
    .getByRole("button", { name: "复制范围到文本框", exact: true })
    .click();
  await expect(
    dialog.getByLabel("OOP导入范围文本", { exact: true }),
  ).toHaveValue(/25.125/);
  await dialog
    .getByRole("button", { name: "撤销范围编辑", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "复制范围到文本框", exact: true })
    .click();
  await expect(
    dialog.getByLabel("OOP导入范围文本", { exact: true }),
  ).not.toHaveValue(/25.125/);
  await dialog
    .getByRole("button", { name: "重做范围编辑", exact: true })
    .click();
  await dialog.getByLabel("范围预设名称", { exact: true }).fill("测试小数范围");
  await dialog
    .getByRole("button", { name: "保存命名范围预设", exact: true })
    .click();
  await expect(
    dialog.getByText("范围预设已保存至工作区", { exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "完成范围编辑", exact: true })
    .click();
  await page.getByRole("button", { name: "保存研究", exact: true }).click();
  await page.getByText("已有来源库（只读）", { exact: true }).click();
  await page
    .getByRole("button", {
      name: "HU 100bb · 2.5x / Limp 原始来源",
      exact: true,
    })
    .click();
  const source = page.getByLabel("来源节点", { exact: true });
  await expect(source).toContainText("哈希已验证并实际查询");
  await expect(source).toContainText("93.5607%");
  await source.getByRole("button", { name: /分支 2/ }).click();
  await expect(source).toContainText("BB/OOP");
  await page.screenshot({
    path: ".artifacts/solver-study-v1/independent-source.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("真实同解：组合筛选、公牌完整报告、排序跳转恢复、复制修改并重算", async ({
  page,
  request,
}) => {
  const c = await call<RealCase>(request, "real_case_create", {
    name: "浏览器真实转河牌",
    board: ["2c", "3d", "7h", "9s"],
    pot: 200,
    stack: 500,
    betPercent: "50",
    turn: { kind: "hu-turn/4", turnBets: [0, 0], riverBets: [100, 100] },
    ranges: [
      { AcAd: 3712.5, QcQd: 10000 },
      { KhKd: 10000, JcJd: 5012.5 },
    ],
  });
  const spec = await call<RealSpec>(request, "real_spec_create", {
    caseId: c.ref.id,
    maxIterations: 100,
    maxSeconds: 2,
  });
  let job = await call<RealJob>(request, "real_analysis_start", {
    specId: spec.ref.id,
  });
  await expect
    .poll(async () => {
      job = await call(request, "real_analysis_get", { jobId: job.ref.id });
      return job.status;
    })
    .toBe("completed");
  const view: ResearchView = {
    solution: job.result!,
    path: [],
    turnPath: [
      { kind: "action", index: 0 },
      { kind: "action", index: 0 },
    ],
    labels: ["过牌", "过牌"],
    player: 0,
    hero: "AcAd",
    hand: "AA",
    metric: "strategy",
    showAll: false,
    offset: 0,
  };
  await call(request, "real_browse_save", { view });
  await page.goto(`/solver/real?case=${c.ref.id}`);
  await expect(
    page.getByRole("heading", { name: "策略研究", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("研究名称", { exact: true })
    .fill("已保存的真实公牌研究");
  await page.getByRole("button", { name: "保存研究", exact: true }).click();
  await expect(page).toHaveURL(/study=study-/);
  const originalStudy = new URL(page.url()).searchParams.get("study")!;
  await page
    .getByRole("button", { name: "打开同解公牌报告", exact: true })
    .click();
  const report = page.getByLabel("同解公牌报告", { exact: true });
  await report
    .getByRole("button", { name: "查询完整公牌报告", exact: true })
    .click();
  await report
    .getByRole("button", { name: "取消报告查询", exact: true })
    .click();
  await expect(report.getByRole("status")).toContainText("已取消");
  const cancelledRows = await report.locator("tbody tr").count();
  await page.waitForTimeout(300);
  expect(await report.locator("tbody tr").count()).toBe(cancelledRows);
  await report.getByRole("button", { name: /查询.*公牌报告/ }).click();
  await expect(report.getByRole("status")).toContainText("已查询 48 / 48", {
    timeout: 30000,
  });
  await report.getByLabel("报告排序", { exact: true }).selectOption("ev0");
  await report.getByRole("button", { name: "升序", exact: true }).click();
  await report.getByRole("button", { name: "2d", exact: true }).click();
  await expect(page.getByLabel("固定解研究工作台")).toContainText("策略与范围");
  await page
    .getByLabel("策略矩阵与范围行动", { exact: true })
    .getByRole("button", { name: "AA", exact: true })
    .click();
  await page
    .getByLabel("具体组合明细", { exact: true })
    .getByRole("button", { name: "查看此组合EV", exact: true })
    .first()
    .click();
  await page.getByText(/组合筛选 ·/).click();
  await page.getByLabel("成牌类别筛选", { exact: true }).selectOption(["两对"]);
  await expect(page.getByLabel("筛选统计", { exact: true })).toContainText(
    "显示 2 / 2",
  );
  await page.getByLabel("花色筛选", { exact: true }).selectOption(["h"]);
  await expect(page.getByLabel("筛选统计", { exact: true })).toContainText(
    "显示 0 / 2",
  );
  await page
    .getByRole("button", { name: "清除全部组合筛选", exact: true })
    .click();
  await page.getByLabel("成牌类别筛选", { exact: true }).selectOption(["两对"]);
  await page.getByRole("button", { name: "保存研究", exact: true }).click();
  await expect(page.getByLabel("独立研究目录", { exact: true })).toContainText(
    "已保存版本 2",
  );
  await page.reload();
  await expect(page.getByLabel("报告排序", { exact: true })).toHaveValue("ev0");
  await page.getByText(/组合筛选 ·/).click();
  await expect(page.getByLabel("成牌类别筛选", { exact: true })).toHaveValues([
    "两对",
  ]);
  await page.getByRole("button", { name: "回到报告起点", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "打开同解公牌报告", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "查询完整公牌报告", exact: true })
    .click();
  await expect(report.getByRole("status")).toContainText("已查询 48 / 48", {
    timeout: 30000,
  });
  await page.screenshot({
    path: ".artifacts/solver-study-v1/river-report.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "复制为自定义研究", exact: true })
    .click();
  await expect(page).not.toHaveURL(new RegExp(originalStudy));
  await page
    .getByRole("button", { name: "调整局面与范围", exact: true })
    .click();
  await page.getByLabel("转牌 OOP 下注 bb", { exact: true }).fill("1");
  await page.getByText("范围文本输入", { exact: true }).click();
  await page
    .getByLabel("OOP 输入范围", { exact: true })
    .fill("AcAd:20 QcQd:50");
  await page.getByLabel("IP 输入范围", { exact: true }).fill("KhKd:50 JcJd:20");
  await page.getByRole("button", { name: "开始分析", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "下注至 1 bb · 50%底池", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.getByLabel("真实结果矩阵", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保存研究", exact: true }).click();
  await expect(page.getByLabel("独立研究目录", { exact: true })).toContainText(
    "已保存版本 2",
  );
  const copiedId = new URL(page.url()).searchParams.get("study")!;
  const copied = await call<StudyRecord>(request, "real_study_get", {
    studyId: copiedId,
  });
  expect(copied.copiedFrom?.contentHash).toBe(job.result!.contentHash);
  expect(copied.input.caseRef?.id).not.toBe(c.ref.id);
  expect(copied.input.view?.solution.contentHash).not.toBe(
    job.result!.contentHash,
  );
  expect(copied.input.view).toBeDefined();
  const original = await call<StudyRecord>(request, "real_study_get", {
    studyId: originalStudy,
  });
  expect(original.input.view?.solution.contentHash).toBe(
    job.result!.contentHash,
  );
});
