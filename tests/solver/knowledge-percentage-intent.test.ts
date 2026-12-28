import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  knowledgeRoute,
  knowledgeContext,
} from "../../runtime/research/knowledge-context.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { askAgent } from "../../contracts/research-agent.ts";
import { tutor } from "../../runtime/research/tutor.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import type { TheoryTopic } from "../../contracts/research-knowledge.ts";
type Context = Parameters<typeof knowledgeRoute>[1];
const sizing = {
  focus: { panel: "strategy" },
  history: [{ question: "为什么选择75%底池的下注尺度？" }],
} as const;
const frequency = {
  focus: { panel: "strategy" },
  history: [{ question: "为什么这个组合小注频率75%？" }],
} as const;
const subjects = (q: string, ctx?: Context) => {
  const r = knowledgeRoute(q, ctx);
  return r.kind === "skip" ? r.reason : r.topics;
};
test("same numeric percentage with distinct units; continuity through 99/100/101 and English/Chinese", () => {
  for (const n of [99, 100, 101]) {
    assert.deepEqual(subjects("如果换成" + n + "%底池呢？", sizing), [
      "sizing",
    ]);
    assert.deepEqual(
      subjects("如果换成" + n + "%底池，新的EV是多少？", sizing),
      ["sizing", "ev"],
    );
    assert.deepEqual(
      subjects("What if we bet " + n + "% of the pot?", frequency),
      ["sizing"],
    );
    assert.deepEqual(subjects("如果这个组合" + n + "%都选小注呢？", sizing), [
      "mixing",
      "ev",
    ]);
    assert.deepEqual(
      subjects("What if this combo bets small " + n + "% of the time?", sizing),
      ["mixing", "ev"],
    );
  }
  assert.deepEqual(subjects("如果把对手总体弃牌率增加10个百分点呢？", sizing), [
    "node-lock",
    "ev",
  ]);
  assert.deepEqual(
    subjects(
      "What if we increase aggregate fold rate by 10 percentage points?",
      sizing,
    ),
    ["node-lock", "ev"],
  );
  assert.deepEqual(subjects("如果这个组合下注频率增加10pp呢？", sizing), [
    "mixing",
    "ev",
  ]);
  assert.deepEqual(subjects("如果换成100％底池，但大注频率如何？", frequency), [
    "sizing",
  ]);
  assert.deepEqual(
    subjects("如何区分下注尺度100%和行动频率100%？", frequency),
    ["sizing", "mixing"],
  );
});
test("passive action percentages are explicit, and a lock target is not a bet size", () => {
  const lock = "河牌 Node Lock，IP 的 AKo 全部12个组合各100%弃牌、0%跟注，其余自由重算";
  for (const q of [
    "如果" + lock + "呢？",
    "如果" + lock + "，30轮、目标1%底池呢？",
    "如果" + lock + "，30轮、目标0.5%根底池呢？",
    "查知识库，" + lock + "，30轮、目标1%底池",
  ]) {
    assert.deepEqual(subjects(q, sizing), ["node-lock", "ev"], q);
    assert.equal(knowledgeContext(q).clarification, undefined);
  }
  const request = lock + "，30轮、目标误差为河牌窗口起始底池的1%。沿当前行动线翻牌下注跟注，2c双过，3d河牌OOP下注12.33bb后只锁此处IP。配对实验从河牌OOP先动时开始，两组均重新求解，观察河牌起点和当前IP节点，请做预检并生成待确认卡。";
  assert.equal(knowledgeContext(request).clarification, undefined);
  assert.match(knowledgeContext(request + "另外改成35%").clarification ?? "", /35%/);
  assert.deepEqual(subjects("如果这个组合 60％ 弃牌、40% 跟注呢？"), ["mixing", "ev"]);
  assert.equal(subjects("如果这个组合100%下注呢？"), "ambiguous-unit");
  assert.equal(subjects("如果这个组合100%加注呢？"), "ambiguous-unit");
  assert.equal(subjects("如果改成50%跟注金额呢？"), "ambiguous-unit");
  assert.equal(
    subjects("那50%呢？", {
      history: [{ question: lock + "，30轮、目标1%底池" }],
    }),
    "ambiguous-unit",
  );
});

