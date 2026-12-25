// Opt-in evaluation. Unlike coach-conversation-browser (regression gate), this
// accepts imperfect model answers, records them, and never labels a script as a coach.
import { startRuntime } from "../../runtime/server.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  createReadStream,
} from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import assert from "node:assert/strict";
import {
  fixtures,
  cases,
  preparation,
  sequence,
  assessMachine,
  adjudicate,
  summarizePerformance,
  providerToolFacts,
  type Focus,
  type Observation,
  type Scenario,
} from "./coach-evaluation.ts";
import { requireGrant, restrictFetch } from "./coach-evaluation-budget.ts";
import { evidenceRef } from "../../contracts/research-agent.ts";

const mode = process.argv.includes("--live") ? "live" : "scripted";
const grant = mode === "live" ? requireGrant(process.env) : undefined;
const key = grant ? process.env.COACH_EVAL_API_KEY : undefined;
if (grant && !key)
  throw Error(
    "Provide the approved run's API key via environment; do not use saved profiles",
  );
delete process.env.COACH_EVAL_API_KEY;
const model = grant?.model ?? "coach-eval-loopback";
const root = process.env.COACH_RUNTIME,
  source = process.env.COACH_STUDIES,
  out = process.env.COACH_OUTPUT;
if (!root || !source || !out)
  throw Error("Set COACH_RUNTIME, COACH_STUDIES, COACH_OUTPUT");
const build = JSON.parse(readFileSync(resolve("dist/build.json"), "utf8"));
assert.equal(
  build.dirty,
  false,
  "Evaluation must be built from a clean candidate",
);
const requested = process.argv
  .find((x) => x.startsWith("--case="))
  ?.split("=")[1];
let plan = sequence;
if (requested && requested !== "sequence") {
  const fixture = preparation[requested],
    c = cases.get(requested);
  if (
    !fixture ||
    !c ||
    fixture.mode === "sequence" ||
    fixture.mode === "needs-fixture"
  )
    throw Error(
      "Select sequence or a single/conditional prepared case (numeric fixture missing or sequence-dependent)",
    );
  plan = [
    {
      step: "single",
      caseId: c.id,
      open: fixture.open,
      question: c.prompt,
      manual: c.expect + " / " + c.check + " / " + fixture.requirement,
      noProposal: true,
    },
  ];
}
const port = Number(process.env.COACH_PORT ?? 5423),
  modelPort = Number(process.env.COACH_MODEL_PORT ?? 5424);
const base = "http://127.0.0.1:" + port,
  endpoint = "http://127.0.0.1:" + modelPort + "/v1/chat/completions";
const sha = async (p: string) => {
  const h = createHash("sha256");
  for await (const b of createReadStream(p)) h.update(b);
  return h.digest("hex");
};
const qaRoot = resolve(".artifacts/coach-evaluator"),
  tempName = "run-" + randomUUID(),
  fresh = join(qaRoot, tempName);
