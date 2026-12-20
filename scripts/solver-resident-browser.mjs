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
  const launch = page.getByRole("button", { name: "GPU 试算 · Beta" });
  const dialog = page.getByRole("dialog", { name: "全常驻 GPU 试算" });
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  await launch.click();
  if (binary16) {
    const opt = dialog.getByRole("checkbox", { name: "河牌均策半宽" });
    await expect(opt).not.toBeChecked();
    await opt.check();
    await expect(
      dialog.locator('input[type="number"]').first(),
    ).toHaveAttribute("max", "256");
  }
  await dialog.getByLabel("GPU 固定轮数").fill("4");
  await dialog.getByLabel("GPU 显存上限").fill("400");
  const solve = button("预检并用 GPU 求解");
  if (mainline) {
    await button("仅估算显存").click();
    await expect(dialog).toContainText("超过当前显存上限");
    assert.deepEqual(await readdir(join(dir, "data", "resident-flop-v1")), []);
  }
  await solve.click();
  await expect(dialog).toContainText("显存不足", { timeout: 15000 });
  assert.equal(calls.includes("real_analysis_start"), false);
  assert.deepEqual(await readdir(join(dir, "data", "resident-flop-v1")), []);
  await dialog.getByLabel("GPU 显存上限").fill("1024");
  await solve.click();
  await expect(dialog).toContainText("25.00%", { timeout: 30000 });
  await expect(dialog).toContainText("下注 6.6 bb");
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
  if (binary16) {
    assert.equal(r.averageStorage, "river-binary16/1");
    assert.equal(r.gpu.state_bytes, r.residentTableBytes);
    assert.ok(r.fp32TableBytes > r.residentTableBytes);
    assert.equal(r.archiveAverageEncoding, "little-endian-fp32");
    console.log({ table: r.residentTableBytes, fp32: r.fp32TableBytes });
  } else {
    assert.equal(r.averageStorage, undefined);
    assert.equal(r.gpu.state_bytes, r.fp32TableBytes);
  }
  await page.screenshot({ path: join(dir, "flop.png") });
  const bad = await page.request.post(api, {
    headers: { "X-Riverline-Session": session.token },
    data: { op: "query", id, manifest: "0".repeat(64), path: [], start: 0 },
  });
  assert.equal(bad.status(), 422);
  await page.reload();
  await launch.click();
  await button("重开上次 GPU 存档").click();
  await expect(dialog).toContainText("25.00%");
  await expect(dialog.locator("header + div")).toContainText(
    binary16 ? "河牌均策半宽" : "FP32",
  );
  for (const card of ["Qh", "Jc"]) {
    await button("过牌").click();
    await expect(dialog).toContainText("IP 行动");
    await button("过牌").click();
    await button("发牌 " + card).click();
    await expect(dialog).toContainText("OOP 行动");
    await expect(dialog.locator("table tbody tr")).toHaveCount(2);
    console.log((await dialog.innerText()).slice(0, 240));
    await page.screenshot({ path: join(dir, card + ".png") });
  }
  assert.equal(calls.includes("real_analysis_start"), false);
  await button("回到翻牌").click();
  await button("下注 6.6 bb").click();
  await expect(dialog).toContainText("加至 26.52 bb");
  await button("加至 26.52 bb").click();
  await expect(dialog).toContainText("跟注");
  await page.screenshot({ path: join(dir, "raise.png") });
  if (mainline) {
    await button("关闭").click();
    await launch.click();
    await dialog.getByLabel("GPU 求解算法").selectOption("DCFR");
    await dialog.getByLabel("GPU 固定轮数").fill("60");
    await dialog.getByLabel("GPU 半 NashConv 目标").fill("100");
    await solve.click();
    await expect(dialog).toContainText("检查点达到目标", { timeout: 30000 });
    await expect(dialog).toContainText("25 / 60");
    await page.reload();
    await launch.click();
    await button("重开上次 GPU 存档").click();
    await expect(dialog).toContainText("DCFR");
    await expect(dialog).toContainText("25 / 60");
    assert.equal(calls.includes("real_analysis_start"), false);
  }
  console.log("PASS");
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(-640));
  await page.screenshot({ path: join(dir, "failure.png") });
  throw e;
} finally {
  await browser.close();
  app.kill();
}
