import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { startRuntime } from "../../runtime/server.ts";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  knowledgeMatches,
  knowledgeReference,
  knowledgeSearch,
} from "../../contracts/research-knowledge.ts";
import { theoryTopic } from "../../contracts/research-knowledge.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import {
  knowledgeRoute,
  knowledgeContext,
} from "../../runtime/research/knowledge-context.ts";
import { domainModelInstructions } from "../../runtime/research/domain-assumptions.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { askAgent, outcome } from "../../contracts/research-agent.ts";
import { bindEvidence } from "../../runtime/research/evidence.ts";
import { tutor } from "../../runtime/research/tutor.ts";
import { bbNode, bbCombo, riverSummary } from "./domain-evaluation.ts";

const config = {
  provider: "openai",
  model: "scripted-test",
  key: "not-a-real-key",
};
const question =
  "那我能因为小注这么频繁就认定大注明显更差吗？请先用你自己的本地教学知识解释混合策略，再结合刚才这手的两个下注EV差；全树收敛误差是否就是这手牌的误差界？";
const prior = [
  {
    question: "7s7h小注92.17%与6.56%大注",
    answer: "已建25%和75%，动作EV为3.965552、3.961818bb。",
    context: "BB77 public fixture",
  },
];
const studies = {} as OfflineStudies;
function response() {
  const lines: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(s: string) {
      lines.push(s);
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
  return {
    res,
    result() {
      const done = lines
        .map((l) => JSON.parse(l))
        .find((x) => x.type === "done");
      assert.ok(done, lines.join(""));
      return outcome.parse(done.result);
    },
  };
}
function directory(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "asksolver-knowledge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("persistent versioned SQLite catalogue preserves all nine legacy topic contracts and indexed search", (t) => {
  const file = join(directory(t), "knowledge.sqlite");
  const repo = theoryRepository(file);
  for (const topic of theoryTopic.options) {
    const row = knowledgeReference.parse(repo.lookup(topic));
    assert.equal(row.id, topic);
    assert.ok(
      row.concept &&
        row.check &&
        row.limit &&
        row.applicability &&
        row.source.url,
    );
    assert.equal(row.kind, "teaching-reference");
    if (topic === "mixing")
      assert.throws(() => bindEvidence("theory.lookup", { topic: "ev" }, row), {
        code: "EVIDENCE_MISMATCH",
      });
  }
  const mixing = knowledgeMatches.parse(
    repo.search({ query: "混合", topic: "mixing", limit: 2 }),
  );
  assert.deepEqual(
    mixing.results.map((x) => x.id),
    ["mixing", "mixed-support"],
  );
  assert.equal(repo.search({ query: "NashConv", limit: 3 }).status, "found");
  assert.ok(
    repo
      .search({ topic: "mixing" })
      .results.some(
        (r) =>
          r.id === "mixed-support" &&
          r.check.includes("最佳回应") &&
          r.limit.includes("不可被剥削"),
      ),
  );
  assert.ok(
    repo
      .search({ query: "NashConv", limit: 3 })
      .results.some((x) => x.id === "global-error"),
  );
  assert.deepEqual(repo.search({ query: "%' OR 1=1 --" }).results, []);
  assert.equal(repo.search({ query: "unfindable-z9x" }).status, "not-found");
  assert.equal(knowledgeSearch.safeParse({}).success, false);
  assert.equal(
    knowledgeSearch.safeParse({ topic: "ev", limit: 7 }).success,
    false,
  );
  // BB77 is rainbow; each pocket pair uses two different suits. Even both
  // remaining streets of the same suit cannot make five cards of that suit.
  for (const combo of ["7s7h", "7s7d"]) {
    const cards = ["Qs", "8h", "4d", ...combo.match(/../g)!];
    const max = Math.max(
      ...["s", "h", "d", "c"].map(
        (s) => cards.filter((c) => c.endsWith(s)).length,
      ),
    );
    assert.ok(max + 2 < 5);
  }
  assert.match(
    repo.lookup("blockers").details?.counterexample ?? "",
    /不能成五张同花/,
  );
  repo.close();
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare("SELECT count(*) n FROM entries").get()?.n, 44);
  assert.ok(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name='entries_topic_idx'",
      )
      .get(),
  );
  db.close();
  const again = theoryRepository(file);
  assert.equal(again.lookup("mixing").catalogVersion, mixing.catalogVersion);
  again.close();
});

