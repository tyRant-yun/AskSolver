// Isolated browser acceptance: exercises production UI, NEVER runs a CUDA worker.
// Build the clean checkout with VITE_COMPACT_TRIAL=1 before running.
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { startRuntime } from "../runtime/server.ts";
import { checkBuild } from "./product-delivery.mjs";

const root = await mkdtemp(join(tmpdir(), "asksolver-precision-"));
const runtime = startRuntime({
  directory: root,
  frontendDirectory: resolve("dist"),
  serve: true,
  port: 0,
});
let browser;
try {
  await once(runtime.server, "listening");
  const base = "http://127.0.0.1:" + runtime.server.address().port;
  browser = await chromium.launch({
    channel: process.env.ASKSOLVER_BROWSER || "msedge",
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const ref = (name) =>
    execFileSync("git", ["rev-parse", name], { encoding: "utf8" }).trim();
  checkBuild(
    await (await page.request.get(base + "/build.json")).json(),
    ref("HEAD"),
    ref("HEAD:src"),
  );
  await page.route("**/*", (r) =>
    r
      .request()
      .url()
      .startsWith(base + "/")
      ? r.continue()
      : r.abort(),
  );
  await page.route("**/api/analysis/session", async (r) => {
    const original = await r.fetch();
    await r.fulfill({
      json: {
        ...(await original.json()),
        residentFlop: true,
        residentDcfr: true,
        residentDirectFull: true,
      },
    });
  });
  // This isolated UI has no CPU service either; the desktop scheduler is idle.
  await page.route("**/api/compact", (r) => {
    const { action } = r.request().postDataJSON();
    if (action === "list")
      return r.fulfill({ json: { entries: [], threads: 1, cap: 0, home: "" } });
    if (action === "status") return r.fulfill({ json: { stage: "idle" } });
    return r.abort();
  });
  let precision,
    calls = 0;
  await page.route("**/api/analysis/resident-flop", (r) => {
    const { op } = r.request().postDataJSON();
    if (op === "catalog") return r.fulfill({ json: [] });
    if (op !== "plan") return r.abort();
    calls++;
    return r.fulfill({
      json: {
        supported: true,
        nodes: 256,
        archiveBytes: 65536,
        resources: [
          {
            kind: "vram",
            requiredBytes: 408 * 1048576,
            availableBytes: 4096 * 1048576,
          },
        ],
        handSharing: false,
        layoutSavedMiB: 0,
        precision,
      },
    });
  });
  await page.goto(base + "/solver/real?new=1");
  await page.getByRole("tab", { name: "计算", exact: true }).click();
  await page.getByRole("button", { name: "GPU", exact: true }).click();
  const panel = page.locator(".run-gpu");
  const mode = panel.getByRole("combobox", { name: "GPU 求解算法" });
  const plan = panel.getByRole("button", { name: "预检资源", exact: true });
  const solve = panel.getByRole("button", {
    name: "开始分析并保存",
    exact: true,
  });
  await expect(mode).toHaveValue("DCFR");
  await expect(mode.locator("option")).toHaveCount(2);
  await expect(panel.getByText("预检训练存储", { exact: true })).toHaveCount(0);
  if (process.env.ASKSOLVER_PRECISION_SETUP_SCREENSHOT)
    await panel.screenshot({
      path: process.env.ASKSOLVER_PRECISION_SETUP_SCREENSHOT,
    });
  await panel
    .getByRole("combobox", { name: "GPU 保存方式" })
    .selectOption("rlp");
  precision = { mode: "turn-river-e6m9", stateBytes: 8388608 };
  await plan.click();
  await expect(
    panel.getByText("转河 E6M9 · 翻牌 FP32", { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText("8.0 MiB", { exact: true })).toBeVisible();
  if (process.env.ASKSOLVER_PRECISION_SCREENSHOT)
    await panel.screenshot({
      path: process.env.ASKSOLVER_PRECISION_SCREENSHOT,
    });
  await mode.selectOption("CFR+");
  await expect(solve).toBeDisabled();
  await expect(panel.getByText("预检训练存储", { exact: true })).toHaveCount(0);
  precision = { mode: "fp32", stateBytes: 16777216 };
  await plan.click();
  await expect(panel.getByText("全街 FP32", { exact: true })).toBeVisible();
  // Old server replies without a training receipt must not turn the selected preset into a claim.
  precision = undefined;
  await plan.click();
  await expect(panel.getByText("回执未提供", { exact: true })).toBeVisible();
  expect(calls).toBe(3);
  console.log(
    "Passed: desktop /solver/real · coupled modes, both preflight receipts, stale reset and missing receipt. Fixture data; no solve.",
  );
  if (process.env.ASKSOLVER_SEAL_PR)
    console.log(
      (
        await promisify(execFile)(
          process.execPath,
          [
            "scripts/product-delivery.mjs",
            "seal",
            process.env.ASKSOLVER_SEAL_PR,
            base + "/solver/real",
            "Production GPU settings show DCFR/E6M9 or CFR+/FP32; replayed fixture measurements; no solve",
            "Reconfiguration clears prior precision results; unidentified receipts never inherit the chosen mode",
          ],
          { windowsHide: true },
        )
      ).stdout,
    );
} finally {
  await browser?.close();
  await runtime.close();
  await rm(root, { recursive: true, force: true });
}
