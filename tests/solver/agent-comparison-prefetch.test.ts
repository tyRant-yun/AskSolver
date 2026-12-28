import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  prefetchStudyComparison,
  type ComparisonRead,
} from "../../runtime/research/comparison-prefetch.ts";
import {
  runAgent,
  boundedEvidence,
} from "../../runtime/research/agent-engine.ts";
import { requestedNumeric } from "../../runtime/research/numeric-coach.ts";
import { specifiedTarget } from "../../runtime/research/action-coach-coverage.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { operations, type ResearchReply } from "../../contracts/research.ts";
import { askAgent } from "../../contracts/research-agent.ts";
const ids = {
  a: "a".repeat(64),
  b: "b".repeat(64),
  other: "d".repeat(64),
  game: "e".repeat(64),
  ref: "f".repeat(64),
};
const board = ["9c", "6s", "2d", "Ac", "3h"];
const units = {
  amount: "cbb",
  ev: "display-bb",
  quality: "centred-bb",
  frequency: "fraction",
  equity: "fraction",
};
const targetPath = [1];
const source = {
  referenceStudyId: ids.ref,
  referenceRoot: [0, 0, "Ac", 0, 0, "3h"],
  referencePath: [0, 0, "Ac", 0, 0, "3h", 1],
  referencePolicy: "exact",
  referenceEncoding: "fixture",
};
function node(studyId: string, path: number[]) {
  const isControl = studyId === ids.a,
    root = path.length === 0;
  const target = {
    path: targetPath,
    kind: "aggregate",
    action: "fold",
    reference: 0.55,
    target: isControl ? 0.55 : 0.65,
    onReference: isControl ? 0.55 : 0.65,
    achieved: isControl ? 0.54 : 0.6,
  };
  return {
    studyId,
    gameId: ids.game,
    path,
    board,
    kind: "decision",
    actor: root ? 0 : 1,
    actions: root
      ? ["check", "bet-to:1688"]
      : ["fold", "call", "raise-to:8900"],
    potBb: root ? 20 : 40,
    absoluteReach: root ? 1 : 0.3,
    frequencies: root
      ? isControl
        ? [0.7, 0.3]
        : [0.6, 0.4]
      : isControl
        ? [0.54, 0.36, 0.1]
        : [0.6, 0.3, 0.1],
    ev: root
      ? isControl
        ? [1.25, -0.25]
        : [1.5, -0.5]
      : isControl
        ? [2, 3]
        : [2.5, 2.5],
    eq: [0.5, 0.5],
    eqr: [1, 1],
    units,
    source,
    quality: {
      mode: "equilibrium",
      targets: [target],
      restricted: { halfNashConvPctPot: 0.3 },
      unlocked: { halfNashConvPctPot: 1 },
    },
    evidence: { studyId, path },
    weighting: "compatible-joint-reach",
    reachBasis: "study-root",
  };
}
const focus = { studyId: ids.a, path: [], seat: 0, panel: "strategy" };
const evidence = { focus, node: node(ids.a, []), facts: {} };
const question = askAgent.parse({
  turn: randomUUID(),
  config: {
    provider: "deepseek",
    model: "deepseek-v4-pro",
    key: "fixture-only",
    grant: { read:"library", plans:false }, // compare two distinct studies
    reasoning: "none",
  },
  focus,
  history: [],
  question:
    "请比较两份已有研究和锁定目标，原档 +0pp 与派生档 +10pp 的频率和 EV。只读，不求解。",
});
test("a spoken physical hand can differ from the presented combo, without stealing board cards", () => {
  const target = (text: string) => specifiedTarget({
    ...question, focus: { ...focus, seat: 0, combo: "7s7c" }, question: text,
  });
  assert.deepEqual(target("还是这手黑桃7红桃7，亏多少？"), {kind:"combo", combo:"7h7s"});
  assert.deepEqual(target("我拿梅花A方块K，行动EV？"), {kind:"combo", combo:"AcKd"});
  assert.equal(target("翻牌黑桃Q红桃8方片4"), undefined);
  assert.deepEqual(target("转牌梅花A，这手怎么打？"), {kind:"combo", combo:"7s7c"});
});
const entry = (studyId: string) => ({
  studyId,
  title: studyId === ids.a ? "control" : "counterpart",
  board,
  gameId: ids.game,
  referenceStudyId: ids.ref,
});
const list = { total: 2, entries: [entry(ids.a), entry(ids.b)] };
function comparison(path: number[]) {
  const before = node(ids.a, path),
    after = node(ids.b, path);
  const diff = (a: number[], b: number[], scale = 1) =>
    a.map((v, i) => (b[i] - v) * scale);
  return {
    before,
    after,
    weighting: "each-policy-own-reach",
    delta: {
      ev: diff(before.ev, after.ev),
      eq: diff(before.eq, after.eq),
      frequencyPp: diff(before.frequencies, after.frequencies, 100),
    },
  };
}
const ok = (data: unknown): ResearchReply => ({ ok: true, data });
const read: ComparisonRead = async (name, input) =>
  name === "study.list"
    ? ok(list)
    : ok(comparison((input as { path: number[] }).path));

