/**
 * VITE_COMPACT_TRIAL=1 npm run build
 * node --import tsx tests/solver/workspace-usability-browser.mts
 * Exercise the built UI through real inputs. Only the local catalogue is synthetic.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import { startRuntime } from "../../runtime/server.ts";

const shots = process.env.UI_SHOTS;
const runtime = startRuntime({
  port: 0,
  serve: true,
  workspaceId: "local",
  directory: resolve(".artifacts/test-runs/usability-" + randomUUID()),
  frontendDirectory: resolve(process.env.UI_FRONTEND || "dist"),
});
const faults: string[] = [];
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const screen = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function shot(page: Page, id: string) {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.mouse.move(1, 1);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: resolve(shots, id + ".png"),
    animations: "disabled",
  });
}
async function single(page: Page) {
  assert.equal(
    await page.locator("dialog[open]").count(),
    1,
    "Only one native dialog may stay open",
  );
  assert.equal(
    await page.getByRole("dialog").count(),
    1,
    "Only one accessible dialog",
  );
}
const study = "/solver/real?new=1";
const key = "c".repeat(64);
async function catalog(page: Page, pending?: Promise<void>) {
  const mutations: string[] = [];
  await page.route("**/api/compact", async (route) => {
    const body = route.request().postDataJSON();
    if (
      body.action === "frozen-sources" ||
      body.action === "publication-recovery"
    )
      return route.fulfill({
        json: body.action === "frozen-sources" ? [] : null,
      });
    if (body.action !== "list") {
      if (["trash", "restore", "rename", "export"].includes(body.action))
        mutations.push(body.action);
      return route.fallback();
    }
    await pending;
    return route.fulfill({
      json: {
        home: "synthetic",
        threads: 1,
        entries: Array.from({ length: 10 }, (_, i) => ({
          created: "2026-06-01T04:00:00Z",
          available: i !== 1,
          title: "Review " + (i + 1),
          path: i === 0 ? "1.2.1" : undefined,
          receipt: {
            board: ["Ac", "9h", "7d", "4s", "2c"],
            source: "CPU",
            mode: "full",
            manifestSha256: i ? String(i).repeat(64) : key,
            rounds: 10,
            archiveBytes: 23055,
            nodes: 39,
            pot: 1000,
            targetMet: false,
            halfCbb: 6,
          },
        })),
      },
    });
  });
  await page.goto(study);
  await button(page, "打开研究").first().click();
  await expect(screen(page, "打开研究面板")).toBeVisible();
  return mutations;
}

