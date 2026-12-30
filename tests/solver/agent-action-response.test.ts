import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { researchService } from "../../runtime/research/service.ts";
import {
  actionResponseQuery,
  actionResponseResult,
} from "../../contracts/research-action-response.ts";
import {
  independentRankMade,
  independentRankSeven,
} from "../../runtime/engines/independent-hand-rank.mjs";
import { bindEvidence } from "../../runtime/research/evidence.ts";
import { projectPublicEvidence } from "../../runtime/research/evidence-projection.ts";
import {
  wireBreakdown,
  compactCoachView,
} from "../../runtime/research/coach-wire-catalog.ts";
import {
  comboKey,
  comboHand,
} from "../../src/modules/analysis/workbench-data.ts";
import type {
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import type { LocalView } from "../../runtime/research/embedded.ts";
const studyId = "a".repeat(64),
  gameId = "b".repeat(64),
  contextId = "c".repeat(64),
  board = ["2c", "4d", "6s"],
  focus = { studyId, path: [], seat: 0 as const, panel: "strategy" };
const q = actionResponseQuery.parse({
  studyId,
  path: [],
  seat: 0,
  target: { kind: "combo", combo: "8h8d" },
  action: "bet-to:66",
});
const cls = { ...q, target: { kind: "hand" as const, hand: "88" } };
const units = {
  amount: "cbb",
  ev: "display-bb",
  quality: "centred-bb",
  frequency: "fraction",
  equity: "fraction",
};
const cards = (s: string) => s.match(/../g)!;
const disjoint = (a: string, b: string) =>
  !cards(a).some((c) => cards(b).includes(c));
const near = (a: number | null, b: number) =>
  assert(a !== null && Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function fixture(
  mode:
    | "normal"
    | "unknown"
    | "wrong-context"
    | "bad-mass"
    | "sparse"
    | "cancel"
    | "multi-size"
    | "deferred" = "normal",
) {
  let permitted = true;
  const reads: {
    id: string;
    path: StudyNode["path"];
    seat?: 0 | 1;
    includeValues?: boolean;
  }[] = [];
  const heroData: [string, number, number][] = [
    ["8h8d", 1, 0.5],
    ["8c8s", 2, 0],
    ["AhAd", 1, 1],
    ["8c8d", 0, 0],
    ["8c8h", 0, 0],
    ["8d8s", 0, 0],
    ["8h8s", 0, 0],
  ];
  if (mode === "sparse") heroData.pop();
  const foeData: [string, number, number[] | null][] = [
    ["7c7d", 3, [0, 1, 0]],
    ["9c9d", 2, [0, 1, 0]],
    ["AcKd", 2, [1, 0, 0]],
    ["8c8s", 1, [0, 0, 1]],
    ["8hAs", 100, [1, 0, 0]],
  ];
  if (mode === "unknown") foeData.push(["Ah8h", 1, null]);
  const allHero = heroData.map(([combo, reach, bet]): StudyRow => {
    const opponentMass = foeData.reduce(
      (s, [v, w]) => s + (disjoint(combo, v) ? w : 0),
      0,
    );
    return {
      combo: comboKey(combo),
      handClass: comboHand(combo),
      blocked: false,
      reach,
      opponentMass,
      jointMass: reach * opponentMass,
      ev: 1,
      eq: 0.5,
      eqr: null,
      strategy: reach > 0 ? (mode === "multi-size" ? [1 - bet, bet, 0] : [1 - bet, bet]) : null,
      actionEv: reach > 0 ? (mode === "multi-size" ? [1.25, 1.1, null] : [1.25, 1.1]) : null,
      bestEvBb: null,
      actionLossBb: null,
      strategyLossBb: null,
    };
  });
  const allFoe = foeData.map(([combo, reach, strategy]): StudyRow => {
    const opponentMass = heroData.reduce(
      (s, [h, w, p]) => s + (disjoint(h, combo) ? w * p : 0),
      0,
    );
    return {
      combo: comboKey(combo),
      handClass: comboHand(combo),
      blocked: false,
      reach,
      opponentMass,
      jointMass: reach * opponentMass,
      ev: 0,
      eq: 0.5,
      eqr: null,
      strategy,
      actionEv: null,
      bestEvBb: null,
      actionLossBb: null,
      strategyLossBb: null,
    };
  });
  function node(child: boolean) {
    const rows = child ? allFoe : allHero,
      total = rows.reduce((s, r) => s + r.jointMass, 0),
      actions = child
        ? ["fold", "call", "raise-to:300"]
        : (mode === "multi-size" ? ["check", "bet-to:66", "bet-to:120"] : ["check", "bet-to:66"]);
    const n: StudyNode = {
      gameId,
      path: child ? [1] : [],
      board,
      kind: "decision",
      actor: child ? 1 : 0,
      actions,
      potBb: child ? 2.66 : 2,
      absoluteReach: child ? 0.2 : 1,
      frequencies: actions.map(
        (_, i) =>
          rows.reduce((s, r) => s + r.jointMass * (r.strategy?.[i] ?? 0), 0) /
          total,
      ),
      ev: [1, 1],
      eq: [0.5, 0.5],
      eqr: [1, 1],
    };
    return n;
  }
  const studies = {
    hasArchive: async () => true,
    research: async (
      id: string,
      path: StudyNode["path"],
      seat?: 0 | 1,
      _ledger?: boolean,
      includeValues?: boolean,
    ) => {
      reads.push({ id, path, seat, includeValues });
      assert.equal(id, studyId);
      assert.deepEqual(path, path.length ? [1] : []);
      const child = path.length > 0,
        n = node(child),
        rows = child ? allFoe : allHero;
      const copied = rows.map((r) => ({
        ...r,
        strategy: seat === n.actor ? r.strategy : null,
        actionEv: mode !== "deferred" && seat === n.actor ? r.actionEv : null,
        ...(mode === "deferred" ? { ev: null, eq: null } : {}),
      }));
      if (mode === "bad-mass" && child) {
        copied[0].opponentMass += 1;
        copied[0].jointMass = copied[0].reach * copied[0].opponentMass;
      }
      if (mode === "cancel" && child) permitted = false;
      if (mode === "deferred") {
        n.ev = [null, null];
        n.eq = [null, null];
        n.eqr = [null, null];
      }
      return {
        node: n,
        ...(mode === "deferred" ? { valueStatus: "deferred" } : {}),
        report:
          seat === undefined
            ? undefined
            : {
                node: n,
                seat,
                jointMass: copied.reduce((s, r) => s + r.jointMass, 0),
                rows: copied,
                classes: {},
              },
        meta: {
          scope: "complete-tree",
          mode: "equilibrium",
          contextId:
            mode === "wrong-context" && child ? "d".repeat(64) : contextId,
          game: { board },
          strategyEncoding: "raw-average-fp32",
          units,
          provenance: { nodes: 2 },
        },
        rootPotBb: 2,
      };
    },
  } as unknown as OfflineStudies;
  const service = researchService(studies, () => permitted);
  return {
    service,
    reads,
    deny() {
      permitted = false;
    },
  };
}
const local = (override: Partial<LocalView> = {}): LocalView => ({
  focus,
  revision: "fixture-revision",
  guardRead: () => {},
  signal: new AbortController().signal,
  admitRead: () => true,
  show: async () => {
    throw Error("must not show");
  },
  ...override,
});
async function direct(mode: Parameters<typeof fixture>[0], query = q) {
  const f = fixture(mode);
  try {
    const v = await f.service.call("action.response", query, false, local());
    assert(v.ok, JSON.stringify(v));
    return { r: actionResponseResult.parse(v.data), reads: f.reads };
  } finally {
    await f.service.close();
  }
}
function action(
  r: ReturnType<typeof actionResponseResult.parse>["parentConditional"],
  name: string,
) {
  return r.actions.find((x) => x.action === name)!;
}

test("actual service derives only legal child and computes physical 88 blocker-correct 62.5% calls; 60% worse within calls", async () => {
  const { r, reads } = await direct("normal");
  assert.equal(r.status, "complete-observed");
  assert.deepEqual(
    reads.map((x) => [x.path, x.seat, x.includeValues]),
    [
      [[], 0, false],
      [[1], 1, false],
    ],
  );
  assert.equal(r.coverage.opponentAbsentLegal > 0, true);
  near(r.parentConditional.expectedCompatibleMass, 8);
  near(r.actualSelectedBet.expectedCompatibleMass, 4);
  near(r.hero.actualBetFrequency, 0.5);
  near(r.hero.betActionEvBb, 1.1);
  near(r.hero.checkActionEvBb, 1.25);
  const call = action(r.parentConditional, "call");
  near(call.mass, 5);
  near(call.shareOfExpectedCompatibleMass, 0.625);
  near(call.made[0].shareWithinAction, 0.6);
  near(call.made[2].shareWithinAction, 0.4);
  near(action(r.parentConditional, "fold").mass, 2);
  near(action(r.parentConditional, "raise-to:300").made[1].mass, 1);
  assert.equal(r.actualSelectedBet.unknownResponseMass, 0);
  assert(r.actualChildRange.recordedJointMass > 100);
  assert.equal(r.parentConditional.expectedCompatibleMass, 8); // not unconditional responder joint mass
  assert.equal(bindEvidence("action.response", q, r).length, 2);
  const tampered = structuredClone(r);
  tampered.parentConditional.actions[1].shareOfExpectedCompatibleMass = 0.9;
  assert(!actionResponseResult.safeParse(tampered).success);
});
test("hand class retains blocker-specific physical weights, and actual pure check target has no bet denominator", async () => {
  const { r } = await direct("normal", cls);
  assert.equal(r.coverage.targetPhysical, 6);
  assert.equal(r.coverage.targetArchivedLegal, 6);
  near(r.hero.ownReach, 3);
  near(r.parentConditional.expectedCompatibleMass, 222);
  near(r.actualSelectedBet.expectedCompatibleMass, 4);
  near(action(r.parentConditional, "call").mass, 15);
  near(action(r.actualSelectedBet, "call").mass, 2.5);
  const pure = await direct("normal", {
    ...q,
    target: { kind: "combo", combo: "8c8s" },
  });
  near(pure.r.hero.actualBetFrequency, 0);
  assert.equal(pure.r.actualSelectedBet.expectedCompatibleMass, 0);
  assert.equal(
    action(pure.r.actualSelectedBet, "call").shareOfExpectedCompatibleMass,
    null,
  );
  near(pure.r.parentConditional.expectedCompatibleMass, 214);
  assert.match(pure.r.note, /off-policy/);
  const sparse = await direct("sparse", cls);
  assert.equal(sparse.r.status, "partial");
  assert.equal(sparse.r.coverage.targetAbsentLegal, 1);
});
test("a zero-joint-mass opponent row with missing policy remains unknown under fixed off-policy target", async () => {
  const { r } = await direct("unknown", {
    ...q,
    target: { kind: "combo", combo: "8c8s" },
  });
  assert.equal(r.status, "partial");
  near(r.parentConditional.unknownResponseMass, 2);
  assert(r.parentConditional.coverage! < 1);
  assert.equal(r.actualSelectedBet.expectedCompatibleMass, 0);
});
test("derived child identity/mass, explicit current parent, unsupported actions, read budget and permission all fail closed", async () => {
  for (const mode of ["wrong-context", "bad-mass", "cancel"] as const) {
    const f = fixture(mode);
    try {
      const v = await f.service.call("action.response", q, false, local());
      assert(!v.ok);
      assert(
        ["EVIDENCE_MISMATCH", "INFORMATION_RESTRICTED"].includes(v.code),
        v.code,
      );
    } finally {
      await f.service.close();
    }
  }
  const f = fixture("normal");
  try {
    for (const query of [
      { ...q, action: "check" },
      { ...q, action: "bet-to:999" },
      { ...q, path: [1] },
      { ...q, studyId: "f".repeat(64) },
      { ...q, childPath: [1] },
      { ...q, otherStudyId: "f".repeat(64) },
    ])
      assert.equal(
        (await f.service.call("action.response", query, false, local())).ok,
        false,
      );
    assert.equal(
      (
        await f.service.call(
          "action.response",
          q,
          false,
          local({ admitRead: () => false }),
        )
      ).ok,
      false,
    );
    f.deny();
    assert.equal(
      (await f.service.call("action.response", q, false, local())).ok,
      false,
    );
  } finally {
    await f.service.close();
  }
});
test("made rank reuses exact best-five categories and kickers, and turn/river agree with existing rank", () => {
  const deck = [..."23456789TJQKA"].flatMap((r) =>
      [..."cdhs"].map((s) => r + s),
    ),
    rank = (xs: string[]) =>
      independentRankMade(xs.map((x) => deck.indexOf(x)));
  assert(
    rank(["2c", "4d", "6s", "8h", "8d"]) > rank(["2c", "4d", "6s", "7c", "7d"]),
  );
  assert(
    rank(["2c", "4d", "6s", "Ah", "Kd"]) > rank(["2c", "4d", "6s", "Ah", "Qd"]),
  );
  assert(
    rank(["2c", "3d", "4s", "5h", "Ah", "Kd"]) >
      rank(["2c", "3d", "4s", "5h", "Qh", "Kd"]),
  );
  const seven = ["2c", "4d", "6s", "8h", "8d", "9c", "9d"].map((x) =>
    deck.indexOf(x),
  );
  assert.equal(independentRankMade(seven), independentRankSeven(seven));
  assert.throws(() => independentRankMade([1, 1, 2, 3, 4]));
});
async function listen(s: Server) {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + (s.address() as { port: number }).port;
}
async function close(s: Server) {
  s.closeAllConnections();
  await new Promise<void>((r) => s.close(() => r()));
}
const tool = (name: string, input: unknown, id: string) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(input) },
});
async function agentRun(
  route: "typed" | "legacy" | "denied" | "explicit-selection",
  history: unknown[] = [],
) {
  const f = fixture("normal"),
    sent: any[] = [],
    wireSizes: number[] = [];
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const b of req) raw += b.toString();
    const body = JSON.parse(raw);
    sent.push(body);
    wireSizes.push(Buffer.byteLength(raw));
    assert.equal(wireBreakdown(body).totalBytes, wireSizes.at(-1));
    const n = sent.length;
    let calls: any[] = [];
    if (route === "typed" && n === 1)
      calls = [tool("action_response", q, "response")];
    if (route === "legacy" && n === 1)
      calls = [
        tool(
          "combo_inspect",
          { studyId, path: [], seat: 0, combo: "8h8d" },
          "hero",
        ),
        tool("node_inspect", { studyId, path: [1] }, "child"),
      ];
    if (route === "legacy" && n === 2)
      calls = [tool("range_report", { studyId, path: [1], seat: 1 }, "range")];
    if (route === "denied" && n === 1)
      calls = [tool("action_response", { ...q, path: [1] }, "foreign")];
    if (route === "explicit-selection" && n === 1)
      calls = [tool("action_response", cls, "class")];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: calls.length ? "tool_calls" : "stop",
            message: calls.length
              ? { content: null, tool_calls: calls }
              : {
                  content:
                    "The current made-hand response is an observation, not a new equilibrium.",
                },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 10 },
      }),
    );
  });
  const endpoint = (await listen(provider)) + "/chat/completions";
  const host = createServer(async (req, res) => {
    let raw = "";
    for await (const b of req) raw += b.toString();
    await f.service.agent.serve(JSON.parse(raw), res);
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
        question: "Would 8h8d get calls from worse hands if I bet here?",
        history,
        ...(route === "explicit-selection"
          ? { selection: { seat: 0, combo: "8h8d" } }
          : {}),
        config: {
          provider: "compatible",
          endpoint,
          key: "",
          model: "fixture",
          grant: { read: "library", plans: true },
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
    return {
      result: done.result,
      sent,
      reads: f.reads,
      bins: sent.map(wireBreakdown),
    };
  } finally {
    await close(host);
    await close(provider);
    await f.service.close();
  }
}
test("real embedded model-tool route returns typed compact receipt and no arbitrary child scope or explicit-hand substitution", async () => {
  const typed = await agentRun("typed");
  assert.equal(typed.sent.length, 2);
  const toolReply = typed.sent[1].messages.find(
    (m: any) => m.role === "tool" && m.tool_call_id === "response",
  );
  assert(toolReply);
  const payload = JSON.parse(toolReply.content);
  assert.equal(payload.ok, true);
  const r = expandColumns(payload.data);
  near(
    action(r.parentConditional, "call").shareOfExpectedCompatibleMass,
    0.625,
  );
  assert.equal(
    typed.result.trace.events.find(
      (e: any) => e.operation === "action.response",
    ).references.length,
    2,
  );
  for (const route of ["denied", "explicit-selection"] as const) {
    const result = await agentRun(route);
    const response = result.sent[1].messages.find(
      (m: any) => m.role === "tool",
    );
    assert.equal(JSON.parse(response.content).ok, false);
    assert.equal(
      result.reads.some((r) => r.path.length === 1),
      false,
    );
  }
  const legacy = await agentRun("legacy");
  assert.equal(legacy.sent.length, 4);
  assert.equal(legacy.result.trace.budget.status, "partial");
  assert(
    legacy.result.trace.budget.missingEvidence.includes(
      "ACTION_RESPONSE_MISSING",
    ),
  );
  console.log(
    "response-wire-fixture",
    JSON.stringify({
      typed: typed.bins,
      legacy: legacy.bins,
      typedLocalReads: typed.reads.length,
      legacyLocalReads: legacy.reads.length,
    }),
  );
});

test("policy-only archives do not materialize values, and a blocked selected target rejects before child read", async () => {
  const { r, reads } = await direct("deferred");
  assert.equal(r.parent.valueAvailability, "deferred");
  assert.equal(r.child.valueAvailability, "deferred");
  assert.equal(r.hero.betActionEvBb, null);
  assert.equal(r.hero.checkActionEvBb, null);
  near(
    action(r.parentConditional, "call").shareOfExpectedCompatibleMass,
    0.625,
  );
  assert(reads.every((x) => x.includeValues === false));
  const f = fixture("normal");
  try {
    const v = await f.service.call(
      "action.response",
      { ...q, target: { kind: "combo", combo: "2c2d" } },
      false,
      local(),
    );
    assert(!v.ok);
    assert.equal(v.code, "INVALID_INPUT");
    assert.equal(f.reads.length, 1);
  } finally {
    await f.service.close();
  }
});

// Unsent dry projections over a captured real provider request, not a runtime
// change. The column transform must round-trip the exact typed data.
function compactResponseExperiment(
  r: ReturnType<typeof actionResponseResult.parse>,
) {
  const encode = (d: typeof r.parentConditional) =>
    d.actions.map((a) => [
      a.mass,
      a.shareOfExpectedCompatibleMass,
      ...a.made.flatMap((m) => [m.mass, m.shareWithinAction]),
    ]);
  const without = (d: typeof r.parentConditional) => {
    const { actions, ...totals } = d;
    return totals;
  };
  const { parentConditional, actualSelectedBet, ...identity } = r;
  const compressed = {
    ...identity,
    parentConditional: without(parentConditional),
    actualSelectedBet: without(actualSelectedBet),
    modelProjection: {
      version: "action-response-columns/1",
      actionOrder: r.child.actions,
      kinds: parentConditional.actions.map((a) => a.kind),
      columns: [
        "mass",
        "shareOfExpectedCompatibleMass",
        "worseMass",
        "worseShareWithinAction",
        "tieMass",
        "tieShareWithinAction",
        "betterMass",
        "betterShareWithinAction",
      ],
      parentRows: encode(parentConditional),
      actualRows: encode(actualSelectedBet),
    },
  };
  const restore = (
    totals: Omit<typeof r.parentConditional, "actions">,
    rows: ReturnType<typeof encode>,
  ) => ({
    ...totals,
    actions: rows.map((row, i) => ({
      action: compressed.modelProjection.actionOrder[i],
      kind: compressed.modelProjection.kinds[i],
      mass: row[0],
      shareOfExpectedCompatibleMass: row[1],
      made: (["worse", "tie", "better"] as const).map((relation, j) => ({
        relation,
        mass: row[2 + j * 2],
        shareWithinAction: row[3 + j * 2],
      })),
    })),
  });
  const { modelProjection, ...other } = compressed;
  assert.deepEqual(
    actionResponseResult.parse({
      ...other,
      parentConditional: restore(
        other.parentConditional,
        modelProjection.parentRows,
      ),
      actualSelectedBet: restore(
        other.actualSelectedBet,
        modelProjection.actualRows,
      ),
    }),
    r,
  );
  return compressed;
}
const narrow = new Set([
  "action_response",
  "combo_inspect",
  "node_inspect",
  "range_report",
  "range_analyze",
  "range_contrast",
  "theory_search",
  "theory_lookup",
  "view_current",
  "view_show",
  "capabilities_get",
]);
function dry(body: any, stage: "alias" | "catalog" | "columns") {
  const copy = structuredClone(body);
  for (const m of copy.messages) {
    if (m.role === "user" && typeof m.content === "string") {
      let x: any;
      try {
        x = JSON.parse(m.content);
      } catch {
        continue;
      }
      if (x?.question && x.evidence) {
        const old = x.evidence,
          projected: any = compactCoachView(old);
        if (projected?.modelViewProjection) {
          const restored = structuredClone(projected);
          const keys = restored.modelViewProjection.factsAliasesInNode;
          for (const key of keys) restored.facts[key] = restored.node[key];
          delete restored.modelViewProjection;
          assert.deepEqual(restored, old);
        }
        x.evidence = projected;
        m.content = JSON.stringify(x);
      }
    }
    if (
      stage === "columns" &&
      m.role === "tool" &&
      m.tool_call_id === "value"
    ) {
      const v = JSON.parse(m.content);
      if (v.ok) {
        const r = actionResponseResult.parse(v.data);
        v.data = compactResponseExperiment(r);
        m.content = JSON.stringify(v);
      }
    }
  }
  if (stage !== "alias")
    copy.tools = copy.tools.filter((t: any) => narrow.has(t.function.name));
  return wireBreakdown(copy);
}
test("unsent reversible semantic projections measured against the full compatible wire control", async () => {
  const r = await runCoachWire(true, "value", true);
  const alias = r.sent.map((x) => dry(x, "alias")),
    catalog = r.sent.map((x) => dry(x, "catalog")),
    columns = r.sent.map((x) => dry(x, "columns"));
  assert.equal(alias.length, r.sent.length);
  assert(alias[0].currentEvidence <= r.bins[0].currentEvidence);
  assert(catalog[0].toolSchemas < alias[0].toolSchemas);
  assert(columns[1].toolReplies < catalog[1].toolReplies);
  // Three synthetic prior exchanges only; no real user or provider history.
  const history = Array.from({ length: 3 }, (_, i) => ({
    question: `Public fixture earlier practice question ${i}: compare a value bet and check.`,
    answer:
      "A prior answer is context and must not establish current facts. ".repeat(
        15,
      ),
    context: `Synthetic board reference ${i}, not the currently authenticated board.`,
  }));
  const past = await agentRun("typed", history);
  assert.equal(past.sent.length, 2);
  assert(past.bins[0].visibleHistory > 0);
  assert.equal(past.bins[0].visibleHistory, past.bins[1].visibleHistory);
  console.log(
    "response-wire-projection",
    JSON.stringify({
      actual: r.bins,
      alias,
      catalog,
      columns,
      withSyntheticHistory: past.bins,
    }),
  );
});

// Keep the real embedded HTTP/service and provider request serialization; only
// redirect the mock provider transport to our loopback fixture, never external.
async function runCoachWire(
  forceFull: boolean,
  task:
    | "value"
    | "decision"
    | "omitted"
    | "expanded-cross"
    | "expanded-preview"
    | "missing"
    | "wrong-target"
    | "unrelated"
    | "multi-size",
  compatible = false,
) {
  const { embeddedAgent } = await import("../../runtime/research/embedded.ts");
  const { runAgent } = await import("../../runtime/research/agent-engine.ts");
  const f = fixture(task === "multi-size" ? "multi-size" : "normal"),
    sent: any[] = [];
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const b of req) raw += b.toString();
    const body = JSON.parse(raw);
    sent.push(body);
    assert.equal(wireBreakdown(body).totalBytes, Buffer.byteLength(raw));
    const n = sent.length;
    let calls: any[] = [];
    if (task === "value" && n === 1)
      calls = [tool("action_response", q, "value")];
    if (task === "decision" && n === 1)
      calls = [
        tool(
          "range_analyze",
          {
            studyId,
            path: [],
            seat: 0,
            groups: [
              {
                id: "pair",
                filter: { allOf: [{ kind: "hand-class", hands: ["88"] }] },
              },
            ],
            sampleLimit: 2,
          },
          "class",
        ),
      ];
    if ((task === "omitted" && n === 1) || (task === "expanded-cross" && n < 3))
      calls = [
        tool(
          "node_compare",
          { studyId, path: [], otherStudyId: "f".repeat(64), otherPath: [] },
          n === 1 ? "not-offered" : "expanded-outside",
        ),
      ];
    if(task === "expanded-preview" && n < 3) calls=[tool("study_list",{},n===1?"not-offered":"expanded-list")];
    if (task === "wrong-target" && n === 1)
      calls = [
        tool(
          "action_response",
          { ...q, target: { kind: "combo", combo: "AhAd" } },
          "wrong",
        ),
      ];
    if (task === "multi-size" && n === 1)
      calls = [tool("action_response", q, "value")];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: calls.length ? "tool_calls" : "stop",
            message: calls.length
              ? { content: null, tool_calls: calls }
              : {
                  content:
                    "The archived result is an observation, not a new equilibrium.",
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
      if (compatible) assert.equal(String(url), endpoint);
      else assert.match(String(url), /^https:\/\/api\.deepseek\.com\//);
      return fetch(endpoint, init);
    };
    args[17] = forceFull;
    return runAgent(...args);
  };
  const agent = embeddedAgent(f.service.call, () => true, engine);
  const host = createServer(async (req, res) => {
    let raw = "";
    for await (const b of req) raw += b.toString();
    await agent.serve(JSON.parse(raw), res);
  });
  const url = await listen(host);
  const question =
    task === "decision" || task === "omitted" || task === "expanded-cross" || task === "expanded-preview"
      ? "Why does 88 check here?"
      : task === "unrelated"
        ? "Change the opponent range and solve a new tree."
        : task === "multi-size"
          ? "Would 8h8d get calls from worse hands here at each legal bet size?"
          : "Would 8h8d get calls from worse hands if I bet here?";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        turn: randomUUID(),
        uiLocale: "en",
        focus,
        question,
        history: [],
        config: {
          provider: compatible ? "compatible" : "deepseek",
          ...(compatible ? {endpoint} : {}),
          key: "public-test-only",
          model: compatible ? "local" : "deepseek-v4-flash",
          grant: { read: "library", plans: true }, // exercise expansion from a full eligible catalog
          reasoning: compatible ? undefined : "none",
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
    return {
      result: done.result,
      sent,
      reads: f.reads,
      bins: sent.map(wireBreakdown),
    };
  } finally {
    agent.close();
    await close(host);
    await close(provider);
    await f.service.close();
  }
}
function toolData(run: Awaited<ReturnType<typeof runCoachWire>>, id: string) {
  const m = run.sent
    .flatMap((b) => b.messages ?? [])
    .find((m: any) => m.role === "tool" && m.tool_call_id === id);
  assert(m);
  return JSON.parse(m.content);
}
function expandColumns(v: any) {
  const { modelProjection, ...other } = v;
  assert.equal(modelProjection.format, "action-response-columns/1");
  assert.equal(modelProjection.complete, true);
  const restore = (totals: any, rows: any[]) => ({
    ...totals,
    actions: rows.map((row, i) => ({
      action: modelProjection.actionOrder[i],
      kind: modelProjection.kinds[i],
      mass: row[0],
      shareOfExpectedCompatibleMass: row[1],
      made: ["worse", "tie", "better"].map((relation, j) => ({
        relation,
        mass: row[2 + j * 2],
        shareWithinAction: row[3 + j * 2],
      })),
    })),
  });
  return actionResponseResult.parse({
    ...other,
    parentConditional: restore(
      other.parentConditional,
      modelProjection.parentRows,
    ),
    actualSelectedBet: restore(
      other.actualSelectedBet,
      modelProjection.actualRows,
    ),
  });
}
function sumBytes(r: Awaited<ReturnType<typeof runCoachWire>>) {
  return r.bins.reduce((s, b) => s + b.totalBytes, 0);
}

