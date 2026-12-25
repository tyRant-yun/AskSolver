import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { researchService } from "../../runtime/research/service.ts";
import {
  lineAttributionIntent,
  lineAttributionPlan,
} from "../../runtime/research/line-attribution.ts";
import { lineageResult } from "../../contracts/research-lineage.ts";
import { turnBudgetReceipt } from "../../contracts/research-budget.ts";
import {
  type StudyNode,
  type StudyRow,
} from "../../contracts/solver/offline-study.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";

const studyId = "a".repeat(64),
  gameId = "b".repeat(64),
  contextId = "c".repeat(64),
  board = ["9c", "6s", "2d"],
  path = [0, 0, "Tc", 1] as StudyNode["path"];
const focus = { studyId, path, seat: 1 as const, panel: "strategy" };
const question =
  "OOP只下注了33% 为什么IP要弃牌45% 是什么原因导致了这一条line里OOP的权益远高于IP";
const english = "Why did OOP's equity become higher than IP's along this line?";
const units = {
  amount: "cbb",
  ev: "display-bb",
  quality: "centred-bb",
  frequency: "fraction",
  equity: "fraction",
};
const key = (x: unknown) => JSON.stringify(x);
function fixture(
  mode:
    | "complete"
    | "transient"
    | "missing-equity"
    | "persistent"
    | "stale"
    | "fold-mismatch" = "complete",
) {
  const calls: { seat: number | undefined; path: StudyNode["path"] }[] = [];
  let failed = false;
  const studies = {
    hasArchive: async () => true,
    research: async (id: string, p: StudyNode["path"], seat?: 0 | 1) => {
      assert.equal(id, studyId);
      assert.equal(key(p), key(path.slice(0, p.length)));
      calls.push({ seat, path: p });
      const i = p.length;
      if (
        seat === 1 &&
        i === 1 &&
        (mode === "persistent" || (mode === "transient" && !failed))
      ) {
        failed = true;
        throw Error("synthetic read failure");
      }
      const actor = i === 2 ? null : i === 1 || i === 4 ? 1 : 0;
      const n: StudyNode = {
        gameId:
          mode === "stale" && seat === 0 && i === 3 ? "d".repeat(64) : gameId,
        path: p,
        board: i >= 3 ? [...board, "Tc"] : board,
        kind: i === 2 ? "chance" : "decision",
        actor,
        actions:
          i === 2
            ? []
            : i === 4
              ? ["fold", "call", "raise-to:300"]
              : ["check", "bet-to:66"],
        potBb: i === 4 ? 2.66 : 2,
        absoluteReach: 1 / (1 + i),
        frequencies:
          i === 2 ? null : i === 4 ? [0.45, 0.5, 0.05] : [0.65, 0.35],
        ev: [1, 1],
        eq:
          mode === "missing-equity" && i === 1
            ? [null, null]
            : [0.5 + i * 0.04, 0.5 - i * 0.04],
        eqr: [1, 1],
      };
      const row = (
        combo: string,
        handClass: string,
        jointMass: number,
        eq: number | null,
      ): StudyRow => ({
        combo,
        handClass,
        blocked: false,
        reach: jointMass,
        opponentMass: 1,
        jointMass,
        eq,
        ev: 0,
        eqr: null,
        strategy:
          actor === seat
            ? i === 4
              ? mode === "fold-mismatch"
                ? [0.65, 0.3, 0.05]
                : [0.45, 0.5, 0.05]
              : [0.65, 0.35]
            : null,
        actionEv: null,
        bestEvBb: null,
        actionLossBb: null,
        strategyLossBb: null,
      });
      const rows =
        seat === 0
          ? [row("AhAd", "AA", 1 + i, n.eq[0]), row("KhQh", "KQs", 1, n.eq[0])]
          : [row("8h8d", "88", 1, n.eq[1]), row("AsKd", "AKo", 1 + i, n.eq[1])];
      return {
        node: n,
        report:
          seat === undefined
            ? undefined
            : {
                node: n,
                seat,
                jointMass: rows.reduce((x, r) => x + r.jointMass, 0),
                rows,
                classes: {},
              },
        meta: {
          scope: "complete-tree",
          mode: "equilibrium",
          contextId,
          game: { board },
          strategyEncoding: "raw-average-fp32",
          units,
          provenance: { nodes: 5 },
        },
        rootPotBb: 2,
      };
    },
  } as unknown as OfflineStudies;
  return { service: researchService(studies, () => true), calls };
}
async function listen(s: Server) {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + (s.address() as { port: number }).port;
}
async function close(s: Server) {
  s.closeAllConnections();
  await new Promise<void>((r) => s.close(() => r()));
}
async function run(
  mode: Parameters<typeof fixture>[0],
  text = question,
  activeFocus = focus,
  history: unknown[] = [],
) {
  const { service, calls } = fixture(mode);
  const requests: any[] = [];
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c.toString();
    requests.push(JSON.parse(raw));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: "The answer distinguishes actual evidence from theory.",
            },
          },
        ],
        usage: { prompt_tokens: 30, completion_tokens: 10 },
      }),
    );
  });
  const endpoint = (await listen(provider)) + "/chat/completions";
  const host = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c.toString();
    await service.agent.serve(JSON.parse(raw), res);
  });
  const url = await listen(host);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        turn: randomUUID(),
        uiLocale: "en",
        focus: activeFocus,
        question: text,
        history,
        config: {
          provider: "compatible",
          endpoint,
          key: "",
          model: "fixture",
          researchBudget: "standard",
        },
      }),
    });
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    const done = events.at(-1);
    assert.equal(done.type, "done", JSON.stringify(done));
    return { result: done.result, requests, calls };
  } finally {
    await close(host);
    await close(provider);
    await service.close();
  }
}
function payload(request: any) {
  return request.messages
    .filter((m: any) => m.role === "user")
    .map((m: any) => {
      try {
        return JSON.parse(m.content);
      } catch {
        return null;
      }
    })
    .findLast((m: any) => m?.lineAttribution)?.lineAttribution;
}

