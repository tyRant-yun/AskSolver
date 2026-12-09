const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");
const root = path.resolve(__dirname, "..");
const output = path.join(root, ".artifacts", "hu-cross-flop");
fs.mkdirSync(output, { recursive: true });
const data = fs.mkdtempSync(path.join(output, "runtime-"));
const server = fork(path.join(root, "runtime", "server.ts"), ["--serve"], {
  cwd: root,
  execArgv: ["--import", "tsx"],
  env: {
    ...process.env,
    RIVERLINE_DATA: data,
    RIVERLINE_PORT: "0",
    RIVERLINE_SOLVER_THREADS: "1",
  },
  stdio: ["ignore", "pipe", "inherit", "ipc"],
  windowsHide: true,
});
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(
    () => reject(Error("runtime startup timeout")),
    15000,
  );
  server.on("message", (m) => {
    if (m?.ready) {
      clearTimeout(timer);
      resolve(m.port);
    }
  });
  server.once("exit", (code) => {
    clearTimeout(timer);
    reject(Error("runtime exit " + code));
  });
});
(async () => {
  let browser;
  try {
    const url = "http://127.0.0.1:" + (await ready);
    const shim = async (tool, input) => {
      for (let i = 0; i < 10; i++) {
        const { token, revision, workspaceId } = await (
          await fetch(url + "/api/analysis/session")
        ).json();
        const result = await (
          await fetch(url + "/api/analysis/call", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Riverline-Session": token,
            },
            body: JSON.stringify({
              tool,
              input: {
                workspaceId,
                requestId: crypto.randomUUID(),
                expectedRevision: revision,
                ...input,
              },
            }),
          })
        ).json();
        if (result.code === "REVISION_CONFLICT") continue;
        assert.ok(result.ok, JSON.stringify(result));
        return result.data;
      }
      throw Error("workspace revision contention");
    };
    const check = { bet: "", raise: "" };
    async function solve(board, pot = 200, mixed = false) {
      const c = await shim("real_case_create", {
        name: "真实跨翻牌回归 · " + board.join(" "),
        board,
        pot,
        stack: 1000,
        betPercent: "50",
        ranges: mixed
          ? [
              { AcAd: 10000, AsAh: 5000, "7c7d": 7000, TcTd: 6000 },
              { KcKd: 10000, JcJd: 7000 },
            ]
          : [{ AcAd: 10000, AsAh: 5000 }, { KcKd: 10000 }],
        turn: {
          kind: "hu-general-postflop/8",
          streetMenus: {
            flop: [mixed ? { bet: "50%", raise: "" } : check, check],
            turn: [check, check],
            river: [check, check],
          },
        },
      });
      const spec = await shim("real_spec_create", {
        caseId: c.ref.id,
        maxIterations: 12,
        allowFlopBoardBlocking: true,
        maxSeconds: 20,
      });
      const preflight = await shim("real_preflight", { specId: spec.ref.id });
      assert.equal(preflight.supported, true, preflight.reason);
      const started = await shim("real_analysis_start", {
        specId: spec.ref.id,
      });
      for (let i = 0; i < 200; i++) {
        const job = await shim("real_analysis_get", { jobId: started.ref.id });
        if (job.status === "completed")
          return {
            caseId: c.ref.id,
            jobId: job.ref.id,
            solutionId: job.result.id,
          };
        assert.ok(
          !["failed", "cancelled", "interrupted"].includes(job.status),
          job.error || job.status,
        );
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw Error("native job timed out");
    }
    const a = await solve(["2c", "3d", "7h"]);
    const b = await solve(["As", "4d", "8h"]);
    await solve(["Ks", "4d", "8h"], 300);
    const catalog = await shim("real_flop_report_sources", {
      solutionId: a.solutionId,
    });
    assert.deepEqual(
      catalog.sources.map((row) => row.solution.id),
      [a.solutionId, b.solutionId],
    );
    assert.ok(catalog.sources[0].coverage > catalog.sources[1].coverage);
    const beforeCandidates = await shim("real_workspace_get", {});
    const checked = await shim("real_flop_report_sources", {
      solutionId: a.solutionId,
      candidateBoards: [
        ["2c", "3d", "7h"],
        ["Ac", "As", "Qd"],
        ["4s", "5d", "6h"],
      ],
    });
    assert.deepEqual(
      checked.checkedBoards.map((board) => board.hasSaved),
      [true, false, false],
    );
    assert.equal(checked.checkedBoards[1].coverage, 0);
    assert.ok(checked.checkedBoards[2].coverage > 0);
    const afterCandidates = await shim("real_workspace_get", {});
    assert.equal(afterCandidates.totalCases, beforeCandidates.totalCases);
    assert.equal(afterCandidates.jobs.length, beforeCandidates.jobs.length);

    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.RIVERLINE_CHROMIUM || undefined,
    });
    for (const [width, height] of [
      [1920, 912],
      [1280, 720],
    ]) {
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(
        url + "/solver/real?case=" + a.caseId + "&job=" + a.jobId,
      );
      const shell = page.locator(".fisher-hu-workbench");
      // The 1920 run intentionally leaves a saved action path; each width
      // must explicitly go to the same root before its baseline assertions.
      const toRoot = shell.getByRole("button", {
        name: "求解起点",
        exact: true,
      });
      await expect(toRoot).toBeVisible({ timeout: 25000 });
      await toRoot.click();

      await expect(shell.locator(".hu-active-node header")).toContainText(
        "OOP 行动",
        { timeout: 25000 },
      );
      await shell
        .getByRole("button", { name: "公共牌报告", exact: true })
        .click();
      const panel = shell.getByRole("region", { name: "跨翻牌聚合报告" });
      await panel.getByRole("button", { name: "查找同输入的已解翻牌" }).click();
      const presets = panel.getByRole("group", {
        name: "已解牌面选择预设",
        exact: true,
      });
      await presets
        .getByRole("button", { name: "分散纹理", exact: true })
        .click();
      await expect(panel.getByRole("status")).toContainText("尚未提交求解");
      await expect(panel.getByText(/已选 2 面；翻牌先验覆盖/)).toBeVisible();

      await panel.getByRole("button", { name: "读取已选牌面（2）" }).click();
      await expect(panel.getByRole("status")).toContainText("已核验 2 / 2", {
        timeout: 35000,
      });
      const table = panel.getByRole("table", { name: "跨翻牌策略表" });
      await expect(table.locator("tbody tr")).toHaveCount(3);
      assert(
        (await table.locator("tbody td:nth-child(3)").allTextContents()).every(
          (v) => v === "100.0%",
        ),
      );
      await page.screenshot({
        path: path.join(output, "table-" + width + "x" + height + ".png"),
      });
      await panel.getByRole("button", { name: "图形", exact: true }).click();
      const chart = panel.getByRole("group", { name: "跨翻牌策略图形" });
      await expect(chart.getByRole("img")).toHaveCount(2);
      await panel.getByLabel("聚合牌型").selectOption("paired");
      await expect(chart.getByRole("img")).toHaveCount(0);
      await expect(panel.getByRole("note")).toContainText(
        "当前筛选没有匹配的已读牌面",
      );
      await panel.getByRole("button", { name: "表格", exact: true }).click();
      await expect(table).toBeHidden();
      await panel.getByLabel("聚合牌型").selectOption("all");
      await expect(table.locator("tbody tr")).toHaveCount(3);
      const tabular = await table
        .locator("tbody tr")
        .first()
        .locator("td")
        .allTextContents();
      await panel.getByRole("button", { name: "图形", exact: true }).click();
      const metrics = panel.getByLabel("聚合图形指标");
      for (const [key, column] of [
        ["ev", -3],
        ["eq", -2],
        ["eqr", -1],
      ]) {
        await metrics.selectOption(key);
        await expect(chart.getByRole("img")).toHaveCount(2);
        await expect(chart.locator(".hu-cross-flop-metric-note")).toContainText(
          "有值 2/2 面",
        );
        await expect(chart.locator(".hu-cross-flop-metric-note")).toContainText(
          tabular.at(column),
        );
        assert.notEqual(tabular.at(column), "—");
      }
      await page.screenshot({
        path: path.join(output, "chart-eqr-" + width + "x" + height + ".png"),
        animations: "disabled",
      });
      await panel
        .getByRole("button", { name: "按牌面分组", exact: true })
        .click();
      const groups = panel.getByRole("region", {
        name: "跨翻牌牌面分组",
        exact: true,
      });
      const rainbow = groups.getByRole("button", {
        name: "无对子 · 彩虹 · 2 个牌面",
        exact: true,
      });
      await expect(rainbow).toBeVisible();
      await rainbow.click();
      await expect(rainbow).toHaveAttribute("aria-expanded", "true");
      await expect(
        groups.locator(".hu-cross-flop-texture-boards > span"),
      ).toHaveCount(2);
      await page.screenshot({
        path: path.join(output, "groups-" + width + "x" + height + ".png"),
      });
      await panel.getByRole("button", { name: "图形", exact: true }).click();
      await panel.getByLabel("聚合图形指标").selectOption("ev");
      await page.screenshot({
        path: path.join(output, "chart-" + width + "x" + height + ".png"),
      });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.deepEqual(errors, []);
      if (width === 1280) {
        const before = (await shim("real_workspace_get", {})).jobs.length;
        const batch = panel.locator(".hu-flop-batch-preview");
        await batch.getByText("批量检查与串行补算", { exact: true }).click();
        await batch
          .getByText("浏览 52 张牌的精确翻牌", { exact: true })
          .click();
        const physical = batch.getByRole("region", {
          name: "精确翻牌目录",
          exact: true,
        });
        await expect(physical.getByText(/匹配 22,100 面/)).toBeVisible();
        await physical
          .getByRole("button", { name: "下一页候选", exact: true })
          .click();
        await expect(physical.getByText(/显示 13–24/)).toBeVisible();
        const search = physical.getByRole("searchbox", {
          name: "搜索翻牌点数或牌码",
          exact: true,
        });
        await search.fill("QQJ");
        await expect(physical.getByText(/匹配 24 面/)).toBeVisible();
        const suit = physical.getByLabel("目录花色纹理", { exact: true });
        await suit.selectOption("mono");
        await expect(physical.getByText(/没有匹配的物理翻牌/)).toBeVisible();
        await suit.selectOption("all");
        await search.fill("As As");
        await expect(physical.getByRole("alert")).toBeVisible();
        await search.fill("7♥ 3d 2c");
        await expect(physical.getByText(/匹配 1 面/)).toBeVisible();
        await physical
          .getByRole("button", { name: "选择候选 7h 3d 2c", exact: true })
          .click();
        await search.fill("4s 5d 6h");
        await expect(physical.getByText(/目录已选 1 \/ 4 面/)).toBeVisible();
        const holding = physical.getByRole("group", { name: "目录已选牌面" });
        await expect(
          holding.getByRole("button", {
            name: "移除候选 7h 3d 2c",
            exact: true,
          }),
        ).toBeVisible();
        await holding
          .getByRole("button", { name: "移除候选 7h 3d 2c", exact: true })
          .click();
        await expect(physical.getByText(/目录已选 0 \/ 4 面/)).toBeVisible();
        const boardView = physical.getByLabel("目录视图", { exact: true });
        await search.fill("");
        await boardView.selectOption("suits");
        await expect(
          physical.getByText(/匹配 1,755 组 · 22,100 面/),
        ).toBeVisible();
        await search.fill("QQJ");
        await expect(physical.getByText(/匹配 2 组 · 24 面/)).toBeVisible();
        await search.fill("7h3d2c");
        const orbit = physical.getByRole("button", {
          name: /同构组.*匹配 1 \/ 24 面/,
        });
        await expect(orbit).toBeVisible();
        await orbit.click();
        const members = physical.getByRole("region", { name: "组内匹配牌面" });
        await expect(members.getByRole("button")).toHaveCount(1);
        await expect(members.getByRole("button")).toHaveAccessibleName(
          "选择候选 7h 3d 2c",
        );
        await expect(physical.getByText(/目录已选 0 \/ 4 面/)).toBeVisible();
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before,
        );
        await page.screenshot({
          path: path.join(output, "flop-suit-orbit-1280x720.png"),
          animations: "disabled",
        });
        await members.getByRole("button").click();
        await boardView.selectOption("physical");
        await expect(physical.getByText(/目录已选 1 \/ 4 面/)).toBeVisible();
        await search.fill("4s5d6h");
        await physical
          .getByRole("button", { name: "选择候选 6h 5d 4s", exact: true })
          .click();
        await page.screenshot({
          path: path.join(output, "flop-exact-catalog-1280x720.png"),
          animations: "disabled",
        });
        await physical
          .getByRole("button", { name: "替换为所选候选", exact: true })
          .click();
        await expect(physical).toBeHidden();
        await expect(batch.getByLabel("批量翻牌牌码")).toHaveValue(
          "7h 3d 2c\n6h 5d 4s",
        );
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before,
        );
        await expect(
          batch.getByRole("table", { name: "批量翻牌预检结果", exact: true }),
        ).toHaveCount(0);
        await batch
          .getByRole("button", { name: "检查候选翻牌", exact: true })
          .click();
        const checkedFromPicker = batch.getByRole("table", {
          name: "批量翻牌预检结果",
          exact: true,
        });
        await expect(checkedFromPicker.locator("tbody tr")).toHaveCount(2);
        await expect(
          checkedFromPicker.getByText("已有固定解", { exact: true }),
        ).toHaveCount(1);
        await expect(
          checkedFromPicker.getByText("尚未求解", { exact: true }),
        ).toHaveCount(1);
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before,
        );
        await batch
          .getByLabel("批量翻牌牌码")
          .fill("2c 3d 7h; Ac As Qd; 4s 5d 6h");
        await batch
          .getByRole("button", { name: "检查候选翻牌", exact: true })
          .click();
        await expect(batch.getByRole("status")).toContainText("已检查 3 面");
        await expect(
          batch
            .getByRole("table", { name: "批量翻牌预检结果" })
            .locator("tbody tr"),
        ).toHaveCount(3);
        await expect(
          batch.getByText("零覆盖，不可算", { exact: true }),
        ).toBeVisible();
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before,
        );
        const previewBottom = await batch
          .getByRole("table", { name: "批量翻牌预检结果" })
          .locator("tbody tr")
          .last()
          .boundingBox();
        assert.ok(
          previewBottom && previewBottom.y + previewBottom.height <= height + 1,
          JSON.stringify(previewBottom),
        );
        await page.screenshot({
          path: path.join(output, "batch-preview-1280x720.png"),
          animations: "disabled",
        });
        await batch
          .getByRole("button", { name: "填入单面补算", exact: true })
          .click();
        await expect(
          panel.getByLabel("新翻牌牌码", { exact: true }),
        ).toHaveValue("4s 5d 6h");
        await batch.getByText("批量检查与串行补算", { exact: true }).click();

        const casesBefore = (await shim("real_workspace_get", {})).totalCases;
        await panel.getByLabel("新翻牌牌码", { exact: true }).fill("Ac As Qd");
        await panel
          .getByRole("button", { name: "预检新牌面", exact: true })
          .click();
        await expect(panel.getByRole("alert")).toContainText(
          "阻断了全部兼容范围",
        );
        assert.equal(
          (await shim("real_workspace_get", {})).totalCases,
          casesBefore,
        );
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before,
        );
        await panel.getByLabel("新翻牌牌码", { exact: true }).fill("4s 5d 6h");
        await panel
          .getByLabel("新翻牌求解预算", { exact: true })
          .selectOption("20");
        await panel
          .getByRole("button", { name: "预检新牌面", exact: true })
          .click();
        await expect(panel.getByRole("status")).toContainText("预检通过", {
          timeout: 25000,
        });
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before,
        );
        await expect(
          panel.getByText(/内存估计.*最多 20 秒.*翻牌先验覆盖/),
        ).toBeVisible();
        // Hold the read-only polling response across reload; the native job is
        // still real and no logic that starts/completes it is mocked.
        let hold = true;
        const pendingReads = [];
        await page.route("**/api/analysis/call", async (route) => {
          const body = route.request().postDataJSON();
          if (hold && body?.tool === "real_analysis_get") {
            await new Promise((resolve) => pendingReads.push(resolve));
            await route.abort().catch(() => {});
            return;
          }
          await route.continue();
        });

        await panel
          .getByRole("button", { name: "计算新牌面", exact: true })
          .click();
        await expect(
          panel.getByRole("button", { name: "取消本次补算", exact: true }),
        ).toBeVisible();
        await page.reload();
        hold = false;
        for (const done of pendingReads) done();
        await shell
          .getByRole("button", { name: "公共牌报告", exact: true })
          .click({ timeout: 25000 });
        await expect(panel.getByRole("status")).toContainText(
          "已保存 4s 5d 6h 的固定解",
          { timeout: 45000 },
        );
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          before + 1,
          "reloading the report did not submit another native job",
        );
        await panel.getByRole("button", { name: "读取已选牌面（3）" }).click();
        await expect(panel.getByRole("status")).toContainText("已核验 3 / 3", {
          timeout: 35000,
        });
        await panel.getByRole("button", { name: "表格", exact: true }).click();
        await expect(table.locator("tbody tr")).toHaveCount(4);
        await page.screenshot({
          path: path.join(output, "added-real-sample-1280x720.png"),
        });
        const beforeBatch = (await shim("real_workspace_get", {})).jobs.length;
        await batch.getByText("批量检查与串行补算", { exact: true }).click();
        await batch
          .getByLabel("批量翻牌牌码")
          .fill("2c 3d 7h; Ac As Qd; 2d 4h 6c; 5h 6d 8c");
        await batch
          .getByRole("button", { name: "检查候选翻牌", exact: true })
          .click();
        await expect(
          batch
            .getByRole("table", { name: "批量翻牌预检结果", exact: true })
            .locator("tbody tr"),
        ).toHaveCount(4);
        const runner = batch.getByRole("region", {
          name: "翻牌串行补算",
          exact: true,
        });
        const plan = runner.getByRole("table", {
          name: "串行补算进度",
          exact: true,
        });
        await runner
          .getByRole("button", { name: "预检串行补算", exact: true })
          .click();
        await expect(runner.getByRole("status")).toContainText(
          "尚未提交求解作业",
          { timeout: 30000 },
        );
        await expect(plan.getByText("未提交", { exact: true })).toHaveCount(2);
        await expect(plan.getByText("已有固定解", { exact: true })).toHaveCount(
          1,
        );
        await expect(
          plan.getByText("零覆盖，跳过", { exact: true }),
        ).toHaveCount(1);
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          beforeBatch,
        );
        await expect(runner.getByText(/求解上限合计 40 秒/)).toBeVisible();
        hold = true;
        await runner
          .getByRole("button", { name: "开始或继续串行补算", exact: true })
          .click();
        await expect(plan.getByText("已提交", { exact: true })).toHaveCount(1, {
          timeout: 20000,
        });
        await runner
          .getByRole("button", { name: "停止后续提交", exact: true })
          .click();
        hold = false;
        for (const done of pendingReads.splice(0)) done();
        await expect(
          runner.getByRole("button", { name: "仅核对已提交牌面", exact: true }),
        ).toBeEnabled();
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          beforeBatch + 1,
        );
        await page.reload();
        await shell
          .getByRole("button", { name: "公共牌报告", exact: true })
          .click({ timeout: 25000 });
        await panel
          .getByRole("button", { name: "查找同输入的已解翻牌", exact: true })
          .click();
        await batch.getByText("批量检查与串行补算", { exact: true }).click();
        await expect(plan.getByText("未提交", { exact: true })).toHaveCount(1);
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          beforeBatch + 1,
          "reload must not submit remaining boards",
        );
        const first = (await shim("real_workspace_get", {})).jobs.at(-1);
        for (let i = 0; i < 100; i++) {
          const status = await shim("real_analysis_get", {
            jobId: first.ref.id,
          });
          if (status.status === "completed") break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        await runner
          .getByRole("button", { name: "仅核对已提交牌面", exact: true })
          .click();
        await expect(plan.getByText("已完成", { exact: true })).toHaveCount(1);
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          beforeBatch + 1,
        );
        await runner
          .getByRole("button", { name: "开始或继续串行补算", exact: true })
          .click();
        await expect(plan.getByText("已完成", { exact: true })).toHaveCount(2, {
          timeout: 45000,
        });
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          beforeBatch + 2,
        );
        const same = await shim("real_analysis_start", {
          specId: first.spec.id,
          reuseExisting: true,
        });
        assert.equal(same.ref.id, first.ref.id);
        assert.equal(
          (await shim("real_workspace_get", {})).jobs.length,
          beforeBatch + 2,
          "the same prepared spec cannot start twice",
        );
        await page.screenshot({
          path: path.join(output, "batch-sequential-1280x720.png"),
          animations: "disabled",
        });
        await runner
          .getByRole("button", { name: "载入本批固定解", exact: true })
          .click();
        await panel
          .getByRole("button", { name: "读取已选牌面（2）", exact: true })
          .click();
        await expect(table.locator("tbody tr")).toHaveCount(3, {
          timeout: 35000,
        });
        // The real submit is committed; only its response to the browser is lost.
        const beforeLostAck = (await shim("real_workspace_get", {})).jobs
          .length;
        await batch.getByLabel("批量翻牌牌码").fill("3h 4c 7d");
        await batch
          .getByRole("button", { name: "检查候选翻牌", exact: true })
          .click();
        await expect(
          batch
            .getByRole("table", { name: "批量翻牌预检结果" })
            .locator("tbody tr"),
        ).toHaveCount(1);
        await runner
          .getByRole("button", { name: "预检串行补算", exact: true })
          .click();
        await expect(plan.getByText("未提交", { exact: true })).toHaveCount(1, {
          timeout: 30000,
        });
        let committedWithoutAck;
        const loseFirstAck = async (route) => {
          if (
            committedWithoutAck ||
            route.request().postDataJSON()?.tool !== "real_analysis_start"
          ) {
            await route.fallback();
            return;
          }
          const response = await route.fetch({ maxRetries: 0 });
          assert.ok(
            response.ok(),
            "real backend accepted the intercepted submit",
          );
          const jobs = (await shim("real_workspace_get", {})).jobs;
          assert.equal(jobs.length, beforeLostAck + 1);
          committedWithoutAck = jobs.at(-1).ref.id;
          await route.abort("failed");
        };
        await page.route("**/api/analysis/call", loseFirstAck);
        await runner
          .getByRole("button", { name: "开始或继续串行补算", exact: true })
          .click();
        await expect(
          runner.getByRole("button", { name: "仅核对已提交牌面", exact: true }),
        ).toBeEnabled({ timeout: 25000 });
        await expect(
          plan.getByText("提交待核对", { exact: true }),
        ).toBeVisible();
        assert.ok(committedWithoutAck);
        await page.unroute("**/api/analysis/call", loseFirstAck);
        await page.reload();
        await shell
          .getByRole("button", { name: "公共牌报告", exact: true })
          .click({ timeout: 25000 });
        await panel
          .getByRole("button", { name: "查找同输入的已解翻牌", exact: true })
          .click();
        await batch.getByText("批量检查与串行补算", { exact: true }).click();
        await expect(
          plan.getByText("提交待核对", { exact: true }),
        ).toBeVisible();
        for (let i = 0; i < 150; i++) {
          const status = await shim("real_analysis_get", {
            jobId: committedWithoutAck,
          });
          if (status.status === "completed") break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        await runner
          .getByRole("button", { name: "仅核对已提交牌面", exact: true })
          .click();
        await expect(plan.getByText("已完成", { exact: true })).toHaveCount(1);
        const jobsAfterRecovery = (await shim("real_workspace_get", {})).jobs;
        assert.equal(jobsAfterRecovery.length, beforeLostAck + 1);
        assert.equal(jobsAfterRecovery.at(-1).ref.id, committedWithoutAck);
        console.log(
          "PASS real lost submit acknowledgment: exact-spec recovery without duplicate",
        );
        await batch.getByText("批量检查与串行补算", { exact: true }).click();
      }

      await shell.getByRole("button", { name: "策略", exact: true }).click();
      await shell
        .locator(".hu-active-node")
        .getByRole("button", { name: "过牌", exact: true })
        .click();
      await expect(shell.locator(".hu-active-node header")).toContainText(
        "IP 行动",
      );
      await shell
        .getByRole("button", { name: "公共牌报告", exact: true })
        .click();
      await panel.getByLabel("跨翻牌比较位置").selectOption("line");
      await panel.getByRole("button", { name: "查找同输入的已解翻牌" }).click();
      await panel.getByRole("button", { name: "读取已选牌面（2）" }).click();
      await expect(panel.getByRole("status")).toContainText("已核验 2 / 2", {
        timeout: 35000,
      });
      await expect(panel.getByText(/当前行动线：OOP 过牌/)).toBeVisible();
      await expect(
        table.getByRole("columnheader", { name: "线到达率", exact: true }),
      ).toBeVisible();
      await expect(
        table.locator("tbody tr:nth-child(2) td:nth-child(3)"),
      ).toHaveText("100.0%");
      await page.screenshot({
        path: path.join(output, "action-line-" + width + "x" + height + ".png"),
      });
      await page.close();
      console.log("PASS real cross-flop " + width + "x" + height);
    }
    const mixedA = await solve(["2c", "3d", "8h"], 200, true);
    const mixedB = await solve(["Kh", "4d", "8s"], 200, true);
    const mixedSources = (
      await shim("real_flop_report_sources", { solutionId: mixedA.solutionId })
    ).sources;
    const independent = async (input) => {
      const query = (path) =>
        shim("real_turn_solution_query", {
          solutionId: input.solutionId,
          path,
          player: 0,
          limit: 100,
        });
      const root = await query([]);
      const chosen = root.node.actions.indexOf("Check");
      assert.ok(chosen >= 0);
      const node = await query([{ kind: "action", index: chosen }]);
      const reach = node.aggregate.denominator / root.aggregate.denominator;
      assert.ok(Number.isFinite(reach) && reach >= 0 && reach <= 1.00001);
      const ip = await shim("real_turn_solution_query", {
        solutionId: input.solutionId,
        path: [{ kind: "action", index: chosen }],
        player: 1,
        limit: 100,
      });
      const mean = ip.items.reduce(
        (v, r) => v + (r.conditionalProbability ?? 0) * (r.evBb ?? 0),
        0,
      );
      return {
        reach,
        mean,
        equityValue: ip.items.reduce((sum, row) => {
          if ((row.conditionalProbability ?? 0) === 0) return sum;
          assert.ok(Number.isFinite(row.equity));
          return sum + row.conditionalProbability * row.equity * ip.node.potBb;
        }, 0),
        prior: mixedSources.find(
          (source) => source.solution.id === input.solutionId,
        ).coverage,
      };
    };
    const exact = await Promise.all([independent(mixedA), independent(mixedB)]);
    assert.ok(
      Math.abs(exact[0].reach - exact[1].reach) > 0.0001,
      JSON.stringify(exact),
    );
    assert.ok(
      exact.every((row) => row.reach > 0),
      JSON.stringify(exact),
    );
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    await page.goto(
      url + "/solver/real?case=" + mixedA.caseId + "&job=" + mixedA.jobId,
    );
    const shell = page.locator(".fisher-hu-workbench");
    await shell
      .locator(".hu-active-node")
      .getByRole("button", { name: "过牌", exact: true })
      .click({ timeout: 25000 });
    await expect(shell.locator(".hu-active-node header")).toContainText(
      "IP 行动",
    );
    await shell
      .getByRole("button", { name: "公共牌报告", exact: true })
      .click();
    const panel = shell.getByRole("region", { name: "跨翻牌聚合报告" });
    await panel.getByLabel("跨翻牌比较位置").selectOption("line");
    await panel.getByRole("button", { name: "查找同输入的已解翻牌" }).click();
    await panel.getByRole("button", { name: "读取已选牌面（2）" }).click();
    await expect(panel.getByRole("status")).toContainText("已核验 2 / 2", {
      timeout: 35000,
    });
    const displayed = (
      await panel
        .getByRole("table", { name: "跨翻牌策略表" })
        .locator("tbody tr:not(:first-child) td:nth-child(3)")
        .allTextContents()
    ).sort();
    assert.deepEqual(
      displayed,
      exact.map((row) => (100 * row.reach).toFixed(1) + "%").sort(),
    );
    const mass = exact.reduce((v, r) => v + r.reach * r.prior, 0);
    const ev = exact.reduce((v, r) => v + r.reach * r.prior * r.mean, 0) / mass;
    await expect(
      panel
        .getByRole("table", { name: "跨翻牌策略表" })
        .locator("tbody tr:first-child"),
    ).toContainText(ev.toFixed(2) + " bb");
    await page.screenshot({
      path: path.join(output, "action-line-different-reach-1280x720.png"),
    });
    console.log(
      "PASS conditioned real policy weights " +
        exact.map((row) => (100 * row.reach).toFixed(1) + "%").join(" vs ") +
        " EV=" +
        ev.toFixed(2),
    );
    await page.getByRole("button", { name: "夜间", exact: true }).click();
    await expect(page.locator("main[data-hu-visual]")).toHaveAttribute(
      "data-hu-visual",
      "matte",
    );
    await expect(
      panel
        .getByRole("table", { name: "跨翻牌策略表" })
        .locator("tbody tr:first-child"),
    ).toContainText(ev.toFixed(2) + " bb");
    const nightHeaderContrast = await panel
      .getByRole("columnheader", { name: "线到达率", exact: true })
      .evaluate((th) => {
        const textColor = getComputedStyle(th)
          .color.match(/\d+(?:\.\d+)?/g)
          .map(Number)
          .slice(0, 3);
        const panelColor = getComputedStyle(th)
          .getPropertyValue("--study-panel")
          .trim()
          .match(/[0-9a-f]{2}/gi)
          .map((c) => parseInt(c, 16));
        const luminance = (rgb) =>
          rgb
            .map((value) => value / 255)
            .map((value) =>
              value <= 0.04045
                ? value / 12.92
                : ((value + 0.055) / 1.055) ** 2.4,
            )
            .reduce(
              (sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i],
              0,
            );
        const values = [luminance(textColor), luminance(panelColor)].sort(
          (a, b) => b - a,
        );
        return (values[0] + 0.05) / (values[1] + 0.05);
      });
    assert.ok(nightHeaderContrast >= 4.5, String(nightHeaderContrast));
    await page.screenshot({
      animations: "disabled",
      path: path.join(output, "action-line-night-1280x720.png"),
    });
    const equityValue =
      exact.reduce(
        (sum, row) => sum + row.equityValue * row.prior * row.reach,
        0,
      ) / mass;
    const referenceEqr = ((100 * ev) / equityValue).toFixed(1) + "%";
    await expect(
      panel
        .getByRole("table", { name: "跨翻牌策略表" })
        .locator("tbody tr:first-child td")
        .last(),
    ).toHaveText(referenceEqr);
    await panel.getByRole("button", { name: "图形", exact: true }).click();
    await panel.getByLabel("聚合图形指标").selectOption("eqr");
    await expect(panel.locator(".hu-cross-flop-metric-note")).toContainText(
      "综合 " + referenceEqr,
    );
    await page.screenshot({
      animations: "disabled",
      path: path.join(output, "action-line-night-eqr-1280x720.png"),
    });
    console.log("PASS real conditioned equity realization " + referenceEqr);
    await page.close();
    // Exercise a real active worker, not a stopped queue or mocked engine.
    const cancelBoard = ["2c", "7d", "Jh"];
    const suits = "cdhs";
    function rangeFor(rs) {
      const cards = [...rs]
        .flatMap((rank) => [...suits].map((suit) => rank + suit))
        .filter((card) => !cancelBoard.includes(card));
      return Object.fromEntries(
        cards.flatMap((card, i) =>
          cards.slice(i + 1).map((other) => [card + other, 10000]),
        ),
      );
    }
    const wideCase = await shim("real_case_create", {
      name: "真实批量作业取消回归",
      board: cancelBoard,
      pot: 200,
      stack: 2000,
      betPercent: "50",
      ranges: [rangeFor("89TJKQ"), rangeFor("5678AK")],
      turn: {
        kind: "hu-general-postflop/8",
        streetMenus: {
          flop: [
            { bet: "50%", raise: "" },
            { bet: "50%", raise: "" },
          ],
          turn: [check, check],
          river: [check, check],
        },
      },
    });
    const wideSpec = await shim("real_spec_create", {
      caseId: wideCase.ref.id,
      allowFlopBoardBlocking: true,
      maxIterations: 1,
      maxSeconds: 20,
      targetNashConvPotFraction: 1e-9,
    });
    const wideStart = await shim("real_analysis_start", {
      specId: wideSpec.ref.id,
    });
    let anchorJob;
    for (let i = 0; i < 250; i++) {
      anchorJob = await shim("real_analysis_get", { jobId: wideStart.ref.id });
      if (anchorJob.status === "completed") break;
      assert.ok(
        !["failed", "interrupted", "cancelled"].includes(anchorJob.status),
        anchorJob.error,
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(anchorJob.status, "completed", anchorJob.error);
    const cp = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    await cp.goto(
      url + "/solver/real?case=" + wideCase.ref.id + "&job=" + wideStart.ref.id,
    );
    const cs = cp.locator(".fisher-hu-workbench");
    const openBatch = async () => {
      await cs
        .getByRole("button", { name: "公共牌报告", exact: true })
        .click({ timeout: 25000 });
      await cs
        .getByRole("button", { name: "查找同输入的已解翻牌", exact: true })
        .click();
      await cs.getByText("批量检查与串行补算", { exact: true }).click();
    };
    await openBatch();
    const br = cs.getByRole("region", { name: "翻牌串行补算", exact: true });
    const ct = br.getByRole("table", { name: "串行补算进度", exact: true });
    await cs.getByLabel("批量翻牌牌码").fill("2d 7c Js; 3d Tc Ks");
    await cs.getByRole("button", { name: "检查候选翻牌", exact: true }).click();
    await expect(
      cs.getByRole("table", { name: "批量翻牌预检结果" }).locator("tbody tr"),
    ).toHaveCount(2);
    await br.getByLabel("单面求解上限").selectOption("60");
    await br.getByRole("button", { name: "预检串行补算", exact: true }).click();
    await expect(ct.getByText("未提交", { exact: true })).toHaveCount(2, {
      timeout: 40000,
    });
    const [firstSpec, secondSpec] = await cp.evaluate(() => {
      const keys = Object.keys(localStorage).filter((key) =>
        key.startsWith("riverline:flop-batch:"),
      );
      if (keys.length !== 1)
        throw Error("expected one plan in the isolated page");
      return JSON.parse(localStorage.getItem(keys[0])).boards.map(
        (row) => row.spec.id,
      );
    });
    assert.notEqual(firstSpec, secondSpec);
    const jobsFor = async (jobSpecId) =>
      (await shim("real_workspace_get", { jobSpecId })).jobs;
    assert.equal((await jobsFor(firstSpec)).length, 0);
    assert.equal((await jobsFor(secondSpec)).length, 0);
    await br
      .getByRole("button", { name: "开始或继续串行补算", exact: true })
      .click();
    await expect(
      br.getByRole("button", { name: "取消当前批量作业", exact: true }),
    ).toBeVisible();
    await expect(ct.getByText("已提交", { exact: true })).toHaveCount(1);
    const [newest] = await jobsFor(firstSpec);
    let active;
    for (let i = 0; i < 140; i++) {
      active = await shim("real_analysis_get", { jobId: newest.ref.id });
      if (active.status === "running" && active.iterations > 0) break;
      assert.ok(
        ["running", "queued"].includes(active.status),
        JSON.stringify(active),
      );
      await new Promise((resolve) => setTimeout(resolve, 35));
    }
    assert.equal(active.status, "running");
    assert.ok(
      active.iterations > 0,
      "native worker must have made real progress",
    );
    await br
      .getByRole("button", { name: "取消当前批量作业", exact: true })
      .click();
    await expect(br.getByRole("status")).toContainText("已请求取消当前作业");
    let terminal;
    for (let i = 0; i < 120; i++) {
      terminal = await shim("real_analysis_get", { jobId: newest.ref.id });
      if (terminal.status === "cancelled") break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(terminal.status, "cancelled");
    assert.equal(terminal.result, undefined);
    assert.ok(
      Number.isFinite(terminal.cancelLatencyMs),
      "worker confirmed cancellation",
    );
    await cp.reload();
    await openBatch();
    const reconcile = br.getByRole("button", {
      name: "仅核对已提交牌面",
      exact: true,
    });
    if (await reconcile.isEnabled()) await reconcile.click();
    await expect(br.getByLabel("单面求解上限")).toHaveValue("60");
    await expect(
      ct.locator("tbody tr").first().locator("td").nth(1),
    ).toHaveText("已取消");
    await expect(ct.locator("tbody tr").last()).toContainText("未提交");
    assert.deepEqual(
      (await jobsFor(firstSpec)).map((job) => job.ref.id),
      [newest.ref.id],
    );
    assert.equal((await jobsFor(secondSpec)).length, 0);
    await cp.screenshot({
      path: path.join(output, "batch-native-cancel-1280x720.png"),
      animations: "disabled",
    });
    await cp.close();
    console.log(
      "PASS real UI cancellation: active native progress, exact job cancelled, second board not started after reload",
    );
    fs.writeFileSync(
      path.join(output, "preview.json"),
      JSON.stringify(
        {
          data,
          href: "/solver/real?case=" + a.caseId + "&job=" + a.jobId,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
