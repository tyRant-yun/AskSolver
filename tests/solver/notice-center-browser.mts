import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { startRuntime } from "../../runtime/server.ts";
import type { NoticeFeed } from "../../contracts/notices.ts";

const output = process.argv[2] && resolve(process.argv[2]);
if (!output) throw Error("Provide fresh screenshot directory");
await mkdir(output);
const directory = await mkdtemp(join(tmpdir(), "asksolver-notice-browser-"));
const key = generateKeyPairSync("rsa", { modulusLength: 3072 });
const publicKey = key.publicKey
  .export({ type: "spki", format: "pem" })
  .toString();
const now = Date.now();
const stamp = (ms: number) =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const feed: NoticeFeed = {
  protocol: "asksolver.notice/1",
  generation: 1,
  issuedAt: stamp(now - 1000),
  validUntil: stamp(now + 3600_000),
  notices: [
    {
      id: "fixture-issue",
      revision: 1,
      category: "compatibility",
      severity: "important",
      status: "active",
      platforms: ["win32"],
      channels: ["stable"],
      minVersion: "0.3.6",
      maxVersion: "0.3.6",
      publishedAt: stamp(now - 1000),
      expiresAt: stamp(now + 3600_000),
      text: {
        en: {
          title: "Fixture: archive verification",
          summary: "A simulated advisory. Your running task stays untouched.",
        },
        "zh-CN": {
          title: "验收样例：归档校验",
          summary: "仅用于隔离环境的公告。正在运行的任务不受影响。",
        },
      },
    },
  ],
};
function wire() {
  const bytes = Buffer.from(JSON.stringify(feed));
  return JSON.stringify({
    keyId: "fixture",
    payload: bytes.toString("base64"),
    signature: sign(
      "RSA-SHA256",
      Buffer.concat([Buffer.from("asksolver.notice/1\nfixture\n"), bytes]),
      key.privateKey,
    ).toString("base64"),
  });
}
let requests = 0;
const fixture = createServer((req, res) => {
  requests++;
  assert.equal(req.url, "/feed");
  res.writeHead(200, { "Content-Type": "application/json", ETag: '"fixture"' });
  res.end(wire());
});
await new Promise<void>((resolve) => fixture.listen(0, "127.0.0.1", resolve));
const endpoint =
  "http://127.0.0.1:" + (fixture.address() as { port: number }).port + "/feed";
const runtime = startRuntime({
  port: 0,
  serve: true,
  frontendDirectory: resolve("dist"),
  directory,
  workspaceId: "notice-browser-fixture",
  desktopUiCulture: "zh-CN",
  noticeOptions: {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys: { fixture: publicKey },
    transport: async (etag, signal) => {
      const response = await fetch(endpoint, {
        signal,
        redirect: "error",
        headers: etag ? { "If-None-Match": etag } : {},
      });
      return {
        status: 200,
        wire: await response.text(),
        etag: response.headers.get("etag") ?? undefined,
      };
    },
  },
});
if (!runtime.server.listening)
  await new Promise<void>((resolve) =>
    runtime.server.once("listening", resolve),
  );
const base =
  "http://127.0.0.1:" + (runtime.server.address() as { port: number }).port;