test("related-study prefetch bundles only the unique exact root and target and keeps normal evidence intact", async () => {
  const calls: string[] = [];
  const result = await prefetchStudyComparison(
    question,
    evidence,
    async (name, input) => {
      calls.push(name);
      return read(name, input);
    },
  );
  assert(result);
  assert.deepEqual(calls, ["study.list", "node.compare", "node.compare"]);
  assert.deepEqual(result.root, comparison([]));
  assert.deepEqual(result.target, comparison([1]));
  assert.equal(result.current.studyId, ids.a);
  assert.equal(result.counterpart.studyId, ids.b);
});

test("compound exclusions keep the other metric separate", () => {
  assert.equal(requestedNumeric("看频率，不要算 EV 和 EQ"), undefined);
  assert.equal(requestedNumeric("拿到77都打6个6，最亏的是哪一手？跟原来比差多少钱？")?.metric, "ev");
  assert.equal(requestedNumeric("打小注亏得多吗？")?.needsActions, true);
  assert.equal(requestedNumeric("哪手最亏？不要算 EV，只看频率"), undefined);
  assert.equal(requestedNumeric("Don't need EQ or EV"), undefined);
  assert.equal(requestedNumeric("查权益，不算 EV")?.metric, "equity");
  assert.equal(requestedNumeric("Compare equities without computing EV. Give EQ.")?.metric, "equity");
  assert.equal(requestedNumeric("查行动 EV，不用读取权益")?.needsEq, false);
  assert.equal(requestedNumeric("Compare expected value and equity")?.needsEq, true);
});

test("prefetch follows the requested value scope even for the same exact targets", async () => {
  for (const [text, values] of [
    ["请比较两份研究和原档派生档，只比较频率，不求 EV。", false],
    ["Compare the two studies. Just compare frequencies, do not compute EV.", false],
    ["比较两份研究的 EQ，不算 EV。", false],
    [question.question, true],
  ] as const) {
    const requested: (boolean | undefined)[] = [];
    const result = await prefetchStudyComparison(
      { ...question, question: text }, evidence, async (name, input) => {
        if (name === "node.compare")
          requested.push(operations[name].parse(input).includeValues);
        return read(name, input);
      },
    );
    assert(result, text);
    assert.deepEqual(requested, [values, values], text);
  }
});

test("ambiguous or unrelated studies, missing lineage, wrong target and opt-out cannot make a prefetched comparison", async () => {
  const noIntent = { ...question, question: "比较当前手牌的行动 EV" };
  const optOut = { ...question, question: "比较其他研究，但不要读取其他归档" };
  for (const q of [
    noIntent,
    optOut,
    {
      ...question,
      question: "Compare baseline studies, but only use the current study.",
    },
  ])
    assert.equal(
      await prefetchStudyComparison(q, evidence, async () =>
        assert.fail("must not read"),
      ),
      undefined,
    );
  for (const candidateList of [
    { total: 3, entries: [...list.entries, entry(ids.other)] },
    { total: 3, entries: list.entries },
    {
      total: 2,
      entries: [entry(ids.a), { ...entry(ids.b), gameId: ids.other }],
    },
  ]) {
    const calls: string[] = [];
    assert.equal(
      await prefetchStudyComparison(question, evidence, async (n) => {
        calls.push(n);
        return ok(candidateList);
      }),
      undefined,
    );
    assert.deepEqual(calls, ["study.list"]);
  }
  const guesses = [
    (r: ReturnType<typeof comparison>) => {
      r.after.source = { ...source, referenceRoot: [1] };
      return r;
    },
    (r: ReturnType<typeof comparison>) => {
      r.after.evidence = { studyId: ids.other, path: [] };
      return r;
    },
    (r: ReturnType<typeof comparison>) => {
      r.after.quality.targets[0].action = "call";
      return r;
    },
    (r: ReturnType<typeof comparison>) => {
      r.after.quality.targets[0].target = 0.7;
      return r;
    },
    (r: ReturnType<typeof comparison>) => {
      r.delta.ev[1] = 1000;
      return r;
    },
  ];
  for (const bad of guesses) {
    const calls: string[] = [];
    assert.equal(
      await prefetchStudyComparison(question, evidence, async (n) => {
        calls.push(n);
        return n === "study.list" ? ok(list) : ok(bad(comparison([])));
      }),
      undefined,
    );
    assert.deepEqual(calls, ["study.list", "node.compare"]);
  }
  assert.equal(
    await prefetchStudyComparison(question, evidence, async () => {
      throw Error("temporarily unavailable");
    }),
    undefined,
  );
});