test("a named action never supplies the denominator of a second bare percentage", () => {
  const lock = "河牌 Node Lock，IP 的 AKo 全部12个组合各100%弃牌，其余自由重算，30轮";
  for (const q of [lock + "、目标1%", "如果" + lock + "、目标1%呢？"]) {
    const answer = knowledgeContext(q, sizing).clarification ?? "";
    assert.match(answer, /目标.*1%.*根底池/);
    assert.doesNotMatch(answer, /下注金额|弃牌|100%/);
  }
  for (const q of [
    "如果" + lock + "、目标1%底池，另一项改成35%呢？",
    "如果改成35%，再让这个组合100%弃牌呢？",
    "查知识库，100%弃牌，再改成35%",
    "那100%弃牌、35%呢？",
  ]) {
    assert.equal(subjects(q, frequency), "ambiguous-unit", q);
    assert.match(knowledgeContext(q, frequency).clarification ?? "", /35%/);
  }
});
test("unqualified percentage follows last clear denominator across conversational turns, but never crosses explicit selection or changed study", () => {
  for (const n of [99, 100, 101]) {
    assert.deepEqual(subjects("如果换成" + n + "%呢？", sizing), ["sizing"]);
    assert.deepEqual(subjects("那" + n + "%呢？", frequency), ["mixing", "ev"]);
  }
  const chain = {
    ...sizing,
    history: [
      ...sizing.history,
      { question: "如果换成99%呢？" },
      { question: "那为什么？" },
    ],
  };
  assert.deepEqual(subjects("如果换成100%呢？", chain), ["sizing"]);
  assert.deepEqual(subjects("如果这个组合100%都选小注呢？", chain), [
    "mixing",
    "ev",
  ]);
  assert.deepEqual(
    subjects("如果换成101%呢？", {
      ...chain,
      history: [...chain.history, { question: "如果这个组合100%都选小注呢？" }],
    }),
    ["mixing", "ev"],
  );
  assert.equal(
    subjects("如果换成100%呢？", { ...sizing, selection: { combo: "6s6h" } }),
    "ambiguous-unit",
  );
  assert.equal(
    subjects("如果换成100%呢？", {
      focus: { panel: "strategy", studyId: "b".repeat(64), path: [1], seat: 0 },
      history: [
        {
          question: sizing.history[0].question,
          context:
            '最后定位 {"studyId":"' + "a".repeat(64) + '","path":[],"seat":0}',
        },
      ],
    }),
    "ambiguous-unit",
  );
  assert.equal(
    subjects("如果换成100%呢？", {
      focus: { panel: "strategy" },
      history: [{ question: "现在帮我查看别的研究。" }],
    }),
    "ambiguous-unit",
  );
  assert.equal(
    subjects("What if we change to 100%?", { focus: { panel: "strategy" } }),
    "ambiguous-unit",
  );
  assert.equal(
    subjects("如果换成100%呢？", {
      focus: { panel: "strategy" },
      history: [{ question: "小注33%，大注75%" }],
    }),
    "ambiguous-unit",
  );
  // Explicit clarification on the new position must work despite stale history.
  assert.deepEqual(
    subjects("如果换成100%底池呢？", {
      ...frequency,
      selection: { combo: "6s6h" },
    }),
    ["sizing"],
  );
});
test("simple reads and explicit refusal do not trigger teaching lookups; ambiguous change asks directly without model or theory request", async () => {
  for (const q of [
    "100%底池的EV是多少？",
    "显示100%底池尺寸",
    "只给100%底池的数字",
    "不要查知识库，如果换成100%底池呢？",
  ]) {
    assert.equal(knowledgeRoute(q, sizing).kind, "skip", q);
    await knowledgeContext(q, sizing).prefetch(async () => {
      throw Error("unexpected retrieval");
    });
  }
  const q = askAgent.parse({
    turn: randomUUID(),
    config: { provider: "openai", model: "scripted", key: "not-a-real-key" },
    focus: null,
    history: [],
    question: "如果换成100%呢？",
  });
  let model = 0,
    tools = 0;
  const answer = await runAgent(
    q,
    {},
    async () => {
      tools++;
      throw Error("unexpected retrieval");
    },
    new AbortController().signal,
    async () => {
      model++;
      throw Error("unexpected provider");
    },
  );
  assert.match(answer, /明确分母/);
  const target = await runAgent(
    {
      ...q,
      question: "如果河牌 Node Lock，IP 的 AKo 全部12个组合各100%弃牌，其余自由重算，30轮、目标1%呢？",
    },
    {},
    async () => {
      tools++;
      throw Error("unexpected retrieval");
    },
    new AbortController().signal,
    async () => {
      model++;
      throw Error("unexpected provider");
    },
  );
  assert.match(target, /目标.*1%.*根底池/);
  assert.equal(model, 0);
  assert.equal(tools, 0);
  const ask = tutor(
    async () => ({
      facts: {
        board: ["Qs", "8h", "4d"],
        actor: 0,
        potBb: 22.5,
        actions: ["check"],
        frequencies: [1],
        quality: "fixture",
        line: [],
      },
    }),
    () => true,
    async () => {
      model++;
      throw Error("unexpected provider");
    },
    async () => {
      tools++;
      throw Error("unexpected retrieval");
    },
  );
  const result = await ask(
    {
      focus: { studyId: "7".repeat(64), path: [], seat: 0, panel: "strategy" },
      question: q.question,
      ...q.config,
    },
    new AbortController().signal,
  );
  assert.ok(result.ok && "answer" in result);
  assert.match(result.answer ?? "", /明确分母/);
  assert.equal(model, 0);
  assert.equal(tools, 0);
});
test("ambiguous suit comparisons ask about the two possible readings without guessing", () => {
  const q = "我把红桃7换成梅花7，大注怎么就从5%多变成28%了？";
  assert.match(knowledgeContext(q, {focus: sizing.focus}).clarification ?? "", /换花色.*次数.*金额/);
  assert.equal(knowledgeContext(q.replace("大注", "大注频率"), sizing).clarification, undefined);
});
test("actual current SQLite prefetch sends amount, policy and percentage-point requests to the appropriate teaching entries", async () => {
  const repo = theoryRepository();
  try {
    for (const [question, expected] of [
      ["如果换成100%底池呢？", "sizing"],
      ["如果这个组合100%都选小注呢？", "mixed-support"],
      ["如果整体弃牌率加10个百分点呢？", "percent-denominator"],
    ]) {
      const c = knowledgeContext(question, sizing);
      await c.prefetch(async (name, input) => ({
        ok: true,
        data:
          name === "theory.lookup"
            ? repo.lookup((input as { topic: TheoryTopic }).topic)
            : repo.search(input),
      }));
      const refs = c.payload()?.references ?? [];
      assert.ok(
        refs.some(
          (r) =>
            r.id === expected ||
            (expected === "sizing" && r.topic === "sizing"),
        ),
        question + ": " + refs.map((r) => r.id),
      );
      if (expected === "sizing")
        assert.ok(!refs.some((r) => r.id === "mixed-support"));
    }
  } finally {
    repo.close();
  }
});
