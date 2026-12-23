const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { fork } = require("node:child_process");
const { chromium, expect } = require("@playwright/test");
const root = path.resolve(__dirname, "..");
const output = path.join(root, ".artifacts", "hu-ui-acceptance");
fs.mkdirSync(output, { recursive: true });
const info = JSON.parse(
  fs.readFileSync(
    path.join(root, ".artifacts", "hu-live", "budget-replay.json"),
    "utf8",
  ),
).preview;
const data = fs.mkdtempSync(path.join(output, "runtime-"));
for (const f of fs
  .readdirSync(info.data)
  .filter((name) => name !== "writer.lock"))
  fs.cpSync(path.join(info.data, f), path.join(data, f), { recursive: true });
const app = fork(path.join(root, "runtime", "server.ts"), ["--serve"], {
  cwd: root,
  execArgv: ["--import", "tsx"],
  env: {
    ...process.env,
    RIVERLINE_DATA: data,
    RIVERLINE_PORT: "0",
    RIVERLINE_SOLVER_THREADS: "1",
  },
  stdio: ["ignore", "ignore", "inherit", "ipc"],
  windowsHide: true,
});
const ready = new Promise((ok, bad) => {
  const t = setTimeout(() => bad(Error("runtime timeout")), 15000);
  app.on("message", (m) => {
    if (m?.ready) {
      clearTimeout(t);
      ok(m.port);
    }
  });
  app.once("exit", (n) => {
    clearTimeout(t);
    bad(Error("exit " + n));
  });
});
const selected = process.argv[2] || "all";
(async () => {
  let browser;
  try {
    const port = await ready;
    const url = "http://127.0.0.1:" + port + info.href;
    if (selected === "serve") {
      console.log("REVIEW_URL=" + url);
      await new Promise(() => {});
      return;
    }
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.RIVERLINE_CHROMIUM || undefined,
    });
    const compact = selected === 'compact';
    const viewports = compact ? [[1536, 760], [1024, 576]] : [
      [1920, 912],
      [1280, 720],
    ];
    for (const [width, height] of viewports) {
      const p = await browser.newPage({ viewport: { width, height } });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url + (selected === "visual" ? "&huVisual=matte" : ""));
      const shell = p.locator(".fisher-hu-workbench");
      await expect(shell).toBeVisible({ timeout: 24000 });
      const btn = (n) =>
        p.getByRole("button", { name: n, exact: true }).first();
      const shot = (n) =>
        p.screenshot({
          path: path.join(output, `${n}-${width}x${height}.png`),
          animations: "disabled",
        });
      const layout = async () => {
        const g = await p.evaluate(() => ({
          x: document.documentElement.scrollWidth - innerWidth,
          y: document.documentElement.scrollHeight - innerHeight,
          where: scrollY,
        }));
        assert(g.x <= 2 && g.y <= 2 && g.where === 0, JSON.stringify(g));
      };
      if (selected === "visual") {
        await btn("策略分组").click();
        await expect(
          shell.getByRole("region", { name: "策略分组工作区" }),
        ).toBeVisible();
        await shot("visual-01-groups");
        await layout();
        await btn("更多").click();
        const popup = p.locator(".hu-tools-popup");
        await expect(popup).toBeVisible();
        assert.equal(
          await popup.evaluate((e) => getComputedStyle(e).backdropFilter),
          "none",
        );
        const animRecorded = await popup.evaluate(async (e) => {
          const animation = e.getAnimations()[0];
          if (!animation) return false;
          animation.pause();
          await animation.ready;
          animation.currentTime = 0;
          return true;
        });
        assert(animRecorded, "popup transition active");
        for (const time of [0, 70, 159]) {
          await popup.evaluate((e, t) => {
            e.getAnimations()[0].currentTime = t;
          }, time);
          await p.screenshot({
            path: path.join(output, `motion-${width}x${height}-${time}ms.png`),
            animations: "allow",
          });
        }

        await shot("visual-A-matte-popup");
        await p.keyboard.press("Escape");
        await expect(popup).toBeHidden();
        await expect(btn("更多")).toBeFocused();
        await p.goto(url + "&huVisual=glass");
        await expect(btn("更多")).toBeVisible();
        await btn("策略分组").click();
        await btn("更多").click();
        await expect(popup).toBeVisible();
        assert.equal(
          await popup.evaluate((e) => getComputedStyle(e).backdropFilter),
          "blur(10px)",
        );
        assert.equal(
          await shell.evaluate((e) => getComputedStyle(e).backdropFilter),
          "none",
        );
        await expect(
          shell.getByRole("region", { name: "策略分组工作区" }),
        ).toBeVisible({ timeout: 25000 });
        assert.match(
          await popup.evaluate((e) => getComputedStyle(e).backgroundColor),
          /rgba\(/,
        );
        await shot("visual-B-glass-popup");
        await p.emulateMedia({ reducedMotion: "reduce" });
        assert.equal(
          await popup.evaluate((e) => getComputedStyle(e).animationName),
          "none",
        );
        await p.keyboard.press("Escape");
        await expect(popup).toBeHidden();
        await p.goto(url + "&huVisual=matte");
        await expect(shell).toBeVisible();
      }

      if (["all", "combo", "visual"].includes(selected)) {
        const inspector = shell.locator(".hu-inspector");
        const right = (name) =>
          inspector.getByRole("button", { name, exact: true });
        const matrix = shell.locator(".hu-main-matrix");
        await matrix.getByRole("button", { name: "AKs", exact: true }).click();
        await expect(
          inspector.getByText("AKs · 具体手牌", { exact: true }),
        ).toBeVisible();
        await expect(inspector.locator('[aria-label="手牌组合"] > article')).toHaveCount(4);
        await expect(
          inspector.locator(".hu-inspector-mix").first(),
        ).toBeVisible();
        await expect(
          inspector.getByRole("group", { name: "成牌", exact: true }),
        ).toHaveCount(0);
        const beforePath = await shell.locator(".hu-path").innerText();
        await shot(selected + "-02a-combos");

        await right("汇总").click();
        const table = inspector.getByRole("table", { name: "逐手汇总" });
        await expect(
          table.getByRole("columnheader", { name: "策略" }),
        ).toBeVisible();
        const values = async () =>
          (await table.locator("tbody td:nth-child(4)").allTextContents())
            .filter((value) => value !== "—")
            .map(Number);
        assert((await values()).length > 1);
        await right("EV").click();
        assert(
          (await values()).every(
            (value, index, items) => !index || items[index - 1] >= value,
          ),
        );
        await right("EV").click();
        assert(
          (await values()).every(
            (value, index, items) => !index || items[index - 1] <= value,
          ),
        );
        await shot(selected + "-02b-summary");

        await right("筛选").click();
        await expect(
          inspector.getByRole("group", { name: "成牌", exact: true }),
        ).toBeVisible();
        await expect(
          inspector.getByRole("group", { name: "听牌", exact: true }),
        ).toBeVisible();
        await expect(
          right("成牌筛选四条").or(right("成牌筛选 四条")),
        ).toBeVisible();
        await right("30–50%").click();
        await expect(
          inspector.getByLabel("已启用筛选", { exact: true }),
        ).toContainText("30–50%");
        await shot(selected + "-02c-filters");
        await right("汇总").click();
        const equities = await table
          .locator("tbody td:nth-child(5)")
          .allTextContents();
        assert(
          equities.every(
            (value) => parseFloat(value) >= 30 && parseFloat(value) <= 50,
          ),
        );
        await right("筛选").click();
        await right("清除全部组合筛选").click();
        await expect(right("全部")).toHaveAttribute("aria-pressed", "true");
        await inspector
          .locator(".hu-made-disclosures summary")
          .filter({ hasText: "三条细分" })
          .click();
        await expect(right("成牌细分 明三条")).toHaveAttribute(
          "aria-pressed",
          "false",
        );
        assert.equal(await shell.locator(".hu-path").innerText(), beforePath);
        await right("成牌细分 明三条").click();
        await expect(
          inspector.getByLabel("已启用筛选", { exact: true }),
        ).toContainText("明三条");
        await right("汇总").click();
        const trips = await table
          .locator("tbody button[aria-label^='查看 ']")
          .evaluateAll((buttons) =>
            buttons.map((button) => button.getAttribute("aria-label")),
          );
        assert(trips.length > 0 && trips.every((label) => label.includes("Q")));
        await right("筛选").click();
        await right("清除全部组合筛选").click();

        assert.equal(await shell.locator(".hu-path").innerText(), beforePath);
        await right("组合").click();
        await expect(inspector.locator('[aria-label="手牌组合"] > article')).toHaveCount(4);
        await layout();
      }
      if (["all", "range", "visual"].includes(selected)) {
        await btn("详情").click();
        await expect(shell.locator(".hu-range-top button")).toHaveCount(338, {
          timeout: 30000,
        });
        const plot = shell.locator("[data-range-plot]");
        await expect(plot).toBeVisible({ timeout: 30000 });
        const reg = await plot.boundingBox();
        assert(reg && reg.width > 60);
        await p.mouse.move(reg.x + reg.width * 0.2, reg.y + reg.height * 0.55);
        await p.mouse.down();
        await p.mouse.move(
          reg.x + reg.width * 0.83,
          reg.y + reg.height * 0.55,
          { steps: 6 },
        );
        await p.mouse.up();
        const slider = shell.getByRole("slider");
        await expect
          .poll(async () => Number(await slider.inputValue()))
          .toBeGreaterThan(79);
        await expect
          .poll(async () => Number(await slider.inputValue()))
          .toBeLessThan(87);
        await slider.focus();
        await slider.press("Home");
        await expect(slider).toHaveValue("0");
        await slider.press("End");
        await expect(slider).toHaveValue("100");
        const readout = await shell
          .locator(".study-chart-readouts")
          .boundingBox();
        assert(
          readout && readout.y + readout.height <= height + 1,
          JSON.stringify(readout),
        );
        await shot(selected + "-03-range");
        const oopMetric = shell.getByLabel("OOP 范围指标", { exact: true });
        const ipMetric = shell.getByLabel("IP 范围指标", { exact: true });
        await oopMetric.selectOption("equity");
        await expect(ipMetric).toHaveValue("weight");
        await oopMetric.selectOption("weight");
        const metrics = shell.getByLabel("双方摘要", { exact: true });
        const before = await metrics.innerText();
        await btn("权益桶策略").click();
        const buckets = shell.getByRole("group", {
          name: "按当前范围加权的权益桶",
        });
        await expect(buckets.getByRole("button")).toHaveCount(30);
        const nonempty = buckets.locator("button:enabled");
        const bin = nonempty.nth(Math.floor((await nonempty.count()) / 2));
        const expected = Number(
          (await bin.getAttribute("aria-label")).match(/(\d+) 手/)[1],
        );
        await bin.click();
        const scope = shell.locator(".hu-inspector");
        await expect(
          scope.getByRole("button", { name: "汇总", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        const hands = scope
          .getByRole("table", { name: "逐手汇总" })
          .locator("tbody tr");
        await expect(hands).toHaveCount(expected);
        assert.equal(await metrics.innerText(), before);
        await shot(selected + "-03b-equity-bucket");
        await shell.getByLabel("权益桶范围", { exact: true }).selectOption("1");
        await expect(
          shell.getByText("非行动方仅显示权益分布。", { exact: false }),
        ).toBeVisible();
        await shell
          .getByLabel("权益桶数量", { exact: true })
          .selectOption("15");
        await expect(buckets.getByRole("button")).toHaveCount(15);
        await shell
          .getByRole("group", { name: "详情图表" })
          .getByRole("button", { name: "权益分布", exact: true })
          .click();
        await expect(plot).toBeVisible();
        await btn("牌力对照").click();
        const strength = shell.getByRole("table", {
          name: "双方成牌占比",
          exact: true,
        });
        await expect(strength).toBeVisible();
        await strength
          .getByRole("button", { name: "查看 OOP 的三条", exact: true })
          .click();
        await expect(
          scope.getByText("OOP · 三条", { exact: true }),
        ).toBeVisible();
        await expect(
          scope.getByRole("table", { name: "逐手汇总" }),
        ).toBeVisible();
        assert.equal(await metrics.innerText(), before);
        await shot(selected + "-03c-strength");
        await shell
          .getByRole("group", { name: "详情图表" })
          .getByRole("button", { name: "权益分布", exact: true })
          .click();

        await layout();
      }
      if (["all", "editor", "visual"].includes(selected)) {
        await btn("修改局面").click();
        const ed = p.getByRole("region", { name: "研究配置面板" });
        await expect(
          ed.getByRole("heading", { name: "配置研究输入" }),
        ).toBeVisible();
        await expect(
          ed.locator('[aria-label="OOP牌类"] button:visible'),
        ).toHaveCount(169);
        const ft = await ed.locator(".study-editor-footer").boundingBox();
        assert(ft && ft.y + ft.height <= height + 1, JSON.stringify(ft));
        await layout();
        await shot(selected + "-04-editor");
        await ed.getByRole("tab", { name: "计算", exact:true }).click();
        await expect(ed.getByLabel("迭代上限", { exact: true })).toBeVisible();
        await layout();
      }
      if (selected === "ev-turn" || selected === "ev-all") {
        await btn("策略").click();
        await btn("求解起点").click();
        await expect(shell.locator(".hu-active-node header")).toContainText(
          "OOP 行动",
        );
        await expect(shell.locator(".hu-community [data-suit]")).toHaveCount(3);
        const actions = shell.locator(".hu-active-node");
        const back = actions.getByRole("button", { name: "过牌", exact: true });
        await expect(back).toBeVisible({ timeout: 30000 });
        await back.click();
        await expect(actions.locator("header")).toContainText("IP 行动");
        await back.click();
        const chance = shell.getByRole("region", { name: "合法公共牌" });
        await chance
          .getByRole("button", { name: "选择公共牌 6d", exact: true })
          .click({ timeout: 30000 });
        await expect(actions.locator("header")).toContainText("OOP 行动", {
          timeout: 30000,
        });
        const pathText = await shell.locator(".hu-path").innerText();
        assert.match(pathText, /转牌 6d/);
        await btn("EV 构成").click();
        const pick = shell.getByLabel("EV 构成河牌出张", { exact: true });
        if (selected === "ev-all") {
          const attr = shell.locator(".hu-ev-attribution");
          const table = attr.getByRole("table", {
            name: "真实终局 EV 构成",
            exact: true,
          });
          const out = attr.getByRole("alert");
          const queryLog = [];
          p.on("request", (request) => {
            if (!request.url().endsWith("/api/analysis/call")) return;
            const payload = request.postDataJSON();
            if (payload?.tool === "real_ev_attribution")
              queryLog.push(payload.input);
          });
          await btn("读取 EV 构成").click();
          await expect(out.or(table).first()).toBeVisible({ timeout: 35000 });
          console.log(
            "initial EV-all",
            width,
            (await out.count())
              ? await out.innerText()
              : await attr.getByLabel("EV 构成查询口径").innerText(),
          );
          const raised = attr.getByRole("button", {
            name: "将节点预算调到 2048",
            exact: true,
          });
          await expect(raised).toBeVisible();
          {
            await expect(table).toHaveCount(0);
            await expect(out).toContainText("未显示不完整归因");
            await btn("夜间").click();
            await shot("ev-all-budget-night");
            const callsBefore = queryLog.length;
            await raised.click();
            await expect(attr.getByLabel("EV 构成节点预算")).toHaveValue(
              "2048",
            );
            assert.equal(queryLog.length, callsBefore);
            await expect(attr.getByRole("status")).toContainText(
              "旧结果不会沿用",
            );
            await btn("读取 EV 构成").click();
            await expect(out.or(table).first()).toBeVisible({ timeout: 35000 });
            console.log(
              "raised EV-all",
              width,
              (await out.count())
                ? await out.innerText()
                : await attr.getByLabel("EV 构成查询口径").innerText(),
            );
          }
          await expect(table).toHaveCount(0);
          await expect(out).toContainText("未通过概率或 EV 守恒校验");
          assert.ok(queryLog.every((query) => query.riverCards === undefined));
          await shot("ev-all-conservation-night");
          await pick.selectOption("2c");
          await expect(attr.getByLabel("已选河牌出张")).toContainText(
            "1 / 48 张候选",
          );
          await btn("读取 EV 构成").click();
          await expect(table).toBeVisible({ timeout: 35000 });
          await expect(attr.getByLabel("EV 构成查询口径")).toContainText(
            "仅统计实际发出 2c 的分支",
          );
          await expect(out).toHaveCount(0);
          await shot("ev-all-to-one-river-night");
          await attr
            .getByRole("button", {
              name: "清空出张，回到全部终局",
              exact: true,
            })
            .click();
          await expect(pick).toHaveValue("");
          await expect(table).toHaveCount(0);
          await layout();
          await p.close();
          console.log("PASS ev-all " + width + "x" + height);
          continue;
        }
        await pick.selectOption("2c");
        await pick.selectOption("Th");
        const selectedRivers = shell.getByLabel("已选河牌出张", {
          exact: true,
        });
        await expect(
          selectedRivers.getByRole("button", { name: /^移除河牌 / }),
        ).toHaveCount(2);
        const offsets = [];
        p.on("request", (request) => {
          if (!request.url().endsWith("/api/analysis/call")) return;
          const payload = request.postDataJSON();
          if (payload?.tool === "real_ev_attribution")
            offsets.push(payload.input.offset);
        });
        await btn("读取 EV 构成").click();
        const view = shell.locator(".hu-ev-attribution");
        const table = view.getByRole("table", {
          name: "真实终局 EV 构成",
          exact: true,
        });
        const status = table.or(view.getByRole("alert"));
        await expect(status.first()).toBeVisible({ timeout: 45000 });
        if (!(await table.isVisible()))
          throw Error(await view.getByRole("alert").innerText());
        await expect(
          view.getByText(/仅统计实际发出 2c、Th 的分支/),
        ).toBeVisible();
        const row = table.locator("tbody tr").first();
        const total = Number(await row.locator("td").nth(2).innerText());
        assert.ok(Number.isFinite(total));
        const snapshot = await row.locator("td").allTextContents();
        assert.match(
          snapshot[1],
          /[1-9]/,
          "nonzero reach weight must not render as 0%",
        );
        assert.ok(offsets.length > 1, JSON.stringify(offsets));
        assert.equal(offsets[0], 0);
        assert.ok(
          offsets.every((value, i) => i === 0 || value > offsets[i - 1]),
        );
        const launch = row.getByRole("button", { name: /的归因数值/ });
        await launch.click();
        const details = view.getByRole("table", { name: /^归因数值 / });
        const probabilities = await details
          .locator("tbody td:nth-child(2)")
          .allTextContents();
        const contributions = await details
          .locator("tbody td:nth-child(3)")
          .allTextContents();
        const sum = (items) =>
          items.reduce(
            (acc, item) => acc + parseFloat(item.replace("−", "-")),
            0,
          );
        assert.ok(
          Math.abs(sum(probabilities) - 100) <= 0.2,
          probabilities.join(","),
        );
        assert.ok(
          Math.abs(sum(contributions) - total) <= 0.05,
          contributions.join(","),
        );
        await launch.click();
        for (const [name, label] of [
          ["day", "日间"],
          ["night", "夜间"],
        ]) {
          await btn(label).click();
          await expect(btn(label)).toHaveAttribute("aria-pressed", "true");
          assert.deepEqual(await row.locator("td").allTextContents(), snapshot);
          assert.equal(await shell.locator(".hu-path").innerText(), pathText);
          await shot("ev-turn-" + name + "-real-two-rivers");
          await layout();
        }
        await row.getByRole("button", { name: /^查看 / }).click();
        const inspector = shell.locator(".hu-inspector");
        await expect(inspector.getByText(/具体手牌/).first()).toBeVisible();
        assert.equal(await shell.locator(".hu-path").innerText(), pathText);
        const baseCount = await table.locator("tbody tr").count();
        const totalShownWeight = async () =>
          (
            await table.locator("tbody tr > td:nth-child(2)").allTextContents()
          ).reduce(
            (sum, value) => sum + (parseFloat(value.replace("<", "")) || 0),
            0,
          );
        const baseWeight = await totalShownWeight();
        assert.ok(baseCount > 512);
        const scope = view.locator('[aria-label="EV 构成查询口径"]');
        await expect(scope).toContainText("采用当前节点的混合策略");
        const baseRequests = offsets.length;
        await view.getByRole("button", { name: "矩阵", exact: true }).click();
        const matrix = view.locator('[aria-label="终局概率矩阵"]');
        await expect(matrix.getByRole("button")).toHaveCount(169);
        await shot("ev-turn-night-matrix");
        await matrix
          .getByRole("button", { name: "查看 AKs EV 构成", exact: true })
          .click();
        const counts = view.locator(".hu-ev-count");
        const hands = table.locator("tbody tr");
        const sameClass = await hands
          .getByRole("button", { name: /^查看 / })
          .all();
        assert.ok(sameClass.length >= 1 && sameClass.length <= 4);
        const search = view.getByRole("searchbox", { name: "搜索 EV 手牌" });
        await search.fill("Ks As");
        await expect(
          table.getByRole("button", { name: /^查看 (AsKs|KsAs)$/ }),
        ).toHaveCount(1);
        await expect(counts).toHaveText("显示 1 / " + baseCount + " 个组合");
        await shot("ev-turn-night-matrix-to-combo");
        await search.fill("As As");
        await expect(table.getByText("没有符合条件的手牌。")).toBeVisible();
        await search.fill("");
        await view
          .getByRole("button", { name: "清除 AKs 筛选", exact: true })
          .click();
        await expect(hands).toHaveCount(baseCount);
        assert.equal(
          offsets.length,
          baseRequests,
          "display filters do not requery the solver",
        );
        const budget = view.getByLabel("EV 构成节点预算", { exact: true });
        await budget.selectOption("2048");
        await expect(table).toHaveCount(0);
        await expect(view.getByRole("status")).toContainText("请重新读取");
        assert.equal(
          offsets.length,
          baseRequests,
          "changing the budget does not auto-submit",
        );
        const action = view.getByLabel("EV 构成行动", { exact: true });
        await action.selectOption({ label: "过牌" });
        await expect(table).toHaveCount(0);
        await btn("读取 EV 构成").click();
        await expect(table).toBeVisible({ timeout: 45000 });
        await expect(scope).toContainText("/2048");
        await expect(scope).toContainText("采取「过牌」");
        await expect(
          view.getByText(
            "右栏仍显示当前节点的完整范围值，不随这里的行动或河牌条件变化。",
            { exact: true },
          ),
        ).toBeVisible();
        const specific = table.getByRole("button", {
          name: /^查看 (AsKs|KsAs)$/,
        });
        await expect(specific).toHaveCount(1);
        const selectedEv = Number(
          await specific
            .locator("xpath=ancestor::tr")
            .locator("td")
            .nth(2)
            .innerText(),
        );
        const weightLabel = await specific
          .locator("xpath=ancestor::tr")
          .locator("td")
          .nth(1)
          .innerText();
        const selectedWeight = await totalShownWeight();
        assert.ok(
          selectedWeight > 0 && selectedWeight < baseWeight - 0.1,
          JSON.stringify({ selectedWeight, baseWeight, weightLabel }),
        );
        assert.ok(Number.isFinite(selectedEv));
        assert.notEqual(selectedEv, total);
        assert.equal(await shell.locator(".hu-path").innerText(), pathText);
        await shot("ev-turn-night-fixed-check");
        await view
          .getByRole("button", { name: "移除河牌 Th", exact: true })
          .click();
        await expect(table).toHaveCount(0);
        await expect(view.getByRole("status")).toContainText("旧结果不会沿用");
        await btn("求解起点").click();
        await btn("EV 构成").click();
        await expect(
          shell.getByText("当前节点不支持 EV 构成", { exact: true }),
        ).toBeVisible();
        await expect(table).toHaveCount(0);
        console.log("PASS EV matrix, exact search, budget and fixed check", {
          baseCount,
          selectedEv,
          baseWeight,
          selectedWeight,
        });
        console.log("ACTUAL EV", width, height, {
          path: pathText.replace(/\s+/g, " ").trim(),
          total,
          offsets,
          probabilities,
          contributions,
        });
      }
      if (selected === "theme" || compact) {
        const theme = async (which, mode) => {
          await btn(which).click();
          await expect(p.locator("main[data-hu-visual]")).toHaveAttribute(
            "data-hu-visual",
            mode,
          );
          await expect(btn(which)).toHaveAttribute("aria-pressed", "true");
        };
        const css = () =>
          p.evaluate(() => {
            const root = document.querySelector("main[data-hu-visual]");
            const values = getComputedStyle(root);
            const color = (name) =>
              values.getPropertyValue("--hu-" + name).trim();
            return {
              mode: root.dataset.huVisual,
              scheme: values.colorScheme,
              canvas: values.backgroundColor,
              check: color("action-check"),
              small: color("action-wager-small"),
              large: color("action-wager-large"),
              allin: color("action-allin"),
              heart: color("heart"),
              diamond: color("diamond"),
              club: color("club"),
              spade: color("spade"),
              card: getComputedStyle(
                root.querySelector(".hu-community [data-suit]"),
              ).backgroundColor,
              action: getComputedStyle(
                root.querySelector(".hu-active-node button i"),
              ).backgroundColor,
              gradient: getComputedStyle(
                root.querySelector('.hu-main-matrix button[title^="AA "]'),
              ).backgroundImage,
            };
          });
        await expect(
          shell.locator(".hu-active-node button i").first(),
        ).toBeVisible({ timeout: 30000 });
        await expect(
          shell.locator(".hu-rollup .hu-action-card b").first(),
        ).toBeVisible({ timeout: 30000 });
        const cardFacts = await shell
          .locator(".hu-rollup .hu-action-card b")
          .allTextContents();
        const settings = { day: ["日间", "day"], night: ["夜间", "matte"] };
        let day, night;
        for (const [name, [label, expected]] of Object.entries(settings)) {
          await theme(label, expected);
          await expect(
            shell.locator(".hu-main-matrix button").first(),
          ).toBeVisible({ timeout: 30000 });
          await expect(
            shell.locator(".hu-active-node button i").first(),
          ).toBeVisible({ timeout: 30000 });
          const value = await css();
          if (name === "day") day = value;
          else night = value;
          assert.equal(value.scheme, name === "day" ? "light" : "dark");
          assert.equal(
            new Set([value.heart, value.diamond, value.club, value.spade]).size,
            4,
          );
          assert.equal(
            new Set([value.check, value.small, value.large, value.allin]).size,
            4,
          );
          assert.notEqual(value.gradient, "none");
          assert.deepEqual(
            await shell
              .locator(".hu-rollup .hu-action-card b")
              .allTextContents(),
            cardFacts,
          );
          await shot("theme-" + name + "-01-strategy");
          await layout();
          const views = shell.locator("[data-hu-view]");
          await expect(views).toHaveCount(5);
          const strategyView = shell.locator('[data-hu-view="strategy"]');
          await strategyView.focus();
          await strategyView.press("ArrowRight");
          const detailsView = shell.locator('[data-hu-view="ranges"]');
          await expect(detailsView).toBeFocused();
          await expect(strategyView).toHaveAttribute("aria-pressed", "true");
          await detailsView.press("End");
          const evView = shell.locator('[data-hu-view="ev"]');
          await expect(evView).toBeFocused();
          await evView.press("Enter");
          await expect(evView).toHaveAttribute("aria-pressed", "true");
          await expect(
            shell.getByText("当前节点不支持 EV 构成", { exact: true }),
          ).toBeVisible();
          await evView.press("Home");
          await expect(strategyView).toBeFocused();
          await strategyView.press("Space");
          await expect(strategyView).toHaveAttribute("aria-pressed", "true");
          await expect(
            shell.locator(".hu-main-matrix button").first(),
          ).toBeVisible({ timeout: 30000 });
          assert.deepEqual(
            await shell
              .locator(".hu-rollup .hu-action-card b")
              .allTextContents(),
            cardFacts,
          );
          await layout();
          await btn("策略分组").click();
          await expect(
            shell.getByRole("region", { name: "策略分组工作区" }),
          ).toBeVisible();
          await shot("theme-" + name + "-02-groups");
          const groups = shell.getByRole("region", { name: "策略分组工作区" });
          await expect(shell.locator(".hu-inspector-scope")).toContainText(
            "不随中间分组缩小",
          );
          const pathText = await shell.locator(".hu-path").innerText();
          await groups
            .getByRole("button", { name: /^模式 1，占可分组范围/ })
            .click();
          const modeCells = groups
            .getByRole("button", { name: /^模式 1 · .*占该类/ })
            .filter({ visible: true });
          let pick;
          for (const cell of await modeCells.all()) {
            if (await cell.isEnabled()) {
              pick = cell;
              break;
            }
          }
          assert.ok(
            pick,
            "current fixed solution has a nonempty mode/category intersection",
          );
          await pick.click();
          await expect(groups.getByRole("status")).toContainText("模式 1 ·");
          const groupWeights = await groups
            .getByRole("complementary", { name: "当前子集行动频率" })
            .locator("b")
            .allTextContents();
          assert.ok(groupWeights.length > 0);
          assert.ok(
            Math.abs(
              groupWeights.reduce((sum, value) => sum + parseFloat(value), 0) -
                100,
            ) <= 0.3,
            groupWeights.join(","),
          );
          assert.equal(await shell.locator(".hu-path").innerText(), pathText);
          const hoverColors = await pick.evaluate((button) => {
            const row = button.closest("tr");
            return {
              actual: getComputedStyle(row).backgroundColor,
              token: getComputedStyle(row)
                .getPropertyValue("--study-raised")
                .trim(),
            };
          });
          const tokenRgb = (hex) =>
            "rgb(" +
            hex
              .slice(1)
              .match(/../g)
              .map((byte) => parseInt(byte, 16))
              .join(", ") +
            ")";
          assert.equal(
            hoverColors.actual,
            tokenRgb(hoverColors.token),
            "group hover follows color scheme",
          );
          await shot("theme-" + name + "-02b-groups-intersection");
          await btn("清除分组选择").click();
          await btn("详情").click();
          await expect(shell.locator("[data-range-plot]")).toBeVisible({
            timeout: 25000,
          });
          const rangeCells = await shell
            .locator(".hu-range-grid [data-matrix-metric] button")
            .evaluateAll((buttons) => {
              let checked = 0;
              const clipped = [];
              for (const button of buttons) {
                const box = button.getBoundingClientRect();
                for (const value of button.querySelectorAll("span, small")) {
                  const text = value.getBoundingClientRect();
                  if (!text.height || !value.textContent.trim()) continue;
                  checked++;
                  if (
                    text.top < box.top - 0.75 ||
                    text.bottom > box.bottom + 0.75 ||
                    text.left < box.left - 0.75 ||
                    text.right > box.right + 0.75
                  ) {
                    clipped.push([
                      value.textContent,
                      box.width,
                      box.height,
                      text.width,
                      text.height,
                    ]);
                  }
                }
              }
              return { checked, clipped };
            });
          assert.ok(rangeCells.checked > 338);
          assert.deepEqual(
            rangeCells.clipped.slice(0, 5),
            [],
            "range-cell labels and values fit",
          );
          await shot("theme-" + name + "-03-range");
          if (compact && width === 1024) {
            const full = btn("放大曲线");
            await expect(full).toBeInViewport();
            await full.click();
            await expect(shell.locator(".study-chart-expanded")).toBeVisible();
            const restore = btn("恢复曲线布局");
            await expect(restore).toBeInViewport();
            await expect(shell.locator(".hu-range-top")).toBeHidden();
            await expect(shell.locator("[data-range-plot]")).toBeInViewport({
              ratio: 0.75,
            });
            const controls = shell.locator(".study-chart-expanded");
            await expect(controls.getByRole("button", { name: "上一手范围组合" })).toBeInViewport();
            const point = await shell.locator("[data-range-plot]").boundingBox();
            assert.ok(point);
            await p.mouse.click(point.x + point.width * 0.72, point.y + point.height / 2);
            await expect(controls.getByRole("slider")).toHaveAttribute("aria-valuetext", /^72[.,]/);
            await shot("theme-" + name + "-03c-range-expanded");
            await restore.click();
            await layout();
          }
          const summary = shell.getByLabel("双方摘要", { exact: true });
          const fullNode = await summary.innerText();
          await btn("权益桶策略").click();
          const columns = shell
            .getByRole("group", { name: "按当前范围加权的权益桶" })
            .locator("button:enabled");
          const selectedBucket = columns.nth(
            Math.floor((await columns.count()) / 2),
          );
          const bucketCount = Number(
            (await selectedBucket.getAttribute("aria-label")).match(
              /(\d+) 手/,
            )[1],
          );
          await selectedBucket.click();
          const right = shell.locator(".hu-inspector");
          await expect(
            right.getByRole("button", { name: "汇总", exact: true }),
          ).toHaveAttribute("aria-pressed", "true");
          await expect(
            right.getByRole("table", { name: "逐手汇总" }).locator("tbody tr"),
          ).toHaveCount(bucketCount);
          assert.equal(await summary.innerText(), fullNode);
          assert.equal(await shell.locator(".hu-path").innerText(), pathText);
          await shot("theme-" + name + "-03b-range-bucket");
          await shell
            .getByRole("group", { name: "详情图表" })
            .getByRole("button", { name: "权益分布", exact: true })
            .click();
          await btn("公共牌报告").click();
          const cross = shell.getByRole("region", { name: "跨翻牌聚合报告" });
          await cross
            .getByRole("button", { name: "查找同输入的已解翻牌", exact: true })
            .click();
          await cross
            .getByRole("button", { name: "读取已选牌面（1）", exact: true })
            .click();
          await expect(cross.getByRole("status")).toContainText(
            "已核验 1 / 1",
            { timeout: 35000 },
          );
          await expect(
            cross
              .getByRole("table", { name: "跨翻牌策略表" })
              .locator("tbody tr"),
          ).toHaveCount(2);
          await shot("theme-" + name + "-05-public-report");
          await layout();
          await btn("EV 构成").click();
          await expect(
            shell.getByText(
              "终局 EV 构成只读取支持归因的转牌、河牌非终局解。",
              { exact: true },
            ),
          ).toBeVisible();
          await expect(
            shell.getByRole("table", { name: "真实终局 EV 构成" }),
          ).toHaveCount(0);
          assert.equal(await shell.locator(".hu-path").innerText(), pathText);
          await shot("theme-" + name + "-06-ev-flop-boundary");
          await layout();
          await layout();
          await btn("修改局面").click();
          await expect(
            p.getByRole("heading", { name: "配置研究输入" }),
          ).toBeVisible();
          await shot("theme-" + name + "-04-editor");
          await layout();
          await btn("返回研究工作台").click();
          await expect(shell.locator(".hu-tabs").first()).toBeVisible();
          await btn("策略").click();
        }
        for (const key of [
          "check",
          "small",
          "large",
          "allin",
          "heart",
          "diamond",
          "club",
          "spade",
          "action",
          "gradient",
          "canvas",
          "card",
        ])
          assert.notEqual(day[key], night[key], key);
        await p.reload();
        await expect(btn("夜间")).toHaveAttribute("aria-pressed", "true");
        await theme("日间", "day");
        await p.reload();
        await expect(btn("日间")).toHaveAttribute("aria-pressed", "true");
        fs.writeFileSync(
          path.join(output, `theme-palette-${width}x${height}.json`),
          JSON.stringify({ day, night }, null, 2),
        );
      }

      assert.deepEqual(errors, []);
      await p.close();
      console.log("PASS " + selected + " " + width + "x" + height);
    }
  } finally {
    await browser?.close();
    app.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
