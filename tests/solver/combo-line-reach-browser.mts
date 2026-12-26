/** Run with node --import tsx tests/solver/combo-line-reach-browser.mts.
 * The existing synthetic workbench fixture has deliberately different class
 * and physical probabilities. No solver, personal library, GPU or API key. */
import { strict as assert } from "node:assert";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  await server.listen();
  const address = server.httpServer?.address();
  assert(address && typeof address !== "string");
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1072 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Let Vite finish its initial dependency scan before timing interactions.
  await page.goto(
    "http://127.0.0.1:" + address.port + "/tests/fixtures/matrix-overlay/",
  );
  page.setDefaultTimeout(6000);
  const metric = page.locator(".hu-matrix-metric");
  await metric.selectOption("line-reach");
  const grid = page.locator(
    '[data-combo-layout][data-matrix-metric="line-reach"]',
  );
  const hand = (name: string) => grid.locator('[data-hand="' + name + '"]');
  const value = (name: string) =>
    hand(name).locator("[data-class-line-status]");
  const slot = (combo: string) =>
    grid.locator('[data-combo-slot="' + combo + '"]');
  await slot("AhAc").waitFor();
  assert.equal(await slot("AhAc").getAttribute("data-line-reach"), "0.02428");
  assert.equal(
    await value("AA").count(),
    1,
    "Missing persistent class reach beside suit blocks",
  );
  assert.equal(await value("AA").innerText(), "1.964%");
  assert.equal(await value("KK").innerText(), "0.05%");
  assert.equal(await value("QQ").innerText(), "0%");
  assert.equal(await value("JJ").innerText(), "—");
  assert.equal(await value("72o").count(), 0);
  assert.equal(await grid.locator("[data-combo-slot]").count(), 1326);
  assert.equal(await slot("QsQd").getAttribute("data-slot-status"), "zero");
  assert.equal(await slot("JsJd").getAttribute("data-slot-status"), "unknown");
  const title = await slot("AhAc").getAttribute("title");
  assert.match(title ?? "", /2\.428%/);
  const output = page.locator("[data-combo-reading]");
  await slot("AhAc").hover();
  assert.match(await output.innerText(), /2\.428%/);
  await slot("AhAc").click();
  await page.mouse.move(1, 1);
  assert.match(await output.innerText(), /2\.428%/);
  await hand("AA").focus();
  await page.keyboard.press("ArrowRight");
  assert.match(await output.innerText(), /1\.5%|2\.428%/);
  await page.locator("[data-probability-unit]").selectOption("‰");
  assert.equal(await value("AA").innerText(), "19.64‰");
  assert.equal(await value("KK").innerText(), "0.5‰");
  assert.equal(await value("QQ").innerText(), "0‰");
  await page.locator('[data-heat-scale-toggle="local"]').click();
  assert.equal(await value("AA").innerText(), "19.64‰");
  assert.equal(await slot("AhAc").getAttribute("data-line-reach"), "0.02428");
  assert.notEqual(await slot("AhAc").getAttribute("data-reach-band"), "7");
  await page.locator('[data-heat-scale-toggle="absolute"]').click();
  await metric.selectOption("strategy-slots");
  assert.equal(
    await page.locator("[data-class-line-status],[data-combo-reading]").count(),
    0,
  );
  assert.equal(
    (await page.locator("[data-strategy-slot-fill]").count()) > 0,
    true,
  );
  const html = await server.transformIndexHtml(
    "/reach.html",
    `<!doctype html><html><head></head>
    <body><div id="root"></div><script type="module" src="/tests/solver/combo-line-reach-fixture.tsx"></script></body></html>`,
  );
  await page.route("**/reach.html", (r) =>
    r.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("http://127.0.0.1:" + address.port + "/reach.html");
  if ((await page.locator("#unit").innerText()) !== "%")
    await page.locator("#unit").click();
  // At the same near-saturated color the class readings must remain distinct.
  assert(
    Math.abs(
      Number(await grid.getAttribute("data-probability-color-max")) - 0.9434,
    ) < 1e-12,
  );
  assert.equal(await value("AKs").innerText(), "92.34%");
  assert.equal(await value("AA").innerText(), "93.88%");
  // One combo at 94.34% has mass 11, the other eleven at 88.22% have mass 1 each.
  assert.equal(await value("ATo").innerText(), "91.28%");
  assert.equal(
    await value("KK").getAttribute("data-class-line-status"),
    "no-denominator",
  );
  assert.equal(await value("KK").innerText(), "—");
  assert.equal(await value("QQ").innerText(), "0%");
  assert.equal(await hand("88").locator("[data-low-dot]").count(), 6);
  assert.equal(await slot("As2s").getAttribute("data-slot-status"), "blocked");
  assert.equal(await slot("As6s").getAttribute("data-slot-status"), "outside");
  for (const [label, count] of [
    ["ATo", 12],
    ["AKs", 4],
    ["AA", 6],
  ] as const)
    assert.equal(await hand(label).locator("[data-combo-slot]").count(), count);
  for (const width of [1160, 600]) {
    await page.setViewportSize({ width, height: 800 });
    for (const unit of ["%", "‰"]) {
      if ((await page.locator("#unit").innerText()) !== unit)
        await page.locator("#unit").click();
      const tiny = await value("88").innerText();
      assert(tiny.includes(unit) && !["0" + unit, "—"].includes(tiny));
      const overlap = await grid.evaluate((grid) => {
        const errors: string[] = [];
        for (const cell of grid.querySelectorAll<HTMLElement>("[data-hand]")) {
          const name = cell.querySelector("b")!;
          const label = cell.querySelector<HTMLElement>(
            "[data-class-line-status]",
          );
          const n = name.getBoundingClientRect(),
            t = label?.getBoundingClientRect();
          if (
            name.scrollWidth > name.clientWidth + 1 ||
            (label && label.scrollWidth > label.clientWidth + 1)
          )
            errors.push(cell.dataset.hand + " clipped " + label?.innerText);
          for (const slot of cell.querySelectorAll("[data-combo-slot]")) {
            const s = slot.getBoundingClientRect();
            if (
              s.left < n.right - 0.1 ||
              (t && s.bottom > t.top + 0.1) ||
              s.width < 3 ||
              s.height < 3
            )
              errors.push(cell.dataset.hand + " " + s.width + "×" + s.height);
          }
        }
        return errors;
      });
      assert.deepEqual(overlap.slice(0, 4), []);
    }
  }
  await page.locator("#filter").click();
  assert.equal(await value("AA").count(), 0);
  assert.equal(
    await hand("ATo").locator('[data-slot-status="filtered"]').count(),
    1,
  );
  assert.equal(await value("ATo").innerText(), "912.8‰");
  assert.deepEqual(errors, []);
  console.log(
    "Class and combo reach, zero/unknown, keyboard, unit, palette and strategy controls passed.",
  );
} finally {
  await browser?.close();
  await server.close();
}