test("same complete user value-target task: actual optimized DeepSeek wire vs full schema with identical evidence and model rounds", async () => {
  const full = await runCoachWire(true, "value"),
    opt = await runCoachWire(false, "value");
  assert.equal(full.sent.length, 2);
  assert.equal(opt.sent.length, 2);
  assert.equal(full.reads.length, opt.reads.length);
  assert.equal(full.result.trace.budget.status, "complete");
  assert.equal(opt.result.trace.budget.status, "complete");
  assert(opt.sent[0].tools.length < full.sent[0].tools.length);
  assert.deepEqual(
    full.result.trace.events.map((e: any) => [
      e.operation,
      e.status,
      e.operation === "view.current" ? e.references : e.receiptSha256,
    ]),
    opt.result.trace.events.map((e: any) => [
      e.operation,
      e.status,
      e.operation === "view.current" ? e.references : e.receiptSha256,
    ]),
  );
  const fullView = full.sent[0].messages
      .filter((m: any) => m.role === "user")
      .map((m: any) => {
        try {
          return JSON.parse(m.content);
        } catch {
          return null;
        }
      })
      .find((m: any) => m?.evidence),
    optView = opt.sent[0].messages
      .filter((m: any) => m.role === "user")
      .map((m: any) => {
        try {
          return JSON.parse(m.content);
        } catch {
          return null;
        }
      })
      .find((m: any) => m?.evidence);
  assert.deepEqual(
    fullView.evidence.node.harnessIdentity,
    optView.evidence.node.harnessIdentity,
  );
  const a = actionResponseResult.parse(toolData(full, "value").data),
    b = expandColumns(toolData(opt, "value").data);
  assert.deepEqual(a, b);
  assert(sumBytes(opt) < sumBytes(full));
  console.log(
    "live-wire-value",
    JSON.stringify({
      full: full.bins,
      opt: opt.bins,
      reads: opt.reads.length,
      rounds: opt.sent.length,
      coverage: opt.result.trace.budget.status,
    }),
  );
});
test("compatible chat reduces verified coaching traffic while retaining disclosure, scope and complete receipts", async () => {
  const full = await runCoachWire(true, "value", true);
  const opt = await runCoachWire(false, "value", true);
  assert.equal(opt.sent.length, 2);
  assert.equal(full.sent.length, opt.sent.length);
  assert.equal(opt.result.trace.budget.status, "complete");
  assert.equal(full.reads.length, opt.reads.length);
  assert.deepEqual(actionResponseResult.parse(toolData(full, "value").data),
    expandColumns(toolData(opt, "value").data));
  assert(opt.sent.every(b => !b.stream && !b.thinking));
  assert(sumBytes(opt) < sumBytes(full));
  const cross = await runCoachWire(false, "expanded-cross", true);
  assert.equal(toolData(cross, "not-offered").code, "TOOL_CATALOG_EXPANDED");
  assert.equal(toolData(cross, "expanded-outside").code, "INFORMATION_RESTRICTED");
  assert.equal(cross.reads.length, 1);
  console.log("compatible coach bytes", sumBytes(full), sumBytes(opt));
});
test("ordinary why-check task selects semantic range evidence, not an unnecessary response or lineage read", async () => {
  const full = await runCoachWire(true, "decision"),
    opt = await runCoachWire(false, "decision");
  assert.equal(full.sent.length, 2);
  assert.equal(opt.sent.length, 2);
  assert.equal(full.reads.length, opt.reads.length);
  assert.equal(full.result.trace.budget.status, "complete");
  assert.equal(opt.result.trace.budget.status, "complete");
  assert.deepEqual(
    full.result.trace.events.map((e: any) => [
      e.operation,
      e.status,
      e.operation === "view.current" ? e.references : e.receiptSha256,
    ]),
    opt.result.trace.events.map((e: any) => [
      e.operation,
      e.status,
      e.operation === "view.current" ? e.references : e.receiptSha256,
    ]),
  );
  assert.deepEqual(toolData(full, "class"), toolData(opt, "class"));
  assert.equal(
    opt.result.trace.events.filter((e: any) =>
      ["action.response", "range.lineage"].includes(e.operation),
    ).length,
    0,
  );
  assert(sumBytes(opt) < sumBytes(full));
  console.log(
    "live-wire-decision",
    JSON.stringify({
      full: full.bins,
      opt: opt.bins,
      reads: opt.reads.length,
      rounds: opt.sent.length,
      coverage: opt.result.trace.budget.status,
    }),
  );
});
test("negative controls: omitted tool expands only next request; missing/wrong target normal stop never becomes complete; unrelated request falls back", async () => {
  const omitted = await runCoachWire(false, "omitted");
  assert.equal(omitted.sent.length, 2);
  assert(omitted.sent[1].tools.length > omitted.sent[0].tools.length);
  assert.equal(toolData(omitted, "not-offered").code, "TOOL_CATALOG_EXPANDED");
  assert.equal(omitted.reads.length, 1);
  for(const [task,id] of [["expanded-cross","expanded-outside"],["expanded-preview","expanded-list"]] as const){
    const scoped=await runCoachWire(false,task);
    assert.equal(scoped.sent.length,3);
    assert.equal(scoped.reads.length,1);
    assert.equal(toolData(scoped,"not-offered").code,"TOOL_CATALOG_EXPANDED");
    assert.equal(toolData(scoped,id).code,"INFORMATION_RESTRICTED");
  }
  const multi=await runCoachWire(false,"multi-size");
  assert.equal(multi.sent.length,3);
  assert.equal(multi.reads.length,3);
  assert.equal(multi.result.trace.budget.status,"partial");
  assert(multi.result.trace.budget.missingEvidence.includes("ACTION_RESPONSE_MISSING"));
  const missing = await runCoachWire(false, "missing");
  assert.equal(missing.sent.length, 2);
  assert.equal(missing.reads.length, 1);
  assert.equal(missing.result.trace.budget.status, "partial");
  assert(
    missing.result.trace.budget.missingEvidence.includes(
      "ACTION_RESPONSE_MISSING",
    ),
  );
  assert.match(missing.result.answer, /Evidence limitation/);
  const wrong = await runCoachWire(false, "wrong-target");
  assert.equal(wrong.sent.length, 2);
  assert.equal(wrong.result.trace.budget.status, "partial");
  assert(
    wrong.result.trace.budget.missingEvidence.includes(
      "ACTION_RESPONSE_TARGET_MISMATCH",
    ),
  );
  const unrelated = await runCoachWire(false, "unrelated"),
    full = await runCoachWire(true, "unrelated");
  assert.deepEqual(unrelated.sent[0].tools, full.sent[0].tools);
  assert.equal(unrelated.reads.length, 1);
  assert.equal(unrelated.sent.length, 1);
  console.log(
    "live-wire-negative",
    JSON.stringify({
      missing: {
        rounds: missing.sent.length,
        reads: missing.reads.length,
        missing: missing.result.trace.budget.missingEvidence,
      },
      wrong: {
        rounds: wrong.sent.length,
        missing: wrong.result.trace.budget.missingEvidence,
      },
      omitted: {
        rounds: omitted.sent.length,
        readCount: omitted.reads.length,
        catalog: [omitted.sent[0].tools.length, omitted.sent[1].tools.length],
      },
      fallbackTools: unrelated.sent[0].tools.length,
    }),
  );
});

 test("bounded typed action-response projection preserves exact identity and denominators or visibly omits action rows",async()=>{
 const {r}=await direct("normal");
 const original={ok:true,data:r};
 const compact=projectPublicEvidence(original,{compactActionResponse:true,maxBytes:48000});
 const full=projectPublicEvidence(original,{maxBytes:48000});
 assert.equal(compact.complete,true);assert.equal(full.complete,true);
 assert.deepEqual(expandColumns((compact.data as any).data),(full.data as any).data);
 const tight=projectPublicEvidence(original,{compactActionResponse:true,maxBytes:256});
 assert.equal(tight.complete,false);assert.equal((tight.data as any).truncated,true);
 assert(tight.projectedBytes<=256);
 const invalid=structuredClone(original);(invalid.data as any).parentConditional.expectedCompatibleMass=-1;
 const rejected=projectPublicEvidence(invalid,{compactActionResponse:true,maxBytes:48000});
 assert.equal(rejected.complete,false);assert.equal((rejected.data as any).reason,"invalid-shape");
 });