test("corrupt or altered catalog fails closed without silently replacing data", async (t) => {
  const dir = directory(t);
  const broken = join(dir, "broken.sqlite");
  writeFileSync(broken, "not-a-database");
  const service = researchService(
    studies,
    () => true,
    undefined,
    undefined,
    broken,
  );
  try {
    const r = await service.call("theory.lookup", { topic: "mixing" }, false);
    assert.ok(!r.ok && r.code === "KNOWLEDGE_UNAVAILABLE");
    assert.equal(readFileSync(broken, "utf8"), "not-a-database");
    const cap = await service.call("capabilities.get", {}, false);
    assert.ok(cap.ok);
  } finally {
    await service.close();
  }
  const valid = join(dir, "valid.sqlite");
  let repo = theoryRepository(valid);
  repo.lookup("ev");
  repo.close();
  const db = new DatabaseSync(valid);
  db.prepare(
    "UPDATE entries SET concept='untrusted replacement' WHERE id='ev'",
  ).run();
  db.close();
  repo = theoryRepository(valid);
  assert.throws(() => repo.lookup("ev"), { code: "KNOWLEDGE_UNAVAILABLE" });
  repo.close();
  const future = join(dir, "future.sqlite");
  const created = theoryRepository(future);
  created.lookup("ev");
  created.close();
  const metadata = new DatabaseSync(future);
  metadata
    .prepare("UPDATE catalog SET version=?")
    .run("unknown-future-version");
  metadata.close();
  const incompatible = theoryRepository(future);
  assert.throws(() => incompatible.lookup("ev"), {
    code: "KNOWLEDGE_UNAVAILABLE",
  });
  incompatible.close();
});

test("actual long-conversation failure: explicit local theory triggers real retrieval before model and verifiable sources despite model omission", async (t) => {
  const service = researchService(
    studies,
    () => true,
    undefined,
    undefined,
    join(directory(t), "live.sqlite"),
  );
  let modelCalls = 0;
  const agent = embeddedAgent(
    service.call,
    () => true,
    (q, e, exec, signal) =>
      runAgent(q, e, exec, signal, async (_, init) => {
        modelCalls++;
        const body = JSON.parse(String(init?.body));
        const input = JSON.parse(body.messages.at(-1).content);
        assert.equal(input.localTheory.status, "retrieved");
        const references = input.localTheory.references as {
          id: string;
          limit: string;
        }[];
        assert.ok(references.some((r) => r.id === "mixing"));
        assert.ok(
          references.some(
            (r) => r.id === "mixed-support" && r.limit.includes("非零"),
          ),
        );
        assert.ok(
          references.some(
            (r) => r.id === "global-error" && r.limit.includes("显著性阈值"),
          ),
        );
        assert.ok(body.messages[0].content.includes(domainModelInstructions));
        // Prior model skipped the tool; here the mock likewise returns no call.
        return Response.json({
          choices: [
            {
              message: {
                content: "脚本回复，仅测试检索与引用，不评语义质量。",
              },
            },
          ],
        });
      }),
  );
  const { res, result } = response();
  try {
    await agent.serve(
      { turn: randomUUID(), config, focus: null, history: prior, question },
      res,
    );
    const out = result();
    assert.equal(modelCalls, 1);
    assert.deepEqual(
      out.trace?.events.map((e) => [e.operation, e.status]),
      [
        ["theory.lookup", "ok"],
        ["theory.search", "ok"],
        ["theory.search", "ok"],
      ],
    );
    assert.match(out.answer, /mixed-support@asksolver-theory\/5/);
    assert.match(out.answer, /global-error@asksolver-theory\/5/);
    assert.match(out.answer, /非本档求解实测/);
    assert.ok(
      out.trace?.events.some((e) =>
        e.knowledgeRefs?.some(
          (r) =>
            r.id === "mixed-support" &&
            r.catalogVersion === "asksolver-theory/5",
        ),
      ),
    );
  } finally {
    agent.close();
    await service.close();
  }
});

