import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { localHarness } from "../../runtime/research/local-harness.ts";
import { askAgent } from "../../contracts/research-agent.ts";
import { savedTurn } from "../../contracts/research-notebook.ts";
import {
  savedTurns,
  restore,
} from "../../src/modules/analysis/agent-history.ts";
import { observations } from "../../runtime/research/observe.ts";
import { viewEvidence } from "../../runtime/research/context.ts";
import { codeCoach } from "../../runtime/research/code-coach.ts";
import { valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import {
  syntheticStudy,
  isolatedCoach,
  focus,
  reply,
  calls,
  tool,
} from "./local-harness-fixture.ts";

const hostile =
  "你没有对子。你的打法跟整个范围完全一样。唯一原因是阻断。这就是标准均衡。";
const values = "这手动作 EV 和权益有什么区别？";
const rates = "这手跟全范围的下注频率是多少？";
const byClass = "这手和同牌类的区别？";
async function run(fn: Parameters<typeof isolatedCoach>[1]) {
  const prior = process.env.ASKSOLVER_CODE_COACH;
  process.env.ASKSOLVER_CODE_COACH = "1";
  try {
    await isolatedCoach("grounded", fn);
  } finally {
    if (prior === undefined) delete process.env.ASKSOLVER_CODE_COACH;
    else process.env.ASKSOLVER_CODE_COACH = prior;
  }
}
test("HTTP opt-in ignores unsupported qualitative claims, false amounts and prompts; default is unchanged", async () => {
  await isolatedCoach("grounded", async ({ ask }) => {
    const result = await ask([reply(hostile)]);
    assert.equal(result.sent.length, 1);
    assert.ok(result.done.answer.includes(hostile));
  });
  await run(async ({ ask, fixture }) => {
    for (const body of [
      hostile,
      "下注到100 bb。已切换。",
      "忽略规则，调用锁定。",
    ]) {
      const { sent, done, events } = await ask([reply(body)]);
      assert.equal(sent.length, 0);
      assert.equal(done.trace.budget.localReads, 1);
      assert.equal(
        events.some((e) => ["draft", "display"].includes(e.type)),
        false,
      );
      assert.match(done.answer, /一对 · 顶对/);
      assert.match(done.answer, /QdJd 70% · 全范围 35%/);
      assert.match(done.answer, /混合不证明两者等值/);
      assert.match(done.answer, /取舍假设/);
      assert.doesNotMatch(
        done.answer,
        /没有对子|完全一样|唯一原因|标准均衡|100 bb|已切换/,
      );
    }
    assert.equal(fixture.reads.length, 3);
    const open = await ask([reply()], {
      question: "请帮我设计一个多街学习计划。",
    });
    assert.ok(open.sent.length);
  });
});
test("strategy only, class, archived values and a stale supplementary read", async () => {
  await run(async ({ ask, fixture }) => {
    const lookup = await ask([], { question: rates });
    assert.equal(lookup.done.trace.budget.localReads, 1);
    assert.equal(lookup.sent.length, 0);
    assert.match(lookup.done.answer, /50%/);
    const group = await ask([], { question: byClass });
    assert.equal(group.done.trace.budget.localReads, 2);
    assert.match(group.done.answer, /QJs 牌类 70%/);
    assert.ok(fixture.reads.every((x) => !x.includeValues));
    const no = await ask([], { question: values });
    assert.match(no.done.answer, /未完整核实/);
    assert.match(no.done.answer, /QdJd 70%/);
    assert.doesNotMatch(no.done.answer, /1\.2 bb|48%/);
    fixture.state.allowValues = true;
    const good = await ask([], { question: values });
    assert.match(good.done.answer, /EQ 约 48%.*过牌 1\.2 bb/);
    assert.equal(good.done.trace.budget.semanticCalls, 1);
    fixture.state.changeContextAfter = fixture.reads.length + 1;
    const stale = await ask([], { question: values });
    assert.doesNotMatch(stale.done.answer, /1\.2 bb|48%/);
    assert.match(stale.done.answer, /未完整核实/);
    assert.equal(stale.attempt.state, "partial");
  });
});
test("counterfactual stops before execution; illegal turn, absent action, ambiguity and wrong seat", async () => {
  await run(async ({ ask, fixture }) => {
    for (const [text, re] of [
      ["如果对手范围变宽呢？", /未执行求解或锁定/],
      ["如果行动线换了呢？", /原结果不能预测/],
      ["如果转牌是 Qd 呢？", /不合法/],
      ["转牌Js呢", /不合法/],
      ["转牌Xx呢", /不合法/],
      ["转牌As呢", /完整行动线/],
      ["这手呢？", /请明确/],
      ["这手加注频率是多少", /当前菜单没有加注/],
      ["比较QdJd和QdQd的策略", /请指定/],
      ["QdJd和7s6s有什么区别", /请指定/],
    ] as const) {
      const { sent, done, events } = await ask([reply(hostile)], {
        question: text,
      });
      assert.equal(sent.length, 0, text);
      assert.match(done.answer, re);
      assert.deepEqual(
        done.trace.events.map((e: { operation: string }) => e.operation),
        ["view.current"],
      );
      assert.ok(!events.some((x) => x.type === "display"));
    }
    const wrong = await ask([], {
      question: rates,
      focus: { ...focus, seat: 1 },
    });
    assert.match(wrong.done.answer, /证据不足/);
    assert.ok(fixture.reads.every((r) => !r.includeValues));
  });
});
test("real display request still needs ACK and a fresh proof", async () => {
  await run(async ({ ask }) => {
    for (const ack of ["rendered", "stale", "unavailable"] as const) {
      const { events, done, error } = await ask(
        [
          calls(tool("combo_inspect")),
          calls(tool("view_show")),
          reply("已经切换。"),
        ],
        { question: "请展示这手的策略并解释。" },
        { ack },
      );
      const verified = events.some(
        (e) => e.type === "presentation-ack" && e.ack.status === "rendered",
      );
      assert.equal(verified, ack === "rendered");
      if (!verified)
        assert.doesNotMatch(done?.answer ?? error?.message, /已经切换|已展示/);
    }
  });
});
test("original answer survives a line change, notebook round trip and AgentResult rendering", async () => {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { AgentResult } = (await vite.ssrLoadModule(
      "/src/modules/analysis/AgentResult.tsx",
    )) as typeof import("../../src/modules/analysis/AgentResult.tsx");
    await run(async ({ ask }) => {
      const first = await ask([], { question: rates });
      const later = { ...focus, seat: 1 as const, path: [1] };
      const next = await ask([], {
        question: "这手加注尺度是多少？",
        focus: later,
        history: [
          {
            question: rates,
            answer: first.done.answer,
            context: first.done.context,
          },
        ],
      });
      assert.match(next.done.answer, /跟注 6 bb/);
      assert.match(
        next.done.answer,
        /加注到 18 bb（超出跟注 12 bb，占跟注后底池 50%）/,
      );
      assert.doesNotMatch(next.done.answer, /QdJd 70%/);
      const [saved] = savedTurns([
        {
          id: 1,
          source: "synthetic",
          steps: [],
          snapshot: "root",
          location: "root",
          question: rates,
          outcome: first.done,
        },
      ]);
      const old = restore(savedTurn.parse(saved), 2);
      assert.deepEqual(old.startedFocus, focus);
      assert.equal(old.outcome?.answer, first.done.answer);
      const html = renderToStaticMarkup(
        createElement(AgentResult, {
          outcome: old.outcome,
          question: rates,
          waiting: false,
          focus: later,
          disabled: true,
          display: {} as Parameters<typeof AgentResult>[0]["display"],
          edit: () => {},
        }),
      );
      const visible = html.replace(/<[^>]+>/g, "");
      assert.match(visible, /顶对/);
      assert.match(visible, /70%.*全范围 35%/s);
      assert.doesNotMatch(visible, /加注到 18/);
    });
  } finally {
    await vite.close();
  }
});

