const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path");
const { chromium, expect } = require("@playwright/test");
const root = path.resolve(__dirname, "..");
const out = path.join(root, ".artifacts", "hu-preflop-v1");
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(out, "isolated-runtime-"));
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
async function smoke() {
  const port = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("runtime unavailable")),
      15000,
    );
    server.once("exit", (c) => {
      clearTimeout(timeout);
      reject(Error("runtime exited " + c));
    });
    server.on("message", (m) => {
      if (m?.ready) {
        clearTimeout(timeout);
        resolve(m.port);
      }
    });
  });
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.RIVERLINE_CHROMIUM || undefined,
  });
  try {
    const page = await browser.newPage({
        viewport: { width: 1920, height: 912 },
      }),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const url = "http://127.0.0.1:" + port + "/solver/real";
    const title = page.getByRole("region", { name: "翻前研究工作台" });
    const source = title.getByLabel("翻前来源");
    const actions = title.locator(".hu-active-node");
    const action = (label) =>
      actions.getByRole("button", { name: label, exact: true });
    const choose = (label) => action(label).click({ timeout: 25000 });
    const snap = (name) =>
      page.screenshot({
        path: path.join(out, name + ".png"),
        animations: "disabled",
      });
    await page.goto(url);
    await expect(source).toHaveValue("hu-v1");
    await expect(
      page
        .getByText("HU 翻前参考 V1", { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      title.getByText("研究候选 · 配置未核验 · 不用于评分"),
    ).toBeVisible();
    await expect(action("加注至 2.5 bb")).toBeEnabled({ timeout: 25000 });
    await expect(
      title
        .getByRole("region", { name: "真实结果矩阵" })
        .or(title.locator('[aria-label="真实结果矩阵"]'))
        .first()
        .locator("button"),
    ).toHaveCount(169);

    const ref = await browser.newPage();
    const refFile = require("node:url").pathToFileURL(
      "C:/Users/Administrator/Downloads/Riverline-Fisher-Layout-V1/fisher-layout-v1/index.html",
    ).href;
    const shell = title.locator(".fisher-hu-workbench");
    async function geometry(width, height, top) {
      await page.setViewportSize({ width, height });
      await ref.setViewportSize({ width, height });
      await ref.goto(refFile);
      if (top) {
        await ref.locator("#orientation").click();
        await shell.getByRole("button", { name: "行动线移至顶部" }).click();
      }
      const measure = (sel) =>
        sel.map((q) => {
          const r = document.querySelector(q).getBoundingClientRect();
          return [r.width, r.y, r.bottom];
        });
      const expected = await ref.evaluate(measure, [
        "#work",
        "#path",
        "#strategy",
        "#details",
      ]);
      const actual = await page.evaluate(measure, [
        ".fisher-hu-workbench",
        ".hu-path",
        ".hu-center",
        ".hu-right",
      ]);
      for (const i of [1, 2, 3])
        assert.ok(
          Math.abs(
            actual[i][0] / actual[0][0] - expected[i][0] / expected[0][0],
          ) < 0.025,
        );
      assert.ok(actual[0][2] <= height + 2);
      if (top) {
        assert.ok(
          actual[1][2] <= actual[2][1] && actual[2][1] === actual[3][1],
        );
        await shell.getByRole("button", { name: "行动线移至左侧" }).click();
      } else
        assert.ok(
          actual[1][1] === actual[2][1] && actual[2][1] === actual[3][1],
        );
      await expect(
        shell.locator(".hu-center > .hu-tabs > :first-child"),
      ).toHaveAttribute("aria-label", "矩阵指标");
    }
    for (const [w, h] of [
      [1920, 912],
      [1280, 720],
    ])
      for (const top of [false, true]) await geometry(w, h, top);
    await ref.close();
    await page.setViewportSize({ width: 1920, height: 912 });
    await expect(
      page.locator(".study-view-tools, .study-preflop-ranges"),
    ).toHaveCount(0);
    const preflopAa = await shell
      .locator('.hu-main-matrix button[title^="AA "]')
      .evaluate((e) => e.style.getPropertyValue("--matrix-fill"));
    assert.ok(preflopAa.indexOf("--hu-action-wager-small") >= 0 && preflopAa.indexOf("--hu-action-check") > preflopAa.indexOf("--hu-action-wager-small"), preflopAa);
    await expect(shell.locator(".hu-band i").first()).toHaveAttribute(
      "title",
      "加注至 2.5 bb",
    );
    await snap("01-hu-preflop-v1-root-1920x912");
    await title.getByRole("button", { name: "详情", exact: true }).click();
    await expect(title.locator(".hu-range-top button")).toHaveCount(338, {
      timeout: 20000,
    });
    await title.getByRole("button", { name: "策略", exact: true }).click();

    await choose("加注至 2.5 bb");
    await choose("加注至 10 bb");
    await choose("加注至 24 bb");
    await choose("全下");
    await expect(action("跟注")).toBeEnabled();
    await expect(action("弃牌")).toBeEnabled();
    await expect(actions.locator("button")).toHaveCount(2);
    await snap("02-hu-preflop-v1-jam-1920x912");
    await choose("跟注");
    await expect(title.getByText(/全下跟注 · 跑完公共牌/)).toBeVisible();
    await expect(title.getByText("带入翻后研究")).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    await title.getByRole("button", { name: "翻前起点", exact: true }).click();
    await choose("Limp");
    await choose("加注至 6 bb");
    await choose("加注至 16 bb");
    await choose("加注至 29 bb");
    await choose("全下");
    await choose("弃牌");
    await expect(title.getByText(/弃牌结束/)).toBeVisible();
    await title.getByRole("button", { name: "翻前起点", exact: true }).click();
    await source.selectOption("hu-open-fold");
    await expect(action("加注至 2.5 bb")).toBeVisible({ timeout: 20000 });
    await expect(action("Limp")).toHaveCount(0);
    await expect(title.locator(".hu-rollup")).toContainText("80.7%");
    await snap("05-hu-open-fold-1280x720");
    await choose("加注至 2.5 bb");
    await choose("加注至 10 bb");
    await choose("加注至 24 bb");
    await choose("全下");
    await choose("跟注");
    await expect(title.getByText(/全下跟注 · 跑完公共牌/)).toBeVisible();
    await expect(source.locator('option[value="existing"]')).toHaveCount(0);
    await page.goto(url + "?preflop=existing");
    await expect(source).toHaveValue("existing");
    await expect(
      actions.getByRole("button", { name: /^加注至 2 bb/ }),
    ).toBeVisible({ timeout: 30000 });
    await source.selectOption("hu-v1");
    await choose("加注至 2.5 bb");
    await choose("跟注");
    const send = title.getByRole("button", { name: "带入翻后研究" });
    await expect(send).toBeDisabled();
    await title.getByRole("button", { name: "选择翻牌 第1张 选牌" }).click();
    for (const card of ["选择红桃9", "选择红桃8", "选择梅花2"])
      await page.getByRole("button", { name: card, exact: true }).click();
    await page.getByRole("button", { name: "应用选牌", exact: true }).click();
    await expect(send).toBeDisabled();
    await title.getByLabel("翻牌底池（bb）").fill("5");
    await title.getByLabel("翻牌有效后手（bb）").fill("97.5");
    await snap("03-hu-preflop-v1-handoff-1280x720");
    await send.click();
    await expect(page.getByLabel("根底池 bb", { exact: true })).toHaveValue(
      "5",
    );
    await expect(page.getByLabel("有效后手 bb", { exact: true })).toHaveValue(
      "97.5",
    );
    await expect(page.getByLabel("公共牌", { exact: true })).toHaveValue(
      "9h 8h 2c",
    );
    await expect(title).toBeHidden();
    await expect(
      page.getByRole("button", { name: "保存输入并预检", exact: true }),
    ).toBeVisible();
    await snap("04-hu-preflop-v1-postflop-input-1280x720");
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(out, "validation.json"),
      JSON.stringify(
        {
          cases: [
            "default HU V1",
            "169 hand classes",
            "open and limp jams",
            "legacy source remains available only by explicit link",
            "explicit pot/stack and board handoff",
            "no uncaught browser errors",
          ],
        },
        null,
        2,
      ),
    );
    console.log("HU V1 browser smoke passed.");
  } finally {
    await browser.close();
  }
}
smoke()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.kill());