test("unavailable explicit retrieval stops before provider call; no request or answer can claim a false verified source", async (t) => {
  const file = join(directory(t), "broken.sqlite");
  writeFileSync(file, "bad");
  const service = researchService(
    studies,
    () => true,
    undefined,
    undefined,
    file,
  );
  let called = 0;
  const agent = embeddedAgent(
    service.call,
    () => true,
    (q, e, exec, signal) =>
      runAgent(q, e, exec, signal, async () => {
        called++;
        throw Error("Provider must not run");
      }),
  );
  const { res, result } = response();
  try {
    await agent.serve(
      { turn: randomUUID(), config, focus: null, history: prior, question },
      res,
    );
    const out = result();
    assert.equal(called, 0);
    assert.match(out.answer, /未取得本机教学参考/);
    assert.ok(
      out.trace?.events.every((e) => e.code === "KNOWLEDGE_UNAVAILABLE"),
    );
  } finally {
    agent.close();
    await service.close();
  }
});

test("read permission, absent search term and ordinary non-explicit questions remain bounded", async () => {
  const service = researchService(studies, () => false);
  try {
    assert.deepEqual(
      await service.call("theory.search", { query: "mixing" }, false),
      {
        ok: false,
        code: "INFORMATION_RESTRICTED",
        message: "当前授权不允许执行此操作",
      },
    );
  } finally {
    await service.close();
  }
  for (const q of [
    "大注EV是多少？",
    "不用查本地知识库，直接用当前数字解释。",
  ]) {
    let n = 0;
    const c = knowledgeContext(q);
    await c.prefetch(async () => {
      n++;
      return { ok: false, code: "KNOWLEDGE_UNAVAILABLE", message: "fixture" };
    });
    assert.equal(n, 0);
  }
  const c = knowledgeContext("先查询本地知识库 XYZ-unknown");
  await c.prefetch(async () => ({
    ok: true,
    data: {
      kind: "teaching-reference-search",
      catalogVersion: "asksolver-theory/5",
      status: "not-found",
      results: [],
    },
  }));
  assert.match(c.disclose("unsafe scripted claim"), /未取得本机教学参考/);
  assert.doesNotMatch(
    c.disclose("unsafe scripted claim"),
    /unsafe scripted claim/,
  );
});