test("only an internal attempt may request the bounded physical exclusion witness, without another archive read", async () => {
  const ordinary=await direct("normal");
  assert.equal(ordinary.r.removal,undefined);
  assert.ok(!actionResponseQuery.safeParse({...q,removalProof:true}).success);
  const f=fixture();
  try {
    const result=await f.service.call("action.response",q,false,local({removalProof:true,authorizationScopeSha256:"c".repeat(64)}));
    assert.ok(result.ok);
    const r=actionResponseResult.parse(result.data);
    assert.equal(f.reads.length,2);
    const proof=r.removal!;
    assert.equal(proof.live,5);
    assert.equal(proof.reach,108);
    assert.equal(proof.excluded.length,1);
    assert.equal(comboKey(proof.excluded[0].combo),comboKey("8hAs"));
    assert.deepEqual(proof.excluded[0].strategy,[1,0,0]);
    for(const forged of [
      {...proof,reach:110},
      {...proof,live:1},
      {...proof,excluded:[{...proof.excluded[0],combo:"AhTh"}]},
      {...proof,excluded:[{...proof.excluded[0],combo:"8h2c"}]},
      {...proof,excluded:[{...proof.excluded[0],strategy:[.2,.2,.2]}]},
      {...proof,excluded:[{...proof.excluded[0],strategy:[1]}]},
      {...proof,excluded:[...proof.excluded,...proof.excluded]},
    ]) assert.ok(!actionResponseResult.safeParse({...r,removal:forged}).success);
  } finally {await f.service.close();}
});