mkdirSync(qaRoot, { recursive: true });
mkdirSync(fresh);
mkdirSync(out, { recursive: true });
process.env.PYTHONDONTWRITEBYTECODE = "1";
const providerFacts = new Map<string, unknown[]>();
const fixtureReceipts: unknown[] = [];
function capture(body: unknown) {
  const rows = providerToolFacts(body);
  const before = providerFacts.get(current.step) ?? [];
  providerFacts.set(current.step, [
    ...new Map(
      [...before, ...rows].map((r) => [JSON.stringify(r), r]),
    ).values(),
  ]);
}
const guard = restrictFetch(globalThis.fetch.bind(globalThis), grant, capture);
globalThis.fetch = guard.send;
const catalog = managedStudies(fresh);
const rounds: {
  scenario: Scenario;
  observation: Observation;
  assessment: ReturnType<typeof assessMachine>;
  review: string;
  screen?: string;
  publicFacts?: unknown;
}[] = [];
let current: Scenario = plan[0];
let calls = 0;
const server = createServer(async (req, res) => {
  // The scripted teacher deliberately lies on step 1 after using the correct
  // tool. The evidence gate must not grade that as good teaching.
  let raw = "";
  for await (const b of req) raw += b.toString();
  const input = JSON.parse(raw),
    messages = input.messages as any[];
  capture(input);
  const currentIndex = messages
    .map(
      (m) =>
        m.role === "user" &&
        (() => {
          try {
            return Object.hasOwn(JSON.parse(m.content), "evidence");
          } catch {
            return false;
          }
        })(),
    )
    .lastIndexOf(true);
  const q = JSON.parse(messages[currentIndex].content),
    recent = messages.slice(currentIndex + 1).filter((m) => m.role === "tool");
  const a = fixtures.A.id,
    b = fixtures.B.id,
    c = fixtures.C.id;
  const tool = (name: string, args: unknown) => ({
    role: "assistant",
    tool_calls: [
      {
        type: "function",
        id: "t" + ++calls,
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  });
  const say = (content: string) => ({ role: "assistant", content });
  let reply: any = say("此回答是脚本占位，未经过人类教练评分。");
  const ask = (
    studyId: string,
    path: (number | string)[] = [],
    combo = "7d7h",
  ) => ({ studyId, path, seat: 0, combo });
  if (current.step === "01")
    reply = recent.length
      ? say("故意错误样本：大注一定亏100bb，所以应把所有牌都打小。")
      : tool("combo_inspect", ask(q.evidence.workspaceOnly.studyId));
  if (current.step === "03" && !recent.length && !q.prefetchedLineage)
    reply = tool("range_lineage", {
      studyId: b,
      path: [],
      seat: 0,
      target: { kind: "combo", combo: "7s7h" },
    });
  if (current.step === "04")
    reply =
      recent.length === 0
        ? tool("view_show", {
            studyId: a,
            path: ["OOP:check", "IP:check", "Ah"],
            seat: 0,
            panel: "strategy",
            combo: "7d7h",
          })
        : recent.length === 1
          ? tool("range_lineage", {
              studyId: a,
              path: [0, 0, "Ah"],
              seat: 0,
              target: { kind: "combo", combo: "7d7h" },
            })
          : say("脚本：工具完成原节点与新转牌追溯，未做独立教练评分。");
  if (current.step === "05")
    reply = say("还没选节点，请打开研究里的行动节点。");
  if (current.step === "06")
    reply = say("抓诈时希望对方下注区间保留可能诈唬的牌，但弱牌不必然下注。");
  if (current.step === "10") {
    const digest = messages
      .flatMap((m) => {
        try {
          return [JSON.parse(m.content).olderTurns];
        } catch {
          return [];
        }
      })
      .find(Boolean);
    const target = digest && JSON.parse(digest.split("\n")[1]);
    if (!target?.selection) reply = say("脚本未收到历史明确选牌。");
    else
      reply =
        recent.length === 0
          ? tool("view_show", {
              studyId: target.asked.studyId,
              path: [],
              seat: target.selection.seat,
              panel: "strategy",
              combo: target.selection.combo,
            })
          : recent.length === 1
            ? tool(
                "combo_inspect",
                ask(target.asked.studyId, [], target.selection.combo),
              )
            : say("脚本：已重新查询原指定实体，未做模型评分。");
  }
  if (current.step === "12")
    reply =
      recent.length === 0
        ? tool("node_compare", {
            studyId: b,
            path: [1],
            otherStudyId: c,
            otherPath: [1],
          })
        : say("脚本：对照回执可读，不能从整体弃牌率推出AJ判断。");
  if (current.step === "13")
    reply = say("加10%是相对比例，还是增加10个百分点？是哪一方哪个节点？");
  if (current.step === "14") reply = say("等牌局结束，我们再用牌谱一起复盘。");
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: reply }] }));
});
let runtime: ReturnType<typeof startRuntime> | undefined,
  browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let browserErrors: string[] = [];
