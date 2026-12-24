import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import {
  readFileSync,
  existsSync,
  rmSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { expectStableControls, measureControls } from "../tests/helpers/ui-layout.ts";
const stage = resolve(process.argv[2]),
  payload = join(stage, "payload"),
  qa = join(stage, "accept"),
  ready = join(qa, "port.txt");
const image = (label) => page.screenshot({ path: join(qa, label + ".png") });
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
let browser, page;
const mode = process.argv[3] || "plan";
try {
  for (
    let i = 0;
    i < 120 && !existsSync(ready) && runtime.exitCode == null;
    i++
  )
    await sleep(100);
  assert(existsSync(ready), "Desktop server failed to start");
  const base = "http://127.0.0.1:" + readFileSync(ready, "utf8");
  const { checkBuild } = await import("../scripts/product-delivery.mjs");
  const { execFileSync } = await import("node:child_process");
  const ref = name=>execFileSync("git",["rev-parse",name],{encoding:"utf8"}).trim();
  checkBuild(await (await fetch(base+"/build.json")).json(),ref("HEAD"),ref("HEAD:src"));
  browser = await chromium.launch({ channel: "chrome", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 850 } });
  page.on("pageerror", (e) => console.error("PAGE", e.message));
  page.on("response", async (r) => {
    if (r.status() >= 400)
      console.log("HTTP", r.status(), r.url().slice(0, 145));
  });
  page.setDefaultTimeout(6000);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const text = () => page.locator("body").innerText();
  const view = async () => {
    await page.locator(".rl-study-reader .study-content").waitFor();
    await sleep(850);
    await image("workspace");
    console.log("READ", (await text()).slice(0, 410));
    assert((await text()).includes("AA"));
  };
  await page.goto(base + "/solver/real?new=1");
  await page.getByLabel("作品名称", { exact: true }).waitFor();
  await sleep(350);
  await image("setup");
  if (mode === "plan" || mode === "run") {
    await page.getByRole("tab",{name:"计算",exact:true}).click();
    await page.getByLabel("迭代上限", { exact: true }).fill("12");
    await button("预检资源").click();
    await page
      .getByText("预检完成", { exact: true })
      .first()
      .waitFor({ timeout: 10000 });
    await image("plan");
    console.log("PLAN", await page.locator(".compact-run").innerText());
    if (mode === "run") {
      await button("开始分析并保存").click();
      await page.waitForURL(/offlineStudy=/, { timeout: 70000 });
      await view();
    }
  } else {
    const targetStudy = mode === "final" && process.env.RIVERLINE_LARGE_COMPACT;
    if (targetStudy) {
      const input = readFileSync(process.env.RIVERLINE_LARGE_FRAME, "ascii")
        .trim()
        .split(/\r?\n/);
      for (const [label, value] of [
        ["作品名称", "HU 3-bet · 容量验证"],
        ["根底池 bb", String(+input[2] / 100)],
        ["有效后手 bb", String(+input[3] / 100)],
        ["公共牌", "9h 7h 6d"],
      ]) {
        await page.getByLabel(label, { exact: true }).fill(value);
      }
      for (const [i, seat] of ["OOP", "IP"].entries()) {
        await page
          .getByRole("group", { name: "编辑双方范围" })
          .getByRole("button", { name: new RegExp("^" + seat) })
          .click();
        const raw = page.locator(".study-range-raw:visible");
        await raw.locator("summary").click();
        const percent = input[5 + i]
          .split(",")
          .map((s) => {
            const [h, v] = s.split(":");
            return h + ":" + Math.round(Number(v) * 10000) / 100;
          })
          .join(",");
        await raw.locator("textarea").fill(percent);
        await raw.locator("summary").click();
      }
      await page
        .getByRole("tab", { name: "行动树", exact: true })
        .click();
      await button("33% / 75%，2.5× 加注").click();
      await page.getByRole("tab",{name:"计算",exact:true}).click();
      const dialog = page.locator(".compact-run"),
        modeInput = dialog.locator("select").first();
      assert.equal(await modeInput.inputValue(), "compact");
      for (const [storage, goal] of [
        ["compact", 512 * 1024 ** 2],
        ["standard", 1024 ** 3],
        ["full", 0],
      ]) {
        await modeInput.selectOption(storage);
        await button("预检资源").click();
        await dialog
          .getByText("预检完成", { exact: true })
          .waitFor({ timeout: 15000 });
        const st = await page.evaluate(async () => {
          const { token } = await (await fetch("/api/analysis/session")).json();
          return (
            await fetch("/api/compact", {
              method: "POST",
              headers: { "x-riverline-session": token },
              body: JSON.stringify({ action: "status" }),
            })
          ).json();
        });
        assert.equal(st.plan.nodes, 2624418);
        assert(st.plan.estimate > goal);
        assert.deepEqual(
          st.plan.blocked,
          [],
          "Capacity acceptance requires sufficient memory and disk",
        );
        assert(!/单档上限|预计档案 \/ 上限/.test(await dialog.innerText()));
        assert.equal(
          await button("开始分析并保存").isEnabled(),
          !st.plan.blocked.length,
        );
        console.log(storage, JSON.stringify(st.plan));
        await image("plan-" + storage);
      }
      await page.getByRole("tab",{name:"局面与双方范围",exact:true}).click();
    }
    await button("打开研究").click();
    await page.locator(".compact-shelf").waitFor();
    await sleep(500);
    console.log("LIBRARY", await page.locator(".compact-shelf").innerText());
    await image("library");
    const shelf = page.locator(".compact-shelf"),
      sample = shelf.locator('article[data-kind="managed"]').filter({hasText: mode==="upgrade" ? "升级回归" : /2c 3d 7h|翻牌 S3 验收|HU 翻牌研究/}).first();
    const home = join(qa, "independent-original-hu-cpu-desktop", "research");
    if (targetStudy) {
      const json = targetStudy.replace(/\.rls$/, ".json"),
        receipt = JSON.parse(readFileSync(json, "utf8"));
      assert(
        receipt.mode === "compact" && receipt.archiveBytes > 512 * 1024 ** 2,
      );
      const item = shelf
        .locator("article")
        .filter({ hasText: "2,624,418" })
        .first();
      if (!(await item.count())) {
        const posted = page.waitForResponse(
          (r) =>
            r
              .url()
              .includes("/api/compact/import?digest=" + receipt.manifestSha256),
          { timeout: 90000 },
        );
        await shelf
          .locator("input[type=file]")
          .setInputFiles([targetStudy, json]);
        assert.equal((await posted).status(), 200);
      }
      await item.getByText("打开", { exact: true }).click();
      await page.waitForURL(new RegExp(receipt.manifestSha256), {
        timeout: 20000,
      });
      await page
        .locator(".rl-study-reader .study-content")
        .waitFor({ timeout: 20000 });
      await sleep(800);
      assert((await text()).includes("AA") && (await text()).includes("EV"));
      await page.reload();
      await page
        .locator(".rl-study-reader .study-content")
        .waitFor({ timeout: 20000 });
      await sleep(700);
      assert((await text()).includes("AA") && (await text()).includes("EV"));
      await image("oversize-reopened");
      console.log("OVERSIZE REOPEN PASS");
    } else {
      if (mode === "files") {
        const count = await shelf.locator("article").count();
        await sample.getByText("重命名").click();
        await page.getByLabel("新名称").fill("翻牌 S3 验收");
        await button("保存名称").click();
        await sample.getByText("翻牌 S3 验收").waitFor();
        await sample.getByText("导出").click();
        await shelf.getByText(/已导出至/).waitFor();
        const files = shelf.locator("input[type=file]");
        const exported = join(
          home,
          "exports",
          readdirSync(join(home, "exports"))[0],
        );
        await files.setInputFiles(
          ["study.rls", "receipt.json"].map((n) => join(exported, n)),
        );
        await shelf.getByText(/已校验并登记/).waitFor({ timeout: 20000 });
        assert.equal(await shelf.locator("article").count(), count);
        await sample.getByText("移到回收站").click();
        await sample.waitFor({ state: "hidden" });
        await button("回收站 · 1").click();
        await button("恢复").click();
        await button("返回研究库").click();
        await sample.waitFor();
        console.log("FILE lifecycle PASS");
        if (process.env.RIVERLINE_SAMPLE) {
          await files.setInputFiles(
            ["s3.rls", "s3.json"].map((n) =>
              join(process.env.RIVERLINE_SAMPLE, n),
            ),
          );
          await shelf.getByText(/已校验并登记/).waitFor({ timeout: 50000 });
          await shelf
            .getByText(/60.6 MiB/)
            .first()
            .waitFor();
          await image("library");
          console.log("IMPORT PASS");
        }
      }
      if (mode === "capacity") {
        const catalogDir = resolve(process.env.RIVERLINE_CATALOG);
        const studies = JSON.parse(
          readFileSync(join(catalogDir, "catalog.json"), "utf8"),
        ).studies;
        const api = (body) =>
          page.evaluate(async (body) => {
            const { token } = await (
              await fetch("/api/analysis/session")
            ).json();
            const res = await fetch("/api/compact", {
              method: "POST",
              headers: { "x-riverline-session": token },
              body: JSON.stringify(body),
            });
            const data = await res.json();
            if (!res.ok) throw Error(data.message);
            return data;
          }, body);
        for (const key of ["A", "D"]) {
          const r = studies.find((s) => s.key === key);
          const frame = readFileSync(
            resolve(catalogDir, r.source, "../input.frame"),
            "ascii",
          ).replaceAll("\r", "");
          const opt = {
            frame,
            bits: 16,
            threads: Math.min(4, (await api({ action: "list" })).threads),
            mode: "standard",
            rounds: 4,
            target: 1,
            ms: 30000,
            name: "D · 试用",
          };
          let st = await api({ ...opt, action: "plan" });
          const finish = async () => {
            for (let i = 0; i < 600; i++) {
              const s = await api({ action: "status" });
              if (["planned", "saved", "failed"].includes(s.stage)) return s;
              await sleep(250);
            }
            throw Error("timeout");
          };
          st = await finish();
          console.log("CAPACITY", key, st.stage, st.plan ?? st.message);
          assert.equal(st.plan.nodes, r.nodes);
          if (key === "A") {
            assert(st.plan.estimate > 1024 ** 3);
            assert(!st.plan.blocked.includes("study byte limit"));
            continue;
          }
          if (
            !st.plan.blocked.length &&
            !(await api({ action: "list" })).entries.some(
              (x) => x.title === opt.name,
            )
          ) {
            await api({ ...opt, action: "run" });
            st = await finish();
            console.log(
              "D SAVE",
              st.stage,
              st.receipt?.archiveBytes,
              st.message,
            );
            assert.equal(st.stage, "saved");
          }
        }
        const files = shelf.locator("input[type=file]");
        const exp = join(
          home,
          "exports",
          readdirSync(join(home, "exports"))[0],
        );
        const bad = join(qa, "invalid.json");
        writeFileSync(bad, JSON.stringify({ manifestSha256: "f".repeat(64) }));
        await files.setInputFiles([join(exp, "study.rls"), bad]);
        await shelf.getByText(/导入失败/).waitFor();
        console.log("INVALID REJECT PASS");
        for (const r of studies.filter((s) => ["A", "GPU"].includes(s.key))) {
          if (
            (await api({ action: "list" })).entries.some(
              (x) => x.receipt.manifestSha256 === r.manifestSha256,
            )
          )
            continue;
          const posted = page.waitForResponse(
            (res) =>
              res
                .url()
                .includes("/api/compact/import?digest=" + r.manifestSha256),
            { timeout: 90000 },
          );
          await files.setInputFiles([
            resolve(catalogDir, r.source),
            resolve(catalogDir, r.receipt),
          ]);
          assert.equal((await posted).status(), 200);
          await shelf.getByText(/已校验并登记/).waitFor({ timeout: 90000 });
          const row = (await api({ action: "list" })).entries.find(
            (x) => x.receipt.manifestSha256 === r.manifestSha256,
          );
          assert.equal(row.receipt.source, r.engine);
          console.log("LARGE IMPORT PASS", r.key, row.receipt.nodes);
        }
        await image("shelf");
      }
      if (mode === "final" || mode === "upgrade") {
        for (const amount of mode==="upgrade" ? [] : ["2,624,418", "1,789,786"]) {
          await shelf
            .locator("article")
            .filter({ hasText: amount })
            .getByText("打开", { exact: true })
            .click();
          await page
            .locator(".rl-study-reader .study-content")
            .waitFor({ timeout: 20000 });
          await sleep(800);
          assert(
            (await text()).includes("AA") && (await text()).includes("EV"),
          );
          console.log("REOPEN PASS", amount);
          await button("打开研究").click();
          await sample.waitFor();
        }
        const external = mode==="upgrade" ? sample : shelf
          .locator("article")
          .filter({ hasText: "191,844" })
          .first();
        await external.getByText("打开", { exact: true }).click();
        await page
          .locator(".rl-study-reader .study-content")
          .waitFor({ timeout: 20000 });
        await sleep(850);
        assert((await text()).includes("AA") && (await text()).includes("EV"));
        await image("external");
        console.log("D READ PASS");
        await page.getByText("策略分组", { exact: true }).first().click();
        await page
          .locator("table[aria-label='策略模式与手牌分类'] tbody tr")
          .first()
          .waitFor({ timeout: 10000 });
        await image("groups");
        await page.getByText("详情", { exact: true }).first().click();
        await page
          .getByText("权益分布", { exact: true })
          .first()
          .waitFor({ timeout: 10000 });
        await sleep(750);
        await image("details");
        console.log("DETAILS GROUPS PASS");
        await button("打开研究").click();
        await sample.waitFor();
      }
      await sample.getByText("打开", { exact: true }).click();
      await view();
      const root = page.url().split("&offlinePath=")[0];
      await page.goto(root + "&offlinePath=0.0");
      await page.getByText("公共牌报告", { exact: true }).first().click();
      await page.getByRole("region", { name: "同解公牌报告图形" })
        .locator(".hu-report-chart button").first().waitFor({ timeout: 12000 });
      await button("表格").click();
      const deals = page.locator(".report-table tbody tr");
      assert.equal(await deals.count(), 49);
      await image("report");
      await deals.first().getByRole("button").click();
      await page.waitForURL(/offlinePath=0.0.0/);
      const evResponse = page.waitForResponse((response) =>
        response.url().includes("report=ev-breakdown"), { timeout: 25000 });
      await page.getByText("EV 构成", { exact: true }).first().click();
      const evPanel = page.getByRole("region", { name: "EV 构成", exact: true });
      const controls = {
        table: evPanel.getByRole("button", { name: "表格", exact: true }),
        matrix: evPanel.getByRole("button", { name: "矩阵", exact: true }),
        all: evPanel.getByRole("button", { name: "返回全量", exact: true }),
        search: evPanel.getByRole("searchbox", { name: "搜索 EV 手牌" }),
      };
      const initialBounds = await measureControls(controls);
      const ev = await evResponse;
      assert.equal(ev.status(), 200);
      const breakdown = await ev.json();
      const table = page.getByRole("table", { name: "全量组合 EV 构成" });
      await table.waitFor();
      await expectStableControls(controls, initialBounds, "EV 构成加载完成");
      assert(breakdown.rows.length > 1);
      assert.equal(await table.locator("tr[data-combo]").count(), breakdown.rows.length);
      for (const row of breakdown.rows) {
        assert.equal(row.probabilities.length, 6);
        assert.equal(row.contributions.length, 6);
        assert(Math.abs(row.probabilities.reduce((a, b) => a + b, 0) - 1) < 1e-7);
        assert(Math.abs(row.contributions.reduce((a, b) => a + b, 0) - row.totalEv) < 1e-8);
      }
      await table.locator("tr[data-combo]").first().getByRole("button").click();
      const detail = page.getByRole("table", { name: /六类终局明细/ });
      assert.equal(await detail.locator("tbody tr").count(), 6);
      await expectStableControls(controls, initialBounds, "展开单组合明细");
      await controls.all.click();
      assert.equal(await detail.count(), 0);
      await image("ev");
      await controls.matrix.click();
      const grid = evPanel.locator(".rl-ev-matrix");
      const summary = evPanel.locator(".rl-ev-range");
      assert.equal(await grid.getByRole("button").count(), 169);
      assert.equal(await summary.locator("dd").count(), 6);
      const lastCell = await grid.getByRole("button").last().boundingBox();
      const total = await summary.boundingBox();
      assert(lastCell && total && lastCell.y + lastCell.height <= total.y);
      await expectStableControls(controls, initialBounds, "切换 EV 矩阵");
      await page.goto(root + "&offlinePath=0.0.0.0.0.0");
      await page.locator(".rl-study-reader .study-content").waitFor();
      await sleep(700);
      assert((await text()).includes("河牌") && (await text()).includes("AA"));
      await image("river");
      const metric = page.getByLabel("矩阵指标");
      const reachControls = { metric, reload: button("重读") };
      const strategyBounds = await measureControls(reachControls);
      const rootReads = [];
      const countRoot = (request) => {
        const url = new URL(request.url());
        if (url.pathname === "/api/analysis/offline-turn" &&
            url.searchParams.get("path") === "")
          rootReads.push(request);
      };
      page.on("request", countRoot);
      try {
        await metric.selectOption("line-reach");
        const reach = page.locator('[data-matrix-metric="line-reach"] button[data-line-reach]');
        await reach.first().waitFor({ timeout: 12000 });
        const values = await reach.evaluateAll((cells) =>
          cells.map((cell) => Number(cell.getAttribute("data-line-reach"))));
        assert(values.some((p) => p > 0 && p < 1));
        assert(values.every((p) => p >= 0 && p <= 1));
        assert.equal(rootReads.length, 2);
        await expectStableControls(reachControls, strategyBounds, "读取行动线到达率");
        await image("cpu-line-reach");
        await metric.selectOption("strategy");
        await metric.selectOption("line-reach");
        await reach.first().waitFor();
        assert.equal(rootReads.length, 2);
      } finally {
        page.off("request", countRoot);
      }
      console.log("NAV PASS");
      if (mode === "final" || mode === "upgrade") {
        await button("打开研究").click();
        await sample.getByText("继续上次", { exact: true }).click();
        await page.waitForURL(/offlinePath=0\.0\.0\.0\.0\.0/);
        await page.locator(".rl-study-reader .study-content").waitFor();
        console.log("POSITION PASS");
      }
    }
    assert.equal(readdirSync(join(home, "jobs")).length, 0);
    const sha = (file) =>
      createHash("sha256")
        .update(readFileSync(join(payload, file)))
        .digest("hex");
    writeFileSync(
      join(qa, mode + ".ok"),
      JSON.stringify(
        Object.fromEntries(
          [
            "server.mjs",
            "LICENSE",
            "LICENSE-SCOPE.md",
            "CORRESPONDING-SOURCE.md",
            "skills/asksolver-research/LICENSE",
            "research.cjs",
            "skills/asksolver-research/SKILL.md",
            "skills/asksolver-research/scripts/Find-AskSolver.ps1",
            "INSTALL-AGENT.md",
            "compact-entry.py",
            "dist/index.html",
            "compact/manifest.json",
            "native/solver-manifest.json",
            "engines/rules/helper.py",
            ...(existsSync(join(payload, "gpu"))
              ? ["gpu/resident-manifest.json", "study-runtime/study/stream_eval.cpp"]
              : []),
            ...readdirSync(join(payload, "dist/assets")).map(
              (s) => "dist/assets/" + s,
            ),
          ].map((f) => [f, sha(f)]),
        ),
      ),
    );
  }
} catch (e) {
  if (page) {
    console.log((await page.locator("body").innerText()).slice(-560));
    await image("error");
  }
  throw e;
} finally {
  await browser?.close();
  runtime.stdin.end("close\n");
  for (let i = 0; i < 80 && runtime.exitCode == null; i++) await sleep(100);
  if (runtime.exitCode == null) runtime.kill();
  rmSync(ready, { force: true });
}