test("actual local product HTTP research entry persists SQLite and requires a session", async (t) => {
  const dir = directory(t);
  const file = join(dir, "access.json");
  const previous = process.env.ASKSOLVER_RESEARCH_FILE;
  process.env.ASKSOLVER_RESEARCH_FILE = file;
  const app = startRuntime({
    port: 0,
    directory: dir,
    workspaceId: "knowledge-http-test",
  });
  try {
    await once(app.server, "listening");
    const base =
      "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
    const session = (await fetch(base + "/api/analysis/session").then((r) =>
      r.json(),
    )) as { token: string };
    const call = async (tool: string, input: unknown, token?: string) =>
      fetch(base + "/api/research", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "x-riverline-session": token } : {}),
        },
        body: JSON.stringify({ tool, input }),
      });
    const denied = await call("theory.lookup", { topic: "mixing" });
    assert.equal(denied.status, 403);
    const got = await call("theory.lookup", { topic: "mixing" }, session.token);
    assert.equal(got.status, 200);
    const result = (await got.json()) as { ok: boolean; data: unknown };
    assert.ok(result.ok);
    const active = knowledgeReference.parse(result.data);
    assert.equal(active.id, "mixing");
    const historical = await call(
      "theory.search",
      { reference: { id: "mixing", catalogVersion: "asksolver-theory/1" } },
      session.token,
    );
    const archived = (await historical.json()) as {
      ok: boolean;
      data: unknown;
    };
    assert.ok(archived.ok);
    const old = knowledgeMatches.parse(archived.data).results[0];
    assert.equal(old.catalogVersion, "asksolver-theory/1");
    assert.notEqual(old.limit, active.limit);
    const search = await call(
      "theory.search",
      { topic: "mixing", query: "混合" },
      session.token,
    );
    const hit = (await search.json()) as { ok: boolean; data: unknown };
    assert.ok(hit.ok);
    assert.ok(
      knowledgeMatches
        .parse(hit.data)
        .results.some((r) => r.id === "mixed-support"),
    );
    const intent = await call(
      "theory.search",
      { chapter: "F", intent: "小样本置信区间怎么理解", limit: 3 },
      session.token,
    );
    const intentResult = (await intent.json()) as {
      ok: boolean;
      data: unknown;
    };
    assert.ok(intentResult.ok);
    const observation = knowledgeMatches
      .parse(intentResult.data)
      .results.find((e) => e.id === "rate-uncertainty");
    assert.ok(observation?.details?.counterexample);
    assert.ok(
      observation.details.pendingCaseRefs.includes(
        "opponent-observation-fixture",
      ),
    );
    // Real external stdio MCP host reaches the same local SQLite via read grant.
    const grant = await fetch(base + "/api/research/access", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-riverline-session": session.token,
        Origin: base,
      },
      body: JSON.stringify({ scope: "read" }),
    });
    assert.equal(grant.status, 200);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", resolve("runtime/agent/cli.ts"), "mcp"],
      cwd: process.cwd(),
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            (v): v is [string, string] => v[1] !== undefined,
          ),
        ),
        ASKSOLVER_RESEARCH_FILE: file,
      },
      stderr: "pipe",
    });
    const client = new Client({
      name: "knowledge-integration",
      version: "1.0.0",
    });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      assert.ok(
        tools.tools.some(
          (t) =>
            t.name === "theory_search" && t.annotations?.readOnlyHint === true,
        ),
      );
      const response = await client.callTool({
        name: "theory_search",
        arguments: { topic: "mixing", limit: 3 },
      });
      const data = response.structuredContent as { ok: boolean; data: unknown };
      assert.ok(data.ok);
      assert.ok(
        knowledgeMatches
          .parse(data.data)
          .results.some((r) => r.id === "mixed-support"),
      );
      const newIntent = await client.callTool({
        name: "theory_search",
        arguments: { chapter: "F", intent: "小样本置信区间怎么理解", limit: 3 },
      });
      const newPayload = newIntent.structuredContent as {
        ok: boolean;
        data: unknown;
      };
      assert.ok(newPayload.ok);
      const newRecord = knowledgeMatches
        .parse(newPayload.data)
        .results.find((e) => e.id === "rate-uncertainty");
      assert.deepEqual(newRecord, observation);
      const reference = await client.callTool({
        name: "theory_search",
        arguments: {
          reference: {
            id: old.id,
            catalogVersion: old.catalogVersion,
            entrySha256: old.entrySha256,
          },
        },
      });
      const exact = reference.structuredContent as {
        ok: boolean;
        data: unknown;
      };
      assert.ok(exact.ok);
      assert.deepEqual(knowledgeMatches.parse(exact.data).results, [old]);
    } finally {
      await client.close();
    }
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.ASKSOLVER_RESEARCH_FILE;
    else process.env.ASKSOLVER_RESEARCH_FILE = previous;
  }
  const repo = theoryRepository(join(dir, "research-knowledge.sqlite"));
  assert.equal(repo.lookup("mixing").catalogVersion, "asksolver-theory/5");
  repo.close();
});

