// Run after the compact production UI build. Requires a real packaged reference and a matching native Windows runtime.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { readIndependentProductLaunch } from "../runtime/independent-product-launch.ts";
import { startRuntime } from "../runtime/server.ts";

const [launchConfig, starter, evidenceDirectory] = process.argv.slice(2);
if (!launchConfig || !starter || !evidenceDirectory) {
  throw Error(
    "Usage: node --import tsx scripts/check-bilingual-workbench.mjs <pinned-launch.json> <starter-dir> <evidence-dir>",
  );
}
const out = resolve(evidenceDirectory);
mkdirSync(out, { recursive: true });
const run = mkdtempSync(join(out, "locale-gate-"));
const cfg = join(run, "config.json");
writeFileSync(cfg, readFileSync(launchConfig));
const selection = await readIndependentProductLaunch([
  "--independent-product-config",
  cfg,
]);
const runtime = startRuntime({
  ...selection,
  port: 0,
  serve: true,
  packagedStarter: resolve(starter),
});
if (!runtime.server.listening) await once(runtime.server, "listening");
const url = "http://127.0.0.1:" + runtime.server.address().port;
const browser = await chromium.launch();
const rows = [];
const errors = [];
const unexpectedJobs = [];
const sha = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
try {
  for (const [width, height] of [
    [1920, 1032],
    [1366, 768],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      if (request.method() !== "POST" || !request.url().includes("/api/"))
        return;
      try {
        const { action, tool } = request.postDataJSON() ?? {};
        if (
          ["plan", "run"].includes(action) ||
          /(?:solve_start|model_call)$/.test(tool ?? "")
        )
          unexpectedJobs.push({ action, tool });
      } catch {
        /* Non-JSON archive reads do not start jobs. */
      }
    });
    // The same real node must survive a language change. No fixture server or mocked tool call.
    for (const locale of ["en", "zh-CN"]) {
      await page.goto(url + "/solver/real?new=1");
      await page.locator(".product-language-select").selectOption(locale);
      const next = page.locator(".study-editor-footer .input-next:visible");
      await expect(next).toBeVisible();
      const hits = await next.evaluate((button) => {
        const b = button.getBoundingClientRect();
        return [
          [0.1, 0.25],
          [0.9, 0.25],
          [0.5, 0.5],
          [0.1, 0.75],
          [0.9, 0.75],
        ].map(([x, y]) =>
          button.contains(
            document.elementFromPoint(b.x + b.width * x, b.y + b.height * y),
          ),
        );
      });
      assert(
        hits.every(Boolean),
        "Editor primary action is covered: " + [width, locale, hits],
      );
      await page.screenshot({
        path: join(run, width + "-" + locale + "-setup.png"),
      });
      const en = locale === "en";
      const board = page.getByRole("textbox", {
        name: en ? "Board" : "公共牌",
        exact: true,
      });
      await board.fill("2c 3d 7h");
      const pot = page.getByLabel(en ? "Pot bb" : "根底池 bb", { exact: true });
      await pot.fill("17.5", { timeout: 5000 });
      await expect(pot).toHaveValue("17.5");
      const range = page
        .locator('[data-surface="range-editor"]:visible')
        .first();
      const importer = range.locator("details.study-range-import");
      await importer.locator("summary").click();
      await importer
        .getByRole("textbox", {
          name: en ? "OOP Import range text" : "OOP导入范围文本",
          exact: true,
        })
        .fill("AcAd:100, QhQd:25");
      await importer
        .getByRole("button", {
          name: en ? "Import range text" : "导入范围文本",
          exact: true,
        })
        .click();
      await expect(
        range.getByText(en ? "Range text imported" : "范围文本已导入", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", {
          name: en ? "Situation and ranges" : "局面与双方范围",
          exact: true,
        }),
      ).toHaveAttribute("aria-selected", "true");
      await page.screenshot({
        path: join(run, width + "-" + locale + "-range-edited.png"),
      });
      await page
        .getByRole("button", {
          name: locale === "en" ? "Open study" : "打开研究",
          exact: true,
        })
        .first()
        .click();
      const lib = page.locator('dialog[data-surface="study-library"][open]');
      const link = lib.locator('[data-surface="starter-reference"] a');
      await expect(link).toBeVisible();
      if (en) {
        // Check authored messages only: imported study names may legitimately be Chinese.
        const notices = lib.locator(
          '[role="status"]:visible, [role="alert"]:visible',
        );
        assert(
          !(await notices.allInnerTexts()).some((s) =>
            /未知业务工具|研究服务不可用|无效的计算作业状态/.test(s),
          ),
          "Library exposed an untranslated native diagnostic",
        );
      }
      const href = await link.getAttribute("href");
      await link.click();
      await expect(page).toHaveURL(url + href);
      // The UI has genuine nonzero strategy weights once native query has returned.
      const matrix = page
        .locator('[data-matrix-role="strategy"]:visible')
        .first();
      const cells = matrix.locator(":scope > button");
      await expect(cells).toHaveCount(169);
      await expect
        .poll(() =>
          cells.evaluateAll(
            (es) =>
              es.some((b) => Number(b.dataset.strategyWeight) > 0) ||
              es.some((b) => b.querySelector('[data-slot-status="strategy"]')),
          ),
        )
        .toBe(true);
      const snapshot = async () =>
        await matrix.evaluate((e) => {
          const b = e.getBoundingClientRect(),
            ys = new Map();
          const values = [...e.children].map((cell) => {
            const top = cell.getBoundingClientRect().top;
            ys.set(top, (ys.get(top) ?? 0) + 1);
            return [
              cell.dataset.hand ?? cell.querySelector("b,span")?.textContent,
              cell.dataset.strategyWeight,
              cell.dataset.strategyHeightValue,
              cell.style.getPropertyValue("--matrix-fill"),
              [...cell.querySelectorAll("[data-combo-slot]")].map((x) => [
                x.dataset.comboSlot,
                x.dataset.slotStatus,
                x.dataset.ownReach,
                [...x.querySelectorAll("[data-combo-action]")].map((a) => [
                  a.dataset.comboAction,
                  a.style.width,
                  a.style.height,
                ]),
              ]),
            ];
          });
          return { w: b.width, h: b.height, rows: [...ys.values()], values };
        });
      const a = await snapshot();
      assert.deepEqual(a.rows, Array(13).fill(13));
      assert(a.h > height * 0.55, "13 rows exist but collapsed vertically");
      if (height === 768) {
        const scroll = await page
          .locator(".hu-right .hu-inspector .hu-scroll:visible")
          .boundingBox();
        const launcher = await page
          .locator(".rl-tutor-launch:visible")
          .boundingBox();
        assert(
          scroll && launcher && scroll.y + scroll.height <= launcher.y,
          "The assistant button overlaps the visible combo inspector",
        );
      }
      const prev = rows.find((x) => x.width === width);
      if (prev) {
        assert(
          Math.abs(prev.h - a.h) < 0.03 * a.h &&
            Math.abs(prev.w - a.w) < 0.03 * a.w,
          "Bilingual matrix geometry differs",
        );
        assert.equal(
          sha(a.values),
          prev.payloadSha256,
          "Strategy or hand identity changed with locale",
        );
      }
      const expectedRatio = await matrix
        .locator("button")
        .first()
        .evaluate((el) => el.getBoundingClientRect().height);
      rows.push({
        width,
        height,
        locale,
        url: href,
        w: a.w,
        h: a.h,
        rowHeight: expectedRatio,
        shape: a.rows,
        ctaHits: hits,
        payloadSha256: sha(a.values),
      });
      await page.screenshot({
        path: join(run, width + "-" + locale + "-strategy.png"),
      });
      await page
        .locator(".product-language-select")
        .selectOption(locale === "en" ? "zh-CN" : "en");
      await expect(page).toHaveURL(url + href);
      assert.equal(
        sha((await snapshot()).values),
        sha(a.values),
        "Switching locale lost current strategy data",
      );
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpectedJobs, []);
} finally {
  writeFileSync(
    join(run, "checks.json"),
    JSON.stringify({ rows, pageErrors: errors, unexpectedJobs }, null, 2),
  );
  await browser.close();
  await runtime.close();
  console.log(run);
}
