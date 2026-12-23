// Only use an isolated acceptance directory containing the desktop launch config.
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn, execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync, readFileSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { checkBuild } from "../scripts/product-delivery.mjs";

const payload = resolve(process.argv[2]),
  qa = resolve(process.argv[3]),
  ready = join(qa, "port.txt"),
  file = join(qa, "client.json");
assert.equal(process.env.RIVERLINE_RESEARCH_FILE, file);
assert(
  !existsSync(ready) &&
    !existsSync(file) &&
    existsSync(join(qa, "config.json")),
);
assert(
  !existsSync(join(qa, "independent-original-hu-cpu-desktop")),
  "Only use a fresh QA directory",
);
const ref = (name) =>
  execFileSync("git", ["rev-parse", name], { encoding: "utf8" }).trim();
let runtime, base, token, page, browser, submission, jobId, derived;
async function boot() {
  runtime = spawn(
    join(payload, "node.exe"),
    [
      "server.mjs",
      "--independent-product-config",
      join(qa, "config.json"),
      "--desktop-ready-file",
      ready,
    ],
    { cwd: payload, windowsHide: true, stdio: ["pipe", "ignore", "inherit"] },
  );
  for (
    let i = 0;
    i < 150 && !existsSync(ready) && runtime.exitCode == null;
    i++
  )
    await sleep(100);
  base = "http://127.0.0.1:" + readFileSync(ready, "utf8");
  checkBuild(
    await (await fetch(base + "/build.json")).json(),
    ref("HEAD"),
    ref("HEAD:src"),
  );
  token = (await (await fetch(base + "/api/analysis/session")).json()).token;
}
async function stop() {
  runtime.stdin.end("close\n");
  for (let i = 0; i < 80 && runtime.exitCode == null; i++) await sleep(100);
  if (runtime.exitCode == null) runtime.kill();
  rmSync(ready, { force: true });
}
const desktop = () => ({ "x-riverline-session": token });
const agent = () => ({
  authorization: "Bearer " + JSON.parse(readFileSync(file, "utf8")).token,
});
async function post(body, path = "/api/research", headers = desktop()) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const result = await r.json();
  if (!r.ok) throw Error(r.status + " " + result.message);
  return result;
}
async function call(tool, input = {}, headers) {
  const r = await post({ tool, input }, undefined, headers);
  if (!r.ok) throw Error(r.code + " " + r.message);
  return r.data;
}
const button = (name) =>
  page.getByRole("button", { name, exact: true }).first();
