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
import { knowledgeContext } from "../../runtime/research/knowledge-context.ts";
import { domainModelInstructions } from "../../runtime/research/domain-assumptions.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { askAgent, outcome } from "../../contracts/research-agent.ts";
import { bindEvidence } from "../../runtime/research/evidence.ts";
import { tutor } from "../../runtime/research/tutor.ts";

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
  assert.match(repo.lookup("blockers").applicability, /不能形成自己的后门同花/);
  repo.close();
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare("SELECT count(*) n FROM entries").get()?.n, 13);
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
    assert.match(out.answer, /mixed-support@asksolver-theory\/1/);
    assert.match(out.answer, /global-error@asksolver-theory\/1/);
    assert.match(out.answer, /非本档求解实测/);
    assert.ok(
      out.trace?.events.some((e) =>
        e.knowledgeRefs?.some(
          (r) =>
            r.id === "mixed-support" &&
            r.catalogVersion === "asksolver-theory/1",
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
      catalogVersion: "asksolver-theory/1",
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
    assert.equal(knowledgeReference.parse(result.data).id, "mixing");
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
    } finally {
      await client.close();
    }
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.ASKSOLVER_RESEARCH_FILE;
    else process.env.ASKSOLVER_RESEARCH_FILE = previous;
  }
  const repo = theoryRepository(join(dir, "research-knowledge.sqlite"));
  assert.equal(repo.lookup("mixing").catalogVersion, "asksolver-theory/1");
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
    assert.match(answer, /mixed-support@asksolver-theory\/1/);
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
    assert.match(result.answer ?? "", /mixed-support@asksolver-theory\/1/);
    assert.equal(count, 2);
  } finally {
    repo.close();
  }
});
