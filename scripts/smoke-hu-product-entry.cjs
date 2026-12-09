const assert = require("node:assert/strict");
const fs = require("node:fs");
const { fork } = require("node:child_process");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { chromium, expect } = require("@playwright/test");

const root = path.resolve(__dirname, "..");
const isolated = fs.mkdtempSync(path.join(tmpdir(), "riverline-product-"));
const child = fork(path.join(root, "runtime", "server.ts"), ["--serve"], {
  cwd: root,
  execArgv: ["--import", "tsx"],
  env: {
    ...process.env,
    RIVERLINE_PORT: "0",
    RIVERLINE_DATA: path.join(isolated, "workspace"),
    RIVERLINE_LOCAL_HU_DATA: path.join(isolated, "no-private-tables"),
  },
  stdio: ["ignore", "ignore", "inherit", "ipc"],
  windowsHide: true,
});

(async () => {
  let browser;
  try {
    const port = await new Promise((ok, fail) => {
      const timer = setTimeout(
        () => fail(Error("runtime startup timeout")),
        15000,
      );
      child.on("message", (msg) => {
        if (msg?.ready) {
          clearTimeout(timer);
          ok(msg.port);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        fail(Error("runtime exited " + code));
      });
    });
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.RIVERLINE_CHROMIUM || undefined,
    });
    const page = await browser.newPage();
    const tools = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url().endsWith("/api/analysis/call"))
        tools.push(req.postDataJSON()?.tool);
    });
    const base = "http://127.0.0.1:" + port;
    const session = await (
      await page.request.get(base + "/api/analysis/session")
    ).json();
    assert.equal(session.defaultHuPreflopSource, null);
    await page.goto(base + "/play");
    await expect(
      page.getByRole("link", { name: "研究", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("课程与示例")).toHaveCount(0);
    await page.getByRole("link", { name: "研究", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "配置研究输入" }),
    ).toBeVisible();
    for (const route of [
      "/learn",
      "/library",
      "/study/old",
      "/knowledge",
      "/legacy",
      "/solver",
    ]) {
      await page.goto(base + route);
      await expect(page).toHaveURL(base + "/solver/real");
      await expect(
        page.getByRole("heading", { name: "配置研究输入" }),
      ).toBeVisible();
    }
    await page.goto(base + "/hands?marked=1");
    await expect(page).toHaveURL(/\/solver\/real\?marked=1&records=1$/);
    assert.equal(tools.includes("real_preflop_query"), false);
    assert.equal(tools.includes("teaching_record_exposure"), false);
    assert.deepEqual(errors, []);
    console.log(
      "PASS current product without private data: play → study, retired links, hand records, no old source request",
    );
  } finally {
    if (browser) await browser.close();
    child.kill("SIGTERM");
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
