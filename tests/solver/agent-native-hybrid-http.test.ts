import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRuntime } from "../../runtime/server.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { StudyReader } from "../../runtime/engines/offline-study-reader.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { Cpu } from "../../runtime/research/observe.ts";
import { studyRange } from "../../contracts/solver/offline-study.ts";
import { wireBreakdown } from "../../runtime/research/coach-wire-catalog.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";
const fixtures = process.env.HYBRID_QA_FIXTURES,
  core = process.env.HYBRID_QA_CORE,
  python = process.env.HYBRID_QA_PYTHON;
const enabled = !!(fixtures && core && python);
const input = (mode: string) => ({
  archive: join(fixtures!, mode + ".rls"),
  label: mode,
  manifestSha256: JSON.parse(
    readFileSync(join(fixtures!, mode + ".json"), "utf8"),
  ).manifestSha256 as string,
});
const ctx = (body: any) =>
  JSON.parse(
    body.messages.find(
      (x: any) =>
        x.role === "user" &&
        x.content?.includes('"question"') &&
        x.content?.includes('"evidence"'),
    ).content,
  );
const tool = (name: string, input: unknown, id: string) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(input) },
});
const near = (a: number, b: number) =>
  assert(Math.abs(a - b) < 1e-5, { a, b } as any);
const deferred = () => {
  let done!: () => void;
  const promise = new Promise<void>((r) => (done = r));
  return { promise, done };
};