test("theory citation text is bound; exact generated suffix does not trip unrelated numeric checks", async () => {
  const repo = theoryRepository();
  const c = knowledgeContext("请先查本地知识混合策略");
  try {
    await c.prefetch(async (name, input) => ({
      ok: true,
      data:
        name === "theory.lookup" ? repo.lookup("mixing") : repo.search(input),
    }));
    const text = c.disclose("92.17%.");
    assert.equal(c.withoutCitations(text), "92.17%.");
    assert.equal(c.withoutCitations("fake source"), "fake source");
  } finally {
    repo.close();
  }
});

test("explicit theory retrieval works in read-only tutor and host-only post-solve explanation", async () => {
  const repo = theoryRepository();
  const call = async (
    name: "theory.lookup" | "theory.search",
    input: unknown,
  ) => ({
    ok: true as const,
    data: name === "theory.lookup" ? repo.lookup("mixing") : repo.search(input),
  });
  const q = askAgent.parse({
    turn: randomUUID(),
    config,
    focus: null,
    history: [],
    resultJobId: randomUUID(),
    question: "请先查本地教学知识解释混合策略",
  });
  let count = 0;
  try {
    const answer = await runAgent(
      q,
      {},
      async (name, input) => {
        assert.ok(name === "theory.lookup" || name === "theory.search");
        return call(name, input);
      },
      new AbortController().signal,
      async (_, init) => {
        count++;
        const body = JSON.parse(String(init?.body));
        assert.equal(body.tools, undefined);
        assert.equal(
          JSON.parse(body.messages.at(-1).content).localTheory.status,
          "retrieved",
        );
        return Response.json({
          choices: [{ message: { content: "fixture explanation" } }],
        });
      },
    );
    assert.match(answer, /mixed-support@asksolver-theory\/5/);
    const ask = tutor(
      async () => ({
        facts: {
          board: ["Qs", "8h", "4d"],
          actor: 0,
          potBb: 22.5,
          actions: ["check"],
          frequencies: [1],
          line: [],
          quality: "unknown",
        },
      }),
      () => true,
      async (_, init) => {
        count++;
        const body = JSON.parse(String(init?.body));
        assert.equal(
          JSON.parse(body.messages[1].content).localTheory.status,
          "retrieved",
        );
        return Response.json({
          choices: [{ message: { content: "fixture tutor" } }],
        });
      },
      call,
    );
    const result = await ask(
      {
        focus: {
          studyId: "a".repeat(64),
          path: [],
          seat: 0,
          panel: "strategy",
        },
        ...config,
        question: q.question,
      },
      new AbortController().signal,
    );
    assert.ok(result.ok && "answer" in result);
    assert.match(result.answer ?? "", /mixed-support@asksolver-theory\/5/);
    assert.equal(count, 2);
  } finally {
    repo.close();
  }
});

