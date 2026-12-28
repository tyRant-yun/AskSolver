import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { harnessVersion, presentationTarget } from "../../contracts/research-harness.ts";
import type { ResearchFocus } from "../../contracts/research.ts";

const studyId = "a".repeat(64),
  gameId = "b".repeat(64),
  contextId = "c".repeat(64);
const rootBoard = ["9c", "6s", "2d"],
  board = [...rootBoard, "Kh"],
  combo = "8h8d";
const steps = ["OOP:bet-to:450", "IP:call", "Kh"],
  path = [2, 1, "Kh"];
const actions = ["check", "bet-to:800"];
const root = { studyId, path: [], seat: 0 as const, panel: "strategy" };
const target = { ...root, path, panel: "ev", combo };
const first = {
  studyId,
  start: "root",
  path: steps,
  seat: 0,
  read: "contributions",
  combo: "8d8h",
  show: true,
};
const groups = {
  studyId,
  start: "current",
  path: [],
  seat: 0,
  read: "groups",
  groups: [
    { id: "pairs", filter: { allOf: [{ kind: "hand-class", hands: ["88"] }] } },
    { id: "rest", filter: { allOf: [{ kind: "hand-class", hands: ["JTs"] }] } },
  ],
  includeValues: true,
  show: true,
};
const defense = {
  studyId,
  start: "current",
  path: ["OOP:check", "IP:bet-to:2900"],
  seat: 0,
  read: "combo",
  combo,
  includeValues: true,
  show: true,
};
const defend = "我拿8♦8♥过牌，他打满池，我还能接吗？帮我调出来看看，整个范围怎么防？";
const composition = { ...root, path, panel: "composition" };
const facingPath = [...path, 0, 3];
const facingMenu = ["fold", "call", "raise-to:7600"];
const question = "我打4.5他跟，转牌K♥，我这手8♦8♥过牌怎么赚钱？帮我调出这手的EV构成。";
const follow = "这张K我平时会继续打。88能摊牌，那我拿什么牌诈唬？把策略分组打开看看。";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + (server.address() as { port: number }).port;
}

