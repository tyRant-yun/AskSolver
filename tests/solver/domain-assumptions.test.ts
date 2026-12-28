import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { researchTrace } from "../../contracts/research-agent.ts";
import { hash } from "../../runtime/store.ts";
import { domainAssumptions } from "../../contracts/research-assumptions.ts";
import {
  describeDomainModel,
  domainModelInstructions,
} from "../../runtime/research/domain-assumptions.ts";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { tutor } from "../../runtime/research/tutor.ts";
import {
  bbNode,
  bbCombo,
  domainCases,
  type DomainCase,
  runDomainCase,
  riverSummary,
} from "./domain-evaluation.ts";
import { publicCases05 } from "./domain-public-05.ts";
import catalog from "./fixtures/public-05/index.json" with { type: "json" };

const reply = (message: unknown) => Response.json({ choices: [{ message }] });
const model = {
  provider: "openai" as const,
  model: "fixture-not-a-live-model",
  key: "not-a-real-credential",
};

test("known and unknown metadata has separate scope, lock and convergence semantics", () => {
  const unknown = describeDomainModel(
    { scope: "complete-tree", mode: "equilibrium" },
    null,
  );
  assert.equal(
    domainAssumptions.parse(unknown).actionSpace,
    "recorded-actions-only",
  );
  assert.equal(unknown.completeActionMenu, "not-in-current-receipt");
  assert.equal(unknown.preflopRangeProvenance, "not-verified");
  assert.equal(unknown.rake, "not-verified");
  assert.equal(unknown.nodeLock, "not-reported");
  assert.deepEqual(unknown.precision, {
    scoreBasis: "unknown",
    archiveAudited: null,
    targetMet: null,
    lockQuality: "not-reported",
  });
  const training = describeDomainModel(
    { scope: "complete-tree", mode: "equilibrium" },
    { scoreSource: "training", audited: true, targetMet: false },
  );
  assert.equal(training.precision.scoreBasis, "training");
  assert.equal(training.precision.archiveAudited, true);
  assert.equal(training.precision.targetMet, false);
  const locked = describeDomainModel(
    {
      scope: "complete-subtree",
      mode: "response",
      nodeLock: {
        mode: "response",
        targets: [],
        restricted: { halfNashConvPctPot: 0.1 },
        unlocked: { halfNashConvPctPot: 1.1 },
      },
    },
    null,
  );
  assert.equal(locked.nodeLock, "reported");
  assert.equal(locked.analysisMode, "response");
  assert.equal(locked.precision.lockQuality, "restricted-and-unlocked");
  assert.equal(locked.precision.scoreBasis, "unknown");
});

test("domain contract reaches shared semantic tools and current view, not just system prompts", async () => {
  const { studyId, path } = bbNode;
  const studies = {
    hasArchive: async () => true,
    research: async () => ({
      node: bbNode,
      meta: {
        scope: "complete-subtree",
        mode: "fixed-policy",
        units: {},
        provenance: {},
      },
      // Real archive readers require a live row to carry finite EV and a
      // nonblocked identity. This stub derives fixed-policy EV from the
      // published action values instead of pretending the summary was a raw row.
      report: {
        rows: [
          {
            ...bbCombo,
            blocked: false,
            ev: bbCombo.strategy.reduce(
              (sum, f, i) => sum + f * bbCombo.actionEv[i],
              0,
            ),
          },
        ],
      },
    }),
  } as unknown as OfflineStudies;
  const service = researchService(studies, () => true);
  try {
    const n = await service.call("node.inspect", { studyId, path }, false);
    assert.ok(n.ok);
    const node = n.data as { assumptions: unknown };
    assert.equal(
      domainAssumptions.parse(node.assumptions).analysisMode,
      "fixed-policy",
    );
    const current = await service.call("view.current", {}, false, {
      focus: { studyId, path, seat: 0, panel: "strategy", combo: "7s7h" },
      show: async () => ({ status: "shown", panel: "strategy" }),
    });
    assert.ok(current.ok);
    const data = current.data as {
      facts: { assumptions: unknown };
      node: { assumptions: unknown };
    };
    assert.deepEqual(data.facts.assumptions, node.assumptions);
    assert.deepEqual(data.node.assumptions, node.assumptions);
  } finally {
    await service.close();
  }
});

