import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import assert from "node:assert/strict";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import { notebooks } from "../../runtime/research/notebook.ts";
import {
  resolveLine,
  labelEvidence,
} from "../../runtime/research/agent-line.ts";
import {
  lockMetrics,
  comboMetrics,
} from "../../runtime/research/agent-result.ts";
import {
  history,
  restore,
  savedTurns,
} from "../../src/modules/analysis/agent-history.ts";
import { notebook } from "../../contracts/research-notebook.ts";
test("saved chat survives restart, isolated by endpoint and CAS, corrupt data is preserved", (t) => {
  const root = mkdtempSync(join(tmpdir(), "riverline-book-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scope = "https://api.deepseek.com/chat/completions";
  const writer = notebooks(root);
  const read = (endpoint = scope) => {
    const r = notebooks(root)({ scope: endpoint });
    assert("data" in r);
    return notebook.parse(r.data);
  };
  const data = {
    ...read(),
    memory: "偏好 sk-abcdefghijklmno",
    grant:{read:"library",plans:true,revision:randomUUID()},
    useMemory: true,
    chats: [
      { title: "session", id: randomUUID(), updated: Date.now(), turns: [] },
    ],
  };
  assert(writer({ scope, data }).ok);
  assert(!writer({ scope, data }).ok);
  assert.equal(read().revision, 1);
  assert.deepEqual(read().grant,data.grant);
  assert.equal(read("https://api.openai.com/v1/chat/completions").grant,undefined);
  assert(!writer({scope,data:{...read(), grant:{read:"dialogue",plans:true}}}).ok);
  assert(!read().memory.includes("abcdefghijklmno"));
  assert.equal(
    read("https://api.openai.com/v1/chat/completions").chats.length,
    0,
  );
  const dir = join(root, "research-conversations"),
    file = join(dir, readdirSync(dir)[0]);
  const raw = readFileSync(file, "utf8").replace("session", "changed");
  writeFileSync(file, raw);
  assert(!writer({ scope }).ok);
  assert(!writer({ scope, data: { ...data, revision: 1 } }).ok);
  assert.equal(readFileSync(file, "utf8"), raw);
});
test("reopened turns keep partial coverage and stop reasons out of model history", (t) => {
  const root = mkdtempSync(join(tmpdir(), "coach-budget-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scope = "http://127.0.0.1:3100/chat/completions";
  const budget = turnBudget({ provider: "compatible", endpoint: scope, model: "local", key: "" }, "EQ?");
  budget.providerFinish("incomplete", "content_filter");
  budget.markIncomplete("provider-incomplete");
  budget.noteMissing("NUMERIC_UNAVAILABLE");
  const trace = { version: 1 as const, turn: randomUUID(), events: [], budget: budget.receipt() };
  const turn = { question: "EQ?", answer: "Unavailable", steps: [], source: "local", snapshot: "", context: "", trace };
  const data = {
    revision: 0, useMemory: false, memory: "",
    chats: [{ id: randomUUID(), updated: 1, title: "Public", turns: savedTurns([restore(turn, 1)]) }],
  };
  assert(notebooks(root)({ scope, data }).ok);
  const read = notebooks(root)({ scope });
  assert("data" in read);
  const reopened = restore(read.data.chats[0].turns[0], 2);
  const saved = reopened.outcome?.trace;
  assert.deepEqual(saved, trace);
  assert.equal(saved?.budget?.status, "partial");
  assert.deepEqual(saved?.budget?.providerStops, ["content_filter"]);
  assert.deepEqual(saved?.budget?.missingEvidence, ["NUMERIC_UNAVAILABLE"]);
  assert.doesNotMatch(JSON.stringify(history([reopened])), /content_filter|NUMERIC_UNAVAILABLE/);
});

test("eight recent exchanges plus bounded summary; never restore approvals", () => {
  const turns = Array.from({ length: 14 }, (_, i) =>
    restore(
      {
        question: "q" + i,
        answer: "a" + i,
        steps: [],
        context: "job",
        source: "DeepSeek",
        snapshot: "root",
      },
      i,
    ),
  );
  const context = history(turns);
  assert.equal(context.history.length, 8);
  assert.equal(context.history[0].question, "q6");
  assert(context.digest?.includes("q0"));
  const turn = turns[0];
  assert(turn.outcome);
  turn.outcome.proposal = {
    id: randomUUID(),
    plan: null,
    kind: "cancel",
    description: "",
    expires: 999999,
    decoded: false,
    cost: null,
  };
  assert(!JSON.stringify(savedTurns(turns)).includes(turn.outcome.proposal.id));
});
test("a check-call must never resolve to bet-call even at the same pot", async () => {
  const visit = async ({ path }: { path: (number | string)[] }) => {
    const branch = path.join(".");
    if (branch === "0.1.1" || branch === "1.1")
      return {
        ok: true as const,
        data: { kind: "chance", actor: null, actions: [] },
      };
    return {
      ok: true as const,
      data: {
        actor: path.length % 2,
        kind: "decision",
        actions:
          branch === "0.1" || branch === "1"
            ? ["fold", "call"]
            : ["check", "bet-to:743"],
      },
    };
  };
  const cc = await resolveLine(
    "study",
    ["OOP:check", "IP:bet-to:743", "OOP:call", "8s"],
    visit,
  );
  assert(cc.ok);
  assert.deepEqual(cc.path, [0, 1, 1, "8s"]);
  const bc = await resolveLine("study", [1, 1, "8s"], visit);
  assert(bc.ok);
  assert.deepEqual(bc.line, ["OOP:bet-to:743", "IP:call", "8s"]);
  assert(!(await resolveLine("study", ["IP:bet-to:743"], visit)).ok);
  assert.deepEqual(labelEvidence({ ev: [3, 4], actionEv: [2, 4] }), {
    evBySeat: { OOP: 3, IP: 4 },
    actionEv: [2, 4],
  });
  const report = lockMetrics({
    targets: [
      {
        action: "fold",
        kind: "aggregate",
        reference: 0.43,
        target: 0.48,
        onReference: 0.48,
        achieved: 0.46,
      },
    ],
    restricted: { halfNashConvPctPot: 1 },
    unlocked: { halfNashConvPctPot: 2 },
  });
  assert(
    report.some((line) =>
      /先换策略.*\+5.000 pp.*再换到达权重.*-2.000 pp/.test(line),
    ),
  );
  assert(report.some((line) => /^原权重下与目标差[： ]0\.000 pp$/.test(line)));
  assert.match(report[0], /原权重下实现 48.000%，新到达下 46.000%.*\+3.000 pp/);
});
test("combo evidence separates range, individual strategy and terminal buckets", () => {
  const row = {
    node: {
      board: ["9c", "6s", "2d", "8s"],
      potBb: 37.36,
      actions: ["check", "bet-to:2503"],
      actor: 0,
      frequencies: [0.991, 0.009],
    },
    combo: "7h7c",
    seat: 0,
    jointMass: 1,
    ev: 26.17,
    strategy: [0.988, 0.012],
    actionEv: [26.19, 24.56],
  };
  const metrics = comboMetrics(row, {
    totalEv: 26.17,
    parts: [
      { action: 0, outcome: "showdown", probability: 0.55, ev: 19.2 },
      { action: 1, outcome: "opponentFold", probability: 0.002, ev: 0.02 },
    ],
  });
  assert.match(metrics!, /过牌 · 范围 99.100% · 单手 98.800% · 动作 EV 26.190/);
  assert.match(metrics!, /摊牌（含输赢）/);
  const strategyOnly = comboMetrics({ ...row, ev: null, actionEv: null });
  assert.match(strategyOnly!, /本条组合回执未提供单手 EV/);
  assert.doesNotMatch(strategyOnly!, /未知 bb/);
  assert.match(comboMetrics({ ...row, ev: 0 })!, /单手 EV 0\.000 bb/);
  assert.equal(comboMetrics({ ...row, jointMass: 0 }), undefined);
});

test("compact trace survives reopen without entering model history; legacy turns still load", (t) => {
  const root = mkdtempSync(join(tmpdir(), "asksolver-book-trace-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scope = "https://api.deepseek.com/chat/completions";
  const plain = {
    question: "q",
    answer: "a",
    steps: [],
    context: "node",
    source: "DeepSeek",
    snapshot: "root",
  };
  const trace = {
    version: 1 as const,
    turn: randomUUID(),
    events: [
      {
        seq: 1,
        operation: "view.current",
        status: "ok" as const,
        durationMs: 1,
        references: [
          {
            studyId: "7".repeat(64),
            path: [],
            seat: 0 as const,
            combo: "7s7h",
          },
        ],
        receiptSha256: "a".repeat(64),
      },
      {
        seq: 2,
        operation: "theory.lookup",
        status: "ok" as const,
        durationMs: 2,
        references: [],
        knowledgeRefs: [
          {
            id: "mixed-support",
            catalogVersion: "asksolver-theory/1",
            sourceVersion: "v1",
          },
        ],
      },
    ],
  };
  const turn = restore({ ...plain, trace }, 1);
  const saved = savedTurns([
    restore(plain, 0),
    {
      ...turn,
      activity: { phase: "model" },
      startedAt: 12345,
      draft: "ephemeral-draft",
    },
  ]);
  assert.equal("activity" in saved[1], false);
  assert.equal("startedAt" in saved[1], false);
  assert.equal("draft" in saved[1], false);
  assert.equal(saved[0].trace, undefined);
  assert.deepEqual(saved[1].trace, trace);
  assert(!JSON.stringify(history([turn])).includes("receiptSha256"));
  const write = notebooks(root);
  const initial = write({ scope });
  assert("data" in initial);
  const book = {
    ...initial.data,
    chats: [
      { id: randomUUID(), title: "trace", updated: Date.now(), turns: saved },
    ],
  };
  assert(write({ scope, data: book }).ok);
  const reloaded = notebooks(root)({ scope });
  assert("data" in reloaded);
  assert.equal(
    restore(reloaded.data.chats[0].turns[0], 0).outcome?.trace,
    undefined,
  );
  assert.deepEqual(
    restore(reloaded.data.chats[0].turns[1], 1).outcome?.trace,
    trace,
  );
  const invalid = {
    ...reloaded.data,
    chats: [
      {
        ...reloaded.data.chats[0],
        turns: [
          {
            ...saved[1],
            trace: {
              ...trace,
              events: [{ ...trace.events[0], rawToolResult: "DO_NOT_STORE" }],
            },
          },
        ],
      },
    ],
  };
  assert.equal(notebooks(root)({ scope, data: invalid }).ok, false);
  const overlong = {
    ...reloaded.data,
    chats: [
      {
        ...reloaded.data.chats[0],
        turns: [
          {
            ...saved[1],
            trace: {
              ...trace,
              events: [
                {
                  ...trace.events[1],
                  knowledgeRefs: [
                    {
                      id: "mixed-support",
                      catalogVersion: "x".repeat(161),
                      sourceVersion: "v1",
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.equal(notebooks(root)({ scope, data: overlong }).ok, false);
});

test("changing model reasoning and research budget retains notebook scope and saved visible history", async () => {
  const { notebookScope } = await import(
    "../../src/modules/analysis/notebook-client.ts"
  );
  const legacy = {
    provider: "openai" as const,
    model: "gpt-4o",
    key: "synthetic-only",
  };
  const high = {
    ...legacy,
    model: "gpt-6.3-astra",
    reasoning: "high" as const,
    researchBudget: "auto" as const,
  };
  assert.equal(
    notebookScope(legacy),
    "https://api.openai.com/v1/chat/completions",
  );
  assert.equal(notebookScope(high), notebookScope(legacy));
  assert.equal(
    notebookScope({ ...high, provider: "deepseek", model: "deepseek-v4-pro" }),
    "https://api.deepseek.com/chat/completions",
  );
});

test("the ninth follow-up keeps the original exact location, not a matching study root", () => {
  const studyId = "a".repeat(64);
  const original = {
    studyId,
    path: [0, 1, "Ac", 2],
    seat: 1,
    panel: "ev",
    combo: "7h7d",
  };
  const other = { ...original, path: [1, 1, "Ah"], seat: 0, combo: "7s7d" };
  const turns = Array.from({ length: 48 }, (_, i) =>
    restore(
      {
        question: i ? "再看一下".repeat(23) : "最初这手大注亏很多吗？",
        answer: "只能按当前证据核对。".repeat(18),
        source: "local",
        snapshot: "77",
        steps: [],
        context:
          "提问时 " +
          JSON.stringify(i === 0 ? original : other) +
          "\n最后定位 " +
          JSON.stringify(i === 0 ? other : null),
      },
      i,
    ),
  );
  const { history: recent, digest } = history(turns);
  assert.equal(recent.length, 8);
  assert.ok(digest && digest.length <= 5100);
  const first = JSON.parse(digest.split("\n")[1]);
  assert.deepEqual(first.asked, original);
  assert.deepEqual(first.ended, other);
  assert.equal(first.turn, 1);
  // No source-tree, proposal, or stale frequencies are promoted to current evidence.
  assert.equal(first.receiptSha256, undefined);
  const chat = [
    restore(
      {
        question: "什么是 EV？",
        source: "local",
        snapshot: "",
        steps: [],
        answer: "concept",
        context: "提问时 null",
      },
      0,
    ),
    ...turns,
  ];
  const extended = history(chat).digest!;
  assert.ok(extended.length <= 5100);
  const originalSpot = extended
    .split("\n")
    .slice(1)
    .map((s) => JSON.parse(s))
    .find((row) => row.turn === 2);
  assert.deepEqual(originalSpot.asked, original);
});
test("missing and malformed historic nodes never turn into root", () => {
  const turns = Array.from({ length: 10 }, (_, i) =>
    restore(
      {
        question: "77?",
        answer: "节点未知",
        source: "local",
        snapshot: "",
        steps: [],
        context:
          i === 0
            ? "提问时 null"
            : "提问时 " +
              JSON.stringify({
                studyId: "a".repeat(64),
                path: ["??"],
                seat: 0,
                panel: "ev",
              }),
      },
      i,
    ),
  );
  const rows = history(turns)
    .digest!.split("\n")
    .slice(1)
    .map((s) => JSON.parse(s));
  assert.equal(rows[0].asked, null);
  assert.equal("asked" in rows[1], false);
  assert.ok(!JSON.stringify(rows).includes('"path":[]'));
});

test("explicit selected cards survive the v1 notebook and eight-turn boundary independently of the UI", (t) => {
  const root = mkdtempSync(join(tmpdir(), "asksolver-selection-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scope = "https://api.deepseek.com/chat/completions";
  const focus = {
    studyId: "a".repeat(64),
    path: [],
    seat: 0,
    panel: "strategy",
    combo: "7s7h",
  };
  const selection = {
    board: ["9c", "6s", "2d"],
    seat: 0 as const,
    combo: "7d7h",
  };
  const legacy = {
    board: ["9c", "6s", "2d", "Ah"],
    seat: 1 as const,
    combo: "7c7d",
  };
  const line =
    "提问时 " + JSON.stringify(focus) + "\n最后定位 " + JSON.stringify(focus);
  const plain = {
    source: "local",
    snapshot: "77",
    steps: [],
    answer: "answer\n明确选牌 " + JSON.stringify(legacy),
    context: line,
  };
  const turns = Array.from({ length: 14 }, (_, i) =>
    restore(
      {
        ...plain,
        question: i === 1 ? "这手与另一手的频率差" : "问" + i,
        ...(i === 1 ? { selection } : {}),
        // Legacy v1 can carry selection without a structured field; a malformed
        // leading line or text elsewhere must not invent an attachment.
        ...(i === 2
          ? { context: "明确选牌 " + JSON.stringify(legacy) + "\n" + line }
          : {}),
        ...(i === 3 ? { context: '明确选牌 {"combo":"7' + "\n" + line } : {}),
        ...(i === 4
          ? { context: line + "\n明确选牌 " + JSON.stringify(legacy) }
          : {}),
        ...(i === 5
          ? {
              context:
                "明确选牌 " +
                JSON.stringify({ combo: "AhAh", seat: 0 }) +
                "\n" +
                line,
            }
          : {}),
        ...(i === 13
          ? {
              selection,
              context: (
                "明确选牌 " +
                JSON.stringify(legacy) +
                "\n" +
                line
              ).padEnd(3000, "x"),
            }
          : {}),
        ...(i === 12 ? { selection, context: line.padEnd(3000, "x") } : {}),
      },
      i,
    ),
  );
  const write = notebooks(root);
  const initial = write({ scope });
  assert("data" in initial);
  assert(
    write({
      scope,
      data: {
        ...initial.data,
        chats: [
          {
            id: randomUUID(),
            title: "selection",
            updated: Date.now(),
            turns: savedTurns(turns),
          },
        ],
      },
    }).ok,
  );
  const reloaded = notebooks(root)({ scope });
  assert("data" in reloaded);
  const book = notebook.parse(reloaded.data);
  const envelope = history(book.chats[0].turns.map(restore));
  const rows = envelope
    .digest!.split("\n")
    .slice(1)
    .map((r) => JSON.parse(r));
  assert.deepEqual(rows.find((r) => r.turn === 2).selection, selection);
  assert.deepEqual(rows.find((r) => r.turn === 2).asked, focus);
  assert.deepEqual(rows.find((r) => r.turn === 3).selection, legacy);
  for (const n of [1, 4, 5, 6])
    assert.equal(rows.find((r) => r.turn === n).selection, undefined);
  assert.equal(
    envelope.history.at(-1)?.context.split("\n")[0],
    "明确选牌 " + JSON.stringify(selection),
  );
  assert.equal(envelope.history.at(-1)?.context.includes(line), true);
  assert.ok(envelope.history.at(-1)!.context.length <= 3000);
  assert.equal(envelope.history.at(-2)?.context.length, 3000);
  assert.equal(
    envelope.history
      .at(-1)
      ?.context.split("\n")
      .filter((s) => s.startsWith("明确选牌 ")).length,
    1,
  );
  // With enough exchanges to saturate the digest, preserve the earliest
  // explicit entity even if the first workbench location predates it.
  const full = history([
    ...turns,
    ...Array.from({ length: 35 }, (_, i) => ({
      ...turns[7],
      id: i + 100,
      question: "补充".repeat(100),
    })),
  ]);
  assert.ok(full.digest!.length <= 5100);
  assert.ok(
    full
      .digest!.split("\n")
      .slice(1)
      .map((r) => JSON.parse(r))
      .some((r) => r.turn === 2 && r.selection?.combo === selection.combo),
  );
});
