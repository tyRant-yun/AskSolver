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
} from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import assert from "node:assert/strict";
const root = process.env.COACH_RUNTIME!,
  source = process.env.COACH_STUDIES!,
  out = process.env.COACH_OUTPUT!;
if (!root || !source || !out)
  throw Error(
    "Set COACH_RUNTIME, COACH_STUDIES and COACH_OUTPUT to the released native payload, reference fixture directory and external evidence directory.",
  );
if (!existsCandidate())
  throw Error(
    "Build with VITE_COMPACT_TRIAL=1 before running this opt-in gate.",
  );
function existsCandidate() {
  try {
    return !!JSON.parse(readFileSync(resolve("dist/build.json"), "utf8"))
      .productCommit;
  } catch {
    return false;
  }
}
process.env.PYTHONDONTWRITEBYTECODE = "1";
const qaRoot = resolve(".artifacts/coach");
mkdirSync(qaRoot, { recursive: true });
const tempName = "data-" + randomUUID(),
  fresh = join(qaRoot, tempName);
mkdirSync(fresh, { recursive: true });
mkdirSync(out, { recursive: true });
const catalog = managedStudies(fresh),
  ids: string[] = [];
for (const name of readdirSync(source)
  .filter((x) => /^(01|02)-/.test(x))
  .sort()) {
  const dir = join(source, name),
    r = JSON.parse(readFileSync(join(dir, "receipt.json"), "utf8")),
    tmp = join(fresh, r.manifestSha256 + ".tmp");
  copyFileSync(join(dir, "study.rls"), tmp);
  catalog.publish(tmp, r, r.title, r.manifestSha256);
  ids.push(r.manifestSha256);
}
assert.equal(ids.length, 2);
assert.deepEqual(
  ids,
  [
    "38a6c986ecee0a0f5aec9b3e261322339cd1b3df921a135e218876c17e88fdef",
    "193147d8950137291094aca05e1d1b978265358663d9cb882b2400a9ea6740c4",
  ],
  "Reference values require these exact non-private archives",
);
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const port = Number(process.env.COACH_PORT ?? 5397),
  modelPort = Number(process.env.COACH_MODEL_PORT ?? 5398),
  base = "http://127.0.0.1:" + port,
  endpoint = "http://127.0.0.1:" + modelPort + "/v1/chat/completions";
const msgLog: any[] = [];
let requests = 0;
let currentRound = 0;
let cancelStarted!: () => void, cancelRelease!: () => void;
const inCancel = new Promise<void>((r) => (cancelStarted = r)),
  waitCancel = new Promise<void>((r) => (cancelRelease = r));