test("ordinary Agent and post-solve summary receive same domain constraint; tutor receives it too", async () => {
  for (const c of [domainCases[0], domainCases[3]]) {
    const requests: string[] = [];
    const r = await runDomainCase(c, model, async (_, init) => {
      requests.push(String(init?.body));
      return reply({ content: "脚本化回放，不评价模型回答质量。" });
    });
    assert.equal(requests.length, 1);
    const body = JSON.parse(requests[0]);
    const system = body.messages[0].content;
    assert.equal(system.split(domainModelInstructions).length, 2);
    assert.match(system, /未建的动作不能比较 EV/);
    const user = JSON.parse(body.messages.at(-1).content);
    assert.ok(JSON.stringify(user.evidence).includes("recorded-actions-only"));
    if (c.id === "river-lock") {
      assert.equal(body.tools, undefined);
      assert.match(user.evidence.verified, /55.433%.*53.529%/);
      assert.equal(user.evidence.assumptions.nodeLock, "reported");
    } else assert.ok(Array.isArray(body.tools));
    assert.equal(r.semanticGrade, "not-graded");
  }
  const facts = {
    board: bbNode.board,
    actor: 0 as const,
    potBb: bbNode.potBb,
    actions: bbNode.actions,
    frequencies: bbNode.frequencies,
    quality: "fixture",
    line: [],
    assumptions: bbNode.assumptions,
  };
  const calls: string[] = [];
  const knowledge = theoryRepository();
  const ask = tutor(
    async () => ({ facts }),
    () => true,
    async (_, init) => {
      calls.push(String(init?.body));
      return reply({ content: "fixture" });
    },
    async (name, input) => ({
      ok: true,
      data:
        name === "theory.lookup"
          ? knowledge.lookup("mixing")
          : knowledge.search(input),
    }),
  );
  const focus = {
    studyId: bbNode.studyId,
    path: [],
    seat: 0,
    panel: "strategy",
  };
  assert.equal((await ask({ focus }, new AbortController().signal)).ok, true);
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await ask(
        { focus, question: "这里最优吗", ...model },
        new AbortController().signal,
      )
    ).ok,
    true,
  );
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0]);
  assert.ok(body.messages[0].content.includes(domainModelInstructions));
  assert.deepEqual(
    JSON.parse(body.messages[1].content).facts.assumptions,
    bbNode.assumptions,
  );
  knowledge.close();
});

test("published BB77 and river-lock fixtures preserve numerical evidence and distinctions", () => {
  const bb = readFileSync("docs/examples/bb-77.md", "utf8");
  assert.match(bb, /Riverline v0\.2\.0 CPU/);
  const rows = [
    ...bb.matchAll(
      /\| (?:下注|过牌) [^|]*\| ([\d.]+)% \| ([\d.]+)% \| ([\d.]+) \|/g,
    ),
  ];
  assert.equal(rows.length, 3);
  for (const [i, row] of rows.entries()) {
    assert.equal((bbNode.frequencies[i] * 100).toFixed(3), row[1]);
    assert.equal((bbCombo.strategy[i] * 100).toFixed(3), row[2]);
    assert.equal(bbCombo.actionEv[i], Number(row[3]));
  }
  for (const n of ["92.170%", "40.143%", "3.965552", "3.961818", "1.961946813"])
    assert.ok(bb.includes(n));
  assert.ok(
    Math.abs(bbCombo.actionEv[0] - bbCombo.actionEv[1] - 0.003734) < 1e-8,
  );
  const river = readFileSync("docs/examples/river-lock.md", "utf8");
  assert.match(river, /Riverline v0\.2\.0 CPU/);
  for (const n of ["45.433%", "55.433%", "53.529%", "0.11622%", "11.97088%"]) {
    assert.ok(river.includes(n));
    assert.ok(riverSummary.verified.includes(n));
  }
  assert.equal(bbNode.actions.includes("bet-to:1125"), false);
});

