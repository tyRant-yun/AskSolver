import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { PolicyArchiveReader } from "../../runtime/engines/policy-archive-reader.ts";
import { StudyReader } from "../../runtime/engines/offline-study-reader.ts";
import { researchService } from "../../runtime/research/service.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { studyRange } from "../../contracts/solver/offline-study.ts";
import { wireBreakdown } from "../../runtime/research/coach-wire-catalog.ts";
import type { FixedEquityProvider } from "../../runtime/research/equity-evidence.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";
import { independentRankMade } from "../../runtime/engines/independent-hand-rank.mjs";
const fixtures = process.env.POLICY_QA_FILES,
  core = process.env.POLICY_QA_CORE,
  python = process.env.POLICY_QA_PYTHON;
const enabled = !!(fixtures && core && python);
const hostConfig = {
  python: python!,
  evaluationRoot: core!,
  compact: true as const,
};
function entry(file: string, receipt: string) {
  const info = JSON.parse(readFileSync(join(fixtures!, receipt), "utf8"));
  return {
    archive: join(fixtures!, file),
    manifestSha256: info.manifestSha256,
    digest: info.manifestSha256,
    label: "public synthetic fixture",
  };
}
const listen = async (server: ReturnType<typeof createServer>) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const a = server.address();
  assert(a && typeof a !== "string");
  return `http://127.0.0.1:${a.port}`;
};
const close = (server: ReturnType<typeof createServer>) =>
  new Promise<void>((resolve, reject) => {
    server.closeAllConnections();
    server.close((e) => (e ? reject(e) : resolve()));
  });
const cfg = {
  provider: "deepseek",
  key: "public-fixture-not-real",
  model: "deepseek-v4-flash",
  reasoning: "none",
  researchBudget: "standard",
};
async function agentHarness(lib: OfflineStudies) {
  const service = researchService(lib, () => true);
  const sent: any[] = [];
  let next: (body: any, index: number) => any = () => ({
    content: "Public fixed source teaching mock; no live model.",
  });
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const b of req) raw += String(b);
    const body = JSON.parse(raw);
    sent.push(body);
    assert.equal(wireBreakdown(body).totalBytes, Buffer.byteLength(raw));
    const message = next(body, sent.length);
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: message.tool_calls ? "tool_calls" : "stop",
            message,
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 8 },
      }),
    );
  });
  const end = (await listen(provider)) + "/chat/completions";
  const runner: typeof runAgent = (...args) => {
    args[4] = async (url, init) => {
      assert.match(String(url), /^https:\/\/api\.deepseek\.com\//);
      return fetch(end, init);
    };
    return runAgent(...args);
  };
  const agent = embeddedAgent(service.call, () => true, runner),
    server = createServer(async (req, res) => {
      let raw = "";
      for await (const b of req) raw += String(b);
      await agent.serve(JSON.parse(raw), res);
    });
  const url = await listen(server);
  return {
    service,
    sent,
    set(nextFn: typeof next) {
      sent.length = 0;
      next = nextFn;
    },
    async ask(question: string, focus: any, extra = {}) {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          turn: randomUUID(),
          question,
          focus,
          history: [],
          uiLocale: "en",
          config: cfg,
          ...extra,
        }),
      });
      const ev = (await response.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const done = ev.at(-1);
      assert.equal(done.type, "done", JSON.stringify(done));
      return { result: done.result, events: ev };
    },
    async close() {
      agent.close();
      await close(server);
      await close(provider);
      await service.close();
    },
  };
}
const userContext = (body: any) =>
  JSON.parse(
    body.messages.find(
      (x: any) =>
        x.role === "user" &&
        x.content?.includes('"question"') &&
        x.content?.includes('"evidence"'),
    ).content,
  );
