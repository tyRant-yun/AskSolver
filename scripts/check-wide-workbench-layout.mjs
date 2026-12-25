// Real existing full-tree archive, in an isolated catalog. No training or model calls.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { chromium, expect } from "@playwright/test";
const [config, study, payload, output] = process.argv.slice(2);
if (
  !config ||
  !/^study-[0-9a-f]{64}$/.test(study ?? "") ||
  !payload ||
  !output
) {
  throw Error(
    "Usage: node scripts/check-wide-workbench-layout.mjs <isolated-launch.json> <study-archive-id> <trusted-isolated-payload> <evidence-dir>",
  );
}
const out = resolve(output),
  root = resolve(payload);
mkdirSync(out, { recursive: true });
const run = join(out, "runtime-" + randomUUID());
mkdirSync(run);
const ready = join(run, "port.txt");
const server = spawn(
  process.execPath,
  [
    "server.mjs",
    "--independent-product-config",
    resolve(config),
    "--desktop-ready-file",
    ready,
  ],
  { cwd: root, windowsHide: true, stdio: ["pipe", "ignore", "inherit"] },
);
for (let i = 0; i < 200 && !existsSync(ready); i++) {
  if (server.exitCode !== null) throw Error("Local runtime exited");
  await sleep(100);
}
if (!existsSync(ready)) {
  server.kill();
  throw Error("Local runtime did not become ready");
}
const target =
  "http://127.0.0.1:" +
  readFileSync(ready, "utf8").trim() +
  "/solver/real?offlineProfile=solutions&offlineStudy=" +
  study;
let browser;
const errors = [],
  records = [],
  unexpectedJobs = [];
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1032 },
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (request) => {
    if (request.method() !== "POST" || !request.url().includes("/api/")) return;
    try {
      const { action, tool } = request.postDataJSON() ?? {};
      if (
        ["plan", "run"].includes(action) ||
        /(?:solve_start|model_call)$/.test(tool ?? "")
      )
        unexpectedJobs.push({ action, tool });
    } catch {}
  });
  await page.goto(target);
  const matrix = page.locator('[data-matrix-role="strategy"]:visible').first();
  await expect(matrix.locator(":scope > button")).toHaveCount(169, {
    timeout: 30000,
  });
  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        '[data-matrix-role="strategy"] button [style*="linear-gradient"]',
      ).length > 40,
    { timeout: 30000 },
  );
  for (const [width, height] of [
    [1920, 1032],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    for (const locale of ["zh-CN", "en", "zh-CN"]) {
      await page.locator(".product-language-select").selectOption(locale);
      await expect(
        page.locator(".rl-actions[data-comparison] > header > span"),
      ).toHaveCount(3);
      await page.evaluate(() => document.fonts.ready);
      const record = await page.evaluate(() => {
        const box = (e) => {
          const r = e.getBoundingClientRect();
          return [r.left, r.top, r.right, r.bottom];
        };
        const panel = document.querySelector(".hu-view-toolbar"),
          rail = box(panel);
        const controls = [...panel.children]
          .filter((e) => e.getClientRects().length)
          .map((e) => ({
            name: e.getAttribute("aria-label") ?? e.innerText ?? e.value,
            rect: box(e),
            overflow: e.scrollWidth - e.clientWidth,
            click: !!e.contains(
              document.elementFromPoint(
                (box(e)[0] + box(e)[2]) / 2,
                (box(e)[1] + box(e)[3]) / 2,
              ),
            ),
          }));
        const headings = [
          ...document.querySelectorAll(
            ".rl-actions[data-comparison] > header > span",
          ),
        ].map((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          return {
            name: e.getAttribute("aria-label") ?? e.textContent,
            rect: box(e),
            text: [...range.getClientRects()]
              .map((r) => [r.left, r.top, r.right, r.bottom])
              .filter((r) => r[2] > r[0] && r[3] > r[1]),
          };
        });
        const m = document.querySelector('[data-matrix-role="strategy"]');
        return {
          rail,
          controls,
          headings,
          matrix: box(m),
          cells: [...m.querySelectorAll(":scope >button")].map((e) => ({
            rank: e.innerText,
            style: [...e.querySelectorAll("[style]")].map((c) =>
              c.getAttribute("style"),
            ),
            rect: box(e),
          })),
        };
      });
      records.push({ width, height, locale, ...record });
      await page.screenshot({ path: join(out, width + "-" + locale + ".png") });
      const intersects = (a, b) =>
        Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 &&
        Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1;
      for (let i = 0; i < record.headings.length; i++) {
        const first = record.headings[i];
        for (const second of record.headings.slice(i + 1)) {
          assert(
            !first.text.some((a) => second.text.some((b) => intersects(a, b))),
            "Frequency heads overlap: " +
              [width, locale, first.name, second.name],
          );
        }
      }
      for (const c of record.controls) {
        assert(
          c.rect[0] >= record.rail[0] - 1 && c.rect[2] <= record.rail[2] + 1,
          "Toolbar control outside viewport: " +
            [width, locale, c.name, c.rect, record.rail],
        );
        assert(c.click, "Toolbar center occluded: " + [width, locale, c.name]);
      }
      if (width === 1366 && locale === "en") {
        const weight = page.locator(".hu-view-toolbar .rl-numbers");
        const initial = await weight.getAttribute("aria-pressed");
        assert(initial === "true" || initial === "false");
        await weight.click();
        await expect(weight).toHaveAttribute(
          "aria-pressed",
          initial === "true" ? "false" : "true",
        );
        await weight.click();
        await expect(weight).toHaveAttribute("aria-pressed", initial);
      }
    }
    const [zh, en, back] = records.slice(-3);
    const data = (row) => row.cells.map((x) => [x.rank, x.style]);
    assert.deepEqual(data(en), data(zh));
    assert.deepEqual(data(back), data(zh));
    const dimensions = (r) => [
      r.matrix[2] - r.matrix[0],
      r.matrix[3] - r.matrix[1],
    ];
    const [w, h] = dimensions(zh),
      [ew, eh] = dimensions(en);
    assert(
      Math.abs(w - ew) < 1 && Math.abs(h - eh) < 1 && h > 400,
      "Matrix geometry diverges: " + [w, h, ew, eh],
    );
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpectedJobs, []);
} finally {
  writeFileSync(
    join(out, "wide-layout.json"),
    JSON.stringify({ study, records, errors, unexpectedJobs }, null, 2),
  );
  await browser?.close();
  if (server.exitCode === null) {
    server.stdin.end("close\n");
    await Promise.race([once(server, "exit"), sleep(4000)]);
    if (server.exitCode === null) server.kill();
  }
}