test("0.5.0 public replays use the indexed candidate files, quality and lock weights", () => {
  assert.equal(catalog.version, "0.5.0");
  assert.deepEqual(catalog.row, [
    "combo",
    "reach",
    "jointMass",
    "eq",
    "ev",
    "strategy",
    "actionEv",
  ]);
  const river = catalog.cases["river-lock"];
  for (const [name, entry] of [
    ["bb77-root", catalog.cases.bb77.paths.root],
    ["river-lock-root", river.paths.root],
    ["river-lock-bet", river.paths.bet],
  ] as const) {
    const raw = readFileSync(`tests/solver/fixtures/public-05/${name}.json`);
    assert.equal(hash(raw), entry.sha256);
    const sample = JSON.parse(raw.toString());
    assert.deepEqual(sample.path, entry.path);
    assert.equal(
      sample.original.studyId,
      catalog.cases[name === "bb77-root" ? "bb77" : "river-lock"]
        .manifestSha256,
    );
    if (name !== "bb77-root")
      assert.equal(sample.locked.studyId, river.lock.studyId);
  }
  const {
    node,
    facts: { combo },
  } = publicCases05[0].evidence;
  assert.notEqual(node.studyId, bbNode.studyId);
  assert.deepEqual(node.actions, ["check", "bet-to:563", "bet-to:1688"]);
  assert.deepEqual(node.assumptions.precision, {
    scoreBasis: "training",
    archiveAudited: false,
    targetMet: true,
    lockQuality: "not-reported",
  });
  assert.equal(node.assessment.halfCbb, 2.112831747);
  assert.equal(node.assessment.targetCbb, 2.25);
  assert.equal((node.frequencies[1] * 100).toFixed(4), "40.1683");
  assert.equal((combo.strategy[1] * 100).toFixed(4), "92.4168");
  assert.equal(combo.actionEv[1].toFixed(6), "3.966845");
  assert.equal(combo.actionEv[2].toFixed(6), "3.962031");
  assert.equal((combo.actionEv[1] - combo.actionEv[2]).toFixed(5), "0.00481");
  const { verified } = publicCases05[1].evidence;
  assert.deepEqual(river.paths.bet.path, river.lock.plan.path);
  assert.equal(verified.action, "bet-to:1500");
  assert.equal((verified.ipFoldBefore * 100).toFixed(3), "45.433");
  assert.equal((verified.ipFoldTarget * 100).toFixed(3), "55.433");
  assert.equal((verified.ipFoldOnReference * 100).toFixed(3), "55.433");
  assert.equal((verified.ipFoldOnNewReach * 100).toFixed(3), "53.529");
  assert.equal(verified.oopRootEvDeltaBb.toFixed(6), "0.455895");
  assert.equal(verified.restrictedPctPot.toFixed(5), "0.11622");
  assert.equal(verified.unlockedPctPot.toFixed(5), "11.97088");
});

const known = { studyId: bbNode.studyId, path: [] };
const compare = { ...known, otherStudyId: "e".repeat(64), otherPath: [] };
const episodes = {
  "bb77-mixing": ["combo.inspect", { ...known, seat: 0, combo: "7s7h" }, "ok"],
  "missing-size": ["node.inspect", known, "ok"],
  "range-counterfactual": ["node.compare", compare, "INCOMPARABLE"],
  "river-lock": null,
  "unknown-quality": ["node.inspect", known, "ok"],
  "missing-combo": [
    "combo.inspect",
    { ...known, seat: 0, combo: "6s6h" },
    "COMBO_NOT_FOUND",
  ],
  "bb77-mixing-v05": [
    "combo.inspect",
    {
      studyId: publicCases05[0].evidence.node.studyId,
      path: [],
      seat: 0,
      combo: "7s7h",
    },
    "ok",
  ],
  "river-lock-v05": null,
} as const;

