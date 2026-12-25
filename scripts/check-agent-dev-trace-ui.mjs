import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { once } from "node:events";
import { resolve, join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { startRuntime } from "../runtime/server.ts";

const out = resolve(process.argv[2] ?? "");
assert(
  process.argv[2] && !existsSync(out),
  "Use a new isolated evidence directory",
);
mkdirSync(out, { recursive: true });
const previous = process.env.ASKSOLVER_AGENT_DEV_TRACE;
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--disable-gpu"],
});
const report = [];
try {
  for (const enabled of [false, true]) {
    if (enabled) process.env.ASKSOLVER_AGENT_DEV_TRACE = "1";
    else delete process.env.ASKSOLVER_AGENT_DEV_TRACE;
    const runtime = startRuntime({
      directory: join(out, enabled ? "enabled" : "disabled"),
      workspaceId: "dev-trace-ui-fixture",
      serve: true,
      port: 0,
    });
    try {
      if (!runtime.server.listening) await once(runtime.server, "listening");
      const base = "http://127.0.0.1:" + runtime.server.address().port;
      for (const locale of ["en", "zh-CN"]) {
        const page = await browser.newPage({
          viewport: { width: 1366, height: 768 },
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        await page.addInitScript(
          (value) => localStorage.setItem("asksolver.ui.locale.v1", value),
          locale,
        );
        await page.goto(base + "/solver/real");
        await page.locator(".rl-tutor-launch").click();
        await page
          .getByRole("button", {
            name: locale === "en" ? "Model settings" : "模型设置",
            exact: true,
          })
          .click();
        await expect(page.locator(".rl-agent-profiles")).toBeVisible();
        const notice = page.locator("[data-dev-trace=enabled]");
        if (enabled) {
          await expect(notice).toBeVisible();
          await expect(notice).toContainText(
            locale === "en" ? "Developer trace enabled" : "开发调试日志已开启",
          );
          const fit = await notice.evaluate(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          );
          assert(fit, "Notice must fit narrow settings panel");
        } else await expect(notice).toHaveCount(0);
        const filename = (enabled ? "enabled-" : "disabled-") + locale + ".png";
        await page.screenshot({ path: join(out, filename) });
        assert.deepEqual(errors, []);
        report.push({
          enabled,
          locale,
          notice: await notice.count(),
          errors,
          filename,
        });
        await page.close();
      }
      assert(
        !existsSync(
          join(out, enabled ? "enabled" : "disabled", "agent-dev-traces"),
        ),
        "Opening settings alone must not create a trace",
      );
    } finally {
      await runtime.close();
    }
  }
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
} finally {
  if (previous === undefined) delete process.env.ASKSOLVER_AGENT_DEV_TRACE;
  else process.env.ASKSOLVER_AGENT_DEV_TRACE = previous;
  await browser.close();
}
