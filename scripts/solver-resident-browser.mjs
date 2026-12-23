import { chromium } from "playwright";
import { fork } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
  await edit.getByRole("tab", { name: "行动树" }).click();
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
  const launch = async () => {
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await page.getByRole("button",{name:"GPU",exact:true}).click();
  };
  const dialog = page.locator(".run-gpu");
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  await launch();
  if (!mainline) {
    await expect(button("开始分析并保存")).toBeDisabled();
    console.log("Legacy worker blocked");
    process.exitCode = 0;
  } else {
    const progress = page.getByRole("progressbar", { name: "GPU 迭代进度" });
    async function solveStream() {
      await button("预检资源").click();
      await expect(solve).toBeEnabled({timeout:15000});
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
    // The fixed FP32 reference below exercises CFR+ even when DCFR is the default.
    await dialog.getByLabel("GPU 求解算法").selectOption("CFR+");
    await dialog.getByLabel("GPU 固定轮数").fill("4");
    await dialog.getByLabel("GPU 显存上限").fill("400");
    const solve = button("开始分析并保存");
    await button("预检资源").click();
    await expect(dialog).toContainText("显存不足", { timeout: 15000 });
    await expect(solve).toBeDisabled();
    assert.equal(calls.includes("real_analysis_start"), false);
    assert.deepEqual(await readdir(join(dir, "data", "resident-flop-v1")), []);
    await dialog.getByLabel("GPU 显存上限").fill("401");
    await button("预检资源").click();
    await expect(dialog).toContainText("显存不足",{timeout:15000});
    await expect(solve).toBeDisabled();
    await expect(progress).toHaveCount(0);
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
    for (const width of [1024, 1152, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      const header = page.locator('[aria-label="GPU 研究工具"]');
      assert.ok(
        await header.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll("button")].every(
              (b) => b.getBoundingClientRect().right <= innerWidth,
            ),
        ),
        "GPU actions must fit at " + width,
      );
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    const pane = study.locator(".hu-inspector .hu-scroll");
    const cards = pane.locator('[aria-label="手牌组合"] > article');
    for (const [name, count] of [
      ["43s", 4],
      ["AA", 6],
      ["AKo", 12],
    ]) {
      await study.getByRole("button", { name, exact: true }).first().click();
      await page.mouse.move(1, 1);
      await expect(cards).toHaveCount(count);
      await cards.last().scrollIntoViewIfNeeded();
      await expect(cards.last()).toBeInViewport({ ratio: 0.95 });
      assert.ok(await cards.evaluateAll(cards => cards.every(card => {
        const bounds = card.getBoundingClientRect();
        return [...card.children].every(child => {
          const rect = child.getBoundingClientRect();
          return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1 &&
            rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
        });
      })), name + " card content must fit within its border");

    }
    await page.setViewportSize(originalViewport);
    if (process.env.RIVERLINE_TEST_EVALUATION_ROOT) {
      const framesOf = async (response) => (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
      const live = page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON().includeEv === true,
        { timeout: 30000 },
      );
      await page.getByRole("button", { name: "查看节点 EV", exact: true }).first().click();
      assert.equal((await framesOf(await live)).at(-1).result.evaluationState, "ready");
      const folder = join(dir, "data", "resident-flop-v1", id);
      assert.ok(!(await readdir(folder)).some((name) => /^values\.(json|rls)$/.test(name)));
      const done = page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON().op === "archive",
        { timeout: 30000 },
      );
      await page.getByRole("button", { name: "更多", exact: true }).click();
      await page.getByRole("button", { name: "归档整树 · S3 Full", exact: true }).click();
      const frames = await framesOf(await done);
      assert.deepEqual(
        frames.filter((x) => x.progress).map((x) => x.progress.rounds),
        Array.from({ length: 51 }, (_, i) => i),
      );
      assert.equal(frames.at(-1).result.manifest, r.manifestSha256);
      await expect(page.getByRole("dialog")).toContainText("整树研究档已保存");
      await page.keyboard.press("Escape");
      await expect(study.locator(".rl-actions")).toContainText("行动 EV", {
        timeout: 15000,
      });
      await expect(study.locator('option[value="strategy-ev"]')).toHaveCount(1);
      // A derived archive with another source digest must never provide EV.
      const file = join(folder, "values.json");
      const saved = await readFile(file, "utf8");
      const catalog = await page.request.get(
        new URL("/api/analysis/offline-turn?profile=solutions", api).href,
        { headers: { "X-Riverline-Session": session.token } },
      );
      assert.equal(catalog.status(), 200);
      const key = "study-" + JSON.parse(saved).manifestSha256;
      assert.ok((await catalog.json()).entries.some((entry) => entry.key === key));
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
    const press = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await press("保存研究");
    await page.getByLabel("研究名称").fill("GPU 浏览器回归");
    await press("保存当前位置");
    await expect(page.getByRole("dialog")).toContainText("已保存研究");
    await page.keyboard.press("Escape");
    await press("更多");
    await press("导出研究到本地工作区");
    await expect(page.getByRole("dialog")).toContainText("研究已导出到", {
      timeout: 20000,
    });
    const [copy] = await readdir(join(dir, "data", "gpu-exports"));
    const exported = join(dir, "data", "gpu-exports", copy);
    assert.equal(
      JSON.parse(await readFile(join(exported, "study.json"), "utf8")).name,
      "GPU 浏览器回归",
    );
    assert.equal(
      JSON.parse(await readFile(join(exported, "receipt.json"), "utf8"))
        .manifestSha256,
      r.manifestSha256,
    );
    await page.keyboard.press("Escape");
    const bad = await page.request.post(api, {
      headers: { "X-Riverline-Session": session.token },
      data: { op: "query", id, manifest: "0".repeat(64), path: [], start: 0 },
    });
    assert.equal(bad.status(), 422);
    await page.reload();
    await expect(study).toBeVisible();
    if (process.env.RIVERLINE_TEST_EVALUATION_ROOT)
      await expect(study.locator(".rl-actions")).toContainText("行动 EV");
    await page.getByRole("button", { name: "返回配置" }).click();
    await page.getByRole("button",{name:"打开研究",exact:true}).click();
    const reopen = () =>
      page.locator(".compact-shelf:visible")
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
      if ((res.headers()["content-type"] ?? "").includes("ndjson")) {
        const events = (await res.text()).trim().split("\n").map((line) => JSON.parse(line));
        return events.at(-1).result.position;
      }
      return (await res.json()).position;
    };
    for (const card of ["Qh", "Jc"]) {
      const ip = await next("过牌");
      assert.equal(ip.actor, 1);
      assert.equal(ip.rows[1].length, 3);
      assert.ok(ip.rows[1].some((r) => r.equity !== null));
      await press("上步范围");
      await expect(study.locator(".hu-prior-action")).toContainText("过牌");
      await press("组合");
      await expect(
        study.locator('.hu-center option[value="line-reach"]'),
      ).toHaveCount(1);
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
      if (process.env.RIVERLINE_TEST_EVALUATION_ROOT) {
        await press("EV 构成");
        const task = page.waitForResponse(
          (res) =>
            res.url() === api &&
            res.request().postDataJSON().op === "attribute",
          { timeout: 60000 },
        );
        await press("读取 EV 构成");
        const attribution = await (await task).json();
        assert.equal(attribution.solution.contentHash, r.manifestSha256);
        const shown = attribution.rows.filter(
          (row) => row.coverage === "available",
        );
        assert.ok(shown.length > 0);
        for (const row of shown) {
          assert.equal(row.contributions.length, 6);
          assert.ok(
            Math.abs(row.probabilities.reduce((x, y) => x + y) - 1) < 1e-6,
          );
          assert.ok(
            Math.abs(row.contributions.reduce((x, y) => x + y) - row.nodeEv) <
              0.001,
          );
        }
        await press("矩阵");
        await expect(page.getByLabel("终局概率矩阵")).toBeVisible();
        await press("策略");
      }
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
    await launch();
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
  try {
    await browser.close();
  } finally {
    if (app.exitCode === null && app.signalCode === null) {
      const closed = once(app, "close");
      app.kill();
      await closed;
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