let cancelled = false;
// This is a plumbing gate, never a model evaluation. Refuse outbound fetch even
// if a future workbench starts with an external provider selected by mistake.
const localFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const u = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))
    throw Error("Non-loopback request rejected");
  return localFetch(input, init);
};
const server = createServer(async (req, res) => {
  let buf = "";
  for await (const chunk of req) buf += chunk.toString();
  const b = JSON.parse(buf);
  if (currentRound === 11) {
    cancelStarted();
    await waitCancel;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              role: "assistant",
              content: "UNEXPECTED_LATE_PUBLIC_ANSWER",
            },
          },
        ],
      }),
    );
    return;
  }
  const sent = b.messages.map((m: any) => {
    try {
      return JSON.parse(m.content);
    } catch {
      return null;
    }
  });
  const ix = sent.findLastIndex(
    (j: any) => j?.question && Object.hasOwn(j, "evidence"),
  );
  assert(ix >= 0);
  const q = sent[ix],
    recent = b.messages.slice(ix + 1),
    e = q.evidence,
    asked = e?.focus ?? null;
  const digest = sent.find((j: any) => j?.olderTurns)?.olderTurns ?? "";
  const bundled = q.prefetchedLineage?.data ?? q.prefetchedLineage;
  const calls: { ok: boolean; data?: any }[] = recent
    .filter((m: any) => m.role === "tool")
    .map((m: any) => JSON.parse(m.content));
  let m: any = {
    role: "assistant",
    content: "这是脚本响应，用于验证工具证据传递，不代表模型质量。",
  };
  const tool = (name: string, args: any) => ({
    role: "assistant",
    tool_calls: [
      {
        type: "function",
        id: "id-" + ++requests,
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  });
  if (currentRound === 1 && !recent.length) {
    assert.equal(
      asked,
      null,
      "mismatched explicit selection cannot inherit UI facts",
    );
    assert.equal(q.selection.combo, "7d7h");
    assert.deepEqual(q.selection.board, ["9c", "6s", "2d"]);
    const location = e?.workspaceOnly;
    assert.ok(location, "the UI study is a lookup hint, not combo evidence");
    m = tool("combo_inspect", {
      studyId: location.studyId,
      path: location.path,
      seat: q.selection.seat,
      combo: q.selection.combo,
    });
  }
  if (currentRound === 10 && calls.length < 2) {
    const first = digest.split("\n")[1];
    const prior = first ? JSON.parse(first) : undefined;
    assert.ok(
      prior?.selection,
      "compacted turn must retain cards selected by the user",
    );
    assert.notEqual(prior.asked.combo, prior.selection.combo);
    assert.deepEqual(prior.selection.board, ["9c", "6s", "2d"]);
    const orig = {
      ...prior.asked,
      combo: prior.selection.combo,
      seat: prior.selection.seat,
    };
    if (orig)
      m = !recent.length
        ? tool("view_show", {
            studyId: orig.studyId,
            path: [],
            seat: orig.seat,
            panel: "strategy",
            combo: orig.combo,
          })
        : tool("combo_inspect", {
            studyId: orig.studyId,
            path: orig.path,
            seat: orig.seat,
            combo: orig.combo,
          });
  }
  if (
    (currentRound === 1 || currentRound === 10) &&
    calls.length &&
    !m.tool_calls
  ) {
    const datum = calls.find((r) => r.ok && r.data?.actionEv)?.data;
    if (datum?.actionEv) {
      const es = datum.actionEv,
        acts = datum.node.actions;
      const i = acts.findIndex((a: string) => a.startsWith("bet")),
        j = acts.findLastIndex((a: string) => a.startsWith("bet"));
      m.content =
        "本机回执：" +
        datum.combo +
        "，两档下注的行动 EV 差 " +
        Math.abs(es[j] - es[i]).toFixed(4) +
        " bb。频率是这手牌采用动作的比例，不是损失幅度。";
    }
  }
  if (currentRound === 2 && bundled)
    m.content =
      "本机追踪：" +
      bundled.rootStreet +
      "，" +
      bundled.rootBasis +
      "。从该受限根能看到权重，不代表更早一街已被观测。";
  if (currentRound === 3) {
    // Do not read the table of IDs here: the candidate archive comes from the
    // earlier exchange, not from the runner or B's currently selected river.
    const prev = sent
      .slice(0, ix)
      .find(
        (v: any) =>
          typeof v?.context === "string" && v.context.includes("提问时 "),
      );
    const orig = prev?.context
      .split("\n")
      .find((x: string) => x.startsWith("提问时 "));
    const selected = prev?.context
      .split("\n")
      .find((x: string) => x.startsWith("明确选牌 "));
    const f =
      orig && selected
        ? { ...JSON.parse(orig.slice(4)), ...JSON.parse(selected.slice(5)) }
        : undefined;
    if (!recent.length && f)
      m = tool("view_show", {
        studyId: f.studyId,
        path: ["OOP:check", "IP:check", "Ah"],
        seat: 0,
        panel: "strategy",
        combo: f.combo,
      });
    else if (recent.length && calls.length === 1 && f)
      m = tool("range_lineage", {
        studyId: f.studyId,
        path: [0, 0, "Ah"],
        seat: 0,
        target: { kind: "combo", combo: f.combo },
      });
    else {
      const steps = calls.find((x) => x.data?.steps)?.data.steps;
      assert.equal(
        steps?.length,
        4,
        "every action and card must be attributable to the verified study",
      );
      m.content =
        "在原翻牌档，双过牌后发红桃 A。这手牌的自身到达权重从 " +
        steps[0].reach.toFixed(4) +
        " 变为 " +
        steps[3].reach.toFixed(4) +
        "。这是前面行动留下的权重，不是下一步的下注频率。";
    }
  }
  if (currentRound === 4)
    m.content =
      "未确认当前节点；请打开研究并选中行动节点，不能默认回到根节点。";
  msgLog.push({
    round: currentRound,
    asked,
    selection: q.selection,
    workspaceOnly: e?.workspaceOnly,
    board: e?.node?.board,
    history: b.messages.slice(0, ix).filter((m: any) => m.role === "assistant")
      .length,
    digest: digest || undefined,
    calls: calls.map((x) => ({
      ok: x.ok,
      study: x.data?.node?.studyId,
      combo: x.data?.combo,
      actionEv: x.data?.actionEv,
      steps: x.data?.steps?.map((v: any) => ({
        path: v.path,
        board: v.board,
        ownReach: v.reach,
        compatibleOpponentMass: v.opponentMass,
        jointShare: v.jointShare,
        incoming: v.incoming?.kind,
      })),
    })),
    lineage: bundled
      ? {
          status: bundled.status,
          rootStreet: bundled.rootStreet,
          rootBasis: bundled.rootBasis,
          steps: bundled.steps?.length,
        }
      : undefined,
  });
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: m }] }));
});
server.listen(modelPort, "127.0.0.1");
await once(server, "listening");
const runtime = startRuntime({
  directory: fresh,
  port,
  serve: true,
  desktopUiCulture: "zh-CN",
  compact: {
    root,
    pin: hash(join(root, "compact/manifest.json")),
    adapter: hash(join(root, "compact-entry.py")),
  },
  studyHost: {
    python: join(root, "compact/python/python.exe"),
    evaluationRoot: join(root, "study-runtime"),
  },
});
await once(runtime.server, "listening");
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1536, height: 960 } });
page.setDefaultTimeout(12000);
const errors: string[] = [],
  rounds: any[] = [];
