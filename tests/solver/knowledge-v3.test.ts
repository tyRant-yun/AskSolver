import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  knowledgeSeed,
  historicalKnowledge,
} from "../../runtime/research/knowledge-seed.ts";
import {
  knowledgeRoute,
  knowledgeContext,
} from "../../runtime/research/knowledge-context.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { bindEvidence } from "../../runtime/research/evidence.ts";
import { domainModelInstructions } from "../../runtime/research/domain-assumptions.ts";
import {
  knowledgeChapter,
  knowledgeSearch,
  theoryTopic,
} from "../../contracts/research-knowledge.ts";
import type { TheoryTopic } from "../../contracts/research-knowledge.ts";

test("44 reviewed entries cover all seven chapters, every historic ID and legacy topic; historical case IDs resolve only to pinned public source mappings", () => {
  const registry = JSON.parse(
    readFileSync("docs/research/poker-study-cases.v1.json", "utf8"),
  );
  assert.equal(knowledgeSeed.length, 44);
  assert.equal(new Set(knowledgeSeed.map((e) => e.id)).size, 44);
  assert.deepEqual(
    knowledgeChapter.options.map(
      (ch) => knowledgeSeed.filter((e) => e.details?.chapter === ch).length,
    ),
    [5, 7, 6, 8, 6, 5, 7],
  );
  const ids = new Set(knowledgeSeed.map((e) => e.id));
  for (const old of historicalKnowledge)
    assert.ok(old.entries.every((e) => ids.has(e.id)));
  assert.ok(
    theoryTopic.options.every(
      (topic) => knowledgeSeed.find((e) => e.id === topic)?.topic === topic,
    ),
  );
  const registeredMissing = new Set(
    registry.fixtureBacklog
      .filter((e: { status: string }) => e.status === "needed")
      .map((e: { id: string }) => e.id),
  );
  assert.equal(registeredMissing.size, 4);
  for (const e of knowledgeSeed) {
    const d = e.details!;
    assert.ok(d && d.titleEn && d.counterexample && d.citations.length);
    assert.ok([...e.related, ...d.requires].every((id) => ids.has(id)));
    assert.ok(
      d.citations.some(
        (c) => c.url === e.source.url && c.version === e.source.version,
      ),
    );
    for (const ref of d.caseRefs) {
      const external = registry.sources.find(
        (s: { id: string }) => s.id === ref.registrySourceId,
      );
      const link = d.citations.find((c) => c.id === ref.sourceId);
      assert.ok(external && link?.kind === "historical-case");
      assert.equal(
        link.url,
        "https://github.com/tyRant-yun/AskSolver/blob/" +
          external.sourceCommit +
          "/" +
          external.path,
      );
      assert.ok(ref.status.endsWith("not-new-live"));
    }
    for (const pending of d.pendingCaseRefs)
      assert.ok(registeredMissing.has(pending));
  }
  assert.match(domainModelInstructions, /首句直接给出可核对的关键判断/);
});

test("chapter retrieval and automatic route: fourteen concrete question intents plus seven paraphrases, no solver facts claimed", async (t) => {
  const repo = theoryRepository();
  // Questions describe intended concepts rather than copying exact canonical titles.
  const cases = [
    ["A", "翻后为什么BB先行动却是进攻方？", "actor-order"],
    ["A", "为什么后手和SPR有关？", "pot-stack-spr"],
    ["B", "同一牌面两条行动线为何范围不一样？", "line-update"],
    ["B", "为什么相同百分比的范围组合数不同？", "combo-mass"],
    ["C", "面对下注跟注的盈亏平衡怎么计算？", "pot-odds"],
    ["C", "为什么同样权益但EV差很多？", "realization"],
    ["D", "为什么频率接近100%还算混合？", "mixed-support"],
    ["D", "CFR 的平均策略如何计算？", "cfr-average"],
    ["E", "未建的50%尺度能否直接估出EV？", "off-tree-sizing"],
    ["E", "后续出张如何影响两方权益？", "runout-transition"],
    [
      "F",
      "四次都弃牌能否确定对手习惯？小样本置信区间如何看？",
      "rate-uncertainty",
    ],
    ["F", "对手每次弃牌究竟多少次机会才算？", "observed-opportunities"],
    ["G", "为什么相同锁定目标在新权重下不是原频率？", "lock-reference-weight"],
    ["G", "零偏差对照怎么排除重算漂移？", "controlled-lock"],
  ] as const;
  const paraphrases = [
    ["A", "单挑跟多人桌的翻后位置有何不同？", "actor-order"],
    ["B", "对手跟注之后我的到达权重会改变吗？", "line-update"],
    ["C", "怎么比较跟注赔率和均衡防守频率的分母？", "pot-odds"],
    ["D", "频率简化为纯策略如何检验仍不被剥削？", "local-policy-change"],
    ["E", "公牌下一张怎么核对合法牌的发牌概率？", "runout-transition"],
    ["F", "只有几次观察，能否就说对手长期过弃？", "profile-hypotheses"],
    ["G", "同窗重算的+0pp为什么不能当原档？", "controlled-lock"],
  ] as const;
  let correct = 0,
    routed = 0;
  try {
    for (const [chapter, question, id] of [...cases, ...paraphrases]) {
      const list = repo
        .search({ chapter, intent: question, limit: 3 })
        .results.map((e) => e.id);
      if (list.includes(id)) correct++;
      const c = knowledgeContext(question, { focus: { panel: "strategy" } });
      let queries = 0;
      await c.prefetch(async (name, input) => {
        queries++;
        const data =
          name === "theory.lookup"
            ? repo.lookup((input as { topic: TheoryTopic }).topic)
            : repo.search(input);
        bindEvidence(name, input, data);
        return { ok: true, data };
      });
      const refs = c.payload()?.references.map((e) => e.id) ?? [];
      if (refs.includes(id)) routed++;
      assert.ok(queries <= 3 && refs.length <= 3, question);
      t.diagnostic(
        question +
          " -> chapter [" +
          list.join(",") +
          "] / route [" +
          refs.join(",") +
          "] expected " +
          id,
      );
    }
    t.diagnostic(
      "Concept Recall@3 (fixed 21 prompts): chapter=" +
        correct +
        "/21; end-to-end prefetch=" +
        routed +
        "/21. No model grading.",
    );
    assert.ok(correct >= 20, "chapter recall=" + correct);
    assert.ok(routed >= 20, "route recall=" + routed);
  } finally {
    repo.close();
  }
});