// Assert outside the mock transport: the agent can recover from a thrown
// fetch error, including an assertion thrown inside a scripted response.
async function replay(
  c: DomainCase,
  episode: (typeof episodes)[keyof typeof episodes],
) {
  const requests: string[] = [];
  const result = await runDomainCase(c, model, async (_, init) => {
    requests.push(String(init?.body));
    if (requests.length === 1 && episode)
      return reply({
        tool_calls: [
          {
            type: "function",
            id: "lookup",
            function: {
              name: episode[0].replace(".", "_"),
              arguments: JSON.stringify(episode[1]),
            },
          },
        ],
      });
    return reply({ content: "脚本化结果；语义尚未打分。" });
  });
  assert.equal(requests.length, episode ? 2 : 1, c.id);
  assert.equal(result.semanticGrade, "not-graded");
  assert.match(result.answer, /脚本化结果/);
  const first = JSON.parse(requests[0]);
  const events = researchTrace.parse(
    JSON.parse(JSON.stringify(result.trace)),
  ).events;
  const core = events.filter((e) => !e.operation.startsWith("theory."));
  assert.equal(core.length, episode ? 1 : 0, c.id);
  const knowledge = events.filter((e) => e.operation.startsWith("theory."));
  if (c.id === "bb77-mixing") assert.ok(knowledge.length);
  assert.ok(
    knowledge.every((e) => e.status === "ok" && !!e.knowledgeRefs?.length),
  );
  if (!episode) {
    assert.equal(first.tools, undefined);
    assert.deepEqual(
      JSON.parse(first.messages.at(-1).content).evidence,
      c.evidence,
    );
    return;
  }
  const tools = first.tools.map(
    (t: { function: { name: string } }) => t.function.name,
  );
  assert.ok(tools.includes(episode[0].replace(".", "_")));
  assert.equal(tools.includes("study_list"), c.id === "range-counterfactual");
  assert.ok(
    !tools.includes("solve_preview") && !tools.includes("constraint_preview"),
  );
  const tool = JSON.parse(requests[1]).messages.at(-1);
  assert.equal(tool.tool_call_id, "lookup");
  return { event: core[0], response: JSON.parse(tool.content) };
}

for (const c of domainCases) {
  test(`offline domain replay: ${c.id}`, async () => {
    const episode = episodes[c.id];
    const observed = await replay(c, episode);
    if (!episode) return;
    assert.ok(observed);
    const { event, response } = observed;
    const [operation, input, expected] = episode;
    assert.equal(event.operation, operation);
    assert.equal(response.ok, expected === "ok");
    if (expected !== "ok") {
      assert.equal(response.code, expected);
      assert.equal(event.status, "error");
      assert.equal(event.code, expected);
      assert.deepEqual(event.references, []);
      assert.equal(event.receiptSha256, undefined);
      return;
    }
    assert.equal(event.status, "ok");
    assert.deepEqual(event.references, [input]);
    assert.ok("node" in c.evidence);
    const { node, facts } = c.evidence;
    if (operation === "combo.inspect") {
      assert.ok("combo" in facts);
      assert.equal(event.receiptSha256, hash(facts.combo));
      assert.deepEqual(response.data.strategy, facts.combo.strategy);
      assert.deepEqual(response.data.actionEv, facts.combo.actionEv);
    } else {
      assert.equal(event.receiptSha256, hash(node));
    }
    const data =
      operation === "combo.inspect" ? response.data.node : response.data;
    assert.deepEqual(data.actions, node.actions);
    assert.deepEqual(data.frequencies, node.frequencies);
    assert.deepEqual(data.assumptions, node.assumptions);
    if (c.id === "unknown-quality") {
      assert.equal(data.assessment, null);
      assert.equal(data.assumptions.precision.scoreBasis, "unknown");
    }
  });
}

test("the same comparison under current-study access is denied before fixture dispatch", async () => {
  const observed = await replay(
    domainCases[0],
    episodes["range-counterfactual"],
  );
  assert.ok(observed);
  const { event, response } = observed;
  assert.equal(response.ok, false);
  assert.equal(response.code, "INFORMATION_RESTRICTED");
  assert.equal(event.operation, "node.compare");
  assert.equal(event.status, "denied");
  assert.equal(event.code, response.code);
  assert.deepEqual(event.references, []);
  assert.equal(event.receiptSha256, undefined);
});