test("natural line attribution obtains both physical range histories before first provider request (real shared service and embedded route)", async () => {
  assert.equal(lineAttributionIntent(question), true);
  assert.equal(lineAttributionIntent(english), true);
  assert.equal(lineAttributionIntent("只讲理论 为什么OOP和IP权益不同"), false);
  assert.equal(lineAttributionIntent("What is the current pot?"), false);
  assert.equal(
    lineAttributionIntent(
      "88在这里还有一些价值对象为什么全范围过牌，又应该用哪些牌诈唬",
    ),
    false,
  );
  const r = await run("complete");
  assert.equal(r.requests.length, 1);
  const data = payload(r.requests[0]);
  assert.equal(data.complete, true);
  assert.deepEqual(data.missing, []);
  assert.deepEqual(
    data.seats.map((x: any) => x.seat),
    [0, 1],
  );
  for (const s of data.seats) {
    assert.equal(s.steps.length, 5);
    assert.equal(s.steps[3].incoming.kind, "chance");
    assert.equal(s.steps[4].incoming.recordedRangeActionFrequency, 0.35);
    assert.equal(s.steps[4].coverage, 1);
    assert.equal(s.studyId, studyId);
    assert.equal(s.gameId, gameId);
    assert.equal(s.steps[4].leadingClasses.length, 2);
  }
  const fold = data.seats[1].steps.at(-1).foldComposition;
  assert.equal(fold.matchesRecorded, true);
  assert.equal(fold.recordedFrequency, 0.45);
  assert.ok(Math.abs(fold.observedNodeContribution - 0.45) < 1e-10);
  assert.ok(
    fold.classes.every(
      (c: any) => Math.abs(c.withinClassFrequency - 0.45) < 1e-10,
    ),
  );
  assert.equal(r.calls.filter((c) => c.seat === 0).length, 5);
  assert.equal(r.calls.filter((c) => c.seat === 1).length, 5);
  const b = turnBudgetReceipt.parse(r.result.trace.budget);
  assert.equal(b.status, "complete");
  assert.deepEqual(b.providerStops, ["stop"]);
  assert.deepEqual(b.providerFinishes, ["stop"]);
  assert.equal(b.missingEvidence, undefined);
  assert.equal(
    r.result.trace.events.filter((e: any) => e.operation === "range.lineage")
      .length,
    2,
  );
});
test("normal provider stop with transient missing lineage gets one bounded read recovery and one tools-free visible synthesis", async () => {
  const r = await run("transient");
  assert.equal(r.requests.length, 2);
  assert.equal(payload(r.requests[0]).complete, false);
  assert.equal(payload(r.requests[1]).complete, true);
  assert(!r.requests[1].tools?.length);
  const b = turnBudgetReceipt.parse(r.result.trace.budget);
  assert.equal(b.synthesis, true);
  assert.equal(b.status, "complete");
  assert.deepEqual(b.providerStops, ["stop", "stop"]);
  assert.equal(b.missingEvidence, undefined);
  assert.ok(r.result.answer.includes("actual evidence"));
});
test("persistent missing lineage cannot become a complete answer at normal stop, and retries only once", async () => {
  const r = await run("persistent");
  assert.equal(r.requests.length, 2);
  assert(!r.requests[1].tools?.length);
  assert.equal(payload(r.requests[1]).complete, false);
  assert.equal(
    r.calls.filter((c) => c.seat === 1 && c.path.length === 1).length,
    2,
  );
  const b = turnBudgetReceipt.parse(r.result.trace.budget);
  assert.equal(b.status, "partial");
  assert.deepEqual(b.providerStops, ["stop", "stop"]);
  assert.deepEqual(b.missingEvidence, ["LINEAGE_ARCHIVE_UNAVAILABLE"]);
  assert.match(r.result.answer, /Evidence limitation/);
});
test("equity unavailable is not retried or invented; ordinary and explicit theory-only prompts don't use dual lineage", async () => {
  const r = await run("missing-equity");
  assert.equal(r.requests.length, 1);
  assert.equal(payload(r.requests[0]).complete, false);
  assert.equal(payload(r.requests[0]).seats[0].steps[1].equity, null);
  assert.deepEqual(r.result.trace.budget.missingEvidence, [
    "LINEAGE_EQUITY_UNAVAILABLE",
  ]);
  assert.match(r.result.answer, /earlier-street equity/);
  const ordinary = await run(
    "complete",
    "Explain poker theory only, not this solver data.",
  );
  assert.equal(
    ordinary.result.trace.events.filter(
      (e: any) => e.operation === "range.lineage",
    ).length,
    0,
  );
  assert.equal(ordinary.calls.filter((c) => c.seat !== undefined).length, 0);
});
test("source identity and explicit current scope are fail closed", async () => {
  const f = fixture("complete");
  try {
    const v = await f.service.call(
      "range.lineage",
      { studyId, path, seat: 0, target: { kind: "range" } },
      false,
    );
    assert(v.ok);
    const actual = lineageResult.parse(v.data);
    assert.equal(actual.harnessIdentity?.contextId, contextId);
    assert.equal(actual.steps.at(-1)?.rangeEquity, 0.66);
    assert.equal(
      lineAttributionPlan(
        { question, focus: { ...focus, path: [] } },
        {
          focus,
          node: {
            ...actual.harnessIdentity,
            studyId,
            gameId,
            path,
            board: [...board, "Tc"],
            harnessIdentity: actual.harnessIdentity,
          },
        },
      ),
      undefined,
    );
  } finally {
    await f.service.close();
  }
  const wrong = await run("stale");
  assert.equal(wrong.requests.length, 1);
  assert.equal(payload(wrong.requests[0]).complete, false);
  assert(
    wrong.result.trace.budget.missingEvidence.includes(
      "LINEAGE_IDENTITY_MISMATCH",
    ),
  );
  assert.match(wrong.result.answer, /identity/);
});