// Real application, provider transport, archive observation, range, presentation and
// recovery paths. Only the archive, scripted model and renderer are test doubles.
test(
  "spoken line → verified hand and EV panel → whole range at the same turn",
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "line-read-"));
    const conversation = randomUUID();
    let lazy = false, validDefenseRead = false;
    let badSheet = false,
      changeSource = false,
      duplicateShow = false,
      falseClaim = false,
      supported = true;
    let missingAction = false, missingRange = false, changeValues = false, failOnce = false;
    let denyValues = false, unavailable = false, duplicateLine = false, failStrategy = false;
    let wrongPot = false;
    let zeroReach = false,
      staleFilter = false;
    const queries: string[] = [];
    let afterReport = false;
    const studies = {
      hasArchive: async () => true,
      reportCapabilities: async () => ({
        chance: true,
        contributions: supported,
        evBreakdown: supported,
      }),
      researchIndices: async (_: string, p: unknown[]) => p.map((x) => (x === "Kh" ? 7 : x)).join("."),
      report: async (key: string, indices: string) => {
        afterReport = true;
        return {
          key,
          path: indices,
          combo: badSheet ? "AcAd" : combo,
          seat: 0,
          nodeEv: 3,
          totalEv: 3,
          parts: [
            { action: 0, outcome: "showdown", probability: 0.75, ev: 2.25 },
            { action: 1, outcome: "opponentFold", probability: 0.25, ev: 0.75 },
          ],
        };
      },
      research: async (
        id: string,
        p: (string | number)[],
        seat?: number,
        _ledger?: boolean,
        values?: boolean,
      ) => {
        assert.equal(id, studyId);
        queries.push(JSON.stringify([p, seat, values]));
        const index = [[], [2], [2, 1], path, [...path, 0], facingPath, [...path, 0, 2]].findIndex(
          (x) => JSON.stringify(x) === JSON.stringify(p),
        );
        assert.notEqual(index, -1);
        const menu = [
          ["check", "bet-to:300", "bet-to:450"],
          ["fold", "call", "raise-to:1000"],
          [],
          actions,
          ["check", "bet-to:400", "bet-to:950", "bet-to:2900"],
          facingMenu,
          ["fold", "call", "raise-to:2600"],
        ][index];
        const node = {
          gameId,
          path: p,
          board: index >= 3 ? board : rootBoard,
          kind: index === 2 ? "chance" : "decision",
          actor: [0, 1, null, 0, 1, 0, 0][index],
          actions: menu,
          potBb: [20, 24.5, 29, 29, wrongPot ? 28 : 29, 58, 38.5][index],
          absoluteReach: 0.5,
          frequencies: index === 2 || index === 5 && missingRange ? null :
            index === 3 ? [0.5, 0.5] : index === 4 ? [0.1, 0.2, 0.2, 0.5] : [0.25, 0.25, 0.5],
          ev: values ? [3, 26] : [null, null],
          eq: values ? [0.5, 0.5] : [null, null],
          eqr: [null, null],
        };
        if (index === 5 && seat === 0 && !values && failStrategy) {
          failStrategy = false;
          throw Error("transient strategy failure");
        }
        if (index === 5 && values && unavailable)
          throw Object.assign(Error("no value"), { code: "POLICY_VALUE_UNAVAILABLE" });
        if (index === 5 && values && denyValues)
          throw Object.assign(Error("denied"), { code: "INFORMATION_RESTRICTED" });
        if (index === 5 && values && failOnce) {
          failOnce = false;
          throw Object.assign(Error("temporarily unavailable"), { code: "RESEARCH_FAILED" });
        }
        if (index === 5 && seat === 0 && values && !missingAction) validDefenseRead = true;
        const rows = [combo, "JdTd"].map((c, i) => ({
          combo: c,
          handClass: i ? "JTs" : "88",
          reach: zeroReach ? 0 : 1,
          opponentMass: 1,
          jointMass: zeroReach ? 0 : 1,
          blocked: false,
          strategy: index === 4 ? (i ? [0.05,0.1,0.1,0.75] : [0.15,0.3,0.3,0.25]) :
            index >= 5 ? [0.95, 0.04, 0.01] : i ? [0.25, 0.75] : [0.75, 0.25],
          eq: values ? (i ? 0.4 : 0.6) : null,
          ev: values ? (index >= 5 ? -0.09 : 3) : null,
          eqr: null,
          actionEv: values ? (index >= 5 ? [0, missingAction ? null : -1.25, -4] : [3, 3]) : null,
          bestEvBb: null,
          actionLossBb: null,
          strategyLossBb: null,
        }));
        return {
          node,
          meta: {
            gameId,
            contextId: (changeSource && afterReport) || (changeValues && values && index === 5) ? "d".repeat(64) : contextId,
            scope: "complete-tree",
            mode: "equilibrium",
            game: { board: rootBoard, paidBb: [0, 0] },
            units: { amount: "cbb", ev: "display-bb", frequency: "fraction" },
            strategyEncoding: "raw-average-fp32",
            provenance: {},
          },
          rootPotBb: 20,
          valueStatus: lazy ? (values ? "ready" : "deferred") : (values ? undefined : "stored-deferred"),
          evaluation: lazy && values ? { method: "fixed-subtree-native/1", archiveSha256: studyId, evaluatorSha256: "e".repeat(64), cacheHit: false } : undefined,
          report: seat === undefined ? undefined : { node, seat, rows, jointMass: 2, classes: {} },
        };
      },
    } as unknown as OfflineStudies;
    const app = researchService(
      studies,
      () => true,
      undefined,
      undefined,
      join(dir, "knowledge.sqlite"),
    );
    const requests: any[] = [];
    let calls: unknown[];
    const provider = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push(JSON.parse(body));
      const reply =
        requests.length <= calls.length
          ? {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    type: "function",
                    id: "read" + requests.length,
                    function: { name: "line_read", arguments: JSON.stringify(calls[requests.length - 1]) },
                  },
                  ...(duplicateLine ? [{
                    type: "function", id: "duplicate",
                    function: { name: "line_read", arguments: JSON.stringify(calls[requests.length - 1]) },
                  }] : []),
                  ...(duplicateShow
                    ? [
                        {
                          type: "function",
                          id: "display",
                          function: {
                            name: "view_show",
                            arguments: JSON.stringify({ ...target, path: steps }),
                          },
                        },
                      ]
                    : []),
                ],
              },
            }
          : {
              finish_reason: "stop",
              message: {
                content: (falseClaim ? "已帮你打开面板。" : "") + "可以依据已核对的组合解释行动选择。",
              },
            };
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ choices: [reply], usage: { completion_tokens: 12 } }));
    });
    const service = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      await app.agent.serve(JSON.parse(body), res);
    });
    t.after(async () => {
      await app.close();
      for (const server of [service, provider]) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      rmSync(dir, { recursive: true, force: true });
    });
    const config = {
      provider: "compatible",
      model: "fixture",
      key: "",
      endpoint: (await listen(provider)) + "/chat/completions",
      researchBudget: "standard",
    };
    const url = await listen(service);
    const post = (body: unknown) => fetch(url, { method: "POST", body: JSON.stringify(body) });
    async function ask(
      input: unknown,
      text = question,
      focus: ResearchFocus = root,
      history: unknown[] = [],
      stale = false,
    ) {
      calls = Array.isArray(input) ? input : [input];
      requests.length = 0;
      queries.length = 0;
      validDefenseRead = false;
      afterReport = false;
      const turn = randomUUID();
      const response = await post({
        action: "start-turn",
        conversation,
        request: { turn, config, question: text, focus, history },
      });
      const events: any[] = [];
      let pending = "";
      for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
        pending += chunk;
        const lines = pending.split("\n");
        pending = lines.pop()!;
        for (const line of lines) {
          if (!line) continue;
          const e = JSON.parse(line);
          events.push(e);
          if (e.type !== "display") continue;
          // Construct the witness from fixture facts, independently of the command.
          const grouped = focus === target;
          const defending = focus.panel === composition.panel;
          const shown = defending
            ? { ...root, path: facingPath, combo }
            : grouped
            ? { ...root, path, panel: "composition", ...(staleFilter ? { combo } : {}) }
            : target;
          const verifiedHand = defending && lazy && validDefenseRead;
          const actual = presentationTarget.parse({
            panel: shown.panel,
            ...(grouped ? {} : { combo }),
            identity: {
              version: harnessVersion,
              studyId,
              gameId,
              contextId,
              path: shown.path,
              seat: 0,
              archiveKind: lazy ? "policy-lossless-1" : "legacy-valued",
              rootBoard,
              board,
              kind: "decision",
              actor: 0,
              actions: defending ? facingMenu : actions,
              scope: "complete-tree",
              encoding: "raw-average-fp32",
              valueAvailability: (defending && !verifiedHand) || grouped ? (lazy ? "deferred" : "stored-deferred")
                : lazy ? "fixed-policy-ready" : "archived-ready",
              evaluatorSha256: lazy && (!defending || verifiedHand) && !grouped ? "e".repeat(64) : null,
            },
          });
          assert.deepEqual(e.command.proofTarget, actual);
          if (stale) actual.identity.contextId = "e".repeat(64);
          const ack = await (
            await post({ action: "ack", turn, id: e.command.id, focus: shown, actual })
          ).json();
          assert.equal(ack.ok, true);
        }
      }
      assert(
        !events.some((e) => e.type === "error"),
        JSON.stringify(events.find((e) => e.type === "error")),
      );
      const done = events.find((e) => e.type === "done")?.result;
      assert.equal(
        requests.length,
        calls.length + 1,
        JSON.stringify(done?.trace?.events.map((e: any) => [e.operation, e.status, e.code])),
      );
      const names = requests[0].tools.map((x: any) => x.function.name);
      for (const name of [
        "line_read",
        "view_show",
        "node_inspect",
        "combo_inspect",
        "combo_contributions",
        "range_analyze",
      ])
        assert(names.includes(name), name);
      assert.match(requests[0].messages[0].content, /优先一次 line_read/);
      const receipts = requests.at(-1).messages.filter((m: any) => m.role === "tool")
        .map((m: any) => JSON.parse(m.content));
      const receipt = receipts.at(-1);
      const acks = events.filter((e) => e.type === "presentation-ack").map((e) => e.ack.status);
      const ops = done.trace.events.map((e: any) => e.operation);
      return {
        receipt,
        receipts,
        attempt: events.filter((e) => e.type === "attempt").at(-1)?.attempt,
        acks,
        ops,
        done,
        events,
        queries: [...queries],
        bytes: requests.map((r) => Buffer.byteLength(JSON.stringify(r))),
      };
    }
    t.afterEach(() => {
      lazy = missingAction = missingRange = changeValues = failOnce = denyValues = unavailable = false;
      falseClaim = duplicateLine = failStrategy = wrongPot = false;
    });
    await t.test("a deferred contribution sheet keeps verified action EV and EQ from the same hand", async () => {
      lazy = true;
      try {
        const a = await ask(first);
        assert.equal(a.receipt.ok, true, JSON.stringify(a.receipt).slice(0,200));
        const chart = a.done.visuals.find((v: { contributions?: unknown }) => v.contributions);
        assert.deepEqual(chart.actionEv, [3, 3]);
        assert.equal(chart.eq, 0.6);
      } finally {
        lazy = false;
      }
    });

    await t.test("a confirmed group comparison keeps the requested panel even after reading an example", async () => {
      const comparison = { ...groups, show: undefined, includeValues: false, groups: [
        { ...groups.groups[0], id: "88" }, { ...groups.groups[1], id: "JTs" },
      ] };
      const single = { studyId, start: "current", path: [], seat: 0, read: "combo", combo, show: false };
      const b = await ask([single, comparison], "把这两类牌的策略放一起看看，88 和 JTs 有什么区别？", target);
      assert.deepEqual(b.acks, ["rendered"]);
      assert.equal(b.receipt.data.display.panel, "composition");
      assert.equal(b.done.trace.budget.providerRequests, 3);
      assert.equal(b.ops.filter((x: string) => x === "view.show").length, 1);
      const denied = await ask(comparison, "不要切屏，只读。把这两类牌的策略放一起看看。", target);
      assert.deepEqual(denied.acks, []);
    });
    await t.test("natural hand navigation only fills an omitted show flag when the target matches", async () => {
      const a = await ask({ ...first, show: undefined }, question.replace("调出这手的", "调到这里，看看这手的"));
      assert.deepEqual(a.acks, ["rendered"]);
      const b = await ask({ ...first, show: undefined }, question.replace("帮我调出", "不要调到这里，只解释"));
      assert.deepEqual(b.acks, []);
      const c = await ask({ ...first, show: undefined }, question.replace("帮我调出这手的EV构成。","这手的EV构成帮我点开。"));
      assert.deepEqual(c.acks, ["rendered"]);
      const d = await ask(first, question.replace("帮我调出这手的EV构成。","说说EV构成，不要点开。"));
      assert.deepEqual(d.acks, []);
    });
    await t.test("one tool round per question, verified receipts and observed coverage", async (t) => {
      const a = await ask(first);
      assert.equal(a.receipt.ok, true, JSON.stringify(a.receipt));
      assert.deepEqual(
        a.receipt.data.display.confirmedLine,
        steps,
        JSON.stringify(a.receipt.data.display),
      );
      assert.deepEqual(a.acks, ["rendered"]);
      assert.deepEqual(a.receipt.data.node.path, path);
      assert.equal(a.receipt.data.node.potBb, 29);
      assert.deepEqual(a.receipt.data.hand.actionEv, [3, 3]);
      const chart = a.done.visuals.find((v: { contributions?: unknown }) => v.contributions);
      assert.deepEqual(chart.actionEv, [3, 3]);
      assert.equal(chart.eq, a.receipt.data.hand.eq);
      assert.equal(a.receipt.data.contributions.result.parts[0].ev, 2.25);
      assert.equal(a.receipt.data.display.status, "shown");
      assert.equal(a.ops.filter((x: string) => x === "node.inspect").length, 3);
      assert(!a.ops.includes("capabilities.get"));
      assert.equal(a.done.trace.budget.providerRequests, 2);
      const b = await ask(groups, follow, target, [
        { question, answer: a.done.answer, context: a.done.context },
      ]);
      assert.equal(b.receipt.ok, true, JSON.stringify(b.receipt));
      assert.deepEqual(b.acks, ["rendered"], JSON.stringify(b.receipt.data.display));
      assert.equal(b.receipt.data.display.panel, "composition");
      assert.equal(b.receipt.data.display.evidence.combo, undefined);
      assert.deepEqual(b.receipt.data.range.proof.identity.path, path);
      assert.equal(b.receipt.data.range.groups[1].coverage.positive, 1);
      assert.equal(b.receipt.data.range.groups[1].coverage.completeness, "incomplete");
      assert(b.events.some((e) => e.type === "coach-evidence"));
      assert.equal(b.ops.filter((x: string) => x === "range.analyze").length, 1);
      assert.equal(b.done.trace.budget.providerRequests, 2);
      assert.match(b.receipt.data.values, /未请求/);
      assert.equal(b.receipt.data.range.proof.identity.valueAvailability, "stored-deferred");
      assert(!b.queries.some((q) => JSON.parse(q)[2] === true));
      t.diagnostic(
        JSON.stringify({
          requests: [a.bytes.length, b.bytes.length],
          bytes: [a.bytes, b.bytes],
          operations: [a.ops, b.ops],
        }),
      );
    });
    await t.test("spoken previous-street bet/call binds the named turn check/bet before valuation", async () => {
      lazy = true;
      const read = { ...defense, start:"root", path:[...steps,...defense.path], show:false };
      const text = "翻牌我打了 4.5，他跟。转牌 K♥ 我拿 8♦8♥ 过牌，他打满池。这手你舍得扔吗？";
      try {
        const ok = await ask(read, text);
        assert.equal(ok.receipt.ok, true, JSON.stringify(ok.receipt).slice(0,250));
        assert.equal(ok.receipt.data.hand.actionEv[1], -1.25);
        const named = { ...read, path:[...steps,"OOP:check","IP:bet-pot"] };
        const sized = await ask(named, text);
        assert.equal(sized.receipt.data.hand.actionEv[1], -1.25);
        assert.equal(sized.receipt.data.confirmedSteps.at(-1), "IP:bet-to:2900");
        wrongPot=true;
        try {
          const bad = await ask(named, text);
          assert.equal(bad.receipt.code,"INVALID_PATH");
        } finally {wrongPot=false;}
        for (const bad of [text.replace("4.5","3"),text.replace("满池","半池"),text.replace("K♥","K♦"),text+"不要计算EV"]) {
          const result = await ask(read, bad);
          assert(!result.receipt.data?.hand?.actionEv, bad);
        }
      } finally {lazy=false;}
    });
    await t.test("facing a bet, inspect actual prior bettor mass without moving the current view", async () => {
      const focus = {...root, path:facingPath};
      const read = {...groups,start:"beforeBet",seat:1,includeValues:false,show:false,
        groups:[...groups.groups, {id:"observed",filter:{allOf:[]}}]};
      const text = "为什么这手反倒更少跟，对手满池里有多少 JT？";
      const result = await ask(read, text, focus);
      assert.equal(result.receipt.ok,true,JSON.stringify(result.receipt).slice(0,240));
      const b = result.receipt.data.betComposition;
      assert.equal(b.action, "bet-to:2900");
      assert.deepEqual(b.groups.map((g:any)=>g.shareOfObservedBet),[0.25,0.75,1]);
      assert.deepEqual(result.acks,[]);
      for(const bad of [{seat:0},{path:["OOP:check"]},{includeValues:true},{show:true}]){
        const r = await ask({...read,...bad},text,focus);
        assert.equal(r.receipt.ok,false);
        assert.deepEqual(r.acks,[]);
      }
      assert.equal((await ask(read,text,root)).receipt.ok,false);
    });
    await t.test("defense after a check returns range, hand, action EV and display in one round", async (t) => {
      lazy = true;
      try {
        const a = await ask(first);
        const history = [{ question, answer: a.done.answer, context: a.done.context }];
        const b = await ask(groups, follow, target, history);
        history.push({ question: follow, answer: b.done.answer, context: b.done.context });
        const d = await ask(defense, defend, composition, history);
        for (const prior of history)
          assert(JSON.stringify(requests[0].messages).includes(prior.question));
        t.diagnostic(JSON.stringify({ receipt: d.receipt.ok ? d.receipt.data.hand?.actionEv : d.receipt,
          events: d.ops, budget: d.done.trace.budget.missingEvidence, acks: d.acks }));
        assert.equal(d.receipt.ok, true, JSON.stringify(d.receipt).slice(0, 180));
        const payload = requests[0].messages.filter((m: any) => m.role === "user")
          .map((m: any) => JSON.parse(m.content)).find((p: any) => p.defenseLine);
        assert.equal(payload.defenseLine.path[1], "IP:bet-to:2900");
        assert.equal(payload.defenseLine.includeValues, true);
        assert.equal(payload.defenseLine.show, true);
        assert.equal(d.receipt.data.facing.frequency, 0.5);
        assert.deepEqual(d.receipt.data.node.path, facingPath);
        assert.deepEqual(d.receipt.data.node.frequencies, [0.25, 0.25, 0.5]);
        assert.deepEqual(d.receipt.data.hand.strategy, [0.95, 0.04, 0.01]);
        assert.deepEqual(d.receipt.data.hand.actionEv, [0, -1.25, -4]);
        assert.deepEqual(d.acks, ["rendered"]);
        assert.equal(d.receipt.data.display.status, "shown");
        assert.equal(d.done.trace.budget.status, "complete");
        // One value read plus the authenticated post-render read, never an extra model call.
        assert.equal(d.queries.filter(x => JSON.parse(x)[2]).length, 2);
      } finally { lazy = false; }
    });
    await t.test("an omitted show flag needs explicit user intent and matching ACK; a batched duplicate is only a pointer", async () => {
      lazy = true;
      const input = { ...defense, show: undefined };
      const spoken = await ask(input,"可我一过，他就打满池。帮我调出来，我这对八还有多少权益？",{...composition,combo});
      assert.equal(spoken.receipt.data.hand.eq,0.6);
      assert.equal(spoken.receipt.data.display.status,"shown");
      const d = await ask(input, defend, composition);
      assert.equal(d.receipt.data.display.status, "shown");
      assert.deepEqual(d.acks, ["rendered"]);
      assert.equal(d.done.trace.budget.toolRounds, 1);
      assert.equal(d.done.trace.budget.providerRequests, 2);
      assert.equal(d.attempt.coverage.state, "complete");
      const readOnly = await ask(input, defend + "不要切换工作台。", composition);
      assert.equal(readOnly.receipt.data.display.status, "not-requested");
      assert.deepEqual(readOnly.acks, []);
      const noIntent = await ask(input, "我拿8♦8♥过牌，他打满池，能跟吗？", composition);
      assert.deepEqual(noIntent.acks, []);
      duplicateLine = true;
      const twice = await ask(input, defend, composition);
      assert.deepEqual(twice.acks, ["rendered"]);
      assert.equal(twice.receipts[1].data.sameResultAs, "read1");
      assert.equal(twice.receipts[1].data.display, undefined);
      assert.equal(twice.attempt.coverage.state, "complete");
      assert.equal(twice.queries.filter(x => JSON.parse(x)[2]).length, 2);
    });
    await t.test("only the verified named bet can request the defender's action values", async () => {
      const exact = "我拿8♦8♥过牌，他下注至29bb，帮我调出来看看跟注的 EV。";
      for (const policy of [false, true]) {
        lazy = policy;
        const d = await ask(defense, exact, composition);
        assert.deepEqual(d.receipt.data.hand.actionEv, [0, -1.25, -4]);
        assert.deepEqual(d.queries.filter(x => JSON.parse(x)[2]), Array(policy ? 2 : 1).fill(JSON.stringify([facingPath, 0, true])));
        assert.equal(d.attempt.coverage.state, "complete");
        assert.deepEqual(d.acks, ["rendered"]);
      }
      const smaller = { ...defense, path: ["OOP:check", "IP:bet-to:950"], show: false };
      const other = await ask(smaller, "I check 8d8h and BTN bets 950 cbb. Should I call?", composition);
      assert.deepEqual(other.receipt.data.node.path, [...path, 0, 2]);
      assert.deepEqual(other.queries.filter(x => JSON.parse(x)[2]), [JSON.stringify([[...path, 0, 2], 0, true])]);
      wrongPot = true;
      const inconsistent = await ask(defense, defend, composition);
      assert.equal(inconsistent.receipt.code, "EVIDENCE_MISMATCH");
      assert(!inconsistent.ops.includes("combo.inspect"));
      wrongPot = false;
      const wrong = await ask(smaller, defend, composition);
      assert.equal(wrong.receipt.code, "INVALID_PATH");
      assert(!wrong.ops.includes("combo.inspect"));
      for (const text of ["下注", "下注4bb", "打半池", "打满池或半池", "打满池还是半池", "下注29.01bb", "下注29至30bb"]) {
        const d = await ask(defense, defend.replace("打满池", text), composition);
        assert.equal(d.receipt.code, "INVALID_PATH", text);
        assert(!d.ops.includes("combo.inspect"));
        assert.deepEqual(d.acks, []);
      }
      for (const text of ["只看频率", "不要读取EV", "禁止读取权益", "只取已有 EV，不要重算"]) {
        const d = await ask({ ...defense, show: false }, "我拿8♦8♥过牌，他打满池，能跟吗？" + text, composition);
        assert(!d.queries.some(x => JSON.parse(x)[2]), text);
        assert.equal(d.receipt.data.hand.actionEv, null);
        assert.match(d.done.answer, /弃牌/, text);
        assert.doesNotMatch(d.done.answer, /过牌 50/);
      }
      lazy = false;
    });
    await t.test("available rates cannot stand in for a missing value, range or rendered target", async () => {
      lazy = true;
      missingAction = true;
      const corrupt = await ask(defense, defend, composition);
      assert.equal(corrupt.receipt.code, "OFFLINE_ARCHIVE_INVALID");
      assert.deepEqual(corrupt.acks, []);
      missingAction = false;
      unavailable = true;
      const missing = await ask(defense, defend, composition);
      assert.equal(missing.attempt.coverage.state, "partial");
      assert(missing.attempt.coverage.missing.includes("VALUE_ACTION_UNAVAILABLE"));
      assert(missing.receipt.ok, JSON.stringify(missing.receipt));
      assert.deepEqual(missing.receipt.data.hand.strategy, [0.95, 0.04, 0.01]);
      assert.deepEqual(missing.acks, ["rendered"]);
      assert.match(missing.done.answer, /行动 EV 未核实/);
      assert.match(missing.done.answer, /整体范围.*弃牌 25%/);
      unavailable = false;
      missingRange = true;
      const noRange = await ask(defense, defend, composition);
      assert(noRange.attempt.coverage.missing.includes("DEFENSE_RANGE_UNAVAILABLE"));
      missingRange = false;
      falseClaim = true;
      const stale = await ask(defense, defend, composition, [], true);
      assert.deepEqual(stale.acks, ["stale"]);
      assert(stale.attempt.coverage.missing.includes("DISPLAY_UNCONFIRMED"));
      assert.doesNotMatch(stale.done.answer, /已帮你打开/);
      assert.deepEqual(stale.receipt.data.hand.actionEv, [0, -1.25, -4]);
      falseClaim = false;
      changeValues = true;
      for (const policy of [true, false]) {
        lazy = policy;
        const changed = await ask(defense, defend, composition);
        assert.equal(changed.receipt.code, "EVIDENCE_MISMATCH");
        assert.deepEqual(changed.acks, []);
        assert(!changed.done.visuals?.some((v: any) => v.actionEv?.includes(-1.25)));
      }
      changeValues = lazy = false;
    });
    await t.test("only fresh evidence for the same subject repairs a transient failure", async () => {
      lazy = true;
      failOnce = true;
      const recovered = await ask([defense, { ...defense, combo: "8d8h" }], defend, composition);
      assert.equal(recovered.receipts[0].ok, false);
      assert(recovered.receipt.ok, JSON.stringify(recovered.receipt));
      assert.equal(recovered.receipt.data.hand.actionEv[1], -1.25);
      assert.equal(recovered.attempt.coverage.state, "complete", JSON.stringify(recovered.attempt.coverage));
      assert.equal(recovered.done.trace.budget.status, "complete");
      assert.equal(recovered.done.trace.events.filter((e: any) => e.status === "error").length, 1);
      failStrategy = true;
      const combined = await ask([{ ...defense, includeValues: false }, defense], defend, composition);
      assert.equal(combined.receipts[0].ok, false);
      assert.equal(combined.attempt.coverage.state, "complete");
      failOnce = true;
      const rates = await ask([defense, { ...defense, includeValues: false }], defend, composition);
      assert.equal(rates.receipt.data.hand.actionEv, null);
      assert(rates.attempt.coverage.missing.includes("VALUE_ACTION_UNAVAILABLE"));
      denyValues = true;
      const denied = await ask([defense, defense], defend, composition);
      assert.equal(denied.receipt.code, "INFORMATION_RESTRICTED");
      assert.equal(denied.queries.filter(x => JSON.parse(x)[2]).length, 1);
      assert.equal(denied.attempt.coverage.state, "partial");
      assert.deepEqual(denied.acks, []);
      denyValues = lazy = false;
    });
    await t.test("check passes action, only an exact bet returns it to us", async () => {
      const opponent = { studyId, start: "current", path: ["OOP:check"], seat: 1, read: "node" };
      const c = await ask(opponent, "我过牌了，对手如果不想让我舒服摊牌怎么办？", target);
      assert.equal(c.receipt.ok, true, JSON.stringify(c.receipt));
      assert.deepEqual(c.receipt.data.node.actions, ["check", "bet-to:400", "bet-to:950", "bet-to:2900"]);
      assert.equal(c.receipt.data.node.actor, 1);
      assert.equal(c.receipt.data.hand, undefined);
      assert(!c.ops.includes("combo.inspect"));
      assert(!c.ops.includes("view.show"));
      const facing = await ask(
        { ...opponent, path: ["OOP:check", "IP:bet-to:950"], seat: 0 },
        "过牌后他下注9.5，我有哪些动作？",
        target,
      );
      assert.deepEqual(facing.receipt.data.node.path, [...path, 0, 2]);
      assert.equal(facing.receipt.data.node.actor, 0);
      assert.deepEqual(facing.receipt.data.node.actions, ["fold", "call", "raise-to:2600"]);
      const offTree = await ask(
        { ...opponent, path: ["OOP:check", "IP:bet-to:951"], seat: 0 },
        "过牌后他下注9.51呢？",
        target,
      );
      assert.match(offTree.receipt.message, /OOP:check.*IP:bet-to:400.*IP:bet-to:950/);
      const unspecified = await ask(
        { ...opponent, path: ["OOP:check", "IP:bet"], seat: 0 },
        "过牌后他下注呢？",
        target,
      );
      assert.match(unspecified.receipt.message, /OOP:check.*IP:bet-to:400.*IP:bet-to:950/);
      assert(!unspecified.ops.includes("view.show"));
    });
    await t.test(
      "duplicate requests, stale source, stale filter and missing ACK cannot fabricate display",
      async () => {
        staleFilter = true;
        const retained = await ask(groups, follow, target);
        assert.deepEqual(retained.acks, ["stale"]);
        assert.equal(retained.receipt.data.display.status, "not-shown");
        staleFilter = false;
        duplicateShow = true;
        const repeated = await ask(first);
        assert.deepEqual(repeated.acks, ["rendered"]);
        assert.equal(
          repeated.done.trace.events.filter((e: any) => e.operation === "view.show" && e.status === "ok")
            .length,
          1,
        );
        duplicateShow = false;
        falseClaim = true;
        const stale = await ask(first, question, root, [], true);
        assert.deepEqual(stale.acks, ["stale"]);
        assert.equal(stale.receipt.data.display.status, "not-shown");
        assert.equal(stale.receipt.data.hand.ev, 3);
        assert.match(stale.done.answer, /未确认展示/);
        assert.doesNotMatch(stale.done.answer, /已帮你打开/);
        assert.match(stale.done.answer, /解释行动选择/);
        changeSource = true;
        const changed = await ask(first);
        assert.deepEqual(changed.acks, []);
        assert.equal(changed.receipt.data.display.code, "EVIDENCE_MISMATCH");
        changeSource = false;
        const readOnly = await ask(first, question + "只读，不要打开工作台。");
        assert.equal(readOnly.receipt.data.display.status, "not-authorized");
        assert(!readOnly.ops.includes("view.show"));
        assert.doesNotMatch(readOnly.done.answer, /已帮你打开/);
        falseClaim = false;
      },
    );
    await t.test("zero reach, unsupported or mismatched reports do not trigger display", async () => {
      zeroReach = true;
      const none = await ask(first);
      assert.equal(none.receipt.code, "ZERO_REACH");
      assert(!none.ops.includes("combo.contributions") && !none.ops.includes("view.show"));
      zeroReach = false;
      supported = false;
      const unsupported = await ask(first);
      assert.equal(unsupported.receipt.data.contributions.code, "REPORT_UNAVAILABLE");
      assert.equal(unsupported.receipt.data.hand.ev, 3);
      assert(!unsupported.ops.includes("view.show"));
      supported = true;
      badSheet = true;
      const missing = await ask(first);
      assert.equal(missing.receipt.data.contributions.ok, false);
      assert.equal(missing.receipt.data.hand.ev, 3);
      assert(!missing.ops.includes("view.show"));
      badSheet = false;
    });
    await t.test(
      "foreign archive, off-tree action, blocked cards, wrong seat or hand and unsafe input fail before reading a hand",
      async () => {
        for (const [override, code] of [
          [{ studyId: "d".repeat(64) }, "INFORMATION_RESTRICTED"],
          [{ path: ["OOP:bet-to:449", "IP:call", "Kh"] }, "INVALID_PATH"],
          [{ path: ["IP:bet-to:450", "OOP:call", "Kh"] }, "INVALID_PATH"],
          [{ path: [...steps.slice(0, 2), "9c"] }, "INVALID_PATH"],
          [{ path: [...steps.slice(0, 2), "8d"] }, "INVALID_PATH"],
          [{ seat: 1 }, "INVALID_PATH"],
          [{ combo: "8s8c" }, "INVALID_INPUT"],
          [{ combo: "KdKd" }, "INVALID_INPUT"],
          [{ path }, "INVALID_INPUT"],
          [{ read: "solve.preview" }, "INVALID_INPUT"],
          [{ groups: groups.groups }, "INVALID_INPUT"],
        ] as const) {
          const fail = await ask({ ...first, ...override });
          assert.equal(fail.receipt.code, code, JSON.stringify(override));
          if ("path" in override && override.path[0] === "OOP:bet-to:449")
            assert.match(fail.receipt.message, /OOP:bet-to:300, OOP:bet-to:450/);
          assert(
            !fail.ops.some((x: string) =>
              ["combo.inspect", "combo.contributions", "view.show", "solve.preview"].includes(x),
            ),
          );
        }
      },
    );
  },
);