const tool = (name: string, arg: unknown, id: string) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(arg) },
});
const deferred = () => {
  let done!: () => void;
  const promise = new Promise<void>((r) => (done = r));
  return { promise, done };
};
test(
  "actual policy archive: current EV/hand response uses exact shared UI pending job, no duplicate evaluator call; strategy-only stays strategy",
  { skip: !enabled },
  async (t) => {
    const p = entry("small-policy-v2.rls", "lazy-receipt-v2.json"),
      full = entry("small-full.rls", "full-receipt.json");
    const lib = new OfflineStudies(() => true);
    await lib.trial(
      { ...p, analysisProfile: "fixed-policy-lazy/1" },
      { ...hostConfig, policyHost: hostConfig },
    );
    t.mock.method(
      lib,
      "hasArchive",
      async (k: string) => k === "study-" + p.manifestSha256,
    );
    const h = await agentHarness(lib);
    t.after(async () => {
      await h.close();
      await lib.close();
    });
    const path: any[] = [0],
      seat = 1 as const,
      strategy = await lib.research(p.manifestSha256, path, seat, false, false);
    assert(
      strategy.report &&
        strategy.node.actor === seat &&
        strategy.node.actions.length >= 2 &&
        strategy.node.actions.includes("check") &&
        strategy.node.actions.some((a) => a.startsWith("bet-to:")),
    );
    const row = strategy.report.rows.find(
      (x) =>
        x.jointMass > 0 && x.strategy?.length === strategy.node.actions.length,
    )!;
    assert(row && row.ev === null);
    const baseline = new StudyReader(hostConfig, full);
    await baseline.start();
    t.after(() => baseline.close());
    const original = await baseline.request(studyRange, {
      op: "range",
      path,
      seat,
    });
    const expected = original.rows.find(
      (x) => comboKey(x.combo) === comboKey(row.combo),
    )!;
    assert(expected.ev !== null && expected.eq !== null && expected.actionEv);
    const meter: string[] = [],
      entered = deferred(),
      release = deferred();
    let subscribers = 0;
    const origReader = StudyReader.prototype.request,
      origMetrics = PolicyArchiveReader.prototype.metricRange;
    t.mock.method(
      StudyReader.prototype,
      "request",
      async function (
        this: StudyReader,
        ...args: Parameters<StudyReader["request"]>
      ) {
        meter.push(args[1].op);
        if (args[1].op === "metric-range") {
          entered.done();
          await release.promise;
        }
        return origReader.apply(this, args);
      },
    );
    t.mock.method(
      PolicyArchiveReader.prototype,
      "metricRange",
      async function (
        this: PolicyArchiveReader,
        ...args: Parameters<PolicyArchiveReader["metricRange"]>
      ) {
        subscribers++;
        if (subscribers === 2) release.done();
        return origMetrics.apply(this, args);
      },
    );
    const ui = lib.research(p.manifestSha256, path, seat, false, true);
    await entered.promise;
    const focus = { studyId: p.manifestSha256, path, seat, panel: "strategy" };
    h.set((body, i) => {
      const x = userContext(body);
      assert(x.numericEvidence, JSON.stringify(x));
      assert.equal(x.numericEvidence.complete, true);
      const p = x.numericEvidence.receipt;
      assert.equal(p.identity.valueAvailability, "fixed-policy-ready");
      assert.equal(p.identity.studyId, focus.studyId);
      assert(Math.abs(p.evBb - expected.ev!) < 1e-6);
      assert(Math.abs(p.equity - expected.eq!) < 1e-6);
      assert.deepEqual(
        p.actions.map((a: any) => a.fixedActionEvBb),
        expected.actionEv,
      );
      if (i === 1)
        return {
          content: null,
          tool_calls: [
            tool(
              "combo_inspect",
              {
                studyId: focus.studyId,
                path,
                seat,
                combo: row.combo,
                includeValues: true,
              },
              "repeat",
            ),
          ],
        };
      return {
        content:
          "The measured fixed-policy values are actual evidence; no new solve.",
      };
    });
    const timer = setTimeout(() => release.done(), 7000);
    try {
      const out = await h.ask(
        `What is the EV gap between check and bet for ${row.combo} here? Give its EQ too.`,
        focus,
      );
      await ui;
      assert.match(out.result.answer, /measured fixed-policy/);
      assert.equal(out.result.trace.budget.status, "complete");
      assert.equal(subscribers, 2);
      assert.equal(meter.filter((x) => x === "metric-range").length, 1);
      assert.equal(h.sent.length, 2);
    } finally {
      clearTimeout(timer);
      release.done();
    }
    const measuredNumericFirstBytes = wireBreakdown(h.sent[0]).totalBytes;
    meter.length = 0;
    h.set(() => ({ content: "This is a strategy-only observation." }));
    const ordinary = await h.ask(
      `Why does ${row.combo} check here? Explain its strategy frequency.`,
      focus,
    );
    assert.match(ordinary.result.answer, /strategy-only/);
    assert.equal(meter.filter((x) => x === "metric-range").length, 0);
    assert.equal(userContext(h.sent[0]).numericEvidence, undefined);
    h.set((_b, i) =>
      i === 1
        ? {
            content: null,
            tool_calls: [
              tool(
                "combo_inspect",
                {
                  studyId: focus.studyId,
                  path,
                  seat,
                  combo: row.combo,
                  includeValues: true,
                },
                "unauthorized",
              ),
            ],
          }
        : { content: "No value was obtained." },
    );
    await h.ask(`What is ${row.combo}'s check frequency here? Do not read EV, including cached values.`, focus);
    assert.equal(meter.filter((x) => x === "metric-range").length, 0);
    assert.equal(
      JSON.parse(
        h.sent[1].messages.find((x: any) => x.tool_call_id === "unauthorized")
          .content,
      ).code,
      "INFORMATION_RESTRICTED",
    );
    // Phase 2: the same current parent and physical hand must bind both
    // numeric fixed-policy evidence and conditional opponent response.
    const betAction = strategy.node.actions.find((a) =>
      a.startsWith("bet-to:"),
    )!;
    const betIndex = strategy.node.actions.indexOf(betAction);
    const child = await baseline.request(studyRange, {
      op: "range",
      path: [...path, betIndex],
      seat: 0,
    });
    const physical = comboKey(row.combo);
    const heroCards = new Set(physical.match(/../g)!);
    const compatible = child.rows.filter(
      (y) => !y.combo.match(/../g)!.some((c) => heroCards.has(c)),
    );
    const expectedMass = compatible.reduce(
      (sum, y) => sum + row.reach * y.reach,
      0,
    );
    const responseActions = child.node.actions.map((action, index) => ({
      action,
      mass: compatible.reduce(
        (sum, y) => sum + row.reach * y.reach * (y.strategy?.[index] ?? 0),
        0,
      ),
    }));
    const actionInput = {
      studyId: focus.studyId,
      path,
      seat,
      target: { kind: "combo", combo: physical },
      action: betAction,
    };
    let responseState: string | undefined;
    meter.length = 0;
    h.set((body, i) => {
      const x = userContext(body);
      assert.equal(x.numericEvidence?.complete, true);
      const ev = x.numericEvidence.receipt;
      assert.equal(ev.identity.studyId, focus.studyId);
      assert.deepEqual(ev.identity.path, path);
      assert.equal(comboKey(ev.target.combo), physical);
      assert.deepEqual(
        ev.actions.map((a: any) => a.fixedActionEvBb),
        expected.actionEv,
      );
      if (i === 1)
        return {
          content: null,
          tool_calls: [tool("action_response", actionInput, "response")],
        };
      const result = JSON.parse(
        body.messages.find((m: any) => m.tool_call_id === "response").content,
      );
      assert.equal(result.ok, true, JSON.stringify(result));
      const r = result.data;
      responseState = r.status;
      assert.deepEqual(r.parent.path, path);
      assert.equal(r.parent.studyId, ev.identity.studyId);
      assert.equal(comboKey(r.query.target.combo), physical);
      assert(
        Math.abs(r.parentConditional.expectedCompatibleMass - expectedMass) <
          Math.max(1e-10, expectedMass * 1e-6),
      );
      const projection = r.modelProjection;
      assert.equal(projection?.format, "action-response-columns/1");
      assert.equal(projection.complete, true);
      const massIndex = projection.columns.indexOf("mass");
      assert(massIndex >= 0);
      for (const a of responseActions) {
        const actual =
          projection.parentRows[projection.actionOrder.indexOf(a.action)];
        assert(actual);
        assert(
          Math.abs(actual[massIndex] - a.mass) < Math.max(1e-10, a.mass * 1e-6),
        );
      }
      return {
        content:
          "A thin value answer depends on fixed action EV and these separately conditioned opponent responses, not raw equity alone.",
      };
    });
    const thin = await h.ask(
      `Why would ${physical} use a thin value bet here? Which worse hands call it?`,
      focus,
    );
    assert(responseState);
    assert.equal(
      thin.result.trace.budget.status,
      responseState === "complete-observed" ? "complete" : "partial",
    );
    const wire = h.sent.map((x) => wireBreakdown(x));
    console.log(
      "phase2-real-thin-value",
      JSON.stringify({
        status: responseState,
        answerStatus: thin.result.trace.budget.status,
        responseActions,
        expectedMass,
        requests: h.sent.length,
        wire: wire.map((x) => ({
          totalBytes: x.totalBytes,
          currentEvidence: x.currentEvidence,
          prefetchedEvidence: x.prefetchedEvidence,
          toolReplies: x.toolReplies,
          toolSchemas: x.toolSchemas,
        })),
      }),
    );
    // A strategy-only bluff-composition question can inspect actual betting
    // weights. High-card and pair categories are evidence, not proof of bluff
    // intent or payoff. Classify independently with native-pair Full rows.
    const deck = [..."23456789TJQKA"].flatMap((rank) =>
      [..."cdhs"].map((suit) => rank + suit),
    );
    const groupQuery = {
      studyId: focus.studyId,
      path,
      seat,
      includeValues: false,
      sampleLimit: 0,
      groups: [
        {
          id: "high-card",
          filter: {
            allOf: [{ kind: "made", street: "current", made: "high-card" }],
          },
        },
        {
          id: "pair",
          filter: {
            allOf: [{ kind: "made", street: "current", made: "pair" }],
          },
        },
      ],
    };
    const byCategory = [0, 1].map((rank, index) => {
      const rows = original.rows.filter(
        (x) =>
          x.jointMass > 0 &&
          !x.blocked &&
          independentRankMade(
            [...original.node.board, ...x.combo.match(/../g)!].map((c) =>
              deck.indexOf(c),
            ),
          ) >>
            20 ===
            rank,
      );
      const total = rows.reduce((m, x) => m + x.jointMass, 0);
      const selected = rows.reduce(
        (m, x) => m + x.jointMass * (x.strategy?.[betIndex] ?? 0),
        0,
      );
      return { id: groupQuery.groups[index].id, total, selected };
    });
    meter.length = 0;
    h.set((body, i) => {
      assert.equal(userContext(body).numericEvidence, undefined);
      if (i === 1)
        return {
          content: null,
          tool_calls: [tool("range_analyze", groupQuery, "bluff_groups")],
        };
      const r = JSON.parse(
        body.messages.find((m: any) => m.tool_call_id === "bluff_groups")
          .content,
      );
      assert(r.ok, JSON.stringify(r));
      const projection = r.data.modelProjection;
      assert.equal(projection.format, "range-evidence-columns/1");
      assert(projection.complete);
      const selectedIndex =
          projection.actionColumns.indexOf("selectedJointMass"),
        conditionalIndex = projection.actionColumns.indexOf(
          "conditionalFrequency",
        ),
        contributionIndex = projection.actionColumns.indexOf(
          "observedRangeContribution",
        );
      for (const oracle of byCategory) {
        const actual = r.data.groups.find((g: any) => g.id === oracle.id);
        const a = actual.actionRows[projection.actionOrder.indexOf(betAction)];
        assert(
          Math.abs(actual.coverage.jointMass - oracle.total) <
            Math.max(1e-10, oracle.total * 1e-6),
        );
        assert(
          Math.abs(a[selectedIndex] - oracle.selected) <
            Math.max(1e-10, oracle.selected * 1e-6),
        );
        if (oracle.total > 0) {
          assert.equal(a[conditionalIndex][0], "ready");
          assert(
            Math.abs(a[conditionalIndex][1] - oracle.selected / oracle.total) <
              1e-6,
          );
          assert(
            Math.abs(
              a[contributionIndex][1] - oracle.selected / original.jointMass,
            ) < 1e-6,
          );
        } else assert.notEqual(a[conditionalIndex][0], "ready");
      }
      return {
        content:
          "The measured group distributions identify betting candidates and contributions, not which bets are profitable bluffs.",
      };
    });
    const bluff = await h.ask(
      "Which high-card hands are bluff candidates here, and what portion of the bet frequency comes from high-card versus pair groups?",
      focus,
    );
    assert(!meter.includes("metric-range"));
    console.log(
      "phase2-real-bluff-composition",
      JSON.stringify({
        byCategory,
        denominator: original.jointMass,
        providerRequests: h.sent.length,
        status: bluff.result.trace.budget.status,
        wire: h.sent.map((x) => wireBreakdown(x).totalBytes),
        metricRangeCalls: 0,
      }),
    );
    console.log(
      "actual-numeric-shared",
      JSON.stringify({
        physicalRequests: 1,
        subscribers: 2,
        roundsWithRepeat: 2,
        expected: {
          ev: expected.ev,
          eq: expected.eq,
          actionEv: expected.actionEv,
        },
        numericFirstBytes: measuredNumericFirstBytes,
      }),
    );
  },
);
test(
  "actual strategy archive, optional EQ adapter fixture: no EV lane, both-seat prefix evidence, unavailable and wrong receipt fail closed",
  { skip: !enabled },
  async (t) => {
    const p = entry("small-policy-v2.rls", "lazy-receipt-v2.json"),
      full = entry("small-full.rls", "full-receipt.json");
    const lib = new OfflineStudies(() => true);
    await lib.trial(
      { ...p, analysisProfile: "fixed-policy-lazy/1" },
      { ...hostConfig, policyHost: hostConfig },
    );
    t.mock.method(
      lib,
      "hasArchive",
      async (k: string) => k === "study-" + p.manifestSha256,
    );
    const baseline = new StudyReader(hostConfig, full);
    await baseline.start();
    const h = await agentHarness(lib);
    t.after(async () => {
      await h.close();
      await baseline.close();
      await lib.close();
    });
    const meter: string[] = [],
      orig = StudyReader.prototype.request;
    t.mock.method(
      StudyReader.prototype,
      "request",
      function (
        this: StudyReader,
        ...args: Parameters<StudyReader["request"]>
      ) {
        meter.push(args[1].op);
        return orig.apply(this, args);
      },
    );
    const path: any[] = [0, 0, "Ac"],
      focus = {
        studyId: p.manifestSha256,
        path,
        seat: 0 as const,
        panel: "strategy",
      };
    h.set((body) => {
      const x = userContext(body);
      assert.equal(x.numericEvidence.complete, false);
      assert.equal(x.numericEvidence.missing, "NUMERIC_EQUITY_UNAVAILABLE");
      return {
        content: "Cannot establish numeric equity from strategy alone.",
      };
    });
    const missing = await h.ask("What is the exact EQ here?", focus);
    assert.equal(missing.result.trace.budget.status, "partial");
    assert.match(missing.result.answer, /Evidence limitation/);
    assert(!meter.includes("metric-range"));
    const reads: { path: any[]; seat: number }[] = [];
    let wrong = false;
    // THIS IS A TEST DOUBLE for the yet-unintegrated Product equity worker. The
    // returned numerical oracle is the stored Full archive of the SAME public
    // frozen source; strategy rows are real policy reader rows. It never calls EV.
    t.mock.method(
      lib,
      "hasFixedPolicyEquity",
      async (studyId?: string) =>
        studyId === undefined || studyId === p.manifestSha256,
    );
    (lib as OfflineStudies & FixedEquityProvider).researchEquity = async (
      id,
      path,
      seat,
      signal,
    ) => {
      signal?.throwIfAborted();
      reads.push({ path, seat });
      const strategy = await lib.research(id, path, seat, false, false, signal);
      const old = await baseline.request(studyRange, {
        op: "range",
        path,
        seat,
      });
      assert(strategy.report);
      const byCombo = new Map(old.rows.map((x) => [comboKey(x.combo), x]));
      return {
        ...strategy.report,
        node: {
          ...strategy.node,
          valueStatus: "equity-ready",
          eq: old.node.eq,
          ev: [null, null],
          eqr: [null, null],
        },
        rows: strategy.report.rows.map((x) => ({
          ...x,
          eq: x.blocked ? null : (byCombo.get(comboKey(x.combo))?.eq ?? null),
        })),
        evaluation: {
          method: "fixed-reached-equity-native/1",
          archiveSha256: wrong ? "f".repeat(64) : id,
          evaluatorSha256: "e".repeat(64),
          cacheHit: false,
          estimatedBytes: 1024,
        },
      };
    };
    meter.length = 0;
    h.set((body) => {
      const x = userContext(body);
      assert.equal(x.numericEvidence.complete, true);
      const v = x.numericEvidence.receipt;
      assert.equal(v.kind, "reached-equity-only");
      assert.equal(v.identity.valueAvailability, "deferred");
      assert.equal(v.evaluation.evaluatorSha256, "e".repeat(64));
      assert.equal(v.equity.state, "ready");
      return {
        content: "Reached-equity fixture verified; EV remains unavailable.",
      };
    });
    const one = await h.ask("What is the exact EQ here?", focus);
    assert.equal(one.result.trace.budget.status, "complete");
    assert.equal(reads.length, 1);
    assert(!meter.includes("metric-range"));
    reads.length = 0;
    h.set((body) => {
      const x = userContext(body);
      assert.equal(x.lineAttribution.complete, true);
      assert.equal(x.lineAttribution.seats.length, 2);
      for (const s of x.lineAttribution.seats) {
        assert.equal(s.steps.length, 4);
        assert(
          s.steps.every(
            (step: any) =>
              typeof step.equity === "number" &&
              step.equityEvaluation?.archiveSha256 === p.manifestSha256,
          ),
        );
      }
      return {
        content:
          "Both seat equity histories verified against the fixed source.",
      };
    });
    const line = await h.ask(
      "Why did OOP and IP equity change along this line compared with the previous street?",
      focus,
    );
    assert.equal(line.result.trace.budget.status, "complete");
    assert.equal(reads.length, 8);
    assert(!meter.includes("metric-range"));
    // A legitimate lower-street disappearance: a physical blocker moved onto
    // the board, not a strategy-frequency prune. The exact frozen Full archive
    // is the independent observed source for root and final support.
    const root = await baseline.request(studyRange, {
      op: "range",
      path: [],
      seat: 0,
    });
    const lost = root.rows.find((x) => x.jointMass > 0);
    assert(lost, "public root has positive support");
    const physical = comboKey(lost.combo),
      card = physical.slice(0, 2);
    const lostPath: any[] = [0, 0, card];
    const lostFocus = { ...focus, path: lostPath };
    const turn = await baseline.request(studyRange, {
      op: "range",
      path: lostPath,
      seat: 0,
    });
    const query = {
      studyId: p.manifestSha256,
      path: lostPath,
      seat: 0,
      target: { kind: "combo", combo: physical },
    };
    assert(turn.node.board.includes(card));
    const final = turn.rows.find((x) => comboKey(x.combo) === physical);
    assert(!final || final.blocked || final.jointMass === 0);
    const lineReadsBefore = reads.length;
    h.set((body, i) => {
      const context = userContext(body);
      assert.equal(context.numericEvidence, undefined);
      if (i === 1)
        return {
          content: null,
          tool_calls: [tool("range_lineage", query, "lost")],
        };
      const response = JSON.parse(
        body.messages.find((x: any) => x.tool_call_id === "lost").content,
      );
      assert.equal(response.ok, true, JSON.stringify(response));
      assert.equal(response.data.steps[0].jointMass, lost.jointMass);
      const last = response.data.steps.at(-1);
      assert.equal(last.incoming.kind, "chance");
      assert.equal(last.incoming.card, card);
      assert.equal(last.boardBlocked, 1);
      assert.equal(last.positiveSupport, 0);
      assert.equal(last.zeroOwnAction, 0);
      return {
        content:
          "This combo is physically blocked by the dealt board card, not removed because of an EV or strategic fold.",
      };
    });
    const disappeared = await h.ask(
      `Why did ${physical} disappear from the range at this node?`,
      lostFocus,
    );
    assert.equal(reads.length, lineReadsBefore);
    assert(!meter.includes("metric-range"));
    console.log(
      "phase2-real-range-disappearance",
      JSON.stringify({
        rootJointMass: lost.jointMass,
        card,
        blocked: 1,
        actualProviderRequests: h.sent.length,
        answerStatus: disappeared.result.trace.budget.status,
        wire: h.sent.map((x) => wireBreakdown(x).totalBytes),
      }),
    );
    meter.length = 0;
    h.set((body, i) => {
      const x = userContext(body);
      assert.equal(x.numericEvidence.complete, false);
      assert.equal(x.numericEvidence.missing, "NUMERIC_TARGET_BOARD_BLOCKED");
      if (i === 1)
        return {
          content: null,
          tool_calls: [
            tool(
              "combo_inspect",
              {
                studyId: focus.studyId,
                path: lostPath,
                seat: 0,
                combo: physical,
                includeValues: true,
              },
              "blocked_retry",
            ),
          ],
        };
      const r = JSON.parse(
        body.messages.find((m: any) => m.tool_call_id === "blocked_retry")
          .content,
      );
      assert.equal(r.code, "INFORMATION_RESTRICTED");
      return {
        content:
          "A blocked physical hand has no defined conditional EV or equity in this node.",
      };
    });
    const blocked = await h.ask(
      `What is the EV for ${physical} here?`,
      lostFocus,
    );
    assert.equal(blocked.result.trace.budget.status, "partial");
    assert.match(blocked.result.answer, /public board card/);
    assert(!meter.includes("metric-range"));
    assert.equal(reads.length, lineReadsBefore);
    console.log(
      "phase2-physical-blocked-no-evaluator",
      JSON.stringify({
        requests: h.sent.length,
        metricRangeCalls: 0,
        equityRequests: 0,
        reason: "NUMERIC_TARGET_BOARD_BLOCKED",
      }),
    );
    wrong = true;
    h.set((body) => {
      const x = userContext(body);
      assert.equal(x.numericEvidence.complete, false);
      assert.equal(x.numericEvidence.missing, "NUMERIC_IDENTITY_UNVERIFIED");
      return { content: "Wrong receipt; no numerical result." };
    });
    const rejected = await h.ask("What is the exact EQ here?", focus);
    assert.equal(rejected.result.trace.budget.status, "partial");
    assert.match(rejected.result.answer, /Evidence limitation/);
    console.log(
      "equity-adapter-fixture",
      JSON.stringify({
        actualPolicyReader: true,
        coreEqAdapterMock: true,
        evLaneRequests: meter.filter((x) => x === "metric-range").length,
        lineReads: 8,
      }),
    );
  },
);

