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
    await h.ask(`What is ${row.combo}'s check frequency here?`, focus);
    assert.equal(meter.filter((x) => x === "metric-range").length, 0);
    assert.equal(
      JSON.parse(
        h.sent[1].messages.find((x: any) => x.tool_call_id === "unauthorized")
          .content,
      ).code,
      "INFORMATION_RESTRICTED",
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
