import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeLineage } from "../../runtime/research/range-lineage.ts";
import type {
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import { operations } from "../../contracts/research.ts";
import { lineagePrefetch } from "../../runtime/research/range-lineage.ts";
import { bindEvidence } from "../../runtime/research/evidence.ts";
const id = "a".repeat(64),
  gameId = "b".repeat(64),
  board = ["9c", "6s", "2d"];
const path = [0, 0, "Tc"] as const;
const req = {
  studyId: id,
  path: [...path],
  seat: 0 as const,
  target: { kind: "combo" as const, combo: "AhJd" },
};
const combo = "AhJd";
test("action-line reach reconditions the opponent root on the actual turn",async()=>{
  const f = fixture({});
  const query = {...f.request,includeActionReach:true};
  const result = await rangeLineage(query, async (...args)=>{
    const data=await f.read(...args);
    if (args[2]===1) data.report.rows = [
      {...row(4,1,null),combo:"Tc9d"},
      {...row(6,1,null),combo:"KcKd"},
    ];
    return data;
  });
  assert.deepEqual(result.actionLine,{state:"ready",numerator:0.5,denominator:6,probability:0.5/6});
  assert.equal(result.reads,5);
  assert.throws(()=>bindEvidence("range.lineage",f.request,result));
  const blocked=await rangeLineage(query,f.read,()=>{},Date.now,()=>f.reads()<9);
  assert.equal(blocked.actionLine?.state,"unavailable");
});
const row = (
  reach: number,
  opponentMass: number,
  strategy: number[] | null,
): StudyRow => ({
  combo,
  handClass: "AJo",
  blocked: false,
  reach,
  opponentMass,
  jointMass: reach * opponentMass,
  ev: null,
  eq: null,
  eqr: null,
  strategy,
  actionEv: null,
  bestEvBb: null,
  actionLossBb: null,
  strategyLossBb: null,
});
function fixture({
  river = false,
  missing = false,
  quantized = false,
  wrong = false,
  block = false,
} = {}) {
  let calls = 0;
  const chosenPath = river ? [] : block ? [0, 0, "Ah"] : [...path];
  return {
    reads: () => calls,
    request: { ...req, path: chosenPath },
    read: async (_id: string, p: StudyNode["path"], seat: 0 | 1, _ledger?: boolean, _values?: boolean, _signal?: AbortSignal) => {
      calls++;
      const i = p.length;
      if (missing && i === 2) throw Error("test unavailable");
      const boardHere = river
        ? [...board, "Tc", "2h"]
        : i === 3
          ? [...board, block ? "Ah" : "Tc"]
          : board;
      const n: StudyNode = {
        gameId,
        path: wrong && i === 1 ? [7] : p,
        board: boardHere,
        kind: i === 2 ? "chance" : "decision",
        actor: i === 2 ? null : i === 1 ? 1 : 0,
        actions: i === 2 ? [] : ["check", "bet-to:300"],
        potBb: 2,
        absoluteReach: 1,
        frequencies: i === 2 ? null : [0.5, 0.5],
        ev: [null, null],
        eq: [null, null],
        eqr: [null, null],
      };
      const r = row(
        i === 0 ? 1 : 0.5,
        i < 2 ? 10 : 1,
        i === 0 ? [0.5, 0.5] : null,
      );
      const rows = block && i === 3 ? [] : [r];
      return {
        observation: {
          ...n,
          studyId: _id,
          scope: river
            ? ("complete-subtree" as const)
            : ("complete-tree" as const),
          lockReference: {
            encoding: quantized
              ? "river-positive-simplex/1"
              : "raw-average-fp32",
            policy: "exact",
            requiresOptIn: false,
          },
          source: { nodes: 5 },
        },
        report: {
          node: n,
          seat,
          jointMass: i === 0 ? 100 : i === 1 ? 100 : 1,
          rows,
          classes: {},
        },
      };
    },
  };
}
test("three streets: previous own action / opponent action / chance and separate share", async () => {
  const f = fixture();
  const t = await rangeLineage(f.request, f.read);
  assert.equal(t.status, "complete");
  assert.equal(f.reads(), 4);
  assert.equal(t.steps[0].reach, 1);
  assert.equal(t.steps[1].reach, 0.5);
  assert.equal(t.steps[2].reach, 0.5);
  assert.equal(t.steps[2].opponentMass, 1);
  assert.equal(t.steps[2].jointShare, 0.5);
  assert.equal(t.steps[0].jointShare, 0.1);
  assert.equal(t.steps[1].incoming?.kind, "own-action");
  assert.equal(t.steps[2].incoming?.kind, "opponent-action");
  assert.equal(t.steps[3].incoming?.kind, "chance");
  assert.equal(bindEvidence("range.lineage", f.request, t).length, 1);
});
test("missing is not zero; river start is not full hand", async () => {
  const f = fixture({ missing: true });
  const t = await rangeLineage(f.request, f.read);
  assert.equal(t.status, "partial");
  assert.equal(t.steps.length, 2);
  assert.equal(t.stop, "archive-unavailable");
  const g = fixture({ river: true });
  const late = await rangeLineage(g.request, g.read);
  assert.equal(late.rootStreet, "river");
  assert.equal(late.rootBasis, "study-root-only");
});
test("card blocking separately and identity fail closed", async () => {
  const f = fixture({ block: true });
  const t = await rangeLineage(f.request, f.read);
  assert.equal(t.steps.at(-1)?.reach, null);
  assert.equal(t.steps.at(-1)?.boardBlocked, 1);
  const bad = fixture({ wrong: true });
  await assert.rejects(rangeLineage(bad.request, bad.read), /身份/);
});
test("strict typed query and intent use only present verified focus; no prior assumptions", () => {
  assert.equal(
    operations["range.lineage"].safeParse({
      ...req,
      target: { kind: "combo", combo: "AhAh" },
    }).success,
    false,
  );
  const evidence = {
    focus: { studyId: id, path: [...path], seat: 0, panel: "strategy", combo },
    node: { studyId: id, path: [...path], board: ["9c", "6s", "2d", "Tc"] },
  };
  assert.deepEqual(
    lineagePrefetch(
      { question: "为什么这手牌没有到达这个节点", focus: evidence.focus },
      evidence,
    ),
    req,
  );
  assert.equal(
    lineagePrefetch({ question: "EV是多少", focus: evidence.focus }, evidence),
    undefined,
  );
  assert.equal(
    lineagePrefetch(
      {
        question: "为什么这手牌没有到达",
        focus: { ...evidence.focus, path: [] },
      },
      evidence,
    ),
    undefined,
  );
});

test("explicitly zero own decision, zero compatible opponent, and unknown omitted row stay distinct", async () => {
  const f = fixture();
  const t = await rangeLineage(f.request, async (...args) => {
    const d = await f.read(...args),
      i = args[1].length;
    return {
      ...d,
      report: {
        ...d.report,
        rows: [row(i === 0 ? 1 : 0, 1, i === 0 ? [0, 1] : null)],
      },
    };
  });
  assert.equal(t.steps[1].zeroOwnAction, 1);
  assert.equal(t.steps[2].zeroOwnAction, 0);
  const other = await rangeLineage(f.request, async (...args) => {
    const d = await f.read(...args);
    return {
      ...d,
      report: {
        ...d.report,
        rows: [row(0.5, args[1].length === 2 ? 0 : 1, [0.5, 0.5])],
      },
    };
  });
  assert.equal(other.steps[2].zeroOpponentMass, 1);
  assert.equal(other.steps[2].zeroOwnAction, 0);
});
test("bounds, stale cancellation, and class coverage", async () => {
  const f = fixture();
  let ticks = 0;
  const time = await rangeLineage(f.request, f.read, undefined, () =>
    ticks++ ? 10000 : 0,
  );
  assert.equal(time.stop, "time-budget");
  assert.equal(time.reads, 1);
  await assert.rejects(
    rangeLineage(f.request, f.read, () => {
      throw Error("cancelled");
    }),
    /cancelled/,
  );
  const c = await rangeLineage(
    { ...f.request, target: { kind: "hand", hand: "AJo" } },
    f.read,
  );
  assert.equal(c.steps[0].matching, 1);
  assert.equal(c.steps[0].missing, 11);
  assert.equal(c.steps[0].jointMass, null);
  assert.equal(c.steps[0].observedJointMass, 10);
});

test("agent auto prefetch inserts verified path evidence in first provider request", async () => {
  const { runAgent } = await import("../../runtime/research/agent-engine.ts");
  const { randomUUID } = await import("node:crypto");
  const { theoryRepository } = await import("../../runtime/research/theory.ts");
  const theory = theoryRepository();
  const f = fixture();
  const focus = {
    studyId: id,
    path: [...path],
    seat: 0 as const,
    panel: "strategy",
    combo,
  };
  const evidence = {
    focus,
    node: { studyId: id, path: [...path], board: ["9c", "6s", "2d", "Tc"] },
  };
  const names: string[] = [];
  let payload = "";
  await runAgent(
    {
      turn: randomUUID(),
      focus,
      history: [],
      question: "这手牌为什么没有到达",
      config: { provider: "openai", model: "fixture", key: "fixture-key" },
    },
    evidence,
    async (name, input) => {
      names.push(name);
      if (name === "range.lineage")
        return { ok: true, data: await rangeLineage(f.request, f.read) };
      if (name === "theory.search")
        return { ok: true, data: theory.search(input) };
      if (name === "theory.lookup")
        return {
          ok: true,
          data: theory.lookup(operations["theory.lookup"].parse(input).topic),
        };
      return { ok: false, code: "KNOWLEDGE_UNAVAILABLE", message: "fixture" };
    },
    new AbortController().signal,
    async (_, init) => {
      payload = String(init?.body);
      return Response.json({
        choices: [{ message: { content: "该档案路径已核实。" } }],
      });
    },
  );
  assert.equal(names.filter((n) => n === "range.lineage").length, 1);
  assert.match(payload, /prefetchedLineage/);
  assert.match(payload, /own-action/);
  assert.match(payload, /range_lineage/);
});

test("shared research service exposes the typed read only operation and respects its permission", async () => {
  const { researchService } = await import("../../runtime/research/service.ts");
  const f = fixture();
  const studies = {
    hasArchive: async () => true,
    research: async (id: string, path: StudyNode["path"], seat: 0 | 1) => {
      const d = await f.read(id, path, seat);
      return {
        node: d.observation,
        report: d.report,
        meta: {
          scope: "complete-tree",
          mode: "equilibrium",
          strategyEncoding: "raw-average-fp32",
          units: {
            amount: "cbb",
            ev: "display-bb",
            quality: "centred-bb",
            frequency: "fraction",
            equity: "fraction",
          },
          provenance: { nodes: 5 },
        },
        rootPotBb: 2,
      };
    },
  } as unknown as import("../../runtime/analysis/offline-study.ts").OfflineStudies;
  let permitted = true;
  const service = researchService(studies, () => permitted);
  try {
    const start = performance.now();
    const v = await service.call("range.lineage", f.request, false);
    assert.ok(v.ok);
    assert.equal(f.reads(), 4);
    console.log(
      "synthetic-service: 4 archive reads;",
      Buffer.byteLength(JSON.stringify(v.data)),
      "response bytes;",
      (performance.now() - start).toFixed(2),
      "ms",
    );
    permitted = false;
    assert.equal(
      (await service.call("range.lineage", f.request, false)).ok,
      false,
    );
  } finally {
    await service.close();
  }
});