async function grant(name) {
  await button(name).click();
  await page
    .getByRole("button", { name, exact: true, pressed: true })
    .first()
    .waitFor();
}
async function tools() {
  const client = new Client({ name: "research-accept", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: join(payload, "node.exe"),
        args: [join(payload, "research.cjs"), "mcp"],
        env: { RIVERLINE_RESEARCH_FILE: file },
      }),
    );
    const r = await client.callTool({ name: "study_list", arguments: {} });
    assert.equal(r.structuredContent.ok, true);
    return (await client.listTools()).tools.length;
  } finally {
    await client.close();
  }
}
try {
  await boot();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (
      r.url().endsWith("/api/research") &&
      r.postDataJSON()?.tool === "experiment.submit"
    )
      submission = r.postDataJSON().input;
  });
  await assert.rejects(
    post({ tool: "study.list", input: {} }, undefined, {}),
    /403/,
  );
  await page.goto(base + "/solver/real?new=1");
  await button("打开研究").click();
  await button("AI 接入").click();
  await grant("只读");
  await page.screenshot({ path: join(qa, "access.png") });
  const old = agent();
  assert.equal(
    (await post({ tool: "job.list", input: {} }, undefined, old)).code,
    "INFORMATION_RESTRICTED",
  );
  const cli = JSON.parse(
    execFileSync(
      join(payload, "node.exe"),
      [join(payload, "research.cjs"), "study.list", "{}"],
      { encoding: "utf8", windowsHide: true },
    ),
  );
  assert.equal(cli.ok, true);
  assert.equal(await tools(), 13);
  await grant("读写与计算");
  await assert.rejects(
    post({ tool: "study.list", input: {} }, undefined, old),
    /403/,
  );
  assert.equal(await tools(), 20);
  const access = agent();
  await grant("关闭");
  await assert.rejects(
    post({ tool: "study.list", input: {} }, undefined, access),
    /403/,
  );
  console.log("Scopes OK, CLI and MCP OK");
  assert.equal((await call("study.list")).total, 0, "Use a fresh QA profile");
  const plan = {
    kind: "solve",
    name: "River test",
    board: ["2c", "7d", "Jh", "9s", "4c"],
    ranges: { kind: "explicit", oop: "AcAd,QcQd:50", ip: "KcKd,AcAh" },
    hero: { seat: 0, combo: "AcAd" },
    potBb: 20,
    stackBb: 80,
    streets: [
      { oopBetsPct: [75], ipBetsPct: [75], raiseCap: 1, raises: ["jam"] },
    ],
    bits: 32,
    threads: 1,
    mode: "standard",
    rounds: 20,
    targetPctPot: 0.05,
    maxSeconds: 30,
    audit: true,
  };
  const { previewId, intentId, cost } = await call("solve.preview", plan);
  assert.deepEqual(cost.blocked, []);
  assert.equal(cost.targetCbb, 1);
  const original = { plan, previewId, intentId, requestId: randomUUID() };
  const first = await call("solve.submit", original);
  const phases = new Set();
  let st = first;
  for (let i = 0; i < 320 && ["running", "queued"].includes(st.status); i++) {
    await sleep(50);
    st = await call("job.get", { jobId: first.jobId });
    if (st.progress) phases.add(st.progress.stage);
  }
  console.log("CPU stages", Array.from(phases));
  assert.equal(st.status, "succeeded", st.message);
  assert.deepEqual(st.plan, plan);
  assert.equal(st.result.receipt.audited, true);
  assert.equal((await call("solve.submit", original)).jobId, first.jobId);
  await assert.rejects(
    call("solve.submit", { ...original, plan: { ...plan, rounds: 21 } }),
    /IDEMPOTENCY_CONFLICT/,
  );
  const { studyId } =
    (await call("study.list")).entries.find(
      (e) => e.title.includes("River test") && !e.title.includes("锁"),
    ) ?? {};
  assert.equal(studyId, st.result.studyId);
  const path = [1],
    times = [];
  let before;
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    before = await call("node.inspect", { studyId, path });
    times.push(Math.round(performance.now() - start));
  }
  console.log("Node ms", times, before.actions, before.frequencies);
  assert(before.actions.includes("fold"));
  assert.equal(before.assessment.targetMet, false);
  assert.equal(before.assessment.rounds, 20);
  const combo = await call("combo.inspect", {
    studyId,
    path,
    seat: 1,
    combo: "KcKd",
  });
  assert.equal(combo.node.actions[0], "fold");
  const range = await call("range.report", { studyId, path, seat: 1 });
  assert(Object.keys(range.classes).length > 0);
  await assert.rejects(
    call("node.inspect", { studyId, path: [255] }),
    /INVALID_PATH/,
  );
  await page.goto(
    base +
      "/solver/real?offlineProfile=solutions&offlineStudy=study-" +
      studyId +
      "&offlinePath=1",
  );
  await button("节点锁定").click();
  const start = performance.now();
  await button("预览约束").click();
  await button("提交实验").click();
  const previewMs = Math.round(performance.now() - start);
  await page.getByLabel("原档和派生档比较").waitFor({ timeout: 12000 });
  console.log(
    "Preview incl click",
    previewMs,
    "total ms",
    Math.round(performance.now() - start),
  );
  const contrast = await page
    .locator(".rl-lock-primary > span")
    .evaluate((e) => {
      const lum = (s) =>
        s
          .match(/\d+/g)
          .slice(0, 3)
          .map(Number)
          .reduce(
            (sum, n, i) =>
              sum +
              [0.2126, 0.7152, 0.0722][i] *
                (n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4),
            0,
          );
      const a = lum(getComputedStyle(e).color),
        b = lum(getComputedStyle(e.parentElement).backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
  console.log("Link contrast", contrast);
  assert(contrast >= 4.5);
  await page.screenshot({ path: join(qa, "lock.png") });
  await button("锁点比较").click();
  await page
    .getByLabel("原档和派生档比较")
    .getByText("弃牌", { exact: true })
    .waitFor();
  const job = await call("experiment.submit", {
    ...submission,
    requestId: randomUUID(),
  });
  jobId = job.jobId;
  assert.equal(job.status, "succeeded");
  assert.equal((await call("job.list")).length, 2);
  await assert.rejects(
    call("experiment.submit", {
      ...submission,
      plan: { ...submission.plan, rounds: 99 },
    }),
    /IDEMPOTENCY_CONFLICT/,
  );
  derived = job.result.studyId;
  assert.notEqual(derived, studyId);
  const t = job.result.quality.solution.targets[0];
  console.log("Target", t);
  assert(Math.abs(t.target - t.onReference) < 1e-5);
  assert.equal((await call("study.list")).total, 2);
  assert.deepEqual(
    (await call("node.inspect", { studyId, path })).frequencies,
    before.frequencies,
  );
  await page.getByText("打开派生档", { exact: true }).click();
  await page.waitForURL("**" + derived);
  await page.locator(".rl-study-reader .study-content").waitFor();
  await button("打开研究").click();
  await button("AI 接入").click();
  await grant("只读");
  const viewer = agent();
  const show = (q) =>
    call("view.show", { studyId, path: [], panel: "strategy", ...q }, viewer);
  await assert.rejects(show({}), /VIEW_UNAVAILABLE/);
  await button("进入 AI 演示").click();
  await button("退出演示").waitFor();
  for (
    let i = 0;
    i < 30 && !(await call("capabilities.get", {}, viewer)).presentation.active;
    i++
  )
    await sleep(100);
  await assert.rejects(show({ combo: "AhAd" }), /COMBO_NOT_FOUND/);
  assert.equal((await show({ combo: "AdAc" })).status, "shown");
  await page.locator('.hu-research-workbench[data-tab="strategy"]').waitFor();
  const current = () => call("view.current", {}, viewer);
  await assert.rejects(current(), /VIEW_UNAVAILABLE/);
  await button("AI 研究助手").click();
  await page.getByLabel("当前节点策略").waitFor();
  await button("共享当前视图").click();
  await page.getByText(/已连接本机 Agent 接口/).waitFor();
  const shared = await current();
  assert.equal(shared.focus.studyId, studyId);
  assert.deepEqual(shared.focus.path, []);
  assert.equal(shared.focus.seat, 0);
  assert.match(shared.focus.combo, /^(AdAc|AcAd)$/);
  assert.deepEqual(
    shared.facts.combo.strategy,
    (
      await call(
        "combo.inspect",
        { studyId, path: [], seat: 0, combo: "AcAd" },
        viewer,
      )
    ).strategy,
  );
  await button("收起研究助手").click();
  assert.equal((await show({ studyId: derived })).referenceComparison, true);
  const moved = await current();
  assert.notEqual(shared.revision, moved.revision);
  assert.equal(moved.focus.studyId, derived);
  assert.equal(moved.focus.combo, undefined);
  await page.getByLabel("原档与派生档对照").waitFor();
  await button("上一个").click();
  await page
    .getByRole("button", { name: "下一个", exact: true, disabled: false })
    .first()
    .waitFor();
  await button("退出演示").click();
  for (
    let i = 0;
    i < 20 && (await call("capabilities.get", {}, viewer)).presentation.active;
    i++
  )
    await sleep(100);
  await assert.rejects(show({}), /VIEW_UNAVAILABLE/);
  await assert.rejects(current(), /VIEW_UNAVAILABLE/);
  await page.goto("about:blank");
  await stop();
  await boot();
  assert.equal((await call("solve.submit", original)).result.studyId, studyId);
  assert.deepEqual((await call("job.get", { jobId: first.jobId })).plan, plan);
  assert.equal((await call("job.get", { jobId })).result.studyId, derived);
  assert.equal((await call("experiment.submit", submission)).jobId, jobId);
  const compared = await call("node.compare", {
    studyId,
    path,
    otherStudyId: derived,
    otherPath: path,
  });
  assert(
    Math.abs(
      compared.after.frequencies[before.actions.indexOf("fold")] - t.achieved,
    ) < 1e-5,
  );
  assert.deepEqual(errors, []);
  console.log("PASS browser, reread, reference, replay and restart");
} catch (e) {
  if (page) console.log((await page.locator("body").innerText()).slice(-450));
  throw e;
} finally {
  await browser?.close();
  if (runtime) await stop();
}
