// Development control for the actual React UI, authenticated HTTP service and
// native engine. No route interceptions. The signed CEF run is a separate gate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import { z } from "zod";
import { startRuntime } from "../../runtime/server.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { adaptiveLock } from "../../runtime/research/paired-worker.ts";
import { readPairedReceipt } from "../../runtime/research/paired-evidence.ts";
import { measureControls, expectStableControls } from "../helpers/ui-layout.ts";

const turn = "977b45bcbcbcb3c4785a6b54dacdf81848cbe12c29e778e5623a0b2b9a646f05";
const evidence = process.env.PAIRED_ARTIFACTS;
async function photo(page: Page, name: string) {
  if (evidence) await page.screenshot({ path: join(evidence, name + ".png") });
}
test("real study import, physical lock and deal navigation, paired evidence and durable history", async t => {
  const root = process.env.PAIRED_CANDIDATE, file = process.env.PAIRED_TURN, ui = process.env.PAIRED_UI;
  assert(root && file && ui, "Use a staged candidate, C13 turn archive and VITE_COMPACT_TRIAL=1 UI");
  if (evidence) mkdirSync(evidence, { recursive: true });
  const data = mkdtempSync(join(tmpdir(), "paired-workbench-"));
  const browser = await chromium.launch({ headless: true, args: ["--disable-gpu"] });
  const launch = () => startRuntime({
    compact: { root, ...compactPin }, directory: data, serve: true,
    workspaceId: "paired-workbench", frontendDirectory: ui, port: 0,
  });
  let runtime = launch();
  t.after(async () => {
    await browser.close();
    await runtime.close();
    rmSync(data, { recursive: true, force: true });
  });
  async function origin() {
    if (!runtime.server.listening) await once(runtime.server, "listening");
    const address = runtime.server.address();
    assert(address && typeof address !== "string");
    return "http://127.0.0.1:" + address.port;
  }
  let base = await origin();
  const session = z.object({ token: z.string() }).parse(await (await fetch(base + "/api/analysis/session")).json());
  const upload = await fetch(base + "/api/compact/import?name=C13&digest=" + turn, {
    method: "POST", body: readFileSync(file), headers: { origin: base, "x-riverline-session": session.token },
  });
  assert(upload.ok, await upload.text());
  const issues: string[] = [];
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => issues.push(error.message));
  const dialog = page.getByRole("dialog");
  const btn = (name: string) => dialog.getByRole("button", { name, exact: true });
  const status = dialog.locator(".rl-lock-footer [role=status]");
  const primary = dialog.locator(".rl-lock-footer .rl-lock-primary");
  const input = (name: string) => dialog.getByRole("spinbutton", { name, exact: true });
  const next = (text: string) => dialog.locator(".pl-next button").filter({ hasText: text }).first();
  async function open(study: string, path = "1") {
    await page.goto(base + "/solver/real?new=1&offlineStudy=study-" + study + "&offlineProfile=solutions&offlinePath=" + path);
    const language = page.locator(".product-language-select");
    if (await language.count()) await language.selectOption("zh-CN");
    await page.getByRole("button", { name: "节点锁定", exact: true }).click();
    await expect(dialog).toBeVisible();
  }
  async function download() {
    const [d] = await Promise.all([page.waitForEvent("download"), btn("导出证据").click()]);
    assert.equal(d.suggestedFilename(), "asksolver-research.md");
    const md = readFileSync(await d.path(), "utf8");
    const json = md.split("```json\n")[1]?.split("\n```")[0];
    const body: unknown = JSON.parse(json);
    const result = readPairedReceipt(z.object({ jobId: z.uuid() }).parse(body).jobId, body);
    assert(md.includes(result.evidenceSha256));
    return result;
  }
  try {
    await open(turn);
    await expect(btn("9hTd")).toBeVisible();
    const controls = { primary, status };
    const initial = await measureControls(controls);
    async function checkPrimary() {
      await primary.hover();
      const style = await primary.evaluate(async button => {
        await Promise.all(button.getAnimations().map(a => a.finished));
        const { color, backgroundColor } = getComputedStyle(button);
        return { color, backgroundColor };
      });
      function luminance(css: string) {
        const rgb = css.match(/[\d.]+/g)?.slice(0, 3).map(x => Number(x) / 255) ?? [];
        if (rgb.length !== 3) throw Error("Unknown color " + css);
        const [r, g, b] = rgb.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
        return .2126 * r + .7152 * g + .0722 * b;
      }
      const a = luminance(style.color), b = luminance(style.backgroundColor);
      if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5)
        throw Error("Low contrast on hover " + style.color + " / " + style.backgroundColor);
    }
    await btn("9hTd").click();
    await input("弃牌 %").fill("75");
    await btn("应用到 1 手").click();
    await btn("撤销上次修改").click();
    await expect(primary).toBeDisabled();
    await btn("9hTd").click();
    await input("弃牌 %").fill("75");
    await btn("应用到 1 手").click();
    await next("跟注").click();
    await next("7d").waitFor();
    await btn("加入观察").click();
    await next("7d").click();
    await expect(dialog.locator(".pl-spot")).toContainText("OOP");
    await btn("加入观察").click();
    await btn("原档根").click();
    await next("1.5 bb").click();
    await btn("QcAc").click();
    await btn("QsAs").click();
    await input("跟注 %").fill("35");
    await btn("应用到 2 手").click();
    await expectStableControls(controls, initial, "multi-lock");
    await photo(page, "turn-editor");
    await btn("预检成本").click();
    await expect(btn("确认计算")).toBeVisible();
    await expectStableControls(controls, initial, "preview");
    await expect(dialog).toContainText("1,506");
    await photo(page, "turn-review");
    await checkPrimary();
    await btn("确认计算").click();
    await expect(btn("导出证据")).toBeVisible();
    await expectStableControls(controls, initial, "result");
    await expect(dialog).toContainText("+0.86551 bb");
    await photo(page, "turn-comparison");
    await checkPrimary();
    await dialog.getByLabel("对比节点").selectOption("2");
    await expect(dialog.getByRole("table", { name: "策略与到达" })).toContainText("—");
    await dialog.getByLabel("对比节点").selectOption("3");
    await dialog.getByText("各张后续牌条件概率").click();
    await expect(dialog).toContainText("7d");
    const result = await download();
    assert.equal(result.nodes.length, 5);
    assert.deepEqual(result.plan.paired?.observe, [[1, 1], [1, 1, "7d"]]);
    assert(Math.abs(result.deltaBb - .865513489) < 1e-9);
    assert.equal(result.nodes[2].locked.frequencies, null);
    if (evidence) writeFileSync(join(evidence, "turn-receipt.json"), JSON.stringify(result, null, 2));
    await page.goto("about:blank");
    await runtime.close();
    runtime = launch();
    base = await origin();
    await page.setViewportSize({ width: 900, height: 820 });
    await open(turn);
    await dialog.getByLabel("本档实验历史").selectOption(result.jobId);
    await expect(btn("导出证据")).toBeVisible();
    assert.deepEqual(await download(), result);
    await photo(page, "turn-reopen");
    await btn("返回编辑").click();
    await dialog.getByRole("button", { name: "全选可达", exact: true }).click();
    await input("弃牌 %").fill("100");
    await btn("应用到 5 手").click();
    await btn("双方重求").click();
    await input("每侧轮数上限").fill("1");
    await input("目标占根池 %").fill("0.000001");
    await btn("预检成本").click();
    await btn("确认计算").click();
    await expect(btn("导出证据")).toBeVisible();
    await expect(dialog).toContainText("未全部达标");
    const reached = await download();
    assert.equal(reached.bothMet, false);
    assert.equal(reached.constraints[0].rows.length, 5);
    assert(reached.nodes[1].locked.rows[1].every(row => row.strategy?.[0] === 1));

    const river = "eb175041ca5f24c5f26ae837371330f05eda6a0c5897e01143ad25d642528dd0";
    const riverFile = process.env.PAIRED_RIVER;
    assert(riverFile, "Set PAIRED_RIVER to the W1 original policy.rls");
    const token = z.object({ token: z.string() }).parse(await (await fetch(base + "/api/analysis/session")).json()).token;
    const headers = { origin: base, "x-riverline-session": token };
    const imported = await fetch(base + "/api/compact/import?name=W1&digest=" + river, {
      method: "POST", body: readFileSync(riverFile), headers,
    });
    assert(imported.ok, await imported.text());
    await open(river);
    await expect(dialog.locator(".rl-lock-editor")).toBeVisible();
    await btn("配对实验").click();
    await btn("河牌单点存档").click();
    await btn("配对实验").click();
    await btn("9hTd").click();
    await input("弃牌 %").fill("75");
    await btn("应用到 1 手").click();
    await btn("预检成本").click();
    await btn("确认计算").click();
    await expect(btn("导出证据")).toBeVisible();
    const riverResult = await download();
    assert.equal(riverResult.cost.nodes, 18);
    assert(Math.abs(riverResult.deltaBb - .500804882) < 1e-9);

    const frame = ["riverline-current/2", "Th,Jh,Qh", "200", "100", "100",
      "7d7h:0.75,KcAd:0.5", "9hTd:1,QcAd:0.5", ...Array(3).fill("0/5000/-/-/-"), ""].join("\n");
    const settings = { frame, bits: 32, threads: 1, rounds: 4, target: 0, ms: 45000,
      mode: "compact", nativeExport: true, name: "NodeLock · 合成翻牌",
      targetIntent: { profile: "policy-lossless-1", audit: "writer-and-index", qualityAudit: false } };
    async function cpu(body: unknown) {
      const res = await fetch(base + "/api/compact", { method: "POST", headers, body: JSON.stringify(body) });
      const data: unknown = await res.json();
      assert(res.ok, JSON.stringify(data));
      return z.object({ stage: z.string(), id: z.string().optional(), key: z.string().optional(),
        message: z.string().optional(), plan: z.object({ blocked: z.array(z.string()) }).optional() }).parse(data);
    }
    for (const action of ["plan", "run"]) {
      let state = await cpu({ ...settings, action });
      const end = Date.now() + 50000;
      while (!["planned", "failed", "saved"].includes(state.stage) && Date.now() < end) {
        await new Promise(resolve => setTimeout(resolve, 25));
        state = await cpu({ action: "status", id: state.id });
      }
      if (action === "plan") {
        assert.equal(state.stage, "planned", state.message);
        assert.deepEqual(state.plan?.blocked, []);
        continue;
      }
      assert.equal(state.stage, "saved", state.message);
      assert(state.key);
      await open(state.key);
    }
    await btn("9hTd").click();
    await input("弃牌 %").fill("75");
    await btn("应用到 1 手").click();
    await btn("双方重求").click();
    await input("每侧轮数上限").fill("4096");
    await btn("预检成本").click();
    await expect(status.getByRole("alert")).toContainText(adaptiveLock
      ? /配对计算量.*需要.*上限 250,000,000.*双方重求/ : "当前计算模块未报告具体限额");
    await expect(primary).toHaveText("预检成本");
    await input("每侧轮数上限").fill("1024");
    await btn("预检成本").click();
    await btn("确认计算").click();
    await btn("取消作业").click();
    await expect(status).toHaveText("已取消");
    await expect(btn("导出证据")).toHaveCount(0);
    await btn("返回编辑").click();
    await btn("预检成本").click();
    await btn("确认计算").click();
    await expect(btn("导出证据")).toBeVisible();
    const flop = await download();
    assert.equal(flop.cost.nodes, 19165);
    assert.equal(flop.bothMet, true);
    assert(flop.deltaBoundsBb && flop.deltaBoundsBb[0] < .579071176 && flop.deltaBoundsBb[1] > .579071174);
    assert.equal(flop.sourceRounds, 4);
    if (evidence) for (const [name, report] of Object.entries({ river: riverResult, flop, reached }))
      writeFileSync(join(evidence, name + "-receipt.json"), JSON.stringify(report, null, 2));
    await photo(page, "flop-final");
    console.log(JSON.stringify({ river: riverResult.deltaBb, flop: flop.deltaBb, bounds: flop.deltaBoundsBb }));
    assert.deepEqual(issues, []);
    console.log(JSON.stringify({ jobId: result.jobId, evidenceSha256: result.evidenceSha256, deltaBb: result.deltaBb }));
  } catch (e) {
    await photo(page, "failure");
    console.error(issues, (await page.locator("body").innerText()).slice(-780));
    throw e;
  }
});