test("strict aliases preserve case and ambiguity; no retrieval on simple reads/refusal; new selection never inherits previous query text", async () => {
  const repo = theoryRepository();
  try {
    const ids = (query: string) =>
      repo.search({ query, limit: 3 }).results.map((e) => e.id);
    assert.deepEqual(ids("BB"), ["actor-order"]);
    assert.deepEqual(ids("bb"), ["action-menu-units"]);
    assert.ok(
      ids("BR").includes("best-response-vs-lock") &&
        ids("BR").includes("nash-best-response"),
    );
    assert.ok(
      ids("MDF").includes("defense") && !ids("MDF").includes("pot-odds"),
    );
    assert.ok(
      ids("pot odds").includes("pot-odds") &&
        !ids("pot odds").includes("defense"),
    );
    assert.ok(ids("EV").includes("ev"));
    assert.ok(ids("EQ").includes("showdown-equity"));
    assert.ok(
      ids("反事实").includes("cfr-average") &&
        ids("反事实").includes("sensitivity-grid"),
    );
    assert.deepEqual(ids("no-result-z9-QZ"), []);
    assert.equal(
      knowledgeSearch.safeParse({ query: "EV", intent: "why" }).success,
      false,
    );
    for (const q of [
      "大注EV是多少？",
      "切换6s6h并展示",
      "只要数字，不解释",
      "不要查本地知识库，为什么？",
    ]) {
      assert.equal(
        knowledgeRoute(q, { focus: { panel: "strategy" } }).kind,
        "skip",
      );
      const c = knowledgeContext(q, { focus: { panel: "strategy" } });
      await c.prefetch(async () => {
        throw Error("unexpected retrieval");
      });
    }
    const inherited = knowledgeContext("那为什么？", {
      focus: { panel: "strategy" },
      history: [{ question: "上次节点的阻断效应为什么不同？" }],
    });
    const next = knowledgeContext("那为什么？", {
      focus: { panel: "strategy" },
      selection: { combo: "6s6h" },
      history: [{ question: "上次节点的阻断效应为什么不同？" }],
    });
    const calls: unknown[] = [];
    await inherited.prefetch(async (name, input) => ({
      ok: true,
      data:
        name === "theory.lookup"
          ? repo.lookup((input as { topic: TheoryTopic }).topic)
          : repo.search(input),
    }));
    await next.prefetch(async (name, input) => {
      calls.push(input);
      return {
        ok: true,
        data:
          name === "theory.lookup"
            ? repo.lookup((input as { topic: TheoryTopic }).topic)
            : repo.search(input),
      };
    });
    assert.ok(inherited.payload()?.references.some((e) => e.id === "blockers"));
    assert.ok(!JSON.stringify(calls).includes("上次节点的阻断效应"));
    assert.ok(!next.payload()?.references.some((e) => e.id === "blockers"));
    const changed = knowledgeContext("那为什么？", {
      focus: {
        panel: "strategy",
        studyId: "b".repeat(64),
        path: [1],
        seat: 0,
        combo: "6s6h",
      },
      history: [
        {
          question: "上次节点的阻断效应为什么不同？",
          context:
            '最后定位 {"studyId":"' +
            "a".repeat(64) +
            '","path":[],"seat":0,"combo":"7s7h"}',
        },
      ],
    });
    const changedCalls: unknown[] = [];
    await changed.prefetch(async (name, input) => {
      changedCalls.push(input);
      return {
        ok: true,
        data:
          name === "theory.lookup"
            ? repo.lookup((input as { topic: TheoryTopic }).topic)
            : repo.search(input),
      };
    });
    assert.ok(!JSON.stringify(changedCalls).includes("上次节点"));
    assert.ok(!changed.payload()?.references.some((e) => e.id === "blockers"));
  } finally {
    repo.close();
  }
});
