import { expect, test } from "@playwright/test";
import { position, study } from "../fixtures/archive-readiness";

test.skip(process.env.VITE_COMPACT_TRIAL !== "1", "Compact editor only");

test("retry CPU setup, expire preflight and edit a copy only after a matching save", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() =>
    localStorage.setItem("asksolver.ui.locale.v1", "en"),
  );
  let offline = true,
    runs = 0,
    polls = 0;
  let release!: () => void;
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  const id = "local-accepted";
  await page.route("**/api/compact", async (route) => {
    const q = route.request().postDataJSON();
    const json = (value: unknown) => route.fulfill({ json: value });
    if (q.action === "capabilities") {
      if (offline)
        return route.fulfill({ status: 503, json: { message: "Offline" } });
      return json({
        threads: 1,
        storageTargets: ["policy-lossless-1"],
        policyStartStreets: ["flop", "river"],
      });
    }
    if (q.action === "plan")
      return json({
        stage: "planned",
        id: "local-plan",
        plan: {
          nodes: 12,
          ram: 1,
          room: 2,
          estimate: 1,
          disk: 1,
          blocked: [],
          targetIntent: q.targetIntent,
        },
      });
    if (q.action === "run") {
      runs++;
      expect(q.bits).toBe(32);
      if (runs === 2) return json({ stage: "running", id: "cancel-me" });
      if (runs === 3) return json({ stage: "saved", id: "missing-key" });
      return json({ stage: "running", id });
    }
    if (q.action === "cancel") {
      expect(q.id).toBe("cancel-me");
      return json({ stage: "failed", id: q.id, message: "Cancelled by user" });
    }
    if (q.action === "status" && q.id === "cancel-me")
      return json({ stage: "running", id: q.id });
    if (q.action === "status" && q.id === id) {
      if (++polls === 1)
        return json({ stage: "saved", id: "other", key: "b".repeat(64) });
      await response;
      return json({ stage: "saved", id, key: study.slice(6) });
    }
    if (q.action === "position") return json({ path: q.path });
    if (q.action === "list")
      return json({ entries: [], threads: 1, revision: 1 });
    return json({ stage: "idle" });
  });
  await page.route("**/api/analysis/offline-turn?**", (route) =>
    route.fulfill({ json: position(false, 0, "values") }),
  );
  await page.goto("/solver/real?new=1");
  const panel = page.locator(".study-editor");
  const field = (name: string) => panel.getByLabel(name, { exact: true });
  const button = (name: string) =>
    panel.getByRole("button", { name, exact: true });
  const compute = () =>
    panel.getByRole("tab", { name: "Compute", exact: true }).click();
  const board = "Jh 9d 2d";
  await field("Board").fill(board);
  await field("Pot bb").fill("2");
  await field("Effective stack bb").fill("9");
  for (const [seat, hand] of [
    ["OOP", "Ts8s:100"],
    ["IP", "AsKh:50"],
  ]) {
    await panel
      .locator(".study-range-switch button")
      .filter({ hasText: seat })
      .click();
    const raw = panel.locator(".study-range-raw:visible");
    if (!(await raw.locator("textarea").isVisible()))
      await raw.locator("summary").click();
    await raw.locator("textarea").fill(hand);
  }
  await compute();
  const plan = button("Check resources"),
    solve = button("Solve and save");
  await expect(button("Retry CPU check")).toBeVisible();
  offline = false;
  await button("Retry CPU check").click();
  await expect(plan).toBeEnabled();
  await field("Training tables").selectOption("32");
  const bounds = await solve.boundingBox();
  await plan.click();
  await expect(solve).toBeEnabled();
  await expect(solve).toBeInViewport({ ratio: 1 });
  expect(await solve.boundingBox()).toEqual(bounds);
  await field("Iteration cap").fill("12");
  await expect(solve).toBeDisabled();
  await expect(panel.locator("[data-cpu-step]")).toContainText(
    "Inputs changed",
  );
  await plan.click();
  await solve.click();
  try {
    await expect.poll(() => polls).toBeGreaterThanOrEqual(2);
    await expect(page).toHaveURL(/new=1/);
    await expect(panel.locator("[data-cpu-step]")).toHaveText("Reconnecting…");
  } finally {
    release();
  }
  const copy = page.locator("[data-copy-input]");
  await expect(copy).toBeVisible();
  await copy.click();
  await expect(field("Board")).toHaveValue(board);
  await compute();
  await expect(field("Iteration cap")).toHaveValue("12");
  await expect(field("Training tables")).toHaveValue("32");
  await expect(plan).toBeEnabled();
  await expect(solve).toBeDisabled();
  expect(runs).toBe(1);

  // No automatic second solve. Exercise explicit cancellation on the copy,
  // then a separate save that cannot identify its archive.
  await plan.click();
  await solve.click();
  await button("Cancel solve").click();
  await expect(panel).toContainText("Cancelled by user");
  await expect(field("Iteration cap")).toHaveValue("12");
  await expect(solve).toBeDisabled();
  await plan.click();
  await solve.click();
  await expect(panel).toContainText("Could not verify the saved study");
  await expect(page).toHaveURL(/new=1/);
  await expect(solve).toBeDisabled();
  expect(runs).toBe(3);
});