test(
  "bounded AI subscriber timeout does not interrupt actual UI waiter, never retries in same turn; forced menu no calculation",
  { skip: !enabled },
  async (t) => {
    const p = entry("small-policy-v2.rls", "lazy-receipt-v2.json"),
      lib = new OfflineStudies(() => true);
    await lib.trial(
      { ...p, analysisProfile: "fixed-policy-lazy/1" },
      { ...hostConfig, policyHost: hostConfig },
    );
    t.mock.method(
      lib,
      "hasArchive",
      async (k: string) => k === "study-" + p.manifestSha256,
    );
    const h = await agentHarness(lib);
    t.after(async () => {
      await h.close();
      await lib.close();
    });
    const entered = deferred(),
      release = deferred();
    let native = 0,
      subscribers = 0,
      uiComplete = false;
    const orig = StudyReader.prototype.request,
      m = PolicyArchiveReader.prototype.metricRange;
    t.mock.method(
      StudyReader.prototype,
      "request",
      async function (
        this: StudyReader,
        ...args: Parameters<StudyReader["request"]>
      ) {
        if (args[1].op === "metric-range") {
          native++;
          entered.done();
          await release.promise;
        }
        return orig.apply(this, args);
      },
    );
    t.mock.method(
      PolicyArchiveReader.prototype,
      "metricRange",
      function (
        this: PolicyArchiveReader,
        ...args: Parameters<PolicyArchiveReader["metricRange"]>
      ) {
        subscribers++;
        return m.apply(this, args);
      },
    );
    const forced = {
      studyId: p.manifestSha256,
      path: [],
      seat: 0 as const,
      panel: "strategy",
    };
    h.set((body) => {
      const x = userContext(body);
      assert.equal(
        x.numericEvidence.missing,
        "NUMERIC_ACTION_MENU_UNAVAILABLE",
      );
      return {
        content: "No check versus bet comparison exists in the archived menu.",
      };
    });
    const forcedAnswer = await h.ask(
      "What is the EV gap between check and bet here?",
      forced,
    );
    assert.equal(forcedAnswer.result.trace.budget.status, "partial");
    assert.equal(native, 0);
    const path: any[] = [0],
      seat = 1 as const,
      focus = { studyId: p.manifestSha256, path, seat, panel: "strategy" };
    const strategy = await lib.research(
      p.manifestSha256,
      path,
      seat,
      false,
      false,
    );
    const row = strategy.report!.rows.find((x) => x.jointMass > 0)!;
    const ui = lib
      .research(p.manifestSha256, path, seat, false, true)
      .then((r) => {
        uiComplete = true;
        return r;
      });
    await entered.promise;
    h.set((body, i) => {
      const x = userContext(body);
      assert.equal(x.numericEvidence.complete, false);
      assert.equal(x.numericEvidence.missing, "NUMERIC_WAIT_EXPIRED");
      if (i === 1)
        return {
          content: null,
          tool_calls: [
            tool(
              "combo_inspect",
              {
                studyId: p.manifestSha256,
                path,
                seat,
                combo: row.combo,
                includeValues: true,
              },
              "retry",
            ),
          ],
        };
      assert.equal(
        JSON.parse(
          body.messages.find((x: any) => x.tool_call_id === "retry").content,
        ).code,
        "POLICY_VALUE_WAIT_EXPIRED",
      );
      return { content: "This answer cannot yet establish the EV gap." };
    });
    const timer = setTimeout(() => release.done(), 13000);
    try {
      const t0 = performance.now();
      const a = await h.ask(
        `What is the EV gap between check and bet for ${row.combo} here?`,
        focus,
      );
      const elapsed = performance.now() - t0;
      assert.equal(a.result.trace.budget.status, "partial");
      assert.match(a.result.answer, /stopped waiting/);
      assert.equal(uiComplete, false);
      assert.equal(native, 1);
      assert.equal(subscribers, 2);
      assert(elapsed >= 7000 && elapsed < 12500, `${elapsed}`);
      release.done();
      const real = await ui;
      assert(real.report!.rows.some((x) => x.ev !== null));
      assert.equal(uiComplete, true);
      console.log(
        "actual-waiter-timeout",
        JSON.stringify({
          elapsedMs: elapsed,
          native,
          subscribers,
          uiCompletedAfterAiTimeout: true,
        }),
      );
    } finally {
      clearTimeout(timer);
      release.done();
      await ui;
    }
  },
);
import { equityDistribution } from "../../runtime/research/equity-evidence.ts";
test("EQ distribution uses joint mass and preserves ties, max equity and unknown coverage", () => {
  const rows = [
    {combo:"7h7s",jointMass:2,eq:0.5,blocked:false},
    {combo:"7c7s",jointMass:1,eq:0.5,blocked:false},
    {combo:"AsAh",jointMass:1,eq:1,blocked:false},
    {combo:"2d2c",jointMass:0,eq:null,blocked:false},
  ];
  const d = equityDistribution(rows, combo => combo.startsWith("7"));
  assert.deepEqual(d?.equityAtRangePercentile,{p10:.5,p25:.5,p50:.5,p75:1,p90:1});
  assert.deepEqual(d?.decileShares,[0,0,0,0,0,0.75,0,0,0,0.25]);
  assert.equal(d?.hands.length,2);
  assert.equal(d?.hands[0].higherShare,0.25);
  assert.equal(d?.hands[1].tiedShare,0.75);
  assert.equal(equityDistribution([...rows,{...rows[3],jointMass:1}],()=>true),undefined);
});