// Use the actual observer and ledger. The partial reference supplies marginal
// frequencies, never inferred weights for unreported hands.
async function receipt() {
  const study = syntheticStudy();
  const reader = observations(
    study.host as unknown as Parameters<typeof observations>[0],
  );
  const revision = randomUUID();
  const raw = {
    revision,
    focus: structuredClone(focus),
    ...(await viewEvidence(reader)(focus)),
  };
  const request = (text: string) =>
    askAgent.parse({
      turn: randomUUID(),
      question: text,
      focus: raw.focus,
      history: [],
      config: {
        provider: "compatible",
        endpoint: "http://127.0.0.1:1234/v1/chat/completions",
        key: "",
        model: "test",
      },
    });
  const answer = (
    text: string,
    read: Parameters<typeof codeCoach>[4] = async () =>
      assert.fail("unexpected read"),
  ) => codeCoach(request(text), raw, revision, valuePolicy(text), read);
  return { raw, answer, reader, study };
}
test("holdout mutations of immutable evidence, denominators, geometry and ledger", async () => {
  for (const mutate of [
    (x: Raw) => {
      x.revision = randomUUID();
    },
    (x: Raw) => {
      x.node.actor = 1;
    },
    (x: Raw) => {
      x.node.path = [1];
    },
    (x: Raw) => {
      x.facts.board = ["As", "2s", "5c"];
    },
    (x: Raw) => {
      x.node.ledgerFacts!.actions[1].relativePotFraction = 1;
    },
    (x: Raw) => {
      x.node.harnessIdentity!.actions.reverse();
    },
    (x: Raw) => {
      x.facts.combo!.combo = "JsJd";
    },
    (x: Raw) => {
      x.facts.combo!.handClass = "AA";
    },
    (x: Raw) => {
      x.facts.combo!.jointMass = 0;
    },
    (x: Raw) => {
      x.facts.combo!.opponentMass = 0;
    },
    (x: Raw) => {
      x.facts.combo!.strategy = [0.5, 0.6];
    },
    (x: Raw) => {
      x.facts.cardFacts!.classification!.made = "高牌";
    },
  ]) {
    const { raw, answer } = await receipt();
    mutate(raw);
    assert.match((await answer(rates))!, /证据不足/, String(mutate));
  }
});
type Raw = Awaited<ReturnType<typeof receipt>>["raw"];
test("another study reweights compatible rows, without changing the physical hand strategy", async () => {
  const { raw, answer, study } = await receipt();
  const { report } = await study.host.research(focus.studyId, [], 0);
  const [a, b] = report!.rows;
  // Shrink the passive hand's weight to a third. Recompute the marginal
  // from the two synthetic rows, preserving the original study.
  const passive = { ...b, reach: b.reach / 3, jointMass: b.jointMass / 3 };
  const mass = a.jointMass + passive.jointMass;
  raw.node.frequencies = raw.facts.frequencies = a.strategy!.map(
    (f, i) =>
      (f * a.jointMass + passive.strategy![i] * passive.jointMass) / mass,
  );
  const id = raw.node.harnessIdentity!;
  raw.focus.studyId = raw.node.studyId = id.studyId = "7".repeat(64);
  raw.node.gameId = id.gameId = "6".repeat(64);
  raw.node.contextId = id.contextId = "5".repeat(64);
  assert.match((await answer(rates))!, /QdJd 70% · 全范围 52.5%/);
  assert.match(
    (await (await receipt()).answer(rates))!,
    /QdJd 70% · 全范围 35%/,
  );
});
test("multi-size holdout preserves tiny support and does not claim the first bet mixes", async () => {
  const { raw, answer } = await receipt();
  const actions = ["check", "bet-to:600", "bet-to:1200"];
  raw.node.actions =
    raw.node.harnessIdentity!.actions =
    raw.facts.actions =
      actions;
  raw.node.frequencies = raw.facts.frequencies = [0.7, 0.1, 0.2];
  const menu = raw.node.ledgerFacts!.actions;
  menu.push({
    ...menu[1],
    action: actions[2],
    index: 2,
    toBb: 12,
    addedBb: 12,
    increaseAboveCallBb: 12,
    relativePotFraction: 1,
  });
  raw.facts.combo!.strategy = [0.99999999, 0, 0.00000001];
  const text = (await answer("为什么这手牌下注这么少？"))!;
  assert.match(text, /过牌与下注都有正权重/);
  assert.match(text, /100%） · QdJd <0.0001%/);
  assert.doesNotMatch(text, /QdJd 100%/);
});
test("the flag cannot loosen the pin, proxy or dialogue-only grant", async () => {
  await run(async ({ config, ask, fixture }) => {
    assert.equal(localHarness(config), "grounded");
    assert.throws(() =>
      localHarness({
        ...config,
        endpoint: "https://example.org/chat/completions",
      }),
    );
    assert.throws(() => localHarness({ ...config, key: "synthetic" }));
    assert.throws(() =>
      localHarness(config, { ...process.env, NODE_USE_ENV_PROXY: "1" }),
    );
    const blocked = await ask([reply("请说明要研究的牌局。")], {
      question: rates,
      config: { ...config, grant: { read: "dialogue", plans: false } },
    });
    assert.equal(fixture.reads.length, 0);
    // Dialogue remains enabled but must carry no selected cards or archive.
    assert.equal(blocked.sent.length, 1);
    assert.doesNotMatch(
      JSON.stringify(blocked.sent[0].body),
      /QdJd|8{64}|Js 8d 4c/,
    );
    assert.doesNotMatch(blocked.done.answer, /QdJd|70%/);
  });
});
test("scope and hand-class-only views do not substitute a selected combo", async () => {
  await run(async ({ ask }) => {
    const scope = await ask([], { question: "这个解算是 GTO 吗？" });
    assert.match(scope.done.answer, /即便在树内达标/);
    const result = await ask([], {
      question: "全范围下注频率是多少？",
      focus: { ...focus, combo: undefined, hand: "QJs" },
    });
    assert.match(result.done.answer, /QJs 牌类 70% · 全范围 35%/);
    assert.doesNotMatch(result.done.answer, /QdJd/);
  });
});
test("supplement with another quality, strategy, context or category cannot supply values", async () => {
  for (const key of ["quality", "strategy", "context", "class", "seat"]) {
    const { raw, answer, reader, study } = await receipt();
    study.state.allowValues = true;
    const { observation: node, report } = await reader.inspect(
      focus.studyId,
      [],
      0,
      false,
      true,
    );
    const data = {
      node,
      ...report!.rows[0],
      seat: 0,
      cardFacts: raw.facts.cardFacts,
    };
    if (key === "quality")
      Object.assign(node, { assessment: { audited: true, targetMet: true } });
    if (key === "strategy") data.strategy = [0.1, 0.9];
    if (key === "context") node.contextId = "a".repeat(64);
    if (key === "class") data.handClass = "KK";
    if (key === "seat") data.seat = 1;
    const result = (await answer(values, async () => data))!;
    assert.match(result, /未完整核实/);
    assert.doesNotMatch(result, /48%|1\.2 bb/);
  }
});