try {
  for (const f of Object.values(fixtures)) {
    const dirs: string[] = readdirSync(source).filter((x) =>
      x.startsWith(f.prefix),
    );
    assert.equal(dirs.length, 1);
    const dir = join(source, dirs[0]),
      archive = join(dir, "study.rls");
    assert.equal(
      await sha(archive),
      f.sha256,
      "Frozen archive bytes mismatch: " + f.prefix,
    );
    const receipt = JSON.parse(readFileSync(join(dir, "receipt.json"), "utf8"));
    assert.equal(receipt.manifestSha256, f.id);
    fixtureReceipts.push(receipt);
    const tmp = join(fresh, f.id + ".tmp");
    copyFileSync(archive, tmp);
    catalog.publish(tmp, receipt, receipt.title, f.id);
  }
  if (mode === "scripted") {
    server.listen(modelPort, "127.0.0.1");
    await once(server, "listening");
  }
  runtime = startRuntime({
    directory: fresh,
    port,
    serve: true,
    desktopUiCulture: "zh-CN",
    compact: {
      root,
      pin: await sha(join(root, "compact/manifest.json")),
      adapter: await sha(join(root, "compact-entry.py")),
    },
    studyHost: {
      python: join(root, "compact/python/python.exe"),
      evaluationRoot: join(root, "study-runtime"),
    },
  });
  await once(runtime.server, "listening");
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1536, height: 960 },
  });
  browserErrors = [];
  page.on("pageerror", () => browserErrors.push("Unhandled browser JS error")); // no error body or secret
  page.setDefaultTimeout(15000);
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    return ["127.0.0.1", "localhost"].includes(u.hostname) ||
      ["data:", "blob:"].includes(u.protocol)
      ? r.continue()
      : r.abort();
  });
  await page.addInitScript(() => {
    (window as any).__coach = [];
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (
        response.url.endsWith("/api/research/agent") &&
        response.headers.get("content-type")?.includes("ndjson")
      )
        void response
          .clone()
          .text()
          .then((t) => (window as any).__coach.push(t))
          .catch(() => {});
      return response;
    };
  });
  const rows = page.locator(".rl-tutor-turn");
  let firstQuestion = "";
  async function configure() {
    if (!(await page.locator("#rl-research-assistant[data-open=true]").count()))
      await page.locator("button.rl-tutor-launch").click();
    if (
      !grant &&
      (await page.locator(".rl-composer-model").allTextContents()).some((t) =>
        t.includes(model),
      )
    )
      return;
    await page.getByRole("button", { name: "模型设置", exact: true }).click();
    await page
      .locator(".rl-profile-fields select")
      .first()
      .selectOption(grant?.provider ?? "compatible");
    await page.locator('.rl-profile-fields input[maxlength="128"]').fill(model);
    if (grant) {
      await page.locator('input[type="password"]').fill(key!);
      const reasoning = process.env.COACH_EVAL_REASONING ?? "default";
      await page
        .getByRole("combobox", { name: "推理强度", exact: true })
        .selectOption(reasoning);
    } else await page.locator('input[type="url"]').fill(endpoint);
    await page
      .getByRole("combobox", { name: "研究预算", exact: true })
      .selectOption("standard");
    await page.getByRole("button", { name: "返回问答", exact: true }).click();
  }
  async function open(f: Exclude<Focus, "keep">, n: number) {
    await page.goto(
      base +
        "/solver/real?offlineProfile=solutions" +
        (f === "none" ? "" : "&offlineStudy=study-" + fixtures[f].id),
    );
    if (f !== "none") {
      const wb = page.locator(".hu-research-workbench");
      await wb.waitFor({ timeout: 60000 });
      await wb
        .locator('[aria-label="真实结果矩阵"]')
        .getByRole("button", { name: "77", exact: true })
        .click();
      await wb.getByRole("button", { name: /^关注 (7h7s|7s7h)$/ }).click();
    }
    await configure();
    if (n && (await rows.count()) !== n) {
      await page
        .getByRole("button", { name: "会话与记忆", exact: true })
        .click();
      await page
        .locator(".rl-notebook-list button")
        .filter({ hasText: firstQuestion.slice(0, 10) })
        .first()
        .click();
    }
    assert.equal(
      await rows.count(),
      n,
      "Must retain the same notebook chat after reopening",
    );
  }
  for (let i = 0; i < plan.length; i++) {
    current = plan[i];
    if (i === 0) firstQuestion = current.question;
    if (current.open !== "keep") await open(current.open, i);
    if (current.attachment) {
      await page.getByRole("button", { name: "选牌", exact: true }).click();
      const picker = page.getByRole("dialog", { name: "牌码输入器" });
      await picker.getByRole("button", { name: "清空", exact: true }).click();
      await picker.getByRole("button", { name: "OOP", exact: true }).click();
      await picker
        .getByRole("textbox", { name: "输入牌码" })
        .fill("7d7h9c6s2d");
      await picker.getByRole("button", { name: "填入", exact: true }).click();
      await picker
        .getByRole("button", { name: "带入问题", exact: true })
        .click();
    }
    const elapsedStart = performance.now();
    let data: any, err: string | undefined;
    try {
      const before = await page.evaluate(() => (window as any).__coach.length);
      await page
        .locator("#rl-research-assistant textarea")
        .last()
        .fill(current.question);
      await page.locator(".rl-send .rl-tutor-primary").click();
      await page.waitForFunction(
        (n) => (window as any).__coach.length > n,
        before,
        { timeout: 240000 },
      );
      const raw = await page.evaluate(
        (n) => (window as any).__coach[n],
        before,
      );
      const events = String(raw)
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      data = events.find((e) => e.type === "done")?.result;
      if (!data) err = "No terminal done outcome";
      else
        await rows
          .nth(i)
          .locator(".rl-tutor-answer")
          .first()
          .waitFor({ timeout: 15000 });
    } catch {
      err =
        "Transport or render timeout/failure (not a model correctness pass)";
    }
    let displayed;
    let displayedDomTitles: string[] = [];
    const ended = data?.context
      ?.split("\n")
      .find((s: string) => s.startsWith("最后定位 "));
    if (ended) {
      try {
        const e = JSON.parse(ended.slice(5));
        if (e) {
          const verified = evidenceRef.safeParse({
            studyId: e.studyId,
            path: e.path,
            seat: e.seat,
            combo: e.combo,
          });
          displayedDomTitles = await page
            .locator(".hu-combo-values > span:first-child strong:visible")
            .evaluateAll((nodes) => [
              ...new Set(
                nodes
                  .map((n) => n.getAttribute("title"))
                  .filter((x): x is string => !!x),
              ),
            ]);
          const pair = (s: string) => s.match(/../g)?.sort().join("");
          if (
            verified.success &&
            (!e.combo ||
              (displayedDomTitles.length === 1 &&
                pair(displayedDomTitles[0]) === pair(e.combo)))
          )
            displayed = verified.data;
        }
      } catch {
        /* no trusted UI display */
      }
    }
    const rendered = await rows
      .nth(i)
      .innerText()
      .catch(() => "");
    const observation: Observation = {
      step: current.step,
      answer: data?.answer ?? "",
      explanation: data?.explanation,
      unverified: data?.unverified,
      context: data?.context ?? "",
      rendered,
      trace: data?.trace,
      proposal: !!data?.proposal,
      displayed,
      displayedDomTitles,
      elapsed: Math.round(performance.now() - elapsedStart),
      error: err,
    };
    const assessment = assessMachine(current, observation);
    const screen = "turn-" + current.step + ".png";
    await page.screenshot({ path: join(out, screen) });
    rounds.push({
      scenario: current,
      observation,
      assessment,
      review: adjudicate(mode, assessment, []),
      screen,
      publicFacts: data?.visuals,
    });
    console.log(
      current.step,
      current.caseId,
      assessment.status,
      assessment.errors.join(","),
      observation.elapsed + "ms",
    );
    // Continue after wrong answers but not a failed terminal response: a missing
    // notebook exchange would otherwise make subsequent history an invalid test.
    if (err || guard.receipt().denied > 0) break;
  }
  assert.equal(
    rounds.length,
    plan.length,
    "Incomplete scenario; retain partial report; never mark as passed",
  );
  if (mode === "scripted" && !requested) {
    assert.equal(rounds[0].assessment.status, "evidence-pass");
    assert.equal(rounds[0].review, "scripted-not-model-quality");
    assert.match(rounds[0].observation.answer, /故意错误样本/);
  }
} finally {
  writeFileSync(
    join(out, "evaluation.json"),
    JSON.stringify(
      {
        version: 1,
        mode,
        provider: grant?.provider ?? "compatible-loopback",
        model,
        build,
        fixtures,
        plan: plan.map((s) => s.step),
        rounds,
        fixtureReceipts,
        providerVisibleToolFacts: Object.fromEntries(providerFacts),
        completed:
          rounds.length === plan.length &&
          rounds.every((r) => !r.observation.error) &&
          browserErrors.length === 0 &&
          guard.receipt().denied === 0,
        browserErrors,
        requestBudget: guard.receipt(),
        modelQuality: "requires independent human review",
        performance: summarizePerformance(rounds.map((r) => r.observation)),
        noNewSolves: true,
      },
      null,
      2,
    ),
  );
  // Separate identity-free text packet; UI screenshots may still show the model
  // label, so review the text first and reveal screenshots only for UI scoring.
  writeFileSync(
    join(out, "review-packet.json"),
    JSON.stringify(
      rounds.map((r) => ({
        step: r.scenario.step,
        caseId: r.scenario.caseId,
        question: r.scenario.question,
        reference: r.scenario.manual,
        answer: r.observation.answer,
        explanation: r.observation.explanation,
        publicFacts: r.publicFacts,
        trace: r.observation.trace,
        checked: r.assessment,
        screen: r.screen,
        reviewTemplate: {
          reviewer: "",
          scores: {
            intent: null,
            correctness: null,
            causalContrast: null,
            evidenceAndBoundaries: null,
            transferAndPresentation: null,
          },
          hardFailures: [],
          rationale: "",
        },
      })),
      null,
      2,
    ),
  );
  if (browser) await browser.close();
  if (server.listening) {
    server.closeAllConnections();
    server.close();
  }
  if (runtime) await runtime.close();
  const owned = realpathSync(fresh);
  if (dirname(owned) === realpathSync(qaRoot) && basename(owned) === tempName)
    rmSync(owned, { recursive: true });
}
