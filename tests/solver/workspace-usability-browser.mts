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
  assert.deepEqual(faults, []);
} finally {
  await browser?.close();
  await runtime.close();
}