test("intent route prioritizes reasoning, current selection and negative controls without treating old answers as evidence", () => {
  const focus = { panel: "strategy" };
  const history = [{ question: "7s7h 小注频率92.17%，大注频率6.56%" }];
  const cases = [
    ["77 的大注是否会比小注亏很多？", {}, ["mixing", "ev"]],
    [
      "应该维持怎样频率，如何保持不被剥削，为什么？",
      { focus },
      ["mixing", "ev"],
    ],
    ["那为什么？", { history }, ["mixing", "ev"]],
    ["换成100%呢？", { history }, ["mixing", "ev"]],
    ["为什么这两种花色有差异？", { focus }, ["blockers"]],
    ["为什么这个范围到达率下降？", { focus }, ["reach"]],
    ["为什么这手权益实现低？", { focus }, ["realization"]],
    ["我明明够赔率，怎么还得扔？帮我调出来。", { focus }, ["realization", "pot-odds"]],
    ["还有四成权益，跟满池不是只要三分之一吗？看看 EV 亏多少？", { focus }, ["realization", "pot-odds"]],
    ["明明比 99 大，怎么反倒更不敢跟？放一起看看。", { focus }, ["blockers", "realization"]],
    ["过牌还能靠什么赚钱？打开 EV 构成看看。", { focus }, ["realization", "ev"]],
    ["哪些没成对的牌打第二枪？打开分组。", { focus }, ["defense", "realization"]],
    ["他打满池，我这范围怎么防？调出来看看。", { focus }, ["defense", "pot-odds"]],
    ["Why fold even though I have the pot odds?", { focus }, ["realization", "pot-odds"]],
    ["明明够赔率还要弃？只给数字", { focus }, null],
    ["打开手牌，跟注 EV 和权益各多少？", { focus }, null],
    ["下注尺度为什么选75%？", { focus }, ["sizing"]],
    ["如何控制变量判断节点锁定中对手的偏差？", { focus }, ["node-lock"]],
    ["如果改用更宽的翻前范围，小注应该增加多少？", { focus }, ["reach", "ev"]],
    [
      "那为什么？",
      { focus: { panel: "range" }, selection: { combo: "6s6h" }, history },
      ["reach", "mixing"],
    ],
    [
      "请解释作业结果",
      { resultJobId: "fixture", jobComparison: true },
      ["node-lock", "ev"],
    ],
    ["大注EV是多少？", { focus }, null],
    ["切换到6s6h并展示频率", { focus }, null],
    ["如何打开这个节点？", { focus }, null],
    ["不要查知识库，为什么权益会下降？", { focus }, null],
    ["只给数字，不解释大注EV为何不同", { focus }, null],
    ["为什么计算速度慢？", { focus }, null],
    ["为什么？", { history: [{ question: "今天几号？" }] }, null],
  ] as const;
  for (const [q, ctx, expected] of cases) {
    const route = knowledgeRoute(q, ctx);
    assert.deepEqual(route.kind === "skip" ? null : route.topics, expected, q);
  }
});

