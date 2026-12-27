/** npm run build && node --import tsx tests/solver/product-appearance-browser.mts
 * Real built routes, synthetic local data, no solver or remote requests. The last
 * group isolates failures and races at the desktop adapter boundary. */
import assert from "node:assert/strict";
import { checkAppearanceContrast } from "../helpers/appearance-contrast.ts";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import { startRuntime } from "../../runtime/server.ts";
import {
  appearanceBaseline,
  compareAppearance,
} from "../helpers/appearance.ts";

const runtime = startRuntime({
  port: 0,
  serve: true,
  workspaceId: "local",
  directory: resolve(
    ".artifacts/test-runs/appearance-" + randomUUID() + "/data",
  ),
  frontendDirectory: resolve("dist"),
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const errors: string[] = [];
const key = "asksolver.ui.appearance.v2";
const button = (page: Page) => page.locator(".product-appearance-toggle");
const selection = (page: Page, id: string) =>
  page.locator('.appearance-menu [data-theme="' + id + '"]');
const theme = (page: Page, id: string) =>
  expect(page.locator("html")).toHaveAttribute("data-product-appearance", id);

async function choose(page: Page, id: string) {
  await button(page).click();
  await selection(page, id).click();
  await page.mouse.move(1, 1);
  await theme(page, id);
  await expect(page.locator(".appearance-menu")).toHaveCount(0);
}
async function series(page: Page, ids: string[]) {
  await page.mouse.move(1, 1);
  await page.evaluate(() => document.fonts.ready.then(() => null));
  // The standalone runtime has no notice endpoint. Wait for its delayed capability check.
  await expect(page.locator(".as-notice")).toHaveCount(0);
  await page.waitForTimeout(180);
  const baseline = await appearanceBaseline(page);
  try {
    for (const id of ids) {
      await choose(page, id);
      if (new URL(page.url()).pathname === "/solver/real")
        await checkAppearanceContrast(page);
      const result = await compareAppearance(baseline);
      console.log(
        new URL(page.url()).pathname,
        id,
        result.count,
        "boxes",
        result.maxPx,
        "px",
      );
    }
  } finally {
    await baseline.dispose();
  }
}

try {
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  assert(address && typeof address !== "string");
  const baseURL = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ headless: true, args: ["--disable-gpu"] });
  const open = async () => {
    const page = await browser!.newPage({
      viewport: { width: 1366, height: 768 },
      reducedMotion: "reduce",
      locale: "zh-CN",
      baseURL,
    });
    page.setDefaultTimeout(5200);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:\/\//, (route) =>
      route
        .request()
        .url()
        .startsWith(baseURL + "/")
        ? route.continue()
        : route.abort(),
    );
    return page;
  };
  const page = await open();
  await page.goto("/solver/real?new=1&huSkin=felt&huVisual=matte#step");
  await theme(page, "coral");
  assert.equal(new URL(page.url()).search, "?new=1");
  assert.equal(new URL(page.url()).hash, "#step");
  await page.locator(".product-language-select").selectOption("zh-CN");
  const picker = button(page);
  await expect(picker).toHaveCount(1);
  const visibleCells = page.locator("[data-range-cell]:visible");
  await expect(visibleCells).toHaveCount(169);
  await picker.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".appearance-preview")).toHaveCount(3);
  await expect(selection(page, "coral")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(selection(page, "obsidian")).toBeFocused();
  await theme(page, "coral");
  await page.keyboard.press("Escape");
  await theme(page, "coral");
  await expect(picker).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await theme(page, "obsidian");
  await expect(picker).toBeFocused();
  await picker.click();
  await page.mouse.click(2, 2);
  await expect(page.locator(".appearance-menu")).toHaveCount(0);
  await theme(page, "obsidian");
  const painted = page.locator("[data-range-cell][data-weighted]:visible");
  if (!(await page.getByLabel("拖动批量赋权").first().isChecked()))
    await page
      .locator("label:visible")
      .filter({ has: page.getByLabel("拖动批量赋权") })
      .click();
  const pos = async (i: number) => {
    const b = await visibleCells.nth(i).boundingBox();
    assert(b);
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  await page.mouse.move(...(await pos(0)));
  await page.mouse.down();
  await page.mouse.move(...(await pos(4)), { steps: 24 });
  await page.mouse.up();
  await expect(painted).toHaveCount(5);
  const editor = page.getByRole("textbox", { name: "作品名称", exact: true });
  await editor.fill("临时研究 · 100bb · Q high");
  await editor.evaluate((el: HTMLInputElement) => {
    el.setSelectionRange(2, 9, "backward");
    let node: HTMLElement | null = el.parentElement;
    while (
      node &&
      (node.scrollHeight <= node.clientHeight ||
        getComputedStyle(node).overflowY === "visible")
    )
      node = node.parentElement;
    if (node) node.scrollTop = 39;
  });
  const business: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/\/(analysis|compact)\/.*(?:solve|preflight|offline-|train)/.test(path))
      business.push(path);
  });
  await series(page, ["porcelain", "coral", "obsidian"]);
  await expect(editor).toBeFocused();
  assert.deepEqual(
    await editor.evaluate((el: HTMLInputElement) => [
      el.selectionStart,
      el.selectionEnd,
      el.selectionDirection,
    ]),
    [2, 9, "backward"],
  );
  assert.deepEqual(business, []);
  await expect(painted).toHaveCount(5);
  await page.getByRole("button", { name: "撤销范围编辑", exact: true }).click();
  await expect(painted).toHaveCount(0);
  await choose(page, "porcelain");
  await page.getByRole("button", { name: "重做范围编辑", exact: true }).click();
  await expect(painted).toHaveCount(5);
  // The assistant is a portal above the page. An open header flyout must
  // still accept pointer input where its options overlap the assistant.
  if (await page.locator("#rl-research-assistant").count()) {
    const assistant = page.locator(".rl-tutor-panel");
    await page.locator(".rl-tutor-launch").click();
    await expect(assistant).toBeVisible();
    await choose(page, "obsidian");
    await expect(assistant).toBeVisible();
    await choose(page, "porcelain");
    await expect(assistant).toBeVisible();
    console.log("compact assistant kept open through two overlapping choices");
  }
  await page.goto("/ranges");
  await theme(page, "porcelain");
  await expect(visibleCells).toHaveCount(169);
  await series(page, ["obsidian", "coral", "porcelain"]);
  await page.goto("/play");
  await page.setViewportSize({ width: 900, height: 820 });
  await page.locator(".product-language-select").selectOption("en");
  await expect(picker).toHaveAccessibleName(/Appearance/);
  await series(page, ["coral", "obsidian", "porcelain"]);
  assert.equal(
    await page.evaluate((k) => localStorage.getItem(k), key),
    "porcelain",
  );
  await page.close();

  for (const scenario of [
    "late",
    "backup",
    "offline",
    "failed",
    "malformed",
    "wrong-ack",
  ]) {
    const p = await open();
    await p.route("**/play", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replace(
          "<head>",
          '<head><script src="/host.js"></script>',
        ),
      });
    });
    await p.route("**/host.js", (r) =>
      r.fulfill({ body: "", contentType: "application/javascript" }),
    );
    const writes: string[] = [];
    let release!: () => void;
    const blocked = new Promise<void>((r) => (release = r));
    await p.route("**/_host/desktop", async (r) => {
      const { op, id } = r.request().postDataJSON();
      if (op === "theme") {
        if (scenario === "late") await blocked;
        const mode = ["backup", "offline"].includes(scenario)
          ? scenario
          : "ready";
        return r.fulfill({
          json: {
            mode,
            theme: scenario === "malformed" ? "silver" : "obsidian",
          },
        });
      }
      if (op !== "set-theme") return r.fulfill({ status: 503 });
      writes.push(id);
      if (scenario === "failed" || scenario === "offline")
        return r.fulfill({ status: 409 });
      return r.fulfill({
        json: { mode: "ready", theme: scenario === "wrong-ack" ? "coral" : id },
      });
    });
    await p.goto("/play");
    const initial = ["late", "offline", "malformed"].includes(scenario)
      ? "coral"
      : "obsidian";
    await theme(p, initial);
    await choose(p, "porcelain");
    release();
    await p.waitForTimeout(120);
    await theme(p, "porcelain");
    if (["backup", "failed", "wrong-ack", "offline"].includes(scenario))
      await expect(button(p)).toHaveAttribute("data-temporary", "true");
    else await expect(p.locator(".appearance-status")).toHaveText("");
    assert.deepEqual(writes, scenario === "backup" ? [] : ["porcelain"]);
    assert.equal(await p.evaluate((k) => localStorage.getItem(k), key), null);
    await p.close();
    console.log("desktop boundary", scenario, "passed");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await runtime.close();
}