test("new turn with changed current path never reuses previous range evidence", async () => {
  const next = { ...focus, path: path.slice(0, 3) };
  const r = await run("complete", english, next, [
    { question, answer: "Old line evidence", context: "Old node" },
  ]);
  const data = payload(r.requests[0]);
  assert.equal(data.complete, true);
  assert.deepEqual(data.identity.path, next.path);
  for (const seat of data.seats) {
    assert.deepEqual(seat.path, next.path);
    assert.equal(seat.steps.length, 4);
    assert.notDeepEqual(seat.path, focus.path);
  }
});

test("user cancellation after first authenticated prefetch forbids further reads or model dispatch", async () => {
  const { runAgent } = await import("../../runtime/research/agent-engine.ts");
  const f = fixture("complete");
  const controller = new AbortController();
  try {
    const n = await f.service.call("node.inspect", { studyId, path }, false);
    assert(n.ok);
    let model = 0;
    await assert.rejects(
      runAgent(
        {
          turn: randomUUID(),
          focus,
          history: [],
          question,
          config: { provider: "openai", model: "fixture", key: "fixture-only" },
        },
        { focus, node: n.data, facts: {} },
        async (name, input) => {
          const r = await f.service.call(name, input, false);
          if (name === "range.lineage") controller.abort();
          return r;
        },
        controller.signal,
        async () => {
          model++;
          throw Error("must not dispatch");
        },
      ),
    );
    assert.equal(model, 0);
    assert.equal(f.calls.filter((c) => c.seat === 0).length, 5);
    assert.equal(f.calls.filter((c) => c.seat === 1).length, 0);
  } finally {
    await f.service.close();
  }
});

