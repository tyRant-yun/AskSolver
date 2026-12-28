// Run after npm run build. The built shell and real host.js run against local fixtures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const server = await preview({
  preview: { host: "127.0.0.1", port: 0, strictPort: false },
});
const base = server.resolvedUrls!.local[0];
const host = await readFile("desktop/go/host/host.js", "utf8");
const actions = await readFile("desktop/go/host/native/actions.h", "utf8");
const browser = await chromium.launch();
try {
  for (const mode of ["fresh-zh", "fresh-en", "upgrade", "preview"]) {
    const fresh = mode.startsWith("fresh");
    const en = mode === "fresh-en";
    const page = await browser.newPage({ locale: en ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    let claims = 0;
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (!url.startsWith(base)) return route.abort();
      const path = new URL(url).pathname;
      if (path === "/solver/real" && mode !== "preview") {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          "<head>",
          '<head><script src="/host.js"></script>',
        );
        return route.fulfill({ response, body });
      }
      if (path === "/host.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: host,
        });
      if (path === "/_host/claim") {
        claims++;
        if (en)
          await page.locator(".product-header").waitFor({ state: "attached" });
        return route.fulfill({
          headers: fresh ? { "X-AskSolver-Welcome": "1" } : {},
          body: "fixture",
        });
      }
      if (path === "/api/analysis/session")
        return route.fulfill({
          json: { desktopComputeJobs: true, token: "fixture" },
        });
      if (path === "/api/analysis/compute-jobs")
        return route.fulfill({ json: { jobs: [] } });
      if (path.startsWith("/_host/") || path.startsWith("/api/"))
        return route.fulfill({ status: 404 });
      return route.continue();
    });
    await page.goto(
      base + "solver/real" + (mode === "preview" ? "" : "#" + "a".repeat(64)),
    );
    const header = page.locator(".product-header");
    const modal = page.locator(".community-welcome");
    await header.waitFor();
    if (fresh) {
      await modal.waitFor();
      assert.equal(await modal.getAttribute("lang"), en ? "en" : "zh-CN");
      assert.equal(await modal.locator("form button:focus").count(), 1);
      if (process.argv[2])
        await page.screenshot({ path: process.argv[2] + "/" + mode + ".png" });
      await modal
        .getByRole("button", { name: en ? "中文" : "English" })
        .click();
      assert.equal(await modal.getAttribute("lang"), en ? "zh-CN" : "en");
      assert.deepEqual(
        await modal
          .locator("a")
          .evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute("href") ?? ""),
          ),
        await header
          .locator(".community-links a")
          .evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute("href") ?? ""),
          ),
      );
      if (en) await page.keyboard.press("Escape");
      else await modal.getByRole("button", { name: "Open workspace" }).click();
      await modal.waitFor({ state: "detached" });
      await page.reload();
      await header.waitFor();
    }
    await header.locator(".as-compute-trigger").waitFor();
    assert.equal(claims, mode === "preview" ? 0 : 1);
    assert.equal(await modal.count(), 0);
    const links = await header
      .locator(".community-links a")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("href") ?? ""));
    assert.equal(links.length, 2);
    assert.match(links[0], /^https:\/\/discord\.gg\/[A-Za-z0-9]+$/);
    assert.equal(links[1], "https://github.com/tyRant-yun/AskSolver");
    for (const link of links)
      assert.ok(actions.split("};")[0].includes('L"' + link + '"'));
    for (const width of [1366, 1001, 841, 781, 681, 621, 521, 441, 390, 360]) {
      await page.setViewportSize({ width, height: 720 });
      const bounds = await header.evaluate((h) =>
        Array.from(h.querySelectorAll("a, button, select"))
          .map((el) => el.getBoundingClientRect())
          .filter((b) => b.width)
          .map((b) => [b.left, b.right, b.top, b.bottom]),
      );
      for (const [i, [l, r, t, b]] of bounds.entries()) {
        assert.ok(
          l >= 0 && r <= width,
          mode + " outside " + width + " " + JSON.stringify(bounds),
        );
        assert.ok(
          !bounds
            .slice(i + 1)
            .some(([x, y, u, v]) => l < y && r > x && t < v && b > u),
          mode + " overlap " + width + " " + JSON.stringify(bounds),
        );
      }
    }
    assert.deepEqual(errors, []);
    console.log(mode, "PASS");
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