test(
  "actual hybrid native coach HTTP: exact reached equity, both-seat lineage, shared value subscriber and no strategy-only metric requests",
  { skip: !enabled },
  async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "ask-hybrid-coach-"));
    let agentApp: ReturnType<typeof researchService> | undefined,
      agentServer: ReturnType<typeof createServer> | undefined;
    let agentUrl: string;
    const rt = startRuntime({
      directory,
      workspaceId: "synthetic-hybrid-coach",
      port: 0,
    });
    const sent: any[] = [];
    let next: (body: any, index: number) => any = () => ({
      content: "Fixture statement; no live model.",
    });
    const provider = createServer(async (req, res) => {
      let raw = "";
      for await (const b of req) raw += String(b);
      const body = JSON.parse(raw);
      sent.push(body);
      assert.equal(wireBreakdown(body).totalBytes, Buffer.byteLength(raw));
      const message = next(body, sent.length);
      res.setHeader("Content-Type", "application/json");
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
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    t.after(async () => {
      await agentApp?.close();
      if (agentServer) {
        agentServer.closeAllConnections();
        await new Promise<void>((r) => agentServer!.close(() => r()));
      }
      await rt.close();
      provider.closeAllConnections();
      await new Promise<void>((r) => provider.close(() => r()));
      rmSync(directory, { recursive: true, force: true });
    });
    if (!rt.server.listening) await once(rt.server, "listening");
    const a = rt.server.address(),
      v = provider.address();
    assert(a && typeof a === "object" && v && typeof v === "object");
    const base = "http://127.0.0.1:" + a.port,
      endpoint = "http://127.0.0.1:" + v.port + "/chat/completions";
    const session = await (await fetch(base + "/api/analysis/session")).json();
    const agentPost = (data: unknown) =>
      fetch(agentUrl, {
        method: "POST",
        headers: {
          Origin: base,
          "X-Riverline-Session": session.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      });
    const config = {
      provider: "compatible",
      endpoint,
      key: "",
      model: "public-fixture-only",
      researchBudget: "standard",
    };
    const ask = async (question: string, focus: any, show?: { focus: any }) => {
      const turn = randomUUID(),
        response = await agentPost({
          turn,
          question,
          focus,
          config,
          history: [],
          uiLocale: "en",
        });
      assert.equal(response.status, 200);
      const reader = response.body!.getReader(),
        decoder = new TextDecoder();
      let buffer = "";
      const events: any[] = [];
      for (;;) {
        const ch = await reader.read();
        if (ch.done) break;
        buffer += decoder.decode(ch.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (!line) continue;
          const e = JSON.parse(line);
          events.push(e);
          if (e.type === "display") {
            assert(show, "unexpected display");
            const ack = await (
              await agentPost({
                action: "ack",
                turn,
                id: e.command.id,
                focus: show.focus,
              })
            ).json();
            assert(ack.ok, JSON.stringify(ack));
          }
        }
      }
      const done = events.at(-1);
      assert.equal(done.type, "done", JSON.stringify(done));
      return { result: done.result, events };
    };
    const set = (f: typeof next) => {
      sent.length = 0;
      next = f;
    };
    const host = {
      python: python!,
      evaluationRoot: core!,
      compact: true as const,
      evaluationProtocol: "fixed-policy-hybrid/1" as const,
    };
    const policy = input("policy"),
      original = input("full"),
      studies = rt.service.real.offlineStudies;
    const catalog = managedStudies(directory);
    const copied = join(catalog.library, randomUUID() + ".rls");
    copyFileSync(policy.archive, copied);
    const receipt = await verifyPolicyImport(host, {
      ...policy,
      archive: copied,
    });
    catalog.publish(
      copied,
      receipt,
      "public fresh native policy",
      policy.manifestSha256,
    );
    const entry = catalog.find(policy.manifestSha256);
    assert(entry);
    const key = await studies.trial(entry, { ...host, policyHost: host });
    // Exactly the same production read authorization as managed CPU publication.
    // No actual compact build pin is available in this source-only candidate,
    // so only the compute/admission branch is a test seam; forbid solve calls.
    const cpu: Cpu = {
      host: { ...host, policyHost: host },
      threadLimit: 1,
      solveSource: 'synthetic-native-read-only',
      policyLockSource: undefined,
      lockSource: undefined,
      catalog,
      busy: () => false,
      acquire: () => assert.fail("Unexpected compute admission"),
      find: catalog.find,
      request: async () => assert.fail("Unexpected solve"),
      research: async () => assert.fail("Unexpected research solve"),
      researchProgress: () => undefined,
      cancel: () => {},
      cancelDesktop: () => false,
      close: async () => {},
    };
    agentApp = researchService(
      studies,
      () => true,
      cpu,
      undefined,
      join(directory, "research-knowledge.sqlite"),
    );
    agentServer = createServer(async (req, res) => {
      if (req.headers["x-riverline-session"] !== session.token) {
        res.writeHead(403);
        res.end();
        return;
      }
      let body = "";
      for await (const chunk of req) body += String(chunk);
      await agentApp!.agent.serve(JSON.parse(body), res);
    });
    agentServer.listen(0, "127.0.0.1");
    await once(agentServer, "listening");
    const addr = agentServer.address();
    assert(addr && typeof addr === "object");
    agentUrl = "http://127.0.0.1:" + addr.port;
    assert.equal(await studies.hasArchive(key), false); // managed CPU catalog, not an external mount
    assert.equal(
      await studies.hasFixedPolicyEquity(policy.manifestSha256),
      true,
    );
    assert.equal(await studies.hasFixedPolicyEquity(), false);
    assert.equal(await studies.hasFixedPolicyEquity("f".repeat(64)), false);
    const legacy = new OfflineStudies(() => true);
    await legacy.trial(
      {
        archive: policy.archive,
        digest: policy.manifestSha256,
        label: "legacy-only",
        analysisProfile: "fixed-policy-lazy/1",
      },
      {
        ...host,
        policyHost: { ...host, evaluationProtocol: undefined },
      },
    );
    try {
      assert.equal(
        await legacy.hasFixedPolicyEquity(policy.manifestSha256),
        false,
      );
      assert.equal(await legacy.hasFixedPolicyEquity(), false);
    } finally {
      await legacy.close();
    }
    const full = new StudyReader(host, original);
    await full.start();
    t.after(() => full.close());
    const actual = StudyReader.prototype.request;
    const meter: {
      op: string;
      metric?: string;
      seat?: number;
      path?: unknown;
      subscription?: string;
      jobId?: string;
    }[] = [];
    let hold:
      | {
          entered: ReturnType<typeof deferred>;
          release: ReturnType<typeof deferred>;
          id?: string;
        }
      | undefined;
    t.mock.method(
      StudyReader.prototype,
      "request",
      async function (
        this: StudyReader,
        ...args: Parameters<StudyReader["request"]>
      ) {
        const q = args[1],
          r = await actual.apply(this, args);
        const s: any = q;
        const out: any = r;
        meter.push({
          op: q.op,
          metric: s.metric,
          seat: s.seat,
          path: s.path,
          subscription: out?.subscription ?? s.subscription,
          jobId: out?.jobId,
        });
        if (
          hold &&
          q.op === "subscribe" &&
          s.metric === "values" &&
          s.seat === 1 &&
          JSON.stringify(s.path) === "[0]"
        ) {
          if (!hold.id) hold.id = out.subscription;
          else hold.release.done();
        }
        if (hold && q.op === "state" && s.subscription === hold.id) {
          const h = hold;
          h.entered.done();
          await h.release.promise;
        }
        return r;
      },
    );
    const path: any[] = [0, 0, "2c"],
      focus = {
        studyId: policy.manifestSha256,
        path,
        seat: 0 as const,
        panel: "strategy",
      };
    const oracle = await full.request(studyRange, {
      op: "range",
      path,
      seat: 0,
    });
    const seenEq =
      oracle.rows.reduce((sum, row) => sum + (row.eq ?? 0) * row.jointMass, 0) /
      oracle.jointMass;
    meter.length = 0;
    set((body, i) => {
      assert.equal(ctx(body).numericEvidence, undefined);
      if (i === 1)
        return {
          content: null,
          tool_calls: [tool("capabilities_get", {}, "capabilities")],
        };
      const c = JSON.parse(
        body.messages.find((x: any) => x.tool_call_id === "capabilities")
          .content,
      );
      assert.equal(c.data.fixedPolicyEquity.available, true);
      assert(c.data.operations.includes("range.equity"));
      return { content: "Strategy-only; no value assertion." };
    });
    await ask(
      "Why does this range check at this node? What are the frequencies?",
      focus,
    );
    assert.equal(meter.filter((x) => x.op === "subscribe").length, 0);
    meter.length = 0;
    set((body) => {
      const p = ctx(body).numericEvidence;
      assert.equal(p.complete, true, JSON.stringify(p));
      const r = p.receipt;
      assert.equal(r.identity.valueAvailability, "deferred");
      assert.equal(r.evaluation.method, "fixed-reached-equity-native/1");
      assert.equal(r.evaluation.archiveSha256, policy.manifestSha256);
      assert.match(r.evaluation.evaluatorSha256, /^[a-f0-9]{64}$/);
      assert.equal(r.equity.state, "ready");
      near(r.equity.value, seenEq);
      return {
        content: "Exact current native reached EQ; does not assert EV.",
      };
    });
    const equity = await ask("What is the exact EQ here?", focus);
    assert.equal(equity.result.trace.budget.status, "complete");
    assert.equal(
      meter.filter((x) => x.op === "subscribe" && x.metric === "equity").length,
      1,
    );
    assert.equal(
      meter.filter((x) => x.op === "subscribe" && x.metric === "values").length,
      0,
    );
    const eqWire = sent.map((x) => wireBreakdown(x).totalBytes);
    const expected = new Map<string, number>();
    for (const seat of [0, 1] as const)
      for (let n = 0; n <= path.length; n++) {
        const pth = path.slice(0, n),
          r = await full.request(studyRange, { op: "range", path: pth, seat });
        const eq =
          r.rows.reduce((sum, row) => sum + (row.eq ?? 0) * row.jointMass, 0) /
          r.jointMass;
        assert(Number.isFinite(eq));
        expected.set(JSON.stringify([seat, pth]), eq);
      }
    meter.length = 0;
    set((body) => {
      const p = ctx(body).lineAttribution;
      assert.equal(p.complete, true, JSON.stringify(p));
      assert.equal(p.seats.length, 2);
      for (const seat of p.seats) {
        assert.equal(seat.steps.length, 4);
        for (const step of seat.steps) {
          near(
            step.equity,
            expected.get(JSON.stringify([seat.seat, step.path]))!,
          );
          assert.equal(
            step.equityEvaluation.archiveSha256,
            policy.manifestSha256,
          );
        }
      }
      return {
        content:
          "Both ranges’ reached equity by street and preceding actions; no EV inference.",
      };
    });
    const line = await ask(
      "Why did OOP and IP equity change along this line compared with the previous street?",
      focus,
    );
    assert.equal(line.result.trace.budget.status, "complete");
    const eqSub = meter.filter(
      (x) => x.op === "subscribe" && x.metric === "equity",
    );
    assert.equal(
      meter.filter((x) => x.op === "subscribe" && x.metric === "values").length,
      0,
    );
    assert.equal(eqSub.length, 8);
    const lineWire = sent.map((x) => wireBreakdown(x).totalBytes);
    const valPath: any[] = [0],
      valSeat = 1 as const,
      valFocus = { ...focus, path: valPath, seat: valSeat };
    const valOracle = await full.request(studyRange, {
      op: "range",
      path: valPath,
      seat: valSeat,
    });
    assert(
      valOracle.node.actions.includes("check") &&
        valOracle.node.actions.some((a) => a.startsWith("bet-to:")),
    );
    const row = valOracle.rows.find(
      (x) =>
        x.jointMass > 0 && x.actionEv?.length === valOracle.node.actions.length,
    )!;
    assert(row);
    const exact = comboKey(row.combo);
    meter.length = 0;
    set((body) => {
      const p = ctx(body).numericEvidence;
      assert.equal(p.complete, true, JSON.stringify(p));
      const r = p.receipt;
      assert.equal(r.identity.valueAvailability, "fixed-policy-ready");
      near(r.evBb, row.ev!);
      near(r.equity, row.eq!);
      for (let i = 0; i < row.actionEv!.length; i++)
        near(r.actions[i].fixedActionEvBb, row.actionEv![i]!);
      return { content: "Same-source exact fixed-policy EV and equity." };
    });
    hold = { entered: deferred(), release: deferred() };
    const ui = fetch(
      base +
        "/api/analysis/offline-turn?" +
        new URLSearchParams({
          profile: "solutions",
          board: key,
          path: "0",
          player: "1",
          values: "1",
        }),
    ).then((x) => x.json());
    const timer = setTimeout(() => hold?.release.done(), 15000);
    try {
      await Promise.race([
        hold.entered.promise,
        ui.then((x) => {
          throw Error(
            "UI value route ended before subscription: " +
              JSON.stringify(x).slice(0, 500),
          );
        }),
        new Promise<never>((_, r) =>
          setTimeout(() => r(Error("UI native subscription timeout")), 15000),
        ),
      ]);
      const ev = await ask(
        "What is the EV gap between check and bet for " +
          exact +
          " here? Give its EQ too.",
        valFocus,
      );
      assert.equal(ev.result.trace.budget.status, "complete");
      const view = await ui;
      assert.equal(view.study.valueStatus, "ready");
      const subs = meter.filter(
        (x) => x.op === "subscribe" && x.metric === "values",
      );
      assert.equal(subs.length, 2);
      const ids = new Set(subs.map((x) => x.subscription));
      assert.equal(ids.size, 2);
      const jobs = new Set(
        meter
          .filter((x) => x.op === "state" && ids.has(x.subscription) && x.jobId)
          .map((x) => x.jobId),
      );
      assert.equal(jobs.size, 1);
      console.log(
        "real-hybrid-coach-http",
        JSON.stringify({
          equity: seenEq,
          equitySubscriptions: 1,
          lineEquitySubscriptions: eqSub.length,
          evSubscribers: ids.size,
          evJobIds: jobs.size,
          evOracle: row.ev,
          actionEvOracle: row.actionEv,
          wire: {
            eq: eqWire,
            line: lineWire,
            ev: sent.map((x) => wireBreakdown(x).totalBytes),
          },
          actualNative: true,
          paidProvider: false,
        }),
      );
    } finally {
      clearTimeout(timer);
      hold.release.done();
      hold = undefined;
      await ui;
    }
  },
);