page.on("pageerror", (err) => errors.push(err.message));
await page.route("**/*", (route) => {
  const u = new URL(route.request().url());
  return ["127.0.0.1", "localhost"].includes(u.hostname) ||
    ["data:", "blob:"].includes(u.protocol)
    ? route.continue()
    : route.abort();
});
await page.addInitScript(() => {
  const native = window.fetch.bind(window);
  (window as any).__qa = [];
  window.fetch = async (...args) => {
    const response = await native(...args);
    if (
      response.url.endsWith("/api/research/agent") &&
      response.headers.get("content-type")?.includes("ndjson")
    )
      void response
        .clone()
        .text()
        .then((t) => (window as any).__qa.push(t))
        .catch((e) => {
          if (e?.name !== "AbortError") throw e;
        });
    return response;
  };
});
const rows = page.locator(".rl-tutor-turn");
async function openAI() {
  if (!(await page.locator("#rl-research-assistant[data-open=true]").count()))
    await page.locator("button.rl-tutor-launch").click();
}
async function configure() {
  await openAI();
  if (
    (await page.locator(".rl-composer-model").allTextContents()).some((t) =>
      t.includes("coach-replay"),
    )
  )
    return;
  await page.getByRole("button", { name: "模型设置", exact: true }).click();
  await page
    .locator(".rl-profile-fields select")
    .first()
    .selectOption("compatible");
  await page
    .locator('.rl-profile-fields input[maxlength="128"]')
    .fill("coach-replay");
  await page.locator('input[type="url"]').fill(endpoint);
  await page.getByRole("button", { name: "返回问答", exact: true }).click();
}
async function openStudy(id: string | undefined, n: number) {
  await page.goto(
    base +
      "/solver/real?offlineProfile=solutions" +
      (id ? "&offlineStudy=study-" + id : ""),
  );
  if (id) {
    const wb = page.locator(".hu-research-workbench");
    await wb.waitFor({ timeout: 60000 });
    const matrix = wb.locator('[aria-label="真实结果矩阵"]');
    await matrix.getByRole("button", { name: "77", exact: true }).click();
    const c = "7h7s|7s7h";
    await wb
      .getByRole("button", { name: new RegExp("^关注 (" + c + ")$") })
      .click();
  }
  await configure();
  if (n && (await rows.count()) !== n) {
    await page.getByRole("button", { name: "会话与记忆", exact: true }).click();
    await page
      .locator(".rl-notebook-list button")
      .filter({ hasText: "小注" })
      .first()
      .click();
  }
  assert.equal(await rows.count(), n);
}
const qs = [
  "我选的77，大注比小注到底亏多少？",
  "这手牌怎么到这个节点的？为什么前一街有些牌没了？",
  "回到最初的翻牌，双方过牌，转牌换成红桃A。带我看这里的77，前一街怎么到达？",
  "我现在这个节点，77怎么打？",
  "为什么赢下这一手不代表打得好？",
  "跟注频率和胜率是一回事吗？",
  "薄价值是看谁会跟我吧？",
  "同样是77，花色也会影响吗？",
  "对手加注更少，会改变哪些假设？",
  "回到最初我指定的那手77，当时两档下注差多少？请展示。",
];
let currentRoute = "";
try {
  for (let i = 0; i < qs.length; i++) {
    currentRound = i + 1;
    if (i === 0 || i === 1 || i === 3 || i === 4 || i === 9) {
      const id = i === 0 ? ids[0] : i === 3 ? undefined : ids[1];
      await openStudy(id, i);
      currentRoute = id ?? "none";
    }
    if (i === 0) {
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
      await page.screenshot({
        path: join(out, "explicit-selection-before-send.png"),
      });
    }
    const captureBefore = await page.evaluate(
      () => (window as any).__qa.length,
    );
    const start = performance.now();
    const resultP = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/research/agent") &&
        r.request().method() === "POST",
      { timeout: 30000 },
    );
    await page
      .locator(".rl-tutor textarea, #rl-research-assistant textarea")
      .last()
      .fill(qs[i]);
    await page.locator(".rl-send .rl-tutor-primary").click();
    await resultP;
    await page.waitForFunction(
      (n) => (window as any).__qa.length > n,
      captureBefore,
      { timeout: 90000 },
    );
    const text: string = await page.evaluate(
        (n) => (window as any).__qa[n],
        captureBefore,
      ),
      events = text
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
    const done = events.find((e) => e.type === "done");
    assert.ok(done, JSON.stringify(events.at(-1)));
    const row = rows.nth(i);
    await row.waitFor();
    await page
      .waitForFunction(
        (n) =>
          document
            .querySelectorAll(".rl-tutor-turn")
            [n]?.textContent?.includes("ms") ||
          document
            .querySelectorAll(".rl-tutor-turn")
            [
              n
            ]?.querySelector(".rl-agent-answer, .rl-answer, .rl-evidence, .rl-trace"),
        i,
        { timeout: 2500 },
      )
      .catch(() => {});
    const elapsed = Math.round(performance.now() - start);
    const tr = done.result.trace;
    const r = {
      n: i + 1,
      route: currentRoute,
      question: qs[i],
      context: done.result.context,
      answer: done.result.answer,
      local: tr?.events?.map((v: any) => ({
        op: v.operation,
        status: v.status,
        refs: v.references,
      })),
      latency: tr?.latency,
      elapsed,
      rendered: await row.innerText(),
    };
    rounds.push(r);
    if (i === 0 || i === 9) {
      const actual = msgLog
        .filter((x) => x.round === i + 1)
        .flatMap((x) => x.calls)
        .find((x) => x.actionEv);
      assert.equal(actual.study, ids[0]);
      assert.equal(actual.combo, "7d7h");
      assert.ok(
        Math.abs(actual.actionEv[2] - actual.actionEv[1] - 0.0236444473) < 1e-6,
      );
      assert.match(r.rendered, /0\.0236/);
    }
    if (i === 0)
      assert.equal(
        tr.events.some(
          (x: any) => x.operation === "combo.inspect" && x.status === "ok",
        ),
        true,
      );
    if (i === 0) {
      const context = done.result.context.split("\n");
      assert.deepEqual(JSON.parse(context[0].slice(5)), {
        board: ["9c", "6s", "2d"],
        seat: 0,
        combo: "7d7h",
      });
      assert.match(JSON.parse(context[1].slice(4)).combo, /7h7s|7s7h/);
      assert.equal(JSON.parse(context[2].slice(5)), null);
      assert.equal(
        tr.events.some((x: any) => x.operation === "view.show"),
        false,
      );
    }
    if (i === 1)
      assert.equal(
        msgLog.find((x) => x.round === 2 && x.lineage)?.lineage?.rootBasis,
        "study-root-only",
      );
    if (i === 2 || i === 9) {
      assert.ok(
        tr.events.some(
          (x: any) => x.operation === "view.show" && x.status === "ok",
        ),
        "Real product must ACK the intended screen, not just return text",
      );
      assert.ok(
        tr.events.some((x: any) =>
          x.references.some(
            (r: any) =>
              r.studyId === ids[0] &&
              JSON.stringify(r.path) ===
                JSON.stringify(i === 2 ? [0, 0, "Ah"] : []),
          ),
        ),
      );
    }
    if (i === 2) {
      assert.ok(
        tr.events.some(
          (x: any) => x.operation === "range.lineage" && x.status === "ok",
        ),
      );
      assert.equal(
        tr.latency.phases.filter(
          (x: any) => x.phase === "local" && x.operation === "node.inspect",
        ).length,
        3,
        "Only one authenticated menu per named step, no quadratic prefix reads",
      );
    }
    if (i === 3) {
      assert.deepEqual(tr.events, []);
      assert.equal(tr.latency.requests.length, 0);
      assert.match(done.result.answer, /没有选中/);
    }
    if (i === 9) {
      assert.equal(msgLog.find((x) => x.round === 10)?.asked.studyId, ids[1]);
      assert.ok(msgLog.find((x) => x.round === 10)?.digest.includes(ids[0]));
      assert.equal(
        msgLog.find((x) => x.round === 10)?.selection,
        undefined,
        "a historical attachment is not a new explicit selection",
      );
      assert.ok(
        tr.events.some(
          (x: any) => x.operation === "combo.inspect" && x.status === "ok",
        ),
      );
    }
    if ([0, 1, 2, 3, 9].includes(i))
      await page.screenshot({ path: join(out, "turn-" + (i + 1) + ".png") });
    console.log(
      i + 1,
      elapsed,
      tr?.events?.map((v: any) => v.operation + ":" + v.status).join(","),
      JSON.stringify(msgLog.at(-1)?.asked),
    );
  }
  currentRound = 11;
  await page
    .locator("#rl-research-assistant textarea")
    .last()
    .fill("解释混合频率，我要先停止一下");
  await page.locator(".rl-send .rl-tutor-primary").click();
  await Promise.race([
    inCancel,
    new Promise((_, reject) => {
      const t = setTimeout(
        () => reject(Error("scripted request never started")),
        12000,
      );
      t.unref();
    }),
  ]);
  await page.locator(".rl-send button").filter({ hasText: /停止/ }).click();
  cancelRelease();
  await rows
    .last()
    .getByText(/已停止等待/)
    .waitFor();
  assert.ok(
    !(await rows.last().innerText()).includes("UNEXPECTED_LATE_PUBLIC_ANSWER"),
  );
  await openStudy(ids[0], 10);
  assert.equal(
    await rows.count(),
    10,
    "Cancelled reply must not be persisted after reopening",
  );
  assert.deepEqual(
    errors,
    [],
    "no unhandled UI errors, including late provider delivery",
  );
  cancelled = true;
} finally {
  cancelRelease();
  writeFileSync(
    join(out, "replay-receipts.json"),
    JSON.stringify(
      {
        ids,
        errors,
        rounds,
        msgLog,
        cancelled,
        identityGate: cancelled && errors.length === 0 && rounds.length === 10,
        build: JSON.parse(readFileSync(resolve("dist/build.json"), "utf8")),
        native: {
          adapter: hash(join(root, "compact-entry.py")),
          manifest: hash(join(root, "compact/manifest.json")),
        },
        localOnly: true,
        modelQuality: "not graded",
        scope:
          "released native reader, product browser with loopback scripted provider",
      },
      null,
      2,
    ),
  );
  await page.screenshot({ path: join(out, "last-page.png") }).catch(() => {});
  console.log(
    "Final UI verification saved; rounds:",
    rounds.length,
    "abort/reopen:",
    cancelled,
  );
  await browser.close();
  server.closeAllConnections();
  server.close();
  await runtime.close();
  const resolved = realpathSync(fresh);
  if (
    dirname(resolved) === realpathSync(qaRoot) &&
    basename(resolved) === tempName
  )
    rmSync(resolved, { recursive: true });
}
