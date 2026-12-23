// Run with a trusted desktop payload, its matching launch config, and a fresh temporary workspace.
// Only the model transport is scripted. The HTTP server, archive, CPU worker, DPAPI and browser are real.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  cpSync,
  mkdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { checkBuild } from "../scripts/product-delivery.mjs";

const [source, config] = process.argv.slice(2);
assert(
  source && config && process.platform === "win32",
  "Pass a trusted Windows payload and config.json",
);
const root = mkdtempSync(join(tmpdir(), "rl-assistant-"));
const payload = join(root, "payload"),
  qa = join(root, "qa"),
  port = join(qa, "port.txt");
const secret = randomUUID(),
  errors = [];
const spot = {
  board: ["2c", "7d", "Jh", "9s", "4c"],
  ranges: { kind: "explicit", oop: "AcAd,QcQd:50", ip: "KcKd,AcAh" },
  hero: { seat: 0, combo: "AcAd" },
};
const plan = {
  kind: "solve",
  name: "Assistant QA",
  ...spot,
  potBb: 20,
  stackBb: 80,
  tier: "standard",
  scenario: "3bet-oop",
  bits: 32,
  threads: 1,
  mode: "full",
  rounds: 20,
  targetPctPot: 0.05,
  maxSeconds: 30,
  audit: true,
};
let runtime,
  base,
  browser,
  page,
  studyId,
  selected = false,
  wrongRejected = false,
  modelCalls = 0;
const call = (name, input) => ({
  id: randomUUID(),
  type: "function",
  function: { name, arguments: JSON.stringify(input) },
});
const mixedAnswer = [
  "## 面对小注，IP 怎么加注？",
  "**已核对：**对照 AcAd 和全范围策略。  ",
  "示例牌面 A♥7♠4♦，比较 `AcAd` 与 *同花听牌*。",
  "",
  "| 手牌 | 行动 | 依据 | 位置 | 备注 | 下一步 |",
  "| :--- | :--- | :--- | :---: | ---: | --- |",
  "| A♣A♦ | **下注** | 价值 | OOP | 样本 | 查看 EV |",
  "| K♠Q♥ | 过牌 | 示例 | IP | 假设 | 看阻断 |",
  "",
  "> 注意识别 **范围** 与单手的区别。",
  "",
  "1. 先核对公共牌",
  "   - 翻牌不分顺序",
  "   - 转河牌分开填写",
  "2. 再核对行动",
  "",
  "---",
  "",
  "~~旧方案~~ 换行<br>继续说明",
  "",
  "```text",
  "AcAd | " + "raise-to ".repeat(15),
  "```",
  "",
  "很长的标识 " + "abc".repeat(80),
  "",
  "![说明](https://example.invalid/image) [说明](https://example.invalid/info)",
  "",
  "<img src='https://example.invalid/test'>",
].join("\n");
const model = createServer(async (req, res) => {
  try {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    assert(
      !raw.includes(secret) && req.headers.authorization === "Bearer " + secret,
      "unexpected credentials",
    );
    const { messages } = JSON.parse(raw),
      last = messages.at(-1);
    let message = { content: "OK" };
    if (last.content !== "Reply OK.") {
      modelCalls++;
      if (last.role === "user") {
        const { selection } = JSON.parse(last.content);
        if (!studyId) {
          assert.deepEqual(selection, { board: spot.board, ...spot.hero });
          selected = true;
          message = {
            tool_calls: [
              call("range_preview", spot),
              call("solve_preview", plan),
            ],
          };
        } else {
          const node = { studyId, path: [], seat: 0 };
          message = {
            tool_calls: [
              call("combo_inspect", { ...node, combo: "AcAh" }),
              call("combo_inspect", { ...node, combo: "AdAc" }),
              call("range_report", node),
              call("combo_contributions", { ...node, combo: "AcAd" }),
            ],
          };
        }
      } else {
        const tools = messages
          .filter((m) => m.role === "tool")
          .slice(studyId ? -4 : -2)
          .map((m) => JSON.parse(m.content));
        if (!studyId) {
          assert(
            tools[1].ok &&
              tools[1].data.pendingUserConfirmation &&
              tools[1].data.treeReview.reasons.length,
            "missing tree preview " + JSON.stringify(tools[1]).slice(0, 280),
          );
        } else {
          wrongRejected = !tools[0].ok && tools[0].message.includes("手牌");
          assert(
            tools.slice(1).every((t) => t.ok),
            "missing evidence " + tools.map((t) => t.message).join(","),
          );
        }
        message = {
          content: studyId
            ? mixedAnswer
            : "请检查 AcAd 在 2c7dJh9s4c 的行动树。",
        };
      }
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message }] }));
  } catch (e) {
    errors.push(e.message);
    res.writeHead(500).end();
  }
});
const git = (name) =>
  execFileSync("git", ["rev-parse", name], { encoding: "utf8" }).trim();
