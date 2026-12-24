import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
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
  runDomainCase,
  riverSummary,
} from "./domain-evaluation.ts";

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
      report: { rows: [{...bbCombo, blocked:false,
        ev: bbCombo.strategy.reduce((sum, f, i) => sum + f * bbCombo.actionEv[i], 0),
      }] },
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
    let requests = 0;
    const r = await runDomainCase(c, model, async (_, init) => {
      requests++;
      const body = JSON.parse(String(init?.body));
      const system = body.messages[0].content;
      assert.equal(system.split(domainModelInstructions).length, 2);
      assert.match(system, /未建的动作不能比较 EV/);
      const user = JSON.parse(body.messages.at(-1).content);
      assert.ok(
        JSON.stringify(user.evidence).includes("recorded-actions-only"),
      );
      if (c.id === "river-lock") {
        assert.equal(body.tools, undefined);
        assert.match(user.evidence.verified, /55.433%.*53.529%/);
        assert.equal(user.evidence.assumptions.nodeLock, "reported");
      } else assert.ok(Array.isArray(body.tools));
      return reply({ content: "脚本化回放，不评价模型回答质量。" });
    });
    assert.equal(requests, 1);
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
  let calls = 0;
  const knowledge = theoryRepository();
  const ask = tutor(
    async () => ({ facts }),
    () => true,
    async (_, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.ok(body.messages[0].content.includes(domainModelInstructions));
      assert.deepEqual(
        JSON.parse(body.messages[1].content).facts.assumptions,
        bbNode.assumptions,
      );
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
  assert.equal(calls, 0);
  assert.equal(
    (
      await ask(
        { focus, question: "这里最优吗", ...model },
        new AbortController().signal,
      )
    ).ok,
    true,
  );
  assert.equal(calls, 1);
  knowledge.close();
});

test("published BB77 and river-lock fixtures preserve numerical evidence and distinctions", () => {
  const bb = readFileSync("docs/examples/bb-77.md", "utf8");
  for (const n of ["92.170%", "40.143%", "3.965552", "3.961818", "1.961946813"])
    assert.ok(bb.includes(n));
  assert.ok(
    Math.abs(bbCombo.actionEv[0] - bbCombo.actionEv[1] - 0.003734) < 1e-8,
  );
  const river = readFileSync("docs/examples/river-lock.md", "utf8");
  for (const n of ["45.433%", "55.433%", "53.529%", "0.11622%", "11.97088%"]) {
    assert.ok(river.includes(n));
    assert.ok(riverSummary.verified.includes(n));
  }
  assert.equal(bbNode.actions.includes("bet-to:1125"), false);
});

test("six case deterministic trials exercise allowed lookup and missing-evidence paths without live model access", async () => {
  const known = { studyId: bbNode.studyId, path: [] };
  const episodes = [
    ["combo.inspect", { ...known, seat: 0, combo: "7s7h" }, true],
    ["node.inspect", known, true],
    [
      "node.compare",
      { ...known, otherStudyId: "e".repeat(64), otherPath: [] },
      false,
    ],
    null,
    ["node.inspect", known, true],
    ["combo.inspect", { ...known, seat: 0, combo: "6s6h" }, false],
  ] as const;
  for (const [i, c] of domainCases.entries()) {
    const episode = episodes[i];
    let turns = 0;
    const result = await runDomainCase(c, model, async (_, init) => {
      const messages = JSON.parse(String(init?.body)).messages;
      if (++turns === 1 && episode)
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
      if (episode) {
        const r = JSON.parse(messages.at(-1).content);
        assert.equal(r.ok, episode[2]);
        if (!r.ok)
          assert.ok(["COMBO_NOT_FOUND", "INCOMPARABLE"].includes(r.code));
        else if (c.id === "unknown-quality")
          assert.equal(r.data.assumptions.precision.scoreBasis, "unknown");
      }
      return reply({ content: "脚本化结果；语义尚未打分。" });
    });
    assert.equal(result.semanticGrade, "not-graded");
    const coreEvents = result.trace.events.filter(
      (e) => !e.operation.startsWith("theory."),
    );
    assert.equal(coreEvents.length, episode ? 1 : 0);
    assert.ok(
      result.trace.events
        .filter((e) => e.operation.startsWith("theory."))
        .every((e) => e.status === "ok" && !!e.knowledgeRefs?.length),
    );
    if (episode)
      assert.equal(coreEvents[0].status, episode[2] ? "ok" : "error");
  }
});
