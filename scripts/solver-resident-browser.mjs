import { chromium } from "playwright";
import { fork } from "node:child_process";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { once } from "node:events";
import { expect } from "@playwright/test";
const {
  RIVERLINE_TEST_PYTHON: python,
  RIVERLINE_TEST_CUDA: worker,
  RIVERLINE_TEST_BUILD: buildSha256,
} = process.env;
assert.ok(python && worker && buildSha256);
const binary16 = process.env.RIVERLINE_TEST_RIVER_BINARY16 === "1";
const dir = await mkdtemp(join(tmpdir(), "riverline-browser-"));
console.log(dir);
const config = join(dir, "gpu.json");
await writeFile(
  config,
  JSON.stringify({
    python,
    worker,
    buildSha256,
    sourceCommit: process.env.RIVERLINE_TEST_CUDA_SOURCE,
    evaluationRoot: process.env.RIVERLINE_TEST_EVALUATION_ROOT,
    ...(binary16 ? { riverBinary16: true } : {}),
  }),
);
const app = fork(
  "runtime/server.ts",
  ["--serve", "--resident-flop-config", config],
  {
    execArgv: ["--import", "tsx"],
    windowsHide: true,
    env: {
      ...process.env,
      RIVERLINE_PORT: "0",
      RIVERLINE_DATA: join(dir, "data"),
    },
  },
);
const ready = once(app, "message");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.RIVERLINE_TEST_EDGE
    ? { executablePath: process.env.RIVERLINE_TEST_EDGE }
    : {}),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
