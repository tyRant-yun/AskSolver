const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const { chromium, expect } = require("@playwright/test");
const root = path.resolve(__dirname, "..");
const artifacts = path.join(root, ".artifacts", "hu-live");
fs.mkdirSync(artifacts, { recursive: true });
const data = fs.mkdtempSync(path.join(artifacts, "isolated-runtime-"));
const server = fork(path.join(root, "runtime", "server.ts"), ["--serve"], {
  cwd: root,
  execArgv: ["--import", "tsx"],
  env: {
    ...process.env,
    RIVERLINE_DATA: data,
    RIVERLINE_PORT: "0",
    RIVERLINE_SOLVER_THREADS: "1",
  },
  stdio: ["ignore", "pipe", "pipe", "ipc"],
  windowsHide: true,
});
server.stdout.on("data", (b) => process.stdout.write(b));
server.stderr.on("data", (b) => process.stderr.write(b));
const sig = new Promise((resolve, reject) => {
  const tm = setTimeout(() => reject(Error("runtime startup timeout")), 12000);
  server.on("message", (m) => {
    if (m?.ready) {
      clearTimeout(tm);
      resolve(m.port);
    }
  });
  server.on("exit", (code) => {
    clearTimeout(tm);
    reject(Error("runtime exit " + code));
  });
});
const log = [];
async function test() {
  const port = await sig;
  const url = "http://127.0.0.1:" + port;
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.RIVERLINE_CHROMIUM || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 912 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const req = [];
    page.on("response", async (r) => {
      if (
        r.url().includes("/api/analysis") &&
        r.request().method() === "POST"
      ) {
        try {
          const body = r.request().postDataJSON();
          req.push({
            tool: body?.tool ?? body?.name ?? Object.keys(body ?? {}).join(","),
            status: r.status(),
          });
        } catch {}
      }
    });
    const btn = (name, scope = page) =>
      scope.getByRole("button", { name, exact: true }).first();
    const snap = async (name) => {
      await page.mouse.move(1, 1);
      await page.screenshot({
        path: path.join(artifacts, name + ".png"),
        animations: "disabled",
      });
    };
    const status = (s) =>
      expect(
        page.getByRole("status").filter({ hasText: s }).first(),
      ).toBeVisible({ timeout: 20000 });
    const shell = page.locator(".fisher-hu-workbench");
    await page.goto(url + "/solver/real?layout=fisher&new=1");
    await expect(
      page.getByRole("heading", { name: "配置研究输入", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page
      .getByLabel("作品名称", { exact: true })
      .fill("HU Fisher 接入验收 · 河牌");
    await page.getByLabel("公共牌", { exact: true }).fill("2c 3d 7h 9s Jc");
    await page.getByLabel("根底池 bb", { exact: true }).fill("2");
    await page.getByLabel("有效后手 bb", { exact: true }).fill("10");
    const rangeDetail = page
      .getByText("原始范围文本（保留输入，不是有效范围）", { exact: true })
      .filter({ visible: true });
    await rangeDetail.click();
    await page
      .getByLabel("OOP 输入范围", { exact: true })
      .fill("AcAd:100\nQcQd:50");
    await page.getByRole("button", { name: /IP 后行动范围/ }).click();
    await rangeDetail.click();
    await page.getByLabel("IP 输入范围", { exact: true }).fill("KcKd:100");
    await page.getByRole("tab", { name: "行动树", exact: true }).click();
    await page.getByLabel("计算模型", { exact: true }).selectOption("general");
    for (const street of ["翻牌", "转牌", "河牌"])
      for (const position of ["OOP", "IP"]) {
        await page
          .getByLabel(street + " " + position + " 下注", { exact: true })
          .fill(street === "河牌" && position === "OOP" ? "50%" : "");
        await page
          .getByLabel(street + " " + position + " 加注", { exact: true })
          .fill("");
      }
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await expect(btn("开始分析")).toBeDisabled();
    console.log("configured");
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await btn("保存输入并预检").click();
    await status("原生引擎预检通过");
    await expect(
      page.getByRole("region", { name: "建树与内存预检" }),
    ).toContainText("MiB");
    const editor = page.getByRole("region", { name: "研究配置面板" });
    const budgetJump = editor.getByRole("button", {
      name: "调整计算预算",
      exact: true,
    });
    const timeLimit = editor.getByLabel("时间上限 秒", { exact: true });
    const situationTab = editor.getByRole("tab", {
      name: "局面与双方范围",
      exact: true,
    });
    const treeTab = editor.getByRole("tab", {
      name: "行动树",
      exact: true,
    });
    for (const [width, height, theme] of [
      [1920, 912, "日间"],
      [1280, 720, "夜间"],
    ]) {
      await page.setViewportSize({ width, height });
      await btn(theme).click();
      await situationTab.click();
      await expect(situationTab).toBeFocused();
      await situationTab.press("ArrowRight");
      await expect(treeTab).toBeFocused();
      await expect(treeTab).toHaveAttribute("aria-selected", "true");
      await expect(situationTab).toHaveAttribute("tabindex", "-1");
      await treeTab.press("Home");
      await expect(situationTab).toBeFocused();
      await expect(
        editor.getByRole("tabpanel", { name: "行动树" }),
      ).toBeHidden();
      await page.getByRole("tab",{name:"计算",exact:true}).click();
      await budgetJump.click();
      await expect(timeLimit).toBeFocused();
      await expect(timeLimit).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByRole("status").filter({ hasText: "原生引擎预检通过" }),
      ).toHaveCount(1);
      await expect(editor.getByRole("tab",{name:"计算",exact:true})).toHaveAttribute("aria-selected","true");
      await expect(btn("开始分析", editor)).toBeInViewport({ ratio: 1 });
      await expect(btn("返回工作台", editor)).toBeInViewport({ ratio: 1 });
      const viewport = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth - innerWidth,
        y: document.documentElement.scrollHeight - innerHeight,
        scroll: scrollY,
      }));
      assert.ok(
        viewport.x <= 2 && viewport.y <= 2 && viewport.scroll === 0,
        JSON.stringify(viewport),
      );
      await snap("00a-hu-config-budget-" + width + "x" + height);
    }
    await btn("日间").click();
    await page.setViewportSize({ width: 1920, height: 912 });
    await page.getByLabel("迭代上限", { exact: true }).fill("60");
    await expect(btn("开始分析")).toBeEnabled();
    await treeTab.click();
    await page.getByLabel("河牌 OOP 下注", { exact: true }).fill("40%");
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await expect(btn("开始分析")).toBeDisabled();
    await treeTab.click();
    await page.getByLabel("河牌 OOP 下注", { exact: true }).fill("50%");
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await expect(btn("开始分析")).toBeEnabled();
    console.log("preflight passed");
    await btn("开始分析").click();
    await expect(shell.or(btn("打开真实解")).first()).toBeVisible({
      timeout: 60000,
    });
    if (!(await shell.isVisible())) await btn("打开真实解").click();
    console.log("native solve opened");
    await expect(shell).toBeVisible({ timeout: 20000 });
    await expect(shell.locator(".hu-alert")).toHaveCount(0, { timeout: 20000 });
    await expect(
      shell.locator('.hu-main-matrix [aria-label="真实结果矩阵"] button'),
    ).toHaveCount(169);
    await expect(
      shell.locator(".hu-rollup .hu-action-card b").first(),
    ).toHaveText(/%/);
    await expect(shell.locator(".hu-seat")).toHaveCount(2);
    assert.equal(await shell.getByText(/UTG|HJ|六人|6 人/).count(), 0);
    assert.match(page.url(), /layout=fisher/);

    const goldenPath =
      "C:/Users/Administrator/Downloads/Riverline-Fisher-Layout-V1/fisher-layout-v1/index.html";
    const golden = await browser.newPage();
    const layout = {};
    async function compareLayout(width, height, top) {
      await golden.setViewportSize({ width, height });
      const mode = top ? "top" : "left";
      await golden.goto(require("node:url").pathToFileURL(goldenPath).href);
      if (top) await golden.locator("#orientation").click();
      const geom = (sel) =>
        Array.from(sel).map((selector) => {
          const el = document.querySelector(selector);
          if (!el) throw Error(selector);
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        });
      const ref = await golden.evaluate(geom, [
        "#work",
        "#path",
        "#strategy",
        "#details",
        "#matrix",
        "#rollup",
      ]);
      const live = await page.evaluate(geom, [
        ".fisher-hu-workbench",
        ".hu-path",
        ".hu-center",
        ".hu-right",
        ".hu-main-matrix",
        ".hu-rollup",
      ]);
      for (const i of [1, 2, 3])
        assert.ok(
          Math.abs(
            ref[i].width / ref[0].width - live[i].width / live[0].width,
          ) < 0.025,
          mode + " column proportions " + JSON.stringify({ ref, live }),
        );
      assert.equal(live[2].y, live[3].y);
      assert.ok(
        live[4].y < live[5].y && live[5].y + live[5].height <= height + 2,
        "matrix precedes visible rollup",
      );
      if (top) assert.ok(live[1].y + live[1].height <= live[2].y);
      else assert.equal(live[1].y, live[2].y);
      await expect(
        shell.locator(".hu-center > .hu-tabs > :first-child"),
      ).toHaveAttribute("aria-label", "矩阵指标");
      layout[width + "x" + height + "-" + mode] = { ref, live };
      await golden.screenshot({
        path: path.join(
          artifacts,
          "golden-" + width + "x" + height + "-" + mode + ".png",
        ),
      });
    }
    await compareLayout(1920, 912, false);
    await page.setViewportSize({ width: 1280, height: 720 });
    await compareLayout(1280, 720, false);
    await page.setViewportSize({ width: 1920, height: 912 });
    const riverQq = await shell
      .locator('.hu-main-matrix button[title^="QQ "]')
      .evaluate((e) => e.style.getPropertyValue("--matrix-fill"));
    assert.ok(
      riverQq.indexOf("--hu-action-wager-small") >= 0 &&
        riverQq.indexOf("--hu-action-check") >
          riverQq.indexOf("--hu-action-wager-small"),
      riverQq,
    );
    await expect(shell.locator(".hu-band i").first()).toHaveAttribute(
      "title",
      /下注至 1 bb/,
    );
    await snap("01-hu-real-strategy-1920x912");
    const matrix = shell.locator('.hu-main-matrix [aria-label="真实结果矩阵"]');
    await matrix.locator('button[title^="AA"]').click();
    await shell
      .getByRole("button", { name: /^关注 [2-9TJQKA]/ })
      .first()
      .click();
    await shell.getByText("关注组合 · 逐行动详情", { exact: true }).click();
    await expect(
      shell.getByRole("table", { name: "关注组合逐行动频率与 EV" }),
    ).toBeVisible();
    await btn("IP", shell).click();
    await matrix.locator('button[title^="KK"]').click();
    await shell
      .getByRole("button", { name: /^关注 [2-9TJQKA]/ })
      .first()
      .click();
    await btn("阻挡效应", shell).click();
    await expect(
      shell.getByRole("table", { name: "真实阻挡效应" }),
    ).toBeVisible({ timeout: 20000 });
    await snap("10-hu-real-blockers-1920x912");
    await btn("OOP · 行动方", shell).click();
    await btn("组合", shell).click();
    await shell.getByLabel("矩阵指标").selectOption("strategy-ev");
    assert.ok((await shell.locator("[data-matrix-ev]").count()) > 0);
    const startingPath = await shell
      .locator(".hu-active-node header")
      .innerText();
    await shell
      .getByRole("button", { name: /^高亮 / })
      .first()
      .click();
    assert.equal(
      await shell.locator(".hu-active-node header").innerText(),
      startingPath,
    );
    await shell
      .getByRole("button", { name: /^高亮 / })
      .first()
      .click();
    await btn("策略分组", shell).click();
    await shell
      .getByRole("table", { name: "策略模式与手牌分类" })
      .getByRole("button")
      .first()
      .click();
    await expect(shell.locator(".hu-main-matrix")).toBeVisible();
    await btn("清除分组选择", shell).click();
    await btn("策略", shell).click();
    await shell.getByLabel("矩阵指标").selectOption("strategy");
    await btn("详情", shell).click();
    await expect(shell.locator(".hu-range-top button")).toHaveCount(338, {
      timeout: 40000,
    });
    await expect(shell.locator(".hu-range-summary")).toContainText(/\d+\.\d+%/);
    await snap("02-hu-real-ranges-1920x912");
    await btn("EV 构成", shell).click();
    const riverPath = await shell.locator(".hu-path").innerText();
    const riverView = shell.locator(".hu-ev-attribution");
    await expect(riverView.getByLabel("归因街道")).toHaveText(
      "河牌 · 固定牌面",
    );
    await expect(riverView.getByRole("status")).toContainText("无需再选择出张");
    await expect(riverView.getByLabel("EV 构成河牌出张")).toHaveCount(0);
    const calls = [];
    page.on("request", (request) => {
      if (!request.url().endsWith("/api/analysis/call")) return;
      const payload = request.postDataJSON();
      if (payload?.tool === "real_ev_attribution") calls.push(payload.input);
    });
    await btn("读取 EV 构成", shell).click();
    await expect(
      shell.getByRole("table", { name: "真实终局 EV 构成" }),
    ).toBeVisible({ timeout: 20000 });
    assert.ok((await shell.locator(".hu-ev-prob").count()) > 0);
    const evTable = shell.getByRole("table", { name: "真实终局 EV 构成" });
    await evTable
      .getByRole("button", { name: "总 EV（bb）", exact: true })
      .click();
    const available = evTable
      .getByRole("button", { name: /^展开 .* 的归因数值$/ })
      .first();
    const combo = (await available.getAttribute("aria-label")).split(" ")[1];
    await shell.getByLabel("搜索 EV 手牌", { exact: true }).fill(combo);
    await expect(
      evTable.getByRole("button", { name: "查看 " + combo, exact: true }),
    ).toHaveCount(1);
    await available.click();
    const breakdown = evTable.getByRole("table", {
      name: "归因数值 " + combo,
      exact: true,
    });
    await expect(breakdown.locator("tbody tr")).toHaveCount(6);
    const nums = (
      await breakdown.locator("tbody td:nth-child(3)").allTextContents()
    ).map(Number);
    const total = Number(
      await evTable
        .getByRole("button", { name: "查看 " + combo, exact: true })
        .locator("xpath=ancestor::tr")
        .locator("td")
        .nth(2)
        .innerText(),
    );
    assert.ok(Math.abs(nums.reduce((a, b) => a + b, 0) - total) <= 0.004);
    await evTable
      .getByRole("button", { name: "查看 " + combo, exact: true })
      .click();
    await expect(
      shell.locator(".hu-inspector .hu-inspector-label"),
    ).toContainText("具体手牌");
    await snap("08-hu-real-ev-attribution-1920x912");
    const scope = riverView.getByLabel("EV 构成查询口径");
    await expect(scope).toContainText("只统计当前固定河牌");
    await expect(scope).toContainText("整节点归因");
    assert.ok(calls.length > 0);
    assert.deepEqual(calls[0].path, []);
    assert.equal(calls[0].riverCards, undefined);
    const evAction = shell.getByLabel("EV 构成行动", { exact: true });
    await evAction.selectOption("1");
    await expect(evTable).toBeHidden();
    await expect(riverView.getByRole("status")).toContainText("旧结果不会沿用");
    await btn("读取 EV 构成", shell).click();
    await expect(evTable).toBeVisible({ timeout: 20000 });
    await expect(
      evTable.getByRole("columnheader", { name: "行动到达权重" }),
    ).toBeVisible();
    const aBet = evTable
      .getByRole("button", { name: /^展开 .* 的归因数值$/ })
      .first();
    await aBet.click();
    await expect(
      evTable.getByRole("table", { name: /^归因数值 / }),
    ).toBeVisible();
    await expect(scope).toContainText("该行动的新增投入");
    const actionBreakdown = evTable.getByRole("table", { name: /^归因数值 / });
    const fractions = await actionBreakdown
      .locator("tbody td:nth-child(2)")
      .allTextContents();
    const bbParts = await actionBreakdown
      .locator("tbody td:nth-child(3)")
      .allTextContents();
    const actionTotal = Number(
      await aBet.locator("xpath=ancestor::tr").locator("td").nth(2).innerText(),
    );
    assert.ok(
      Math.abs(fractions.reduce((sum, x) => sum + parseFloat(x), 0) - 100) <=
        0.3,
    );
    assert.ok(
      Math.abs(bbParts.reduce((sum, x) => sum + Number(x), 0) - actionTotal) <=
        0.004,
    );
    assert.equal(await shell.locator(".hu-path").innerText(), riverPath);
    await snap("08b-hu-ev-selected-action-1920x912");
    await page.setViewportSize({ width: 1280, height: 720 });
    await btn("夜间").click();
    await expect(page.locator("main[data-hu-visual]")).toHaveAttribute(
      "data-hu-visual",
      "matte",
    );
    await expect(scope).toContainText("只统计当前固定河牌");
    assert.equal(
      Number(
        await aBet
          .locator("xpath=ancestor::tr")
          .locator("td")
          .nth(2)
          .innerText(),
      ),
      actionTotal,
    );
    assert.equal(await shell.locator(".hu-path").innerText(), riverPath);
    const detailBox = await actionBreakdown.boundingBox();
    const paneBox = await riverView.locator("xpath=..").boundingBox();
    assert.ok(
      detailBox.y + detailBox.height <= paneBox.y + paneBox.height + 1,
      "all six expanded categories fit in the short viewport",
    );
    await snap("08c-hu-ev-river-night-1280x720");
    console.log("river root and action EV verified", {
      total,
      actionTotal,
      probabilities: fractions,
    });
    await btn("日间").click();
    await page.setViewportSize({ width: 1920, height: 912 });

    await btn("矩阵", shell).click();
    await expect(shell.locator(".hu-ev-matrix button")).toHaveCount(169);
    await btn("公共牌报告", shell).click();
    await expect(
      shell.getByText("当前节点没有可用的聚合报告", { exact: true }),
    ).toBeVisible();
    await btn("策略", shell).click();
    await shell
      .getByRole("button", { name: /下注至 1 bb/ })
      .first()
      .click();
    await expect(shell.locator(".hu-active-node header")).toContainText(
      "IP 行动",
      { timeout: 20000 },
    );
    await btn("IP · 行动方", shell).click();
    await expect(shell.locator(".hu-alert")).toHaveCount(0, { timeout: 20000 });
    await expect(
      shell.locator(".hu-rollup .hu-action-card b").first(),
    ).toHaveText(/%/);
    await btn("行动线移至顶部", shell).click();
    await compareLayout(1920, 912, true);
    await snap("03-hu-real-node-top-1920x912");
    await page.setViewportSize({ width: 1280, height: 720 });
    await compareLayout(1280, 720, true);
    await snap("04-hu-real-node-top-1280x720");
    await btn("行动线移至左侧", shell).click();
    await snap("05-hu-real-node-left-1280x720");
    const viewport = await shell.evaluate((e) => ({
      width: e.getBoundingClientRect().width,
      scroll: e.scrollWidth,
      last: e.getBoundingClientRect().bottom,
    }));
    assert.ok(
      viewport.scroll <= viewport.width + 2,
      "workbench no page-wide horizontal overflow",
    );
    await btn("保存研究").click();
    await status("独立研究已保存");
    await page.reload();
    await expect(shell.locator(".hu-active-node header")).toContainText(
      "IP 行动",
      { timeout: 25000 },
    );
    assert.match(page.url(), /layout=fisher/);
    const primaryBox = await shell.boundingBox();
    assert.ok(primaryBox && primaryBox.y < 100, "approved first-screen depth");
    assert.equal(
      await page
        .getByText(/已读取固定真实解/)
        .filter({ visible: true })
        .evaluateAll(
          (es) => es.filter((e) => e.getBoundingClientRect().width > 2).length,
        ),
      0,
    );
    await btn("更多", page.locator(".hu-compact-actions")).click();
    await expect(page.locator("#hu-tools")).toBeVisible();
    await expect(
      page.locator("#hu-tools").getByText("计算与结果", { exact: true }),
    ).toBeVisible();
    await page
      .locator("#hu-tools")
      .getByText("解的来源与能力", { exact: true })
      .click();
    await expect(
      page.locator("#hu-tools").getByText(/固定解 real-solution/),
    ).toBeVisible();
    await btn("关闭", page.locator("#hu-tools")).click();
    await expect(page.locator("#hu-tools")).toBeHidden();
    const savedRiverUrl = page.url();
    await page.goto(url + "/solver/real?layout=fisher&new=1");
    await expect(
      page.getByRole("heading", { name: "配置研究输入", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page
      .getByLabel("作品名称", { exact: true })
      .fill("HU Fisher 接入验收 · 转牌");
    await page.getByLabel("公共牌", { exact: true }).fill("2c 3d 7h 9s");
    await page.getByLabel("根底池 bb", { exact: true }).fill("2");
    await page.getByLabel("有效后手 bb", { exact: true }).fill("10");
    await rangeDetail.click();
    await page.getByLabel("OOP 输入范围", { exact: true }).fill("AcAd:100");
    await page.getByRole("button", { name: /IP 后行动范围/ }).click();
    await rangeDetail.click();
    await page.getByLabel("IP 输入范围", { exact: true }).fill("KcKd:100");
    await page.getByRole("tab", { name: "行动树", exact: true }).click();
    await page.getByLabel("计算模型", { exact: true }).selectOption("general");
    for (const street of ["翻牌", "转牌", "河牌"])
      for (const position of ["OOP", "IP"]) {
        await page
          .getByLabel(street + " " + position + " 下注", { exact: true })
          .fill("");
        await page
          .getByLabel(street + " " + position + " 加注", { exact: true })
          .fill("");
      }
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await btn("保存输入并预检").click();
    await status("原生引擎预检通过");
    await btn("开始分析").click();
    await expect(shell.or(btn("打开真实解")).first()).toBeVisible({
      timeout: 60000,
    });
    if (!(await shell.isVisible())) await btn("打开真实解").click();
    await expect(shell.locator(".hu-alert")).toHaveCount(0, { timeout: 20000 });
    await btn("EV 构成", shell).click();
    const exactRiver = shell.getByLabel("EV 构成河牌出张", { exact: true });
    await expect(exactRiver.locator("option")).toHaveCount(49);
    await btn("读取 EV 构成", shell).click();
    await expect(shell.getByLabel("EV 构成查询口径")).toContainText(
      "包含转牌提前结束及实际发出河牌的全部终局",
      { timeout: 20000 },
    );
    const checkOnly = shell.getByRole("table", {
      name: "真实终局 EV 构成",
      exact: true,
    });
    await checkOnly
      .getByRole("button", { name: /^展开 .* 的归因数值$/ })
      .click();
    await expect(
      checkOnly
        .getByRole("table", { name: /^归因数值 / })
        .getByRole("row", { name: "未新增投入摊牌 100.0% 1.909" }),
    ).toBeVisible();
    await snap("08f-hu-ev-all-turn-1280x720");
    await exactRiver.selectOption("Th");
    await btn("读取 EV 构成", shell).click();
    const runout = shell.getByRole("table", {
      name: "真实终局 EV 构成",
      exact: true,
    });
    await expect(
      runout.getByRole("columnheader", { name: "到达该河牌权重", exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await expect(shell.getByText(/仅统计实际发出 Th 的分支/)).toBeVisible();
    await expect(runout.locator("tbody > tr > td:nth-child(2)")).toHaveText(
      "2.3%",
    );
    await runout.getByRole("button", { name: /^展开 .* 的归因数值$/ }).click();
    const riverBreakdown = runout.getByRole("table", { name: /^归因数值 / });
    await expect(
      riverBreakdown.getByRole("row", { name: "未新增投入摊牌 100.0% 2.000" }),
    ).toBeVisible();
    await snap("08c-hu-ev-selected-river-1280x720");
    await exactRiver.selectOption("Qh");
    await expect(
      shell
        .getByLabel("已选河牌出张", { exact: true })
        .getByRole("button", { name: /^移除河牌 / }),
    ).toHaveCount(2);
    await btn("读取 EV 构成", shell).click();
    await expect(shell.getByText(/仅统计实际发出 Th、Qh 的分支/)).toBeVisible({
      timeout: 20000,
    });
    await expect(runout.locator("tbody > tr > td:nth-child(2)")).toHaveText(
      "4.5%",
    );
    await snap("08d-hu-ev-two-rivers-1280x720");
    await btn("夜间").click();
    await expect(page.locator("main[data-hu-visual]")).toHaveAttribute(
      "data-hu-visual",
      "matte",
    );
    await expect(runout.locator("tbody > tr > td:nth-child(2)")).toHaveText(
      "4.5%",
    );
    const nightHeaderContrast = await runout
      .getByRole("columnheader", { name: "终局概率", exact: true })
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
    await snap("08e-hu-ev-two-rivers-night-1280x720");
    await btn("日间").click();

    const ys = await shell
      .locator(".hu-board-card [data-suit]")
      .evaluateAll((cards) =>
        cards.map((card) => card.getBoundingClientRect().y),
      );
    assert.equal(ys.length, 4);
    assert.ok(
      Math.max(...ys) - Math.min(...ys) <= 1,
      "turn cards fit one row at 1280",
    );
    await shell
      .getByRole("button", { name: "移除河牌 Th", exact: true })
      .click();
    await expect(
      shell
        .getByLabel("已选河牌出张", { exact: true })
        .getByRole("button", { name: /^移除河牌 / }),
    ).toHaveCount(1);

    await btn("策略", shell).click();

    await btn("过牌", shell).click();
    await expect(shell.locator(".hu-active-node header")).toContainText(
      "IP 行动",
      { timeout: 15000 },
    );
    await btn("过牌", shell).click();
    await expect(shell.getByRole("region", { name: "合法公共牌" })).toBeVisible(
      { timeout: 20000 },
    );
    assert.ok(
      (await shell.getByRole("button", { name: /选择公共牌/ }).count()) >= 40,
    );
    await btn("公共牌报告", shell).click();
    await btn("打开报告", shell).click();
    const report = shell.getByRole("region", { name: "同解公牌报告" });
    await expect(report).toBeVisible();
    await btn("查询完整公牌报告", report).click();
    await expect(report.getByRole("status")).toContainText(
      /已查询 \d+ \/ \d+ 张合法公牌/,
      { timeout: 75000 },
    );
    assert.ok((await report.locator("tbody tr").count()) >= 40);
    await snap("06-hu-real-chance-report-1280x720");
    const reportCount = await report.locator("tbody tr").count();
    assert.equal(reportCount, 44);
    await btn("图形", report).click();
    await report.getByLabel("报告花色").selectOption({ index: 1 });
    const chart = report.getByRole("region", { name: "同解公牌报告图形" });
    await expect(chart).toBeVisible();
    await chart.getByLabel("报告图形指标").selectOption("eq0");
    assert.ok(
      (await chart.locator(".hu-report-chart button").count()) < reportCount,
    );
    await chart.locator(".hu-report-chart button:enabled").first().click();
    await snap("09-hu-real-chance-chart-1280x720");
    await btn("打开该牌面", chart).click();
    await expect(shell.locator(".hu-board-card")).toContainText(/公共牌/, {
      timeout: 15000,
    });
    await expect(shell.locator(".hu-active-node header")).toContainText(
      "OOP 行动",
      { timeout: 15000 },
    );
    await expect(btn("策略", shell)).toHaveAttribute("aria-pressed", "true");
    await snap("07-hu-real-from-report-1280x720");
    console.log("native turn and report passed");
    const clean = new URL(savedRiverUrl);
    clean.searchParams.delete("layout");
    await page.goto(url + "/solver" + clean.search);
    await expect(shell.locator(".hu-active-node header")).toContainText(
      "IP 行动",
      { timeout: 20000 },
    );
    assert.match(page.url(), /\/solver\/real\?/);
    await expect(
      page.getByRole("link", { name: /旧布局|历史工作台/ }),
    ).toHaveCount(0);
    await page.goto(url + "/legacy");
    await expect(page).toHaveURL(/\/solver\/real/);
    assert.deepEqual(errors, []);
    log.push(
      "native preflight and solve",
      "two positions only",
      "169 live strategy cells",
      "338 real range cells",
      "honest unsupported panels",
      "real action navigation",
      "stable layout query through save/reload",
      "old URLs redirect to HU; old controls absent",
      "two screenshot sizes",
    );
    fs.writeFileSync(
      path.join(artifacts, "validation.json"),
      JSON.stringify(
        {
          log: [...log, "native turn chance and report"],
          requests: req,
          layout,
          preview: {
            data,
            href:
              new URL(savedRiverUrl).pathname + new URL(savedRiverUrl).search,
          },
        },
        null,
        2,
      ),
    );
    console.log("PASS", log.join(" / "));
  } finally {
    await browser.close();
  }
}
test()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => server.kill());