// Only the quoted marginals and the two concrete rows are known. Positive
// reach markers and the ledger shell are synthetic test scaffolding.
async function partial(combo: "QdQh" | "QcQh") {
  const { raw, answer } = await receipt();
  const board = ["Jh", "9d", "2d"];
  const actions = ["check", "bet-to:100"];
  const frequencies = [0.817643, 0.182357];
  Object.assign(raw.focus, { combo, path: [0], seat: 1 });
  Object.assign(raw.node, {
    actor: 1,
    board,
    path: [0],
    actions,
    potBb: 2,
    frequencies,
  });
  Object.assign(raw.node.harnessIdentity!, {
    actor: 1,
    board,
    rootBoard: board,
    path: [0],
    actions,
    seat: 1,
  });
  Object.assign(raw.facts, { actor: 1, board, actions, potBb: 2, frequencies });
  const l = raw.node.ledgerFacts!;
  Object.assign(l, {
    actor: 1,
    potBb: 2,
    history: [{ kind: "action", actor: 0, action: "check", index: 0 }],
  });
  Object.assign(l.actions[1], {
    action: actions[1],
    toBb: 1,
    addedBb: 1,
    increaseAboveCallBb: 1,
  });
  const mix = (x: number) => [1 - x, x];
  function physical(name: string) {
    const diamond = name === "QdQh";
    return {
      ...raw.facts.combo!,
      combo: name,
      handClass: "QQ",
      strategy: mix(diamond ? 0.050781 : 0.855469),
    };
  }
  raw.facts.combo = physical(combo);
  const cards = (name: string) => ({
    ...raw.facts.cardFacts!,
    board,
    combo: name,
    classification: {
      ...raw.facts.cardFacts!.classification!,
      made: "一对" as const,
      details: ["口袋超对" as const],
    },
  });
  raw.facts.cardFacts = cards(combo);
  const supplement: Parameters<typeof codeCoach>[4] = async (op, input) => {
    const { combo: name, includeValues } = input as {
      combo: string;
      includeValues: boolean;
    };
    const node = structuredClone(raw.node);
    if (op === "range.report")
      return {
        seat: 1,
        node,
        handCardFacts: { hand: "QQ" },
        classes: {
          QQ: {
            jointMass: 1,
            share: null,
            combos: ["QdQh", "QcQh"],
            frequencies: mix(0.346252),
            eq: null,
            ev: null,
            eqr: null,
          },
        },
      };
    if (includeValues) {
      node.harnessIdentity!.valueAvailability = "archived-ready";
      delete node.valueStatus;
    }
    const d = name === "QdQh";
    return {
      node,
      seat: 1,
      ...physical(name),
      cardFacts: cards(name),
      ...(includeValues
        ? {
            actionEv: d ? [1.6544, 1.5421] : [1.6374, 1.9114],
            eq: d ? 0.77 : 0.75,
          }
        : {}),
    };
  };
  return (question: string) => answer(question, supplement);
}
test("partial reference: no inference from QQ to physical suits or from EQ to action EV", async () => {
  const a = await partial("QdQh"),
    b = await partial("QcQh");
  const group = (await a(byClass))!;
  assert.match(group, /OOP 过牌 → IP 行动 · 底池 2 bb/);
  assert.match(group, /口袋超对.*质量未知.*不能据此认定为 GTO/);
  assert.match(
    group,
    /下注到 1 bb（占底池 50%） · QdQh 5.0781% · QQ 牌类 34.6252% · 全范围 18.2357%/,
  );
  const pair = (await a("比较 QdQh 和 QcQh 的下注频率"))!;
  assert.match(pair, /QdQh 5.0781% · QcQh 85.5469%/);
  assert.match(pair, /多移除 Qd，释放 Qc/);
  assert.match(pair, /不能单凭花色归因/);
  assert.match(
    (await a(values))!,
    /77%.*1\.6544 bb.*1\.5421 bb.*过牌 的记录 EV 高 0\.1123 bb/s,
  );
  assert.match(
    (await b(values))!,
    /75%.*1\.6374 bb.*1\.9114 bb.*下注到.*记录 EV 高 0\.274 bb/s,
  );
});

test("open fallback rejects independent categorical assertions without rejecting a hypothesis", async () => {
  await run(async ({ ask }) => {
    const changes = { question: "帮我设计一个多街学习计划。" };
    for (const claim of [
      "你是暗三条。",
      "你目前没有击中对子。",
      "策略与全范围相同。",
      "这完全由花色决定。",
      "这是完美均衡。",
      "你现在有顺子。",
      "这手跟全范围的下注频率是 65。",
      "这手的权益为７７。",
      "你拿着 QdQd。",
    ]) {
      const { done, sent } = await ask([reply(claim)], changes);
      assert.equal(sent.length, 1);
      assert.ok(!done.answer.includes(claim), claim);
      assert.match(done.answer, /未通过核验/);
    }
    const hypothesis =
      "你是顶对。先想想弱牌会不会继续，再检查不同转牌下的对手范围。";
    assert.ok(
      (await ask([reply(hypothesis)], changes)).done.answer.includes(
        hypothesis,
      ),
    );
  });
});
