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
      strategy: reach > 0 ? [1 - bet, bet] : null,
      actionEv: reach > 0 ? [1.25, 1.1] : null,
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
        : ["check", "bet-to:66"];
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
        question: "Would 88 get calls from worse hands if I bet here?",
        history,
        ...(route === "explicit-selection"
          ? { selection: { seat: 0, combo: "8h8d" } }
          : {}),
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
  const r = actionResponseResult.parse(payload.data);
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
  assert.equal(legacy.sent.length, 3);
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
      m.tool_call_id === "response"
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
test("unsent reversible semantic wire projections measure actual captured bytes without changing default model behavior", async () => {
  const r = await agentRun("typed");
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