const button = (name) =>
  page.getByRole("button", { name, exact: true }).first();
const label = (name) =>
  page.locator(".rl-tutor").getByLabel(name, { exact: true }).first();
const shot = async (name) => {
  if (process.env.RL_ASSISTANT_SCREEN === "1")
    console.log(
      "IMAGE " +
        name +
        " " +
        (await page.locator(".rl-tutor").screenshot()).toString("base64"),
    );
};
async function start() {
  runtime = spawn(
    join(payload, "node.exe"),
    [
      "server.mjs",
      "--independent-product-config",
      join(qa, "config.json"),
      "--desktop-ready-file",
      port,
    ],
    {
      cwd: payload,
      windowsHide: true,
      stdio: ["pipe", "ignore", "inherit"],
      env: { ...process.env, RIVERLINE_RESEARCH_FILE: join(qa, "client.json") },
    },
  );
  for (let i = 0; i < 200 && !existsSync(port) && runtime.exitCode == null; i++)
    await sleep(100);
  base = "http://127.0.0.1:" + readFileSync(port, "utf8");
  const build = await (await fetch(base + "/build.json")).json();
  checkBuild(build, git("HEAD"), git("HEAD:src"));
  console.log("Desktop", base, build);
  page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.goto(base + "/solver/real?new=1");
  await button("AI 研究助手").waitFor();
}
async function stop() {
  await page?.close();
  if (runtime?.exitCode === null) {
    runtime.stdin.end("close" + String.fromCharCode(10));
    for (let i = 0; i < 80 && runtime.exitCode === null; i++) await sleep(100);
    if (runtime.exitCode === null) {
      runtime.kill();
      await once(runtime, "exit");
    }
  }
  rmSync(port, { force: true });
}
async function drag(handle, x, y) {
  const b = await handle.boundingBox();
  await page.mouse.move(b.x + 12, b.y + 12);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 16 });
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector(".rl-tutor").getBoundingClientRect().top < 10,
  );
}
const panel = () => page.locator(".rl-tutor");
async function resize(edge, dx, dy) {
  const handle = panel().locator('[data-resize="' + edge + '"]');
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  return panel().boundingBox();
}
async function fits() {
  const overflow = await panel().evaluate((el) =>
    [
      // The handles sit 4px outside the frame. Only the content should be scroll-free horizontally.
      ...el.querySelectorAll(
        ".rl-tutor-panel,.rl-tutor-scroll,.rl-tutor-bar,.rl-answer-body,.rl-evidence,.rl-tutor-compose,.rl-send,.rl-agent-tree,.rl-chart-label",
      ),
    ]
      .filter((n) => n.scrollWidth > n.clientWidth + 1)
      .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
  );
  assert.deepEqual(overflow, []);
}
async function inspectAnswer() {
  const answer = panel().locator(".rl-answer-body").last();
  for (const selector of [
    "[role=heading]",
    "strong",
    "em",
    "br",
    "ol ul li",
    "blockquote",
    "del",
    "hr",
    "table td [data-suit]",
    "code [data-suit]",
    "pre code",
  ]) {
    assert(await answer.locator(selector).count(), selector);
  }
  assert.equal(
    await answer.locator("img,a,script,iframe,pre [data-suit]").count(),
    0,
  );
  assert((await answer.locator("pre").innerText()).startsWith("AcAd"));
  assert.equal(await answer.locator("strong").first().innerText(), "已核对：");
  assert.equal(await answer.locator("table th").count(), 6);
  assert.equal(await answer.locator("table tbody tr").count(), 2);
  const wide = await resize("nw", -260, -24);
  assert(wide.width > 650);
  await fits();
  await answer.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot("wide");
  const small = await resize("nw", wide.width - 320, wide.height - 380);
  assert.equal(small.width, 320);
  assert.equal(small.height, 380);
  assert(
    await answer
      .locator("tbody tr:first-child .rl-card-seq [data-suit]")
      .evaluateAll(
        (cards) =>
          cards.length === 2 &&
          cards[0].getBoundingClientRect().top ===
            cards[1].getBoundingClientRect().top,
      ),
  );
  await fits();
  for (const item of [".rl-answer-table", "pre"]) {
    assert(
      await answer
        .locator(item)
        .evaluate(
          (el) =>
            el.scrollWidth > el.clientWidth &&
            getComputedStyle(el).overflowX === "auto",
        ),
    );
  }
  await answer.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot("compact");
  await label("研究问题").fill("保留草稿");
  await button("收起研究助手").click();
  await button("AI 研究助手").click();
  assert.equal((await panel().boundingBox()).width, 320);
  assert.equal(await label("研究问题").inputValue(), "保留草稿");
  await label("研究问题").fill("");
  await panel().locator(".rl-tutor-bar strong").dblclick();
  assert.equal((await panel().boundingBox()).width, 442);
}
async function ask(q) {
  await label("研究问题").fill(q);
  await button("发送 ↑").click();
}
async function select() {
  await button("选牌").click();
  const picker = page.getByRole("dialog", { name: "牌码输入器" });
  await picker.getByRole("button", { name: "OOP", exact: true }).click();
  await button("选择梅花A").click();
  assert(await button("选择梅花A").isDisabled());
  await label("输入牌码").fill("Ad2c7dJh9s4c");
  await button("填入").click();
  if (process.env.RL_ASSISTANT_SCREEN === "1")
    console.log(
      "IMAGE picker " + (await picker.screenshot()).toString("base64"),
    );
  await button("带入问题").click();
  const colors = await page
    .locator(".rl-attached [data-suit]")
    .evaluateAll((items) => items.map((el) => getComputedStyle(el).color));
  assert.equal(new Set(colors).size, 4);
}
try {
  const launch = JSON.parse(readFileSync(config, "utf8"));
  const input = resolve(source);
  assert.equal(resolve(launch.installRoot), join(input, "native"));
  const hash = (file) =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  assert.equal(
    hash(join(input, "native", "solver-manifest.json")),
    launch.pin.manifestSha256,
  );
  mkdirSync(payload);
  mkdirSync(qa);
  for (const f of ["native", "compact", "node.exe", "starter"])
    cpSync(join(input, f), join(payload, f), { recursive: true });
  cpSync("desktop/compact-entry.py", join(payload, "compact-entry.py"));
  launch.installRoot = join(payload, "native");
  writeFileSync(join(qa, "config.json"), JSON.stringify(launch));
  const pin = hash(join(payload, "compact", "manifest.json")),
    adapter = hash(join(payload, "compact-entry.py"));
  execFileSync(
    process.execPath,
    ["desktop/build-cpu-assets.mjs", payload, "--original-product"],
    {
      stdio: ["ignore", "ignore", "inherit"],
      windowsHide: true,
      env: {
        ...process.env,
        VITE_COMPACT_TRIAL: "1",
        RIVERLINE_TRIAL_PIN: JSON.stringify({ pin, adapter }),
      },
    },
  );
  model.listen(0, "127.0.0.1");
  await once(model, "listening");
  browser = await chromium.launch();
  await start();
  const launchButton = button("AI 研究助手");
  await shot("launcher");
  await drag(launchButton, 90, 8);
  assert(
    await launchButton.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return (
        rect.y < 24 &&
        el.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + 10),
        )
      );
    }),
  );
  await launchButton.click();
  await drag(page.locator(".rl-tutor-bar strong"), 510, 4);
  await button("收起研究助手").click();
  await launchButton.click();
  const before = await panel().boundingBox();
  const resized = await resize("se", 110, -130);
  assert.equal(resized.width, before.width + 110);
  assert.equal(resized.height, before.height - 130);
  assert.equal(resized.x, before.x);
  assert.equal(resized.y, before.y);
  for (const edge of ["n", "s", "w", "e", "sw", "nw", "ne", "se"]) {
    const start = await panel().boundingBox();
    const rect = await resize(
      edge,
      edge.includes("w") ? 12 : -12,
      edge.includes("n") ? 12 : -12,
    );
    assert.equal(rect.width, start.width - (/[we]/.test(edge) ? 12 : 0), edge);
    assert.equal(
      rect.height,
      start.height - (/[ns]/.test(edge) ? 12 : 0),
      edge,
    );
  }
  const floating = await panel().boundingBox();
  await button("换边").click();
  await button("靠右").click();
  const dockSize = await resize("w", -58, 0);
  assert.equal(dockSize.width, 500);
  assert.equal(dockSize.x + dockSize.width, 1362);
  await button("浮动").click();
  assert.equal((await panel().boundingBox()).width, floating.width);
  await page.setViewportSize({ width: 375, height: 635 });
  await shot("narrow");
  assert(
    await page
      .locator(".rl-tutor-panel")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  assert.equal((await panel().boundingBox()).width, floating.width);
  await panel().locator(".rl-tutor-bar strong").dblclick();
  await button("模型设置").click();
  await label("服务商").selectOption("compatible");
  await label("接口地址").fill(
    "http://127.0.0.1:" + model.address().port + "/v1/chat/completions",
  );
  await label("模型名").fill("qa-model");
  await label("API Key").fill(secret);
  await button("测试连接").click();
  await page.getByText(/连接成功，已收到/).waitFor();
  await button("记住并设为默认").click();
  await page.getByText(/已加密保存并设为默认/).waitFor();
  assert.equal(await label("API Key").inputValue(), "");
  await stop();
  await start();
  await button("AI 研究助手").click();
  await button("模型设置").click();
  await page.waitForFunction(
    () =>
      document.querySelector(
        ".rl-profile-fields input[placeholder='输入模型 ID']",
      )?.value === "qa-model",
  );
  assert.equal(await label("API Key").inputValue(), "");
  await button("返回问答").click();
  await button("工具").click();
  await button("智能建树").click();
  assert((await label("研究问题").inputValue()).includes("行动树"));
  await select();
  await ask("规划行动树");
  await label("行动树").waitFor();
  assert(selected);
  await page.locator(".rl-agent-tree").scrollIntoViewIfNeeded();
  await shot("proposal");
  await fits();
  await button("快速").click();
  await label("河牌 OOP 下注").fill("75");
  assert(await button("确认求解").isDisabled());
  await button("重新预检").click();
  await button("确认求解").click();
  await button("展示并讲解结果").waitFor({ timeout: 60000 });
  const token = (await (await fetch(base + "/api/analysis/session")).json())
    .token;
  async function query(tool, input) {
    const res = await (
      await fetch(base + "/api/research", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-riverline-session": token,
        },
        body: JSON.stringify({ tool, input }),
      })
    ).json();
    assert(res.ok, res.message);
    return res.data;
  }
  const studies = await query("study.list", {});
  assert.equal(studies.total, 1);
  studyId = studies.entries[0].studyId;
  const jobs = await query("job.list", {});
  const task = await query("job.get", { jobId: jobs[0].jobId });
  assert.deepEqual(task.plan.streets[0].oopBetsPct, [75]);
  assert.equal(task.result.receipt.audited, true);
  await select();
  await ask("核验组合、范围和构成");
  await page.locator(".rl-range-grid").waitFor();
  assert(wrongRejected);
  assert((await page.locator(".rl-chart-row").count()) > 0);
  await page.getByText("按动作和终局拆分 EV").waitFor();
  await page.locator(".rl-evidence").last().scrollIntoViewIfNeeded();
  const parts = page.locator(".rl-evidence details").last();
  const labels = await parts.innerText();
  assert.match(labels, /\b0% · 0 bb/);
  assert.doesNotMatch(labels, /<0\.0|< 值|[eE]-\d+|−0 bb|-0 bb/);
  assert.match(labels, /\d+\.\d+% · [1-9]\d*\.\d+ bb/);
  await shot("evidence");
  await inspectAnswer();
  await button("工作台定位 ↗").click();
  await page
    .getByText("已在工作台打开", { exact: true })
    .waitFor({ timeout: 22000 });
  await button("节点数据").click();
  await label("当前节点策略").waitFor();
  await button("返回对话").click();
  await page.reload();
  await button("AI 研究助手").click();
  await page
    .locator(".rl-send")
    .getByText("127.0.0.1:" + model.address().port)
    .waitFor();
  await button("会话与记忆").click();
  await page.locator(".rl-notebook-list button").first().click();
  await page.locator(".rl-range-grid").waitFor();
  await panel().locator(".rl-answer-table").waitFor();
  await page.goto(base + "/play");
  await page.locator(".product-header").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "ACCEPTED: top edge, resize, profile restart, explicit cards, real editable CPU solve, audited archive, mismatched combo rejected, range, EV, restore, /play. Model transport scripted.",
    modelCalls,
  );
  if (process.env.RL_ASSISTANT_HOLD === "1") {
    console.log("Delivery URL", base + "/solver/real");
    const done = join(root, "finish.flag");
    console.log("Finish flag", done);
    const until = Date.now() + 300000;
    while (!existsSync(done) && Date.now() < until) await sleep(500);
  }
} catch (e) {
  console.error("QA errors", errors);
  if (page && !page.isClosed())
    console.error(
      (
        await page
          .locator(".rl-tutor")
          .innerText({ timeout: 1500 })
          .catch(() => "no assistant")
      )
        .replaceAll(secret, "[redacted]")
        .slice(-650),
    );
  throw e;
} finally {
  await browser?.close();
  await stop();
  model.close();
  model.closeAllConnections();
  rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 250,
  });
}
