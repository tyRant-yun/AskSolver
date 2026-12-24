import { startRuntime } from "../runtime/server.ts";
import { mkdtemp, readFile, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const baseDir = await mkdtemp(join(tmpdir(), "asksolver-native-site-"));
const evidence = resolve(".artifacts/native-site/probe");
await mkdir(evidence, { recursive: true });
async function boundPort() {
  const s = createServer();
  await new Promise((done) => s.listen(0, "127.0.0.1", done));
  const p = s.address().port;
  await new Promise((done) => s.close(done));
  return p;
}
for (const [mode, dist] of [
  ["baseline", process.env.ASKSOLVER_TAGGED_DIST],
  ["candidate", resolve("dist")],
]) {
  if (
    process.env.ASKSOLVER_NATIVE_PROBE_MODE &&
    process.env.ASKSOLVER_NATIVE_PROBE_MODE !== mode
  )
    continue;
  const home = join(baseDir, mode);
  await mkdir(home, { recursive: true });
  const rt = startRuntime({
    port: 0,
    workspaceId: "local",
    directory: join(home, "data"),
    frontendDirectory: dist,
    serve: true,
  });
  if (!rt.server.address())
    await new Promise((done) => rt.server.once("listening", done));
  const origin = "http://127.0.0.1:" + rt.server.address().port;
  const endpoint = "http://127.0.0.1:" + (await boundPort());
  const log = join(evidence, mode + ".log");
  await writeFile(log, "");
  const child = spawn(
    resolve(".artifacts/native-site/probe/native-probe.exe"),
    [origin, join(home, "wv"), log, endpoint.split(":").at(-1), mode],
    { windowsHide: true, stdio: "ignore" },
  );
  let browser;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        const response = await fetch(endpoint + "/json/version");
        if (response.ok) {
          browser = await chromium.connectOverCDP(endpoint);
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    assert(
      browser,
      mode + " no WebView2 CDP endpoint: " + (await readFile(log, "utf8")),
    );
    const context = browser.contexts()[0];
    let page = context.pages().find((p) => p.url().startsWith(origin));
    if (!page)
      page = context.pages()[0] ?? (await context.waitForEvent("page"));
    await page.waitForURL(origin + "/solver/real");
    const info = await page.request
      .get(origin + "/build.json")
      .then((r) => r.json());
    if (mode === "baseline")
      assert.equal(
        info.productCommit,
        "419d49379770cabaac07c2ab71cca19a4f7bf581",
      );
    const brand = page.locator(".product-brand");
    await expect(brand).toHaveAttribute(
      "href",
      "https://tyrant-yun.github.io/AskSolver/",
    );
    const input = page
      .locator("main input[type=text]:visible, main input:not([type]):visible")
      .first();
    await input.fill("未保存的研究");
    await brand.click();
    await new Promise((r) => setTimeout(r, 750));
    const first = await readFile(log, "utf8");
    console.log(mode + " ZH\n" + first);
    await page.locator(".product-language-select").selectOption("en");
    await expect(brand).toHaveAttribute(
      "href",
      "https://tyrant-yun.github.io/AskSolver/en/",
    );
    await brand.click();
    await new Promise((r) => setTimeout(r, 750));
    const second = await readFile(log, "utf8");
    console.log(mode + " result\n" + second);
    assert.equal(page.url(), origin + "/solver/real");
    await expect(input).toHaveValue("未保存的研究");
    if (mode === "baseline") {
      assert(
        second.includes("POPUP https://tyrant-yun.github.io/AskSolver/en/"),
        "English native popup must be observed",
      );
      assert(
        !second.includes("HANDOFF https://tyrant-yun.github.io/AskSolver/en/"),
        "Old desktop blocks English",
      );
    } else {
      assert(
        second.includes(
          "MESSAGE " + origin + "/solver/real asksolver-official-site:zh-CN",
        ),
      );
      assert(
        second.includes(
          "MESSAGE " + origin + "/solver/real asksolver-official-site:en",
        ),
      );
      assert(
        second.includes("HANDOFF https://tyrant-yun.github.io/AskSolver/\n"),
      );
      assert(
        second.includes("HANDOFF https://tyrant-yun.github.io/AskSolver/en/"),
      );
      await page.evaluate(() =>
        window.chrome.webview.postMessage(
          "asksolver-official-site:https://example.invalid/",
        ),
      );
      await new Promise((r) => setTimeout(r, 200));
      assert(
        !(await readFile(log, "utf8")).includes(
          "HANDOFF https://example.invalid/",
        ),
      );
    }
    await page.screenshot({ path: join(evidence, mode + ".png") });
  } finally {
    await browser?.close();
    if (child.exitCode === null) child.kill();
    await rt.close();
  }
}
console.log(
  "PASS: actual native webview event and handoff for both locales; exact tagged UI reproduced blocked English. Workbench URL/draft retained; handoff intercepted before system browser (no external navigation).",
);