const exe = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(existsSync);
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  browser = await chromium.launch({ headless: true, executablePath: exe });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/solver/real");
  const bell = page.locator(".as-notice-trigger");
  await bell.waitFor();
  const auth = await page.evaluate(async () => {
    const r = await fetch("/api/product/notices/v1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"op":"refresh"}',
    });
    return r.status;
  });
  assert.equal(auth, 403);
  // Mark the actual workspace busy, without starting any solver job. Test only
  // announcement arrival/focus behavior, not real GPU computation.
  const select = page.locator(".product-language-select");
  await select.focus();
  await page
    .locator(".product-workspace")
    .evaluate((el) => el.setAttribute("data-solve-active", "true"));
  await bell.locator(".as-notice-count").waitFor({ timeout: 20000 });
  assert.equal(
    await select.evaluate((el) => document.activeElement === el),
    true,
  );
  assert.equal(await page.locator(".as-notice-panel").count(), 0);
  await page.screenshot({ path: join(output, "busy-zh.png") });
  await bell.click();
  await page.getByText("验收样例：归档校验", { exact: true }).waitFor();
  assert.equal(
    await page.locator(".as-notice-panel").getByRole("dialog").count(),
    0,
  );
  await page.screenshot({ path: join(output, "notice-zh.png") });
  await select.selectOption("en");
  await page
    .getByText("Fixture: archive verification", { exact: true })
    .waitFor();
  await page.screenshot({ path: join(output, "notice-en.png") });
  // Synthetic revocation response: keep no previously authorized display after a 403.
  await page.route("**/api/product/notices/v1", (route) =>
    route.fulfill({ status: 403, body: "{}" }),
  );
  await bell.click();
  await bell.waitFor({ state: "detached" });
  await page.unroute("**/api/product/notices/v1");
  await page.reload();
  await bell.click();
  await page
    .getByText("Fixture: archive verification", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Mark read", exact: true }).click();
  await bell.locator(".as-notice-count").waitFor({ state: "detached" });
  await page.getByRole("checkbox", { name: "Automatic announcements" }).click();
  await page.getByText("Announcements off", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Automatic announcements" })
      .isChecked(),
    false,
  );
  assert.equal(
    await page
      .getByText("Fixture: archive verification", { exact: true })
      .count(),
    0,
  );
  const before = requests;
  await page.reload();
  await bell.click();
  await page.getByText("Announcements off", { exact: true }).waitFor();
  assert.equal(requests, before);
  await page.setViewportSize({ width: 520, height: 800 });
  await page.screenshot({ path: join(output, "notice-narrow-disabled.png") });
  const extent = await page.locator(".as-notice-panel").boundingBox();
  assert.ok(extent && extent.x >= 0 && extent.x + extent.width <= 520);
  assert.equal(errors.length, 0);
  // A second genuine workbench runtime proves broken remote state cannot lock
  // local receipt interaction. The terminal receipt is an isolated synthetic
  // fixture in this runtime only; no training or private user state is touched.
  const damagedDirectory = await mkdtemp(
    join(tmpdir(), "asksolver-notice-damaged-"),
  );
  await writeFile(
    join(damagedDirectory, "notices.v1.json"),
    JSON.stringify({
      schema: "asksolver.notices.local/1",
      enabled: true,
      wire: "invalid-signature",
      acceptedAt: now,
      etag: null,
      read: {},
      localRead: [],
    }),
  );
  const damaged = startRuntime({
    port: 0,
    serve: true,
    frontendDirectory: resolve("dist"),
    directory: damagedDirectory,
    workspaceId: "notice-broken-fixture",
    desktopUiCulture: "en",
    noticeOptions: {
      version: "0.3.6",
      platform: "win32",
      channel: "stable",
      keys: { fixture: publicKey },
      transport: async () => {
        requests++;
        throw Error("must not fetch without trusted floor");
      },
    },
  });
  try {
    if (!damaged.server.listening)
      await new Promise<void>((resolve) =>
        damaged.server.once("listening", resolve),
      );
    const ref = {
      id: "synthetic-terminal-receipt",
      kind: "real-job",
      version: 1,
      contentHash: "0".repeat(64),
    };
    damaged.service.state.real = {
      contract: "riverline-real-analysis/1",
      cases: {},
      specs: {},
      solutions: {},
      jobs: {
        [ref.id]: {
          ref,
          spec: ref,
          attempt: 1,
          status: "failed",
          events: [{ status: "failed", at: new Date(now).toISOString() }],
          iterations: 0,
          exploitabilityBb: null,
        },
      },
    };
    const damagedPage = await browser.newPage({
      viewport: { width: 1366, height: 768 },
    });
    damagedPage.on("pageerror", (e) => errors.push(e.message));
    await damagedPage.goto(
      "http://127.0.0.1:" +
        (damaged.server.address() as { port: number }).port +
        "/play",
    );
    const damagedBell = damagedPage.locator(".as-notice-trigger");
    await damagedBell.click();
    await damagedPage
      .getByText(
        "Announcement history cannot be verified. Remote checks paused; local tasks are unaffected.",
        { exact: true },
      )
      .waitFor();
    await damagedPage.getByText("Solver · Failed", { exact: true }).waitFor();
    await damagedPage.screenshot({
      path: join(output, "damaged-remote-local-receipt.png"),
    });
    await damagedPage
      .getByRole("button", { name: "Mark read", exact: true })
      .click();
    await damagedBell
      .locator(".as-notice-count")
      .waitFor({ state: "detached" });
    await damagedPage
      .getByRole("checkbox", { name: "Automatic announcements" })
      .click();
    await damagedPage.getByText("Announcements off", { exact: true }).waitFor();
    await damagedPage.reload();
    await damagedBell.click();
    await damagedPage.getByText("Announcements off", { exact: true }).waitFor();
    await damagedPage.getByText("Solver · Failed", { exact: true }).waitFor();
    assert.equal(
      await damagedPage
        .getByRole("button", { name: "Mark read", exact: true })
        .count(),
      0,
    );
    assert.equal(requests, before);
    await damagedPage.screenshot({
      path: join(output, "damaged-remote-opt-out.png"),
    });
    await damagedPage.close();
  } finally {
    await damaged.close();
    await rm(damagedDirectory, { recursive: true, force: true });
  }
  assert.equal(errors.length, 0);
  console.log(
    JSON.stringify({
      status: "PASS",
      requests,
      output,
      errors,
      auth,
      busy: "synthetic busy marker plus real page focus",
      renderer:
        "real ProductShell served by isolated startRuntime; no native host or GPU solve",
    }),
  );
} finally {
  await browser?.close();
  await runtime.close();
  await new Promise<void>((resolve) => fixture.close(() => resolve()));
  await rm(directory, { recursive: true, force: true });
}