const theory = theoryRepository();
const response = (message: unknown) =>
  Response.json({ choices: [{ message }] });
const call = (i: number, name: string, input: unknown) =>
  response({
    content: null,
    tool_calls: [
      {
        id: `read_${i}`,
        type: "function",
        function: { name, arguments: JSON.stringify(input) },
      },
    ],
  });
const answer =
  "Current OOP EV 1.25 bb; counterpart OOP EV 1.50 bb. Target fold frequencies 54% and 60%, delta +6 pp; each policy uses its own reach. Not a causal or future EV guarantee.";
async function controlled(prefetch: ComparisonRead | undefined) {
  let requests = 0,
    wireBytes = 0;
  const business: string[] = [];
  const body = await runAgent(
    question,
    evidence,
    async (name, input) => {
      if (name === "theory.search")
        return ok(theory.search(operations[name].parse(input)));
      if (name === "theory.lookup")
        return ok(theory.lookup(operations[name].parse(input).topic));
      assert(
        name === "study.list" || name === "node.compare",
        `No write, display or unrelated operation: ${name}`,
      );
      business.push(name);
      return read(name, input);
    },
    new AbortController().signal,
    async (_, init) => {
      requests++;
      wireBytes += Buffer.byteLength(String(init?.body));
      const request = JSON.parse(String(init?.body));
      const user = request.messages
        .filter((m: { role: string }) => m.role === "user")
        .map((m: { content: string }) => JSON.parse(m.content))
        .find((m: { question?: string }) => m.question === question.question);
      const rootRequest = {
        studyId: ids.a,
        path: [],
        otherStudyId: ids.b,
        otherPath: [],
      };
      const targetRequest = { ...rootRequest, path: [1], otherPath: [1] };
      if (user.prefetchedComparison) {
        assert.deepEqual(
          user.prefetchedComparison.root,
          boundedEvidence(comparison([])),
        );
        assert.deepEqual(
          user.prefetchedComparison.target,
          boundedEvidence(comparison([1])),
        );
        assert.equal(user.prefetchedComparison.current.studyId, ids.a);
        assert.equal(user.prefetchedComparison.counterpart.studyId, ids.b);
        return response({ content: answer });
      }
      if (requests === 1)
        return call(1, "study_list", { offset: 0, limit: 100 });
      if (requests === 2) return call(2, "node_compare", rootRequest);
      if (requests === 3) return call(3, "node_compare", targetRequest);
      const results = request.messages
        .filter((m: { role: string }) => m.role === "tool")
        .map((m: { content: string }) => JSON.parse(m.content));
      assert.deepEqual(results[1], boundedEvidence(ok(comparison([]))));
      assert.deepEqual(results[2], boundedEvidence(ok(comparison([1]))));
      return response({ content: answer });
    },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    prefetch,
  );
  return { body, requests, wireBytes, business };
}

