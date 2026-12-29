import { expect, type Page, type Route, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";

type Device = "CPU" | "GPU";

// Only advertise synthetic capabilities. Capture the real plan request and
// reject it before a worker can run. Never report a successful preflight.
export async function verifyComputeOptions(page: Page, info: TestInfo, device: Device) {
  const profiles = ["policy-lossless-1"];
  await page.route("**/api/analysis/session", async (route) => {
    const session = await (await route.fetch()).json();
    await route.fulfill({ json: { ...session, residentFlop: true, residentDcfr: true, residentStorageTargets: profiles } });
  });
  let capture: (route: Route) => void;
  await page.route("**/api/compact", async (route) => {
    const { action } = route.request().postDataJSON();
    if (action === "plan") return capture(route);
    if (action === "capabilities") return route.fulfill({ json: {
      threads: 2, storageTargets: profiles, policyStartStreets: ["flop"],
      nativeFreeze: "physical-average-native/1", adaptiveCadence: "compact-quality-cadence/1",
    } });
    if (action === "list") return route.fulfill({ json: { entries: [], threads: 2, home: "fixture", cap: 1, revision: "fixture" } });
    if (action === "status") return route.fulfill({ json: { stage: "idle" } });
    throw Error("Unexpected CPU request " + action);
  });
  await page.route("**/api/analysis/resident-flop", (route) => {
    const { op } = route.request().postDataJSON();
    if (op === "plan") return capture(route);
    throw Error("Unexpected GPU request " + op);
  });
  await page.goto("/solver/real?new=1");
  const language = page.locator(".product-language-select");
  await language.selectOption("zh-CN");
  await page.getByLabel("根底池 bb", { exact: true }).fill("10");
  await page.getByLabel("有效后手 bb", { exact: true }).fill("10");
  await page.getByLabel("公共牌", { exact: true }).fill("2c 3d 7h");
  for (const [seat, hand] of [["OOP", "AcAd:100"], ["IP", "KhKd:100"]]) {
    await page.locator(".study-range-switch button").filter({ hasText: seat }).click();
    const raw = page.locator(".study-range-raw:visible");
    if (!(await raw.locator("textarea").isVisible())) await raw.locator("summary").click();
    await raw.locator("textarea").fill(hand);
  }
  await page.getByRole("tab", { name: "计算", exact: true }).click();
  const form = page.locator(".run-form");
  await form.getByRole("button", { name: device, exact: true }).click();
  const options = form.getByRole("checkbox");
  const audit = form.getByRole("checkbox", { name: /全存档字节校验|Check all archive bytes/ });
  const fields = form.locator("input[type=number]:visible, select:visible");
  const values = () => fields.evaluateAll(nodes => nodes.map(n => (n as HTMLInputElement).value));
  await expect(audit).toBeEnabled();
  await expect(audit).not.toBeChecked();
  await expect(options).toHaveCount(device === "CPU" ? 3 : 1);
  const before = await values();
  for (const locale of ["zh-CN", "en"]) {
    await language.selectOption(locale);
    await expect(audit).toHaveAccessibleName(locale === "en" ? "Check all archive bytes (optional)" : "全存档字节校验（可选）");
    for (const width of [1366, 768, 360]) {
      const id = [device, locale, width].join("-");
      await page.setViewportSize({ width, height: 820 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await audit.evaluate(el => el.scrollIntoView({ block: "center" }));
      const metrics = await options.evaluateAll(nodes => nodes.map(box => {
        const label = box.closest("label")!;
        const range = document.createRange();
        range.selectNodeContents(label.lastChild!);
        const lines = range.getClientRects(), text = lines[0];
        const input = box.getBoundingClientRect(), row = label.getBoundingClientRect();
        const style = getComputedStyle(box);
        const group = label.parentElement!.getBoundingClientRect();
        return {
          label: label.textContent, display: getComputedStyle(label).display,
          x: input.x, y: input.y, width: input.width, height: input.height,
          minHeight: style.minHeight, padding: style.padding, lineCount: lines.length,
          labelHeight: row.height, cssWidth: style.width, cssHeight: style.height, margin: style.margin,
          indent: input.x - row.x, groupIndent: input.x - group.x, gap: text.left - input.right,
          centerDelta: (text.top + text.bottom - input.top - input.bottom) / 2,
          overflow: label.scrollWidth - label.clientWidth,
        };
      }));
      await page.screenshot({ path: info.outputPath(id + ".png"), animations: "disabled" });
      await writeFile(info.outputPath(id + ".json"), JSON.stringify(metrics, null, 2));
      expect.soft(metrics[0].groupIndent, id).toBe(0);
      for (const m of metrics) {
        expect.soft(m, id).toMatchObject({ width: 16, height: 16, padding: "0px", indent: 0, overflow: 0 });
        expect.soft(m.gap, id).toBeGreaterThanOrEqual(4);
        expect.soft(m.gap, id).toBeLessThanOrEqual(10);
        expect.soft(Math.abs(m.centerDelta), id).toBeLessThanOrEqual(3);
      }
      for (const field of await fields.all()) {
        expect.soft(await field.evaluate(el => el.getBoundingClientRect().height), id).toBeGreaterThanOrEqual(38);
      }
    }
  }

  const requests: { targetIntent: unknown; other: Record<string, unknown> }[] = [];
  async function checkPlan(auditMode: string) {
    const pending = new Promise<Route>(resolve => { capture = resolve; });
    const controls = device === "CPU" ? page.locator(".study-editor .cpu-footer-actions") : form;
    await controls.getByRole("button", { name: "Check resources", exact: true }).click();
    const route = await pending;
    try {
      for (const box of await options.all()) await expect(box).toBeDisabled();
      const { targetIntent, ...other } = route.request().postDataJSON();
      if (requests.length) expect(other).toEqual(requests[0].other);
      requests.push({ targetIntent, other });
      expect(targetIntent).toEqual({ profile: "policy-lossless-1", audit: auditMode, qualityAudit: false });
    } finally {
      await route.fulfill({ status: 409, json: { code: "TEST_PLAN_CAPTURED", message: "Test plan captured" } });
    }
    await expect(audit).toBeEnabled();
  }
  await checkPlan("writer-and-index");
  await form.getByText("Check all archive bytes (optional)", { exact: true }).filter({ visible: true }).click();
  await expect(audit).toBeChecked();
  await checkPlan("independent-full");
  await audit.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(audit).toBeFocused();
  await page.keyboard.press("Space");
  await expect(audit).not.toBeChecked();
  await expect(audit).toBeFocused();
  await expect(audit).toHaveCSS("outline-style", "solid");
  await checkPlan("writer-and-index");
  expect(await values()).toEqual(before);
  await writeFile(info.outputPath(device + "-plans.json"), JSON.stringify(requests, null, 2));
}