test("BB77 continuous turn routing retrieves real SQLite teaching evidence once before generation, preserves current evidence, and skips reads", async (t) => {
  const repo = theoryRepository(join(directory(t), "route.sqlite"));
  const focus = {
    studyId: bbNode.studyId,
    path: [],
    seat: 0 as const,
    panel: "strategy",
    combo: bbCombo.combo,
  };
  const view = {
    focus,
    node: { ...bbNode, evidence: { ...bbNode.evidence, seat: focus.seat } },
    facts: { combo: bbCombo },
  };
  const history: { question: string; answer: string; context: string }[] = [];
  const questions = [
    "77 的大注是否会比小注亏很多？",
    "应该维持怎样频率，如何保持不被剥削，为什么？",
    "那为什么？",
    "换成100%呢？",
    "大注的EV是多少？",
    "切换到6s6h并展示频率",
    "只给数字，不解释大注EV为何不同",
  ];
  const costs: number[] = [];
  let modelCalls = 0;
  let turnIndex = 0;
  const agent = embeddedAgent(
    async (name, input) => {
      if (name === "view.current") return { ok: true, data: view };
      if (name !== "theory.lookup" && name !== "theory.search")
        throw Error("unexpected tool " + name);
      const start = performance.now();
      const data =
        name === "theory.lookup"
          ? repo.lookup((input as { topic: "mixing" }).topic)
          : repo.search(input);
      costs.push(performance.now() - start);
      return { ok: true, data };
    },
    () => true,
    (q, e, exec, signal) =>
      runAgent(q, e, exec, signal, async (_, init) => {
        modelCalls++;
        const body = JSON.parse(String(init?.body));
        const input = JSON.parse(body.messages.at(-1).content);
        assert.equal(input.evidence.facts.combo.combo, "7s7h");
        assert.deepEqual(
          input.evidence.facts.combo.actionEv,
          [3.965552, 3.961818, 3.947367],
        );
        // Saved answers are an untrusted quotation, not prior provider turns.
        // The current question still has an independent SQLite retrieval.
        assert.deepEqual(
          body.messages.map((m: { role: string }) => m.role),
          history.length ? ["system", "user", "user"] : ["system", "user"],
        );
        if (history.length) {
          const quoted = JSON.parse(body.messages[1].content);
          assert.deepEqual(
            quoted.exchanges.map((x: {question: string}) => x.question),
            history.map(x=>x.question),
          );
          assert.ok(quoted.exchanges.every((x: {context: string}) =>
            x.context.includes(focus.studyId) && x.context.includes(focus.combo)));
          assert.match(quoted.note, /重新核验/);
        }
        if (turnIndex < 4) {
          assert.equal(input.localTheory.status, "retrieved");
          assert.equal(input.localTheory.intent, "reasoning");
          const ids = input.localTheory.references.map(
            (r: { id: string }) => r.id,
          );
          assert.equal(ids.length, 3);
          assert.ok(
            ids.includes("mixed-support") && ids.includes("global-error"),
          );
        } else assert.equal(input.localTheory, undefined);
        return Response.json({
          choices: [{ message: { content: "Scripted reply, not graded." } }],
        });
      }),
  );
  try {
    for (const [i, question] of questions.entries()) {
      turnIndex = i;
      const { res, result } = response();
      const before = modelCalls;
      const beforeQueries = costs.length;
      await agent.serve(
        { turn: randomUUID(), config, focus, history, question },
        res,
      );
      const out = result();
      assert.equal(modelCalls - before, 1);
      const refs = out.trace?.events.filter((x) =>
        x.operation.startsWith("theory."),
      );
      assert.equal(refs?.length, i < 4 ? 2 : 0);
      assert.equal(costs.length - beforeQueries, i < 4 ? 2 : 0);
      if (i < 4) {
        assert.ok(
          refs
            ?.flatMap((x) => x.knowledgeRefs ?? [])
            .some((r) => r.id === "mixed-support"),
        );
        assert.match(out.answer, /global-error@asksolver-theory\/5/);
      } else assert.doesNotMatch(out.answer, /本机教学参考/);
      history.push({ question, answer: out.answer, context: out.context });
    }
    t.diagnostic(
      "SQLite measured cold query ms=" +
        costs[0].toFixed(3) +
        "; warm mean ms=" +
        (
          costs.slice(1).reduce((a, b) => a + b, 0) /
          (costs.length - 1)
        ).toFixed(3) +
        "; calls=" +
        costs.length +
        "; provider requests=" +
        modelCalls +
        " (one per turn, stub)",
    );
  } finally {
    agent.close();
    repo.close();
  }
});

test("missing implicit knowledge stops provider and partial references disclose incomplete evidence", async () => {
  const c = knowledgeContext("为什么大注亏很多？", {
    focus: { panel: "strategy" },
  });
  await c.prefetch(async () => ({
    ok: false,
    code: "KNOWLEDGE_UNAVAILABLE",
    message: "fixture",
  }));
  assert.equal(c.blocked(), true);
  assert.match(c.disclose("unsafe claim"), /未取得本机教学参考/);
  const repo = theoryRepository();
  try {
    const p = knowledgeContext("77 的大注是否会比小注亏很多？");
    let calls = 0;
    await p.prefetch(async (_name, input) =>
      ++calls === 1
        ? { ok: true, data: repo.search(input) }
        : { ok: false, code: "KNOWLEDGE_UNAVAILABLE", message: "fixture" },
    );
    assert.equal(p.payload()?.status, "partial");
    assert.match(p.disclose("explanation"), /部分教学依据未取得/);
  } finally {
    repo.close();
  }
  let model = 0;
  const q = askAgent.parse({
    turn: randomUUID(),
    config,
    focus: null,
    history: prior,
    question: "77 的大注是否会比小注亏很多？",
  });
  const answer = await runAgent(
    q,
    {},
    async () => ({
      ok: false,
      code: "KNOWLEDGE_UNAVAILABLE",
      message: "fixture",
    }),
    new AbortController().signal,
    async () => {
      model++;
      throw Error("must not call model");
    },
  );
  assert.equal(model, 0);
  assert.match(answer, /未取得本机教学参考/);
});