test("same controlled provider comparison drops from four to one remote call with identical numeric evidence and answer", async (t) => {
  const old = await controlled(undefined),
    prefetchedCalls: string[] = [];
  const next = await controlled(async (n, q) => {
    prefetchedCalls.push(n);
    return read(n, q);
  });
  assert.equal(old.requests, 4);
  assert.equal(next.requests, 1);
  assert.equal(old.body, next.body);
  assert(old.body.includes(answer));
  assert(next.wireBytes < old.wireBytes);
  t.diagnostic(
    `Controlled requests old=${old.requests} new=${next.requests}; serialized request bytes old=${old.wireBytes} new=${next.wireBytes} (not token counts)`,
  );
  assert.deepEqual(old.business, [
    "study.list",
    "node.compare",
    "node.compare",
  ]);
  assert.deepEqual(next.business, []);
  assert.deepEqual(prefetchedCalls, old.business);
  const failed = await controlled(async () => ({
    ok: false,
    code: "UNAVAILABLE",
    message: "fixture unavailable",
  }));
  assert.equal(failed.requests, 4);
  assert.equal(failed.body, old.body);
  const targetFailed = await controlled(async (n, q) =>
    n === "node.compare" && (q as { path: number[] }).path.length
      ? { ok: false, code: "UNAVAILABLE", message: "target unavailable" }
      : read(n, q),
  );
  assert.equal(targetFailed.requests, 4);
  assert.equal(targetFailed.body, old.body);
});

import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
test("embedded prefetch records checked original and counterpart identities without presenting or modifying the workspace", async () => {
  const ops: string[] = [];
  const engine: typeof runAgent = async (
    q,
    e,
    execute,
    signal,
    _send,
    budget,
    rejected,
    activity,
    draft,
    latency,
    prefetch,
  ) =>
    runAgent(
      q,
      e,
      execute,
      signal,
      async (_, init) => {
        const body = JSON.parse(String(init?.body));
        assert(
          body.messages.some((m: { content?: string }) =>
            m.content?.includes('"prefetchedComparison"'),
          ),
        );
        return response({ content: answer });
      },
      budget,
      rejected,
      activity,
      draft,
      latency,
      prefetch,
    );
  const agent = embeddedAgent(
    async (name, input) => {
      ops.push(name);
      if (name === "view.current") return ok(evidence);
      if (name === "theory.search")
        return ok(theory.search(operations[name].parse(input)));
      if (name === "theory.lookup")
        return ok(theory.lookup(operations[name].parse(input).topic));
      assert(
        name === "study.list" || name === "node.compare",
        `Unexpected operation ${name}`,
      );
      return read(name, input);
    },
    () => true,
    engine,
  );
  const lines: any[] = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(s: string) {
      lines.push(JSON.parse(s));
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
  try {
    await agent.serve(question, res);
    assert(!lines.some((e) => e.type === "display"));
    const done = lines.find((e) => e.type === "done");
    assert(done, JSON.stringify(lines));
    assert(!done.result.proposal);
    assert(!JSON.stringify(done.result.visuals ?? []).includes(ids.b));
    const comparisons = done.result.trace.events.filter(
      (e: { operation: string }) => e.operation === "node.compare",
    );
    assert.equal(comparisons.length, 2);
    assert.deepEqual(
      comparisons[0].references.map(
        (r: { studyId: string; path: number[] }) => [r.studyId, r.path],
      ),
      [
        [ids.a, []],
        [ids.b, []],
      ],
    );
    assert.deepEqual(
      comparisons[1].references.map(
        (r: { studyId: string; path: number[] }) => [r.studyId, r.path],
      ),
      [
        [ids.a, [1]],
        [ids.b, [1]],
      ],
    );
    assert.equal(ops.filter((x) => x === "study.list").length, 1);
    assert.equal(ops.filter((x) => x === "node.compare").length, 2);
  } finally {
    agent.close();
  }
});

test("a repeated exact immutable node comparison reuses the within-turn verified read", async () => {
  let requests = 0,
    reads = 0;
  const input = {
    studyId: ids.a,
    path: [],
    otherStudyId: ids.b,
    otherPath: [],
  };
  await runAgent(
    question,
    evidence,
    async (name, q) => {
      if (name === "theory.search")
        return ok(theory.search(operations[name].parse(q)));
      if (name === "theory.lookup")
        return ok(theory.lookup(operations[name].parse(q).topic));
      assert.equal(name, "node.compare");
      reads++;
      return read(name, q);
    },
    new AbortController().signal,
    async () =>
      ++requests <= 2
        ? call(requests, "node_compare", input)
        : response({ content: answer }),
  );
  assert.equal(requests, 3);
  assert.equal(reads, 1);
});
