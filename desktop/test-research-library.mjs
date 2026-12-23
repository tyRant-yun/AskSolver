// Acceptance with existing archives in an isolated QA desktop profile only.
// Requires copied studies, a launch config, and an explicit test-only marker.
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn, execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { checkBuild } from "../scripts/product-delivery.mjs";

const payload = resolve(process.argv[2]),
  qa = resolve(process.argv[3]);
const file = join(qa, "client.json"),
  ready = join(qa, "port.txt");
assert.equal(process.env.RIVERLINE_RESEARCH_FILE, file);
assert.equal(
  readFileSync(join(qa, "field-test-only"), "utf8").trim(),
  "disposable-profile",
);
assert(!existsSync(file) && !existsSync(ready));
const ref = (name) =>
  execFileSync("git", ["rev-parse", name], { encoding: "utf8" }).trim();
const runtime = spawn(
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
const client = new Client({ name: "riverline-research-field", version: "1" });
let browser, page;
const now = () => Math.round(performance.now());
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const root = [0, 0, "2c", 0, 0, "6s"],
  path = [...root, 2];
const request = async (name, args = {}) =>
  (await client.callTool({ name, arguments: args })).structuredContent;
async function call(name, args = {}) {
  const r = await request(name, args);
  if (!r?.ok) throw Error(r?.code + " " + r?.message);
  return r.data;
}
async function navigate(id) {
  const row = page
    .locator(".study-files article")
    .filter({ has: page.locator("a[href*='" + id + "']") });
  const current = page.getByRole("group", { name: "当前节点行动" });
  const started = now();
  await row.getByRole("link", { name: "打开", exact: true }).click();
  await current.getByText("OOP", { exact: true }).waitFor();
  const open = now(),
    at = [];
  for (const card of ["2c", "6s"]) {
    await current.getByRole("button", { name: "过牌" }).click();
    await current.getByText("IP", { exact: true }).waitFor();
    at.push(now() - open);
    await current.getByRole("button", { name: "过牌" }).click();
    const deal = page
      .getByRole("dialog")
      .getByRole("button", { name: "选择公共牌 " + card });
    await deal.waitFor();
    at.push(now() - open);
    await deal.click();
    await current.getByText("OOP", { exact: true }).waitFor();
    at.push(now() - open);
  }
  await current.getByRole("button", { name: "下注至 15 bb · 75%底池" }).click();
  await current.getByRole("button", { name: "弃牌" }).waitFor();
  at.push(now() - open);
  console.log("Open ms", open - started, "cumulative route ms", at);
  await btn("节点锁定").click();
  return page.getByRole("dialog").filter({ hasText: "节点锁定" });
}
try {
  for (
    let i = 0;
    i < 150 && !existsSync(ready) && runtime.exitCode == null;
    i++
  )
    await sleep(100);
  const base = "http://127.0.0.1:" + readFileSync(ready, "utf8");
  checkBuild(
    await (await fetch(base + "/build.json")).json(),
    ref("HEAD"),
    ref("HEAD:src"),
  );
  browser = await chromium.launch({ channel: "chrome", headless: true });
  page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const openShelf = async () => {
    await page.goto(base + "/solver/real?new=1");
    await btn("打开研究").click();
    await page.locator(".study-files article").first().waitFor();
  };
  await openShelf();
  await btn("AI 接入").click();
  await btn("读写与计算").click();
  await page
    .getByRole("button", { name: "读写与计算", pressed: true })
    .waitFor();
  const conf = JSON.parse(
    await page.getByLabel("MCP 配置", { exact: true }).inputValue(),
  ).mcpServers.riverline;
  assert.equal(
    resolve(conf.command).toLowerCase(),
    join(payload, "node.exe").toLowerCase(),
  );
  assert.deepEqual(conf.args, [join(payload, "research.cjs"), "mcp"]);
  await client.connect(
    new StdioClientTransport({
      ...conf,
      env: { RIVERLINE_RESEARCH_FILE: file },
    }),
  );
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", {name:"本机 AI 接入"}).waitFor({state:"hidden"});
  assert(await page.locator(".study-files").isVisible(), "Escape should leave the library open");
  const entries = (await call("study_list")).entries;
  const byBoard = (b) =>
    entries.find((e) => e.board.join("") === b && e.managed);
  const full = byBoard("JdTd9h"),
    compact = byBoard("Ah7s4d");
  assert.equal(full.nodes, 2624418);
  assert.equal(compact.nodes, 3104226);
  for (const item of [full, compact]) {
    const studyId = item.studyId;
    const a = now(),
      head = await call("node_inspect", { studyId, path: [] });
    const t = now();
    const ranges = [];
    for (let i = 0; i < 3; i++) {
      const before = now();
      const report = await call("range_report", { studyId, path: [], seat: 0 });
      assert(report.jointMass > 0);
      ranges.push(now() - before);
    }
    console.log(
      item.storage,
      "first ms",
      t - a,
      "range ms",
      ranges,
      head.assessment,
      head.lockReference,
    );
    assert.equal(
      head.lockReference.policy,
      item === full ? "exact" : "decoded",
    );
    assert.equal(head.assessment.targetCbb, item === full ? 1 : 2);
    assert(
      Math.abs(
        head.assessment.halfCbb - (item === full ? 2.173543797 : 5.266177907),
      ) < 1e-7,
    );
    const dialog = await navigate(studyId);
    const lock = await call("node_inspect", { studyId, path });
    assert(
      Math.abs(
        lock.frequencies[0] -
          (item === full ? 0.470633409303287 : 0.748317777606049),
      ) < 1e-8,
    );
    const opt = dialog.getByRole("checkbox", { name: "使用存档解码策略" });
    if (item === compact) {
      await opt.waitFor();
      assert(!(await opt.isChecked()) && (await btn("预览约束").isDisabled()));
      await opt.check();
      await btn("预览约束").click();
      await dialog
        .getByRole("button", { name: "提交实验", disabled: false })
        .waitFor();
      await opt.uncheck();
      assert(await btn("提交实验").isDisabled());
    } else assert.equal(await opt.count(), 0);
    await page.keyboard.press("Escape");
    await openShelf();
  }
  const plan = {
    studyId: compact.studyId,
    path,
    root,
    rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
    mode: "equilibrium",
    rounds: 100,
  };
  const denied = await request("constraint_preview", plan);
  assert.equal(denied.code, "LOCK_INVALID");
  const start = now();
  const preview = await call("constraint_preview", {
    ...plan,
    referencePolicy: "decoded",
  });
  assert.equal(preview.referencePolicy, "decoded");
  assert.equal(preview.cost.nodes, 27);
  const ticket = {
    plan: preview.plan,
    intentId: preview.intentId,
    previewId: preview.previewId,
  };
  const t = now();
  const prior = await call("job_list");
  const previous = await Promise.all(
    prior.map(({ jobId }) => call("job_get", { jobId })),
  );
  let job = previous.find(
    (j) => j.result?.referenceStudyId === compact.studyId,
  );
  if (!job) {
    assert(!entries.some((e) => e.board.join("") === "Ah7s4d2c6s"));
    job = await call("experiment_submit", ticket);
    assert.equal((await call("experiment_submit", ticket)).jobId, job.jobId);
  }
  for (let i = 0; i < 480 && ["running", "queued"].includes(job.status); i++) {
    await sleep(250);
    job = await call("job_get", { jobId: job.jobId });
  }
  assert.equal(job.status, "succeeded", job.message);
  const done = now(),
    derived = job.result.studyId;
  const row = page
    .locator(".study-files article")
    .filter({ has: page.locator("a[href*='" + derived + "']") });
  await row.waitFor({ timeout: 5000 });
  const published = now();
  const obs = await call("node_compare", {
    studyId: compact.studyId,
    path: root,
    otherStudyId: derived,
    otherPath: [],
  });
  assert.equal(obs.after.source.referencePolicy, "decoded");
  const target = job.result.quality.solution.targets[0];
  assert(Math.abs(target.target - target.onReference) < 1e-6);
  assert(
    Math.abs(obs.before.sourceLineReach - obs.after.sourceLineReach) < 1e-8,
  );
  console.log(
    "Preview / solve / shelf delay ms",
    t - start,
    done - t,
    published - done,
    "target",
    target,
    "EV",
    obs.after.ev,
    "mix",
    obs.after.frequencies,
  );
  await row.getByRole("link", { name: "打开", exact: true }).click();
  await btn("锁定详情").click();
  await page.getByText(/参考为量化存档/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS verified archived reference, external solve, live shelf and provenance",
  );
} catch (e) {
  if (page) console.log((await page.locator("body").innerText()).slice(-470));
  throw e;
} finally {
  await client.close();
  await browser?.close();
  runtime.stdin.end("close\n");
  for (let i = 0; i < 80 && runtime.exitCode == null; i++) await sleep(100);
  if (runtime.exitCode == null) runtime.kill();
  rmSync(ready, { force: true });
}