test("implicit domain retrieval runs in tutor and tool-disabled result explanation; veto denies model attempted lookup", async () => {
  const repo = theoryRepository();
  const call = async (
    name: "theory.lookup" | "theory.search",
    input: unknown,
  ) => ({
    ok: true as const,
    data:
      name === "theory.lookup"
        ? repo.lookup((input as { topic: "mixing" }).topic)
        : repo.search(input),
  });
  const focus = {
    studyId: bbNode.studyId,
    path: [],
    seat: 0 as const,
    panel: "strategy",
  };
  try {
    let requests = 0;
    const ask = tutor(
      async () => ({
        facts: {
          board: bbNode.board,
          actor: 0,
          potBb: 22.5,
          actions: bbNode.actions,
          frequencies: bbNode.frequencies,
          line: [],
          quality: "fixture",
        },
      }),
      () => true,
      async (_, init) => {
        requests++;
        const p = JSON.parse(
          JSON.parse(String(init?.body)).messages[1].content,
        );
        assert.equal(p.localTheory.intent, "reasoning");
        assert.ok(
          p.localTheory.references.some(
            (r: { id: string }) => r.id === "mixed-support",
          ),
        );
        return Response.json({
          choices: [{ message: { content: "Tutor fixture" } }],
        });
      },
      call,
    );
    const result = await ask(
      { focus, ...config, question: "77 的大注是否会比小注亏很多？" },
      new AbortController().signal,
    );
    assert.ok(result.ok && "answer" in result);
    assert.match(result.answer ?? "", /mixed-support@/);
    const q = askAgent.parse({
      turn: randomUUID(),
      config,
      focus: null,
      history: [],
      resultJobId: randomUUID(),
      question: "解读这个作业结果，锁定为什么可能改变到达频率？",
    });
    const answer = await runAgent(
      q,
      riverSummary,
      async (name, input) => {
        assert.ok(name === "theory.lookup" || name === "theory.search");
        return call(name, input);
      },
      new AbortController().signal,
      async (_, init) => {
        requests++;
        const body = JSON.parse(String(init?.body));
        assert.equal(body.tools, undefined);
        const payload = JSON.parse(body.messages.at(-1).content);
        assert.equal(payload.localTheory.intent, "reasoning");
        assert.ok(
          payload.localTheory.references.some(
            (r: { id: string }) => r.id === "controlled-lock",
          ),
        );
        return Response.json({
          choices: [{ message: { content: "Job fixture" } }],
        });
      },
    );
    assert.match(answer, /controlled-lock@/);
    assert.equal(requests, 2);
    const read = askAgent.parse({
      ...q,
      resultJobId: undefined,
      question: "不要查本地知识库，直接用当前数字解释。",
    });
    let toolCalls = 0,
      rounds = 0;
    const veto = await runAgent(
      read,
      {},
      async () => {
        toolCalls++;
        throw Error("lookup must not reach service");
      },
      new AbortController().signal,
      async (_, init) => {
        const messages = JSON.parse(String(init?.body)).messages;
        if (++rounds === 1)
          return Response.json({
            choices: [
              {
                message: {
                  tool_calls: [
                    {
                      id: "try-theory",
                      type: "function",
                      function: {
                        name: "theory_lookup",
                        arguments: JSON.stringify({ topic: "mixing" }),
                      },
                    },
                  ],
                },
              },
            ],
          });
        assert.equal(
          JSON.parse(messages.at(-1).content).code,
          "INFORMATION_RESTRICTED",
        );
        return Response.json({
          choices: [{ message: { content: "Veto fixture" } }],
        });
      },
    );
    assert.equal(toolCalls, 0);
    assert.doesNotMatch(veto, /本机教学参考/);
  } finally {
    repo.close();
  }
});