page.setDefaultTimeout(4000);
page.on("pageerror", (e) => console.log(e.message));
const calls = [];
page.on("request", (req) => {
  if (req.method() === "POST") calls.push(req.postDataJSON()?.tool);
});
try {
  const [{ port }] = await ready;
  const url = "http://127.0.0.1:" + port + "/solver/real?new=1";
  const api = "http://127.0.0.1:" + port + "/api/analysis/resident-flop";
  assert.equal(
    (await page.request.post(api, { data: { op: "solve" } })).status(),
    403,
  );
  await page.goto(url);
  const session = await (
    await page.request.get("http://127.0.0.1:" + port + "/api/analysis/session")
  ).json();
  assert.equal(session.residentFlop, true);
  const mainline = !!process.env.RIVERLINE_TEST_CUDA_SOURCE;
  assert.equal(session.residentDcfr, mainline ? true : undefined);
  assert.equal(session.residentRiverBinary16, binary16 ? true : undefined);
  assert.equal(
    (
      await page.request.post(api, {
        headers: { "X-Riverline-Session": session.token },
        data: { op: "query", id: "../outside" },
      })
    ).status(),
    422,
  );
  const edit = page.getByRole("region", { name: "研究配置面板" });
  const field = (name) => edit.getByLabel(name, { exact: true });
  await field("公共牌").fill("8h 7d 2c");
  await field("根底池 bb").fill("20");
  await field("有效后手 bb").fill("90");
  for (const [seat, text] of [
    ["OOP", "KdAc:25 3d4d:100"],
    ["IP", "AhJs:100 5c6c:30 4d3d:10"],
  ]) {
    await edit
      .getByRole("button", { name: new RegExp("^" + seat + " ") })
      .first()
      .click();
    const box = edit.getByLabel(seat + "图形范围", { exact: true });
    await box.getByText("导入文本 / 我的范围预设", { exact: true }).click();
    await box.getByLabel(seat + "导入范围文本", { exact: true }).fill(text);
    await box
      .getByRole("button", { name: "导入范围文本", exact: true })
      .click();
  }
  await edit.getByRole("tab", { name: "行动树与计算" }).click();
  for (const [street, oop, ip] of [
    ["翻牌", "33%,75%", "33%,75%"],
    ["转牌", "50%,75%", "50%,75%"],
    ["河牌", "33%,75%", "75%,100%"],
  ]) {
    await field(street + " 加注上限").selectOption("1");
    for (const [seat, bet] of [
      ["OOP", oop],
      ["IP", ip],
    ]) {
      await field(street + " " + seat + " 下注").fill(bet);
      await field(street + " " + seat + " 加注").fill("60%");
    }
  }
  const launch = page.getByRole("button", { name: "GPU 研究 · Beta" });
  const dialog = page.getByRole("dialog", { name: "全常驻 GPU 研究" });
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  await launch.click();
  if (!mainline) {
    await expect(button("预检并用 GPU 求解")).toBeDisabled();
    console.log("Legacy worker blocked");
    process.exitCode = 0;
  } else {
    const progress = page.getByRole("progressbar", { name: "GPU 迭代进度" });
    async function solveStream() {
      const response = page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON().op === "solve",
      );
      await solve.click();
      await expect(progress).toBeVisible();
      const res = await response;
      assert.equal(res.headers()["content-type"], "application/x-ndjson");
      const events = (await res.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const frames = events.filter((e) => e.progress).map((e) => e.progress);
      assert.equal(frames[0].stage, "preflight");
      assert.ok(
        frames.every(
          (frame, i) =>
            frame.rounds <= frame.limit &&
            (!i || frame.rounds >= frames[i - 1].rounds),
        ),
      );
      return { frames, last: events.at(-1) };
    }
    await dialog.getByLabel("GPU 固定轮数").fill("4");
    await dialog.getByLabel("GPU 显存上限").fill("400");
    const solve = button("预检并用 GPU 求解");
    await button("预检显存").click();
    await expect(dialog).toContainText("显存不足", { timeout: 15000 });
    await expect(solve).toBeDisabled();
    assert.equal(calls.includes("real_analysis_start"), false);
    assert.deepEqual(await readdir(join(dir, "data", "resident-flop-v1")), []);
    await dialog.getByLabel("GPU 显存上限").fill("401");
    const denied = await solveStream();
    assert.equal(denied.last.code, "CUDA_OVER_BUDGET");
    await expect(progress).toHaveCount(0);
    await expect(dialog).toContainText("显存不足");
    await dialog.getByLabel("GPU 显存上限").fill("1024");
    const fixed = await solveStream();
    assert.equal(fixed.last.result.rounds, 4);
    assert.deepEqual(
      [...new Set(fixed.frames.map((frame) => frame.stage))],
      ["preflight", "prepare", "train", "save", "verify", "open"],
    );
    const study = page.locator(".hu-research-workbench");
    const current = study.locator(".spot-current");
    const move = (name) =>
      current.getByRole("button", { name }).first().click();
    await expect(study).toBeVisible({ timeout: 30000 });
    await expect(current).toContainText("6.6 bb");
    await expect(study.locator(".hu-right")).toContainText("权益 EQ");
    await expect(study.locator(".hu-right")).not.toContainText("NaN");
    const [id] = await readdir(join(dir, "data", "resident-flop-v1"));
    const r = JSON.parse(
      await readFile(
        join(dir, "data", "resident-flop-v1", id, "receipt.json"),
        "utf8",
      ),
    );
    console.log({
      nodes: r.publicNodes,
      counts: r.handCounts,
      samples: r.memory.resident_samples,
      localPeak: r.memory.local_peak,
      nlDelta: r.memory.nonlocal_peak - r.memory.nonlocal_base,
    });
    assert.deepEqual(r.handCounts, [2, 3]);
    assert.equal(r.gpu.rounds, 4);
    assert.equal(r.averageStorage, undefined);
    assert.equal(r.gpu.state_bytes, r.fp32TableBytes);
    await page.screenshot({ path: join(dir, "flop.png") });
    const originalViewport = page.viewportSize();
    await page.setViewportSize({ width: 1280, height: 720 });
    const pane = study.locator(".hu-inspector .hu-scroll");
    const cards = pane.locator(".hu-combos article");
    for (const [name, count] of [
      ["43s", 4],
      ["AA", 6],
      ["AKo", 12],
    ]) {
      await study.getByRole("button", { name, exact: true }).first().click();
      await page.mouse.move(1, 1);
      await expect(cards).toHaveCount(count);
      await expect(cards.last()).toBeInViewport({ ratio: 0.99 });
      assert.ok(
        await pane.evaluate(
          (el) => el.scrollTop === 0 && el.scrollHeight <= el.clientHeight + 1,
        ),
        name + " should fit without scrolling",
      );
    }
    await page.setViewportSize(originalViewport);
    if (process.env.RIVERLINE_TEST_EVALUATION_ROOT) {
      const done = page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON().op === "evaluate",
        { timeout: 30000 },
      );
      await page.getByRole("button", { name: "生成 EV 与报告" }).click();
      const frames = (await (await done).text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      assert.deepEqual(
        frames.filter((x) => x.progress).map((x) => x.progress.rounds),
        Array.from({ length: 51 }, (_, i) => i),
      );
      assert.equal(frames.at(-1).result.manifest, r.manifestSha256);
      await expect(study.locator(".hu-inspector")).toContainText("行动 EV", {
        timeout: 15000,
      });
      await expect(study.locator('option[value="strategy-ev"]')).toHaveCount(1);
      // A derived archive with another source digest must never provide EV.
      const file = join(dir, "data", "resident-flop-v1", id, "values.json");
      const saved = await readFile(file, "utf8");
      try {
        await writeFile(
          file,
          JSON.stringify({
            ...JSON.parse(saved),
            sourceManifestSha256: "0".repeat(64),
          }),
        );
        const mismatch = await page.request.post(api, {
          headers: { "X-Riverline-Session": session.token },
          data: { op: "study", id, manifest: r.manifestSha256, path: [] },
        });
        const rejected = await mismatch.json();
        assert.equal(rejected.evaluationState, "invalid");
        assert.equal(rejected.evaluation, undefined);
        assert.equal(rejected.position.kind, "decision");
      } finally {
        await writeFile(file, saved);
      }
    }
    const bad = await page.request.post(api, {
      headers: { "X-Riverline-Session": session.token },
      data: { op: "query", id, manifest: "0".repeat(64), path: [], start: 0 },
    });
    assert.equal(bad.status(), 422);
    await page.reload();
    await expect(study).toBeVisible();
    if (process.env.RIVERLINE_TEST_EVALUATION_ROOT)
      await expect(study.locator(".hu-inspector")).toContainText("行动 EV");
    await page.getByRole("button", { name: "返回配置" }).click();
    await launch.click();
    const reopen = () =>
      dialog
        .getByRole("button", { name: /进入研究/ })
        .first()
        .click();
    await reopen();
    await expect(study).toBeVisible();
    await study.getByRole("button", { name: "详情", exact: true }).click();
    await expect(study).toContainText("权益分布");
    await study.getByRole("button", { name: "策略分组", exact: true }).click();
    await expect(study).toContainText("策略模式");
    await study.getByRole("button", { name: "策略", exact: true }).click();
    await page.getByRole("button", { name: "行动线移至左侧" }).click();
    const next = async (name) => {
      const response = page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON().op === "study",
      );
      await move(name);
      const res = await response;
      assert.equal(res.status(), 200);
      return (await res.json()).position;
    };
    for (const card of ["Qh", "Jc"]) {
      const ip = await next("过牌");
      assert.equal(ip.actor, 1);
      assert.equal(ip.rows[1].length, 3);
      assert.ok(ip.rows[1].some((r) => r.equity !== null));
      assert.equal((await next("过牌")).kind, "chance");
      if (process.env.RIVERLINE_TEST_EVALUATION_ROOT) {
        await page.getByRole("button", { name: "查看公共牌报告" }).click();
        const report = study.locator(".hu-chance-report");
        await expect(report.locator("tbody tr")).toHaveCount(
          card === "Qh" ? 49 : 48,
        );
        await expect(report.locator(".report-means")).not.toContainText("—");
        await report.getByRole("button", { name: card, exact: true }).click();
      } else
        await page.getByRole("button", { name: "选择公共牌 " + card }).click();
      await expect(current).toContainText("OOP");
      await page.screenshot({ path: join(dir, card + ".png") });
    }
    const back = page.getByRole("button", { name: "回到翻牌" });
    const reset = page.waitForResponse(
      (r) => r.url() === api && r.request().postDataJSON()?.path?.length === 0,
    );
    await back.click();
    assert.equal((await reset).status(), 200);
    await expect(study.locator(".spot-deal")).toHaveCount(0);
    await expect(back).toBeDisabled();
    await expect(current).toContainText("6.6 bb");
    const raised = await next(/6\.6 bb/);
    assert.equal(raised.context.potBb, 26.6);
    await next(/26\.52 bb/);
    await expect(current).toContainText("跟注");
    await page.screenshot({ path: join(dir, "raise.png") });
    await page.getByRole("button", { name: "返回配置" }).click();
    await launch.click();
    await dialog.getByLabel("GPU 求解算法").selectOption("DCFR");
    await dialog.getByLabel("GPU 固定轮数").fill("60");
    await dialog.getByLabel("GPU 半 NashConv 目标").fill("100");
    const early = await solveStream();
    assert.equal(early.last.result.rounds, 25);
    assert.ok(
      early.frames.every((frame) => frame.limit === 60 && frame.rounds <= 25),
    );
    assert.equal(early.frames.at(-1).reachedTarget, true);
    await expect(page.locator(".hu-compact-bar")).toContainText(
      "检查点达到目标",
      { timeout: 30000 },
    );
    await expect(page.locator(".hu-compact-bar")).toContainText("25 / 60");
    await page.reload();
    await expect(study).toBeVisible();
    await expect(page.locator(".hu-compact-bar")).toContainText("25 / 60");
    assert.equal(calls.includes("real_analysis_start"), false);
    console.log("PASS");
  }
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(-640));
  await page.screenshot({ path: join(dir, "failure.png") });
  throw e;
} finally {
  await browser.close();
  app.kill();
}