test("explicit local/read limits do not permit an unbounded continuation", async () => {
  const { runAgent } = await import("../../runtime/research/agent-engine.ts");
  const { turnBudget } = await import("../../runtime/research/turn-budget.ts");
  const f = fixture("complete");
  try {
    const n = await f.service.call("node.inspect", { studyId, path }, false);
    assert(n.ok);
    let sends = 0;
    const config = {
      provider: "openai" as const,
      model: "fixture",
      key: "fixture-only",
      researchBudget: "quick" as const,
      maxModelRequests: 2,
      maxToolRounds: 0,
    };
    const q = {
      turn: randomUUID(),
      focus,
      history: [],
      question,
      config,
      uiLocale: "en" as const,
    };
    const budget = turnBudget(config, question);
    const r = await runAgent(
      q,
      { focus, node: n.data, facts: {} },
      (name, input) => f.service.call(name, input, false),
      new AbortController().signal,
      async () => {
        sends++;
        return Response.json({
          choices: [
            { finish_reason: "stop", message: { content: "General theory." } },
          ],
        });
      },
      budget,
    );
    assert.equal(sends, 1);
    assert.ok(r.includes("Evidence limitation"));
    assert.deepEqual(budget.receipt().missingEvidence, ["LINEAGE_READ_BUDGET"]);
    assert.equal(budget.receipt().status, "partial");
    assert.equal(budget.receipt().synthesis, true);
  } finally {
    await f.service.close();
  }
});

test("recorded aggregate fold cannot be attributed to un-reconciled class frequencies", async () => {
  const r = await run("fold-mismatch");
  const data = payload(r.requests[0]);
  assert.equal(data.complete, false);
  assert.equal(
    data.seats[1].steps.at(-1).foldComposition.matchesRecorded,
    false,
  );
  assert.deepEqual(r.result.trace.budget.missingEvidence, [
    "LINEAGE_FOLD_EVIDENCE_UNAVAILABLE",
  ]);
  assert.match(r.result.answer, /fold composition could not be reconciled/);
  assert.equal(r.requests.length, 1);
});

test("same complete real line-attribution task: optimized DeepSeek catalog vs full, no extra reads or missing evidence", async () => {
  const { embeddedAgent } = await import("../../runtime/research/embedded.ts"),
    { runAgent } = await import("../../runtime/research/agent-engine.ts"),
    { wireBreakdown } = await import(
      "../../runtime/research/coach-wire-catalog.ts"
    );
  async function runOne(full: boolean) {
    const { service, calls } = fixture("complete"),
      sent: any[] = [];
    const provider = createServer(async (req, res) => {
      let raw = "";
      for await (const b of req) raw += b.toString();
      const body = JSON.parse(raw);
      sent.push(body);
      assert.equal(wireBreakdown(body).totalBytes, Buffer.byteLength(raw));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content:
                  "Both seats' stored range history is observed; causes are qualified.",
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 10 },
        }),
      );
    });
    const endpoint = (await listen(provider)) + "/chat/completions";
    const engine: typeof runAgent = (...args) => {
      args[4] = async (url, init) => {
        assert.match(String(url), /^https:\/\/api\.deepseek\.com\//);
        return fetch(endpoint, init);
      };
      args[17] = full;
      return runAgent(...args);
    };
    const agent = embeddedAgent(service.call, () => true, engine);
    const host = createServer(async (req, res) => {
      let raw = "";
      for await (const c of req) raw += c.toString();
      await agent.serve(JSON.parse(raw), res);
    });
    const url = await listen(host);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          turn: randomUUID(),
          uiLocale: "en",
          focus,
          question: english,
          history: [],
          config: {
            provider: "deepseek",
            key: "public-test-only",
            model: "deepseek-v4-flash",
            reasoning: "none",
            researchBudget: "standard",
          },
        }),
      });
      const done = (await response.text())
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x))
        .at(-1);
      assert.equal(done.type, "done", JSON.stringify(done));
      return { r: done.result, sent, calls, bins: sent.map(wireBreakdown) };
    } finally {
      agent.close();
      await close(host);
      await close(provider);
      await service.close();
    }
  }
  const full = await runOne(true),
    opt = await runOne(false);
  assert.equal(full.sent.length, 1);
  assert.equal(opt.sent.length, 1);
  assert.equal(full.calls.length, opt.calls.length);
  assert.equal(full.r.trace.budget.status, "complete");
  assert.equal(opt.r.trace.budget.status, "complete");
  assert.deepEqual(payload(full.sent[0]), payload(opt.sent[0]));
  assert.deepEqual(
    full.r.trace.events
      .filter((e: any) => e.operation === "range.lineage")
      .map((e: any) => e.receiptSha256),
    opt.r.trace.events
      .filter((e: any) => e.operation === "range.lineage")
      .map((e: any) => e.receiptSha256),
  );
  assert(opt.sent[0].tools.length < full.sent[0].tools.length);
  assert(opt.bins[0].totalBytes < full.bins[0].totalBytes);
  console.log(
    "live-wire-line",
    JSON.stringify({
      full: full.bins,
      opt: opt.bins,
      reads: opt.calls.length,
      rounds: opt.sent.length,
      coverage: opt.r.trace.budget.status,
    }),
  );
});
