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
    let lazy = false;
    let badSheet = false,
      changeSource = false,
      duplicateShow = false,
      falseClaim = false,
      supported = true;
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
        const index = [[], [2], [2, 1], path, [...path, 0], [...path, 0, 2]].findIndex(
          (x) => JSON.stringify(x) === JSON.stringify(p),
        );
        assert.notEqual(index, -1);
        const menu = [
          ["check", "bet-to:300", "bet-to:450"],
          ["fold", "call", "raise-to:1000"],
          [],
          actions,
          ["check", "bet-to:400", "bet-to:950"],
          ["fold", "call", "raise-to:2600"],
        ][index];
        const node = {
          gameId,
          path: p,
          board: index >= 3 ? board : rootBoard,
          kind: index === 2 ? "chance" : "decision",
          actor: [0, 1, null, 0, 1, 0][index],
          actions: menu,
          potBb: index === 3 ? 29 : 20,
          absoluteReach: 0.5,
          frequencies: index === 2 ? null : index === 3 ? [0.5, 0.5] : [0.25, 0.25, 0.5],
          ev: values ? [3, 26] : [null, null],
          eq: values ? [0.5, 0.5] : [null, null],
          eqr: [null, null],
        };
        const rows = [combo, "JdTd"].map((c, i) => ({
          combo: c,
          handClass: i ? "JTs" : "88",
          reach: zeroReach ? 0 : 1,
          opponentMass: 1,
          jointMass: zeroReach ? 0 : 1,
          blocked: false,
          strategy: i ? [0.25, 0.75] : [0.75, 0.25],
          eq: values ? (i ? 0.4 : 0.6) : null,
          ev: values ? 3 : null,
          eqr: null,
          actionEv: values ? [3, 3] : null,
          bestEvBb: null,
          actionLossBb: null,
          strategyLossBb: null,
        }));
        return {
          node,
          meta: {
            gameId,
            contextId: changeSource && afterReport ? "d".repeat(64) : contextId,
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
    let args: unknown;
    const provider = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push(JSON.parse(body));
      const reply =
        requests.length === 1
          ? {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    type: "function",
                    id: "read",
                    function: { name: "line_read", arguments: JSON.stringify(args) },
                  },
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
      args = input;
      requests.length = 0;
      queries.length = 0;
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
          const shown = grouped
            ? { ...root, path, panel: "composition", ...(staleFilter ? { combo } : {}) }
            : target;
          const actual = presentationTarget.parse({
            panel: shown.panel,
            ...(grouped ? {} : { combo }),
            identity: {
              version: harnessVersion,
              studyId,
              gameId,
              contextId,
              path,
              seat: 0,
              archiveKind: lazy ? "policy-lossless-1" : "legacy-valued",
              rootBoard,
              board,
              kind: "decision",
              actor: 0,
              actions,
              scope: "complete-tree",
              encoding: "raw-average-fp32",
              valueAvailability: lazy ? "fixed-policy-ready" : grouped ? "stored-deferred" : "archived-ready",
              evaluatorSha256: lazy ? "e".repeat(64) : null,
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
        2,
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
      const receipt = JSON.parse(requests[1].messages.find((m: any) => m.role === "tool").content);
      const acks = events.filter((e) => e.type === "presentation-ack").map((e) => e.ack.status);
      const ops = done.trace.events.map((e: any) => e.operation);
      return {
        receipt,
        acks,
        ops,
        done,
        events,
        queries: [...queries],
        bytes: requests.map((r) => Buffer.byteLength(JSON.stringify(r))),
      };
    }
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
    await t.test("check passes action, only an exact bet returns it to us", async () => {
      const opponent = { studyId, start: "current", path: ["OOP:check"], seat: 1, read: "node" };
      const c = await ask(opponent, "我过牌了，对手如果不想让我舒服摊牌怎么办？", target);
      assert.equal(c.receipt.ok, true, JSON.stringify(c.receipt));
      assert.deepEqual(c.receipt.data.node.actions, ["check", "bet-to:400", "bet-to:950"]);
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
