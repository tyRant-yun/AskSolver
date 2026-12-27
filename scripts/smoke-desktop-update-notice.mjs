// Render the shipped web UI against an isolated local runtime. Only the WebView2 update transport is doubled.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { chromium, expect } from "@playwright/test";

const data = await mkdtemp(join(tmpdir(), "asksolver-notice-"));
const output = process.env.ASKSOLVER_NOTICE_SCREENSHOTS;
if (output) await mkdir(output, { recursive: true });
const runtime = fork(resolve("runtime/server.ts"), ["--serve"], {
  execArgv: ["--import", "tsx"],
  stdio: ["ignore", "ignore", "inherit", "ipc"],
  windowsHide: true,
  env: {
    ...process.env,
    RIVERLINE_PORT: "0",
    RIVERLINE_DATA: data,
    RIVERLINE_LOCAL_HU_DATA: join(data, "no-private-tables"),
  },
});
let browser;
try {
  const port = await new Promise((ok, fail) => {
    const timer = setTimeout(
      () => fail(Error("Runtime startup timeout")),
      20000,
    );
    runtime.on("message", (m) => {
      if (m.ready) {
        clearTimeout(timer);
        ok(m.port);
      }
    });
    runtime.once("exit", (c) => {
      clearTimeout(timer);
      fail(Error("Runtime exited " + c));
    });
  });
  browser = await chromium.launch({
    executablePath: process.env.RIVERLINE_CHROMIUM,
    headless: true,
  });
  const base = "http://127.0.0.1:" + port;
  const visit = async (night, viewport) => {
    const page = await browser.newPage({ viewport });
    await page.addInitScript((isNight) => {
      localStorage.setItem("asksolver.ui.appearance.v2", isNight ? "obsidian" : "coral");
      const target = new EventTarget();
      window.riverlineUpdates = true;
      window.updateCommands = [];
      window.offerMessage = (data) =>
        target.dispatchEvent(
          new MessageEvent("message", { data: "update:" + data }),
        );
      Object.defineProperty(window.chrome, "webview", {
        value: {
          addEventListener: target.addEventListener.bind(target),
          removeEventListener: target.removeEventListener.bind(target),
          postMessage: (message) => window.updateCommands.push(message),
        },
      });
    }, night);
    await page.goto(base + "/solver/real");
    await expect(page.locator("main")).toBeVisible();
    await page.waitForFunction(
      () =>
        !!document.querySelector(
          ".study-editor.input-design [role=tabpanel]",
        ) && window.updateCommands.includes("riverline-ready"),
    );
    return page;
  };
  const push = (page, value) =>
    page.evaluate(
      (v) =>
        window.offerMessage(
          typeof v === "string" ? v : "offer2:" + JSON.stringify(v),
        ),
      value,
    );
  const fixture = {
    version: "v0.3.5",
    kind: "delta",
    bytes: 1510000,
    notes: "旧接口内容",
    changes: [
      "新增：支持研究中的新操作",
      "修复：更新提示不会干扰编辑",
      "体验：切换主题时布局更协调",
      "性能：减少读回耗时",
      "另一个用户可见的功能说明",
      "<img src=x onerror=alert(1)>",
      "https://example.com",
    ],
    seen: false,
  };
  for (const [mode, size] of [
    ["day", { width: 1440, height: 900 }],
    ["night", { width: 1024, height: 768 }],
  ]) {
    const page = await visit(mode === "night", size);
    const before = await page.evaluate(() => document.activeElement.tagName);
    await push(page, fixture);
    const dialog = page.getByRole("dialog", { name: /发现新版本/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".as-update-changelog li")).toHaveCount(5);
    await expect(
      dialog.getByRole("heading", { name: "本次更新" }),
    ).toBeVisible();
    await expect(dialog.getByText("减少读回耗时")).toBeVisible();
    await expect(
      dialog.locator(".as-update-changelog img, .as-update-changelog a"),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("button", { name: "立即更新" }),
    ).toBeVisible();
    await expect(dialog.getByText("增量包 · 1.44 MiB")).toBeVisible();
    assert.equal(
      await page.evaluate(() => document.activeElement.tagName),
      before,
    );
    const box = await dialog.boundingBox();
    assert(
      Math.abs(box.x + box.width / 2 - size.width / 2) < 2 &&
        Math.abs(box.y + box.height / 2 - size.height / 2) < 2,
    );
    if (output)
      await page.screenshot({
        path: join(output, mode + ".png"),
        animations: "disabled",
      });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await push(page, fixture);
    await expect(dialog).toHaveCount(0);
    const entry = page.getByRole("button", { name: "更新 v0.3.5" });
    await entry.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "稍后" }).click();
    await expect(entry).toBeFocused();
    if (output && mode === "day")
      await page.screenshot({
        path: join(output, "dismissed.png"),
        animations: "disabled",
      });
    await entry.click();
    await dialog.getByRole("button", { name: "立即更新" }).click();
    assert.equal(
      await page.evaluate(
        () => window.updateCommands.filter((c) => c === "download").length,
      ),
      1,
    );
    await push(page, "clear-offer");
    await push(page, "更新已就绪，下次启动时生效。");
    await expect(entry).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "下次启动" }),
    ).toBeVisible();
    await page.close();
  }
  const page = await visit(false, { width: 1280, height: 800 });
  await push(page, { ...fixture, seen: true });
  await expect(page.getByRole("dialog", { name: /发现新版本/ })).toHaveCount(0);
  const field = page
    .locator(
      "main input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([disabled])",
    )
    .first();
  await field.focus();
  await push(page, { ...fixture, version: "v0.3.6" });
  await expect(field).toBeFocused();
  await expect(page.getByRole("dialog", { name: /发现新版本/ })).toHaveCount(0);
  await field.blur();
  await page
    .locator("main")
    .evaluate((e) => e.setAttribute("data-solve-active", "true"));
  await push(page, { ...fixture, version: "v0.3.7" });
  await expect(page.getByRole("dialog", { name: /发现新版本/ })).toHaveCount(0);
  await page.locator("details.study-secondary > summary").first().click();
  await page.getByRole("button", { name: "检查更新" }).first().click();
  assert(await page.evaluate(() => window.updateCommands.includes("check")));
  await push(page, {
    ...fixture,
    version: "v0.3.7",
    kind: "full",
    bytes: 63596134,
    manual: true,
  });
  await expect(page.getByText("完整包 · 60.65 MiB")).toBeVisible();
  await page.keyboard.press("Escape");
  await push(page, {
    version: "v0.3.8",
    manual: true,
    changes: ["<img src=x onerror=alert(1)>", "[invalid](https://example.com)"],
  });
  await expect(page.getByText("暂未提供本版更新说明。")).toBeVisible();
  await expect(page.locator(".as-update-changelog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await push(page, {
    version: "v0.3.9",
    manual: true,
    notes: "旧版本提供的一条说明",
  });
  await expect(page.getByText("旧版本提供的一条说明")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await push(page, "clear-offer");
  await push(page, "没有可用更新。");
  await expect(
    page.getByRole("status").filter({ hasText: "没有可用更新" }),
  ).toBeVisible();
  // Exercise the actual anchor in Edge; intercept the exact external URL instead of contacting the site.
  const official = "https://tyrant-yun.github.io/AskSolver/";
  await page.context().route(official, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<title>Controlled website</title>",
    }),
  );
  const brand = page.locator(".product-brand");
  await expect(brand).toHaveAttribute("href", official);
  const urlBefore = page.url();
  const nameInput = page
    .locator("main input[type=text]:visible, main input:not([type]):visible")
    .first();
  await nameInput.fill("未保存的研究");
  const opened = page.waitForEvent("popup");
  await brand.click();
  const site = await opened;
  await site.waitForLoadState();
  assert.equal(site.url(), official);
  assert.equal(await site.evaluate(() => window.opener === null), true);
  assert.equal(page.url(), urlBefore);
  await expect(nameInput).toHaveValue("未保存的研究");
  await site.close();
  await page.close();
  console.log(
    "PASS: rendered offer, 2 sizes/themes, focus, defer, reopen, same-version, busy, editing, manual quote and next-launch staging feedback (no real transfer)",
  );
} finally {
  await browser?.close();
  if (runtime.exitCode === null) {
    const exit = new Promise((ok) => runtime.once("exit", ok));
    runtime.kill();
    await exit;
  }
  await rm(data, { recursive: true, force: true });
}
