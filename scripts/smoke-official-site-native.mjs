import { startRuntime } from "../runtime/server.ts";
import { mkdtemp, readFile, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const baseDir = await mkdtemp(join(tmpdir(), "asksolver-native-site-"));
const noticeProbe = process.env.ASKSOLVER_NATIVE_NOTICE_PROBE === "1";
const evidence = resolve(
  ".artifacts/native-site/probe",
  noticeProbe ? "notices" : "",
);
await mkdir(evidence, { recursive: true });
async function boundPort() {
  const s = createServer();
  await new Promise((done) => s.listen(0, "127.0.0.1", done));
  const p = s.address().port;
  await new Promise((done) => s.close(done));
  return p;
}
const selected = process.env.ASKSOLVER_NATIVE_PROBE_MODE || "candidate";
assert(
  ["baseline", "candidate", "both"].includes(selected),
  "Unknown native probe mode",
);
if (noticeProbe)
  assert.equal(
    selected,
    "candidate",
    "Notice witness applies only to the new candidate",
  );
const modes = selected === "both" ? ["baseline", "candidate"] : [selected];
const head = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
for (const mode of modes) {
  const dist =
    mode === "baseline" ? process.env.ASKSOLVER_TAGGED_DIST : resolve("dist");
  assert(dist, "Baseline mode requires ASKSOLVER_TAGGED_DIST");
  const home = join(baseDir, mode);
  await mkdir(home, { recursive: true });
  const rt = startRuntime({
    port: 0,
    workspaceId: "local",
    directory: join(home, "data"),
    frontendDirectory: dist,
    serve: true,
    ...(noticeProbe ? { desktopUiCulture: "zh-CN" } : {}),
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
    else {
      assert.equal(
        info.productCommit,
        head,
        "Probe cannot accept another UI build",
      );
      assert.equal(info.dirty, false, "First commit and build the candidate");
      assert.equal(
        info.uiTree,
        execFileSync("git", ["rev-parse", "HEAD:src"], {
          encoding: "utf8",
        }).trim(),
      );
    }
    // Select the locale deliberately: the user may run Windows in English.
    if (mode === "candidate")
      await page.locator(".product-language-select").selectOption("zh-CN");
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
    if (noticeProbe) {
      const draftBefore = await input.inputValue();
      for (const [locale, href] of [
        ["en", "https://tyrant-yun.github.io/AskSolver/en/known-issues/"],
        ["zh-CN", "https://tyrant-yun.github.io/AskSolver/known-issues/"],
      ]) {
        await page.locator(".product-language-select").selectOption(locale);
        const bell = page.locator(".as-notice-trigger");
        if (!(await page.locator(".as-notice-panel").count()))
          await bell.click();
        const footer = page.locator(".as-notice-panel footer a");
        await expect(footer).toHaveAttribute("href", href);
        await footer.click();
        await new Promise((r) => setTimeout(r, 250));
        assert((await readFile(log, "utf8")).includes("HANDOFF " + href));
        assert(
          (await readFile(log, "utf8")).includes(
            "MESSAGE " +
              origin +
              "/solver/real asksolver-known-issues:" +
              locale,
          ),
        );
        assert.equal(page.url(), origin + "/solver/real");
        await expect(input).toHaveValue(draftBefore);
      }
    }
    await page.screenshot({ path: join(evidence, mode + ".png") });
    if (mode === "candidate") {
      const launches = (text) =>
        text
          .split(/\r?\n/)
          .filter((l) => l.startsWith("HANDOFF "))
          .map((l) => l.slice(8));
      const good = launches(second),
        final = launches(await readFile(log, "utf8"));
      assert.deepEqual(good, [
        "https://tyrant-yun.github.io/AskSolver/",
        "https://tyrant-yun.github.io/AskSolver/en/",
      ]);
      if (noticeProbe)
        assert.deepEqual(final, [
          ...good,
          "https://tyrant-yun.github.io/AskSolver/en/known-issues/",
          "https://tyrant-yun.github.io/AskSolver/known-issues/",
        ]);
      else assert.deepEqual(final, good, "Unrecognized intent caused a launch");
      const artifacts = await Promise.all(
        ["candidate.log", "candidate.png"].map(async (file) => ({
          file,
          sha256: createHash("sha256")
            .update(await readFile(join(evidence, file)))
            .digest("hex"),
        })),
      );
      await writeFile(
        join(
          evidence,
          noticeProbe ? "notice-site.record.json" : "site.record.json",
        ),
        JSON.stringify(
          {
            id: noticeProbe ? "NOTICE-SITE" : "LOC-SITE",
            head,
            trace: "candidate.log",
            platform: "windows-webview2",
            handoffs: noticeProbe ? final : good,
            deniedLaunches: noticeProbe
              ? final.length - good.length - 2
              : final.length - good.length,
            trustedClicks: noticeProbe ? 4 : 2,
            routePreserved: true,
            draftPreserved: true,
            artifacts,
          },
          null,
          2,
        ),
      );
    }
  } finally {
    await browser?.close();
    if (child.exitCode === null) child.kill();
    await rt.close();
  }
}
console.log(
  "PASS " +
    modes.join(",") +
    ": observed real WebView2 events. OS dispatch is intercepted in this probe; verify the actual system browser separately on the release EXE.",
);