try {
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  assert(address && typeof address !== "string");
  const baseURL = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ headless: true, args: ["--disable-gpu"] });
  async function check(id: string, test: (page: Page) => Promise<void>) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) return;
    const page = await browser!.newPage({
      baseURL,
      viewport: { width: 1366, height: 768 },
      locale: "zh-CN",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(3500);
    page.on("pageerror", (e) => faults.push(id + " " + e.message));
    await page.route(/^https?:\/\//, (r) =>
      r
        .request()
        .url()
        .startsWith(baseURL + "/")
        ? r.continue()
        : r.abort(),
    );
    try {
      await test(page);
      console.log("PASS", id);
    } catch (error) {
      const message = String(error).slice(0, 540);
      console.error("FAIL", id, message);
      faults.push(id);
      await shot(page, id + "-failure");
    } finally {
      await page.close();
    }
  }
  for (const [id, entry, title] of [
    ["joint", /^联合编辑/, "联合行动"],
    ["analysis", /^范围分析/, "范围分析"],
    ["versions", /^版本对比/, "版本与模板"],
  ] as const) {
    await check(id, async (page) => {
      await page.goto("/ranges");
      await button(page, "场景与收藏").first().click();
      const scene = screen(page, "双方范围场景");
      await expect(scene).toBeVisible();
      await scene.getByLabel("场景公牌").fill("Ac 9h 7d");
      const launch = scene.getByRole("button", { name: entry }).first();
      const before = await scene.boundingBox();
      const host = await scene.elementHandle();
      await launch.click();
      const view = screen(page, title);
      await expect(view).toBeVisible();
      await shot(page, id);
      await single(page);
      assert(
        await host!.evaluate(
          (d) => d === document.querySelector("dialog[open]"),
        ),
        "preserve the host dialog",
      );
      assert.deepEqual(await view.boundingBox(), before);
      await page.keyboard.press("Escape");
      await expect(scene).toBeVisible();
      await expect(launch).toBeFocused();
      await expect(scene.getByLabel("场景公牌")).toHaveValue("Ac 9h 7d");
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    });
  }
  await check("compare-row", async (page) => {
    await page.goto("/ranges");
    await button(page, "场景与收藏").first().click();
    await button(page, "版本对比").click();
    const view = screen(page, "版本与模板");
    const row = view
      .getByRole("row")
      .filter({ has: page.getByRole("button", { name: /^(展开|收起) AA$/ }) });
    await expect(row).toHaveCount(1);
    const cell = row.locator("td").first();
    await cell.click();
    assert.equal(
      await row.getByRole("button").getAttribute("aria-expanded"),
      "true",
    );
    assert.equal(
      await view.locator("tbody td").getByText("基准", { exact: true }).count(),
      0,
    );
    await row.getByRole("button").press("Enter");
    await expect(row.getByRole("button")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
  for (const [id, name, title] of [
    ["guide", "使用指南", "AskSolver 使用指南"],
    ["access", "外部 AI 接入（MCP）", "外部 AI 接入（MCP）"],
  ])
    await check(id, async (page) => {
      await catalog(page);
      const drawer = screen(page, "打开研究面板");
      const search = drawer.getByRole("searchbox");
      await search.fill("Review");
      await expect(drawer.getByText("Review 1", { exact: true })).toBeVisible();
      const launch = button(page, name);
      await launch.click();
      await expect(screen(page, title)).toBeVisible();
      if (id === "guide") {
        await expect(
          screen(page, title).getByRole("heading").first(),
        ).toBeVisible();
        assert(
          !/入门解库|研究模板/.test(await screen(page, title).innerText()),
        );
      }
      await shot(page, id);
      await single(page);
      await page.keyboard.press("Escape");
      await expect(launch).toBeFocused();
      await expect(search).toHaveValue("Review");
      await single(page);
    });
  await check("loading", async (page) => {
    let release!: () => void;
    const promise = new Promise<void>((done) => {
      release = done;
    });
    try {
      await catalog(page, promise);
      const shelf = page.locator(".study-files");
      await expect(shelf).toBeVisible();
      await shot(page, "loading");
      const search = shelf.getByRole("searchbox");
      const initial = await search.boundingBox();
      assert.equal(
        await shelf.getAttribute("aria-busy"),
        "true",
        "Catalogue is still loading",
      );
      assert(
        !/暂无研究|未找到匹配的研究|0 份/.test(await shelf.innerText()),
        "Never advertise empty results while reading",
      );
      release();
      await expect(shelf.getByText("Review 1", { exact: true })).toBeVisible();
      await expect(shelf).not.toHaveAttribute("aria-busy", "true");
      assert.deepEqual(
        await search.boundingBox(),
        initial,
        "Loading must not resize search",
      );
    } finally {
      release();
    }
  });
  await check("saved-loading", async (page) => {
    let release!: () => void;
    const pending = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/api/analysis/call", async (r) => {
      const name = r.request().postDataJSON().tool;
      if (name === "real_study_list" || name === "real_range_presets")
        await pending;
      await r.fallback();
    });
    try {
      await catalog(page);
      await page.getByRole("tab", { name: "我的研究 / 范围" }).click();
      const drawer = screen(page, "打开研究面板");
      assert(
        !/还没有保存的研究|还没有范围预设/.test(await drawer.innerText()),
        "Saved work should not flash empty",
      );
      await expect(
        drawer.getByRole("status", { name: "读取中" }).first(),
      ).toBeVisible();
      release();
      await expect(drawer.getByText("还没有范围预设。")).toBeVisible();
    } finally {
      release();
    }
  });
  await check("failed-loading", async (page) => {
    let failed = true;
    await page.route("**/api/compact", async (route) => {
      if (route.request().postDataJSON().action !== "list")
        return route.fallback();
      if (failed)
        return route.fulfill({
          status: 503,
          json: { ok: false, message: "Test read failure" },
        });
      return route.fulfill({
        json: { home: "synthetic", threads: 1, entries: [] },
      });
    });
    await page.goto(study);
    await button(page, "打开研究").first().click();
    const drawer = screen(page, "打开研究面板");
    await expect(drawer.getByText(/Test read failure/)).toBeVisible();
    await expect(drawer.getByText("暂无研究")).not.toBeVisible();
    failed = false;
    await button(page, "重试读取").click();
    await expect(drawer.getByText("暂无研究")).toBeVisible();
    await expect(drawer.getByText(/Test read failure/)).not.toBeVisible();
  });
  await check("library", async (page) => {
    const mutations = await catalog(page);
    const drawer = screen(page, "打开研究面板");
    const entry = drawer
      .getByRole("article")
      .filter({ has: page.getByText("Review 1", { exact: true }) })
      .first();
    const title = entry.getByText("Review 1", { exact: true });
    await expect(title).toBeVisible();
    await shot(page, "library");
    await expect(
      entry.getByRole("button", { name: "移到回收站" }),
    ).not.toBeVisible();
    const more = entry.getByRole("button", { name: /更多/ });
    await more.click();
    await shot(page, "library-actions");
    await page.keyboard.press("ArrowDown");
    await expect(entry.getByRole("button", { name: "重命名" })).toBeFocused({
      timeout: 500,
    });
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await single(page);
    await more.click();
    await entry.getByText("重命名", { exact: true }).click();
    await expect(entry.getByLabel("新名称")).toHaveValue("Review 1");
    await expect(entry.getByLabel("新名称")).toBeFocused();
    await shot(page, "renaming");
    await entry.getByText("取消", { exact: true }).click();
    await expect(more).toBeFocused({ timeout: 500 });
    assert.deepEqual(mutations, []);
    assert.equal(new URL(page.url()).search, "?new=1");
    const absent = drawer
      .getByRole("article")
      .filter({ has: page.getByText("Review 2", { exact: true }) })
      .first();
    await absent.getByText("Review 2", { exact: true }).click();
    await expect(drawer).toBeVisible();
    const last = drawer
      .getByRole("article")
      .filter({ has: page.getByText("Review 10", { exact: true }) })
      .first();
    const lastMenu = last.getByRole("button", { name: /更多/ });
    await lastMenu.click();
    await expect(
      last.getByRole("button", { name: "移到回收站" }),
    ).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(lastMenu).toBeFocused();
    await drawer.getByRole("searchbox").fill("Review 1");
    await expect(last).toBeVisible();
    await expect(absent).not.toBeVisible();
    await expect(entry.getByRole("link", { name: "继续上次" })).toHaveAttribute(
      "href",
      /offlinePath=1\.2\.1/,
    );
    await title.click();
    await expect(page).toHaveURL(new RegExp("offlineStudy=study-" + key + "$"));
  });
  assert.deepEqual(faults, []);
} finally {
  await browser?.close();
  await runtime.close();
}
