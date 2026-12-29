import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { askAgent } from "../../contracts/research-agent.ts";
import {
  currentNumericPlan,
  storedValueCheck,
  unresolvedCurrentHand,
} from "../../runtime/research/numeric-coach.ts";
import { comboMetrics } from "../../runtime/research/agent-result.ts";

const at = { studyId: "a".repeat(64), path: [], seat: 0 as const };
const id = {
  ...at,
  version: "asksolver-harness/1",
  gameId: "b".repeat(64),
  contextId: "c".repeat(64),
  rootBoard: ["9c", "6s", "2d"],
  board: ["9c", "6s", "2d"],
  actor: 0,
  kind: "decision",
  actions: ["check", "bet-to:743", "bet-to:1688"],
  scope: "complete-tree",
  encoding: "raw-average-fp32",
  evaluatorSha256: null,
  archiveKind: "legacy-valued",
  valueAvailability: "stored-deferred",
};
const node = {
  ...id,
  harnessIdentity: id,
  potBb: 22.5,
  frequencies: [0.25, 0.35, 0.4],
};
const ready = {
  ...node,
  harnessIdentity: { ...id, valueAvailability: "archived-ready" },
  ev: [13, 9.5],
  eq: [0.6, 0.4],
};
const row = {
  seat: 0,
  combo: "7h7d",
  strategy: [0.2, 0.4, 0.4],
  jointMass: 1,
  ev: 14,
  eq: 0.63,
  actionEv: [14, 14, 14],
  node: ready,
};
function ask(question: string, combo: string | undefined) {
  const q = askAgent.parse({
    turn: randomUUID(),
    config: {
      provider: "compatible",
      model: "local",
      key: "",
      endpoint: "http://127.0.0.1:3100/chat/completions",
    },
    question,
    focus: { ...at, panel: "strategy", ...(combo ? { combo } : {}) },
    history: [],
  });
  return { q, view: { focus: q.focus, node } };
}

test("the selected physical combo cannot be discharged by the parent or a suit neighbour", () => {
  for (const prompt of [
    "当前选中的牌 EV 和 EQ 各是多少？",
    "What is the EV of my selected combo here?",
    "这手牌 EV 有多少？",
  ]) {
    const { q, view } = ask(prompt, "7d7h");
    const check = storedValueCheck(q, view);
    assert.ok(check);
    assert.equal(check.accepts("node.inspect", ready), false);
    assert.equal(
      check.accepts("combo.inspect", { ...row, combo: "7h7s" }),
      false,
    );
    assert.equal(check.accepts("combo.inspect", row), true);
  }
});
test("unselected this-hand questions do not start whole-range evaluation", () => {
  const { q, view } = ask("这里这手牌现在的 EV 是多少？", undefined);
  const lazy = {
    ...id,
    archiveKind: "policy-lossless-1",
    valueAvailability: "deferred",
  };
  assert.equal(
    currentNumericPlan(q, {
      ...view,
      node: { ...node, harnessIdentity: lazy },
    }),
    undefined,
  );
  assert.notEqual(
    storedValueCheck(q, view)?.accepts("node.inspect", ready),
    true,
  );
});
test("a range or an explicit swap is still available with a focused combo", () => {
  const { q, view } = ask("当前整个范围的 EV 和 EQ 各是多少？", "7d7h");
  const range = storedValueCheck(q, view);
  assert.ok(range?.accepts("node.inspect", ready));
  const other = storedValueCheck(
    { ...q, question: "这里 7s7h 的 EV 是多少？" },
    view,
  );
  assert.ok(other);
  assert.ok(other.accepts("combo.inspect", { ...row, combo: "7h7s" }));
  assert.equal(other.accepts("combo.inspect", row), false);
});
test("symbol and ASCII suits select the same hand even without a current-node cue", () => {
  const { q, view } = ask("7♦7♥ 过牌与下注 75% 底池的 EV 各多少？", "7h7s");
  const lazy = {
    ...view,
    node: {
      ...node,
      harnessIdentity: {
        ...id,
        archiveKind: "policy-lossless-1",
        valueAvailability: "deferred",
      },
    },
  };
  const a = currentNumericPlan(q, lazy);
  assert.equal(a?.request.name, "combo.inspect");
  assert.deepEqual(
    a?.request,
    currentNumericPlan(
      { ...q, question: "7d7h 过牌与下注 75% 底池的 EV 各多少？" },
      lazy,
    )?.request,
  );
  assert.equal(
    currentNumericPlan({ ...q, question: "换成 9♣7♥ 过牌的 EV 呢？" }, lazy)
      ?.boardBlocked,
    true,
  );
  assert.ok(
    unresolvedCurrentHand(
      { ...q, question: "当前 IP 的 7d7h EV 是多少？" },
      view,
    ),
  );
  assert.ok(
    !unresolvedCurrentHand(
      { ...q, question: "当前 OOP 的 7d7h EV 是多少？" },
      view,
    ),
  );
  assert.equal(
    storedValueCheck({ ...q, question: "请对比两个实验里这手的 EV。" }, view),
    undefined,
  );
});
test("unreachable, missing and out-of-turn values remain distinct", () => {
  const { q, view } = ask("这里 7d7h 跟注与弃牌的 EV 各是多少？", "7d7h");
  const inactive = {
    ...view,
    node: { ...node, harnessIdentity: { ...id, actor: 1 } },
  };
  assert.equal(
    storedValueCheck(q, inactive)?.gap,
    "NUMERIC_ACTION_MENU_UNAVAILABLE",
  );
  assert.equal(
    storedValueCheck(q, view)?.gap,
    "NUMERIC_ACTION_MENU_UNAVAILABLE",
  );
  assert.equal(storedValueCheck(q, view)?.accepts("combo.inspect", row), false);
  assert.equal(
    storedValueCheck(
      { ...q, question: "这手 7d7h 过牌与下注的 EV 各是多少？" },
      view,
    )?.gap,
    "NUMERIC_STORED_UNVERIFIED",
  );
  const absent = {
    ...view,
    facts: { combo: { combo: "7h7d", jointMass: 0, blocked: false } },
  };
  assert.equal(storedValueCheck(q, absent)?.gap, "NUMERIC_ZERO_REACH");
  assert.equal(
    storedValueCheck({ ...q, question: "7h7s 的 EV 呢？" }, absent)?.gap,
    "NUMERIC_STORED_UNVERIFIED",
  );
});
test("changing suits can establish a blocked or unreachable hand without adopting the previous row", () => {
  const { q, view } = ask("当前 OOP 的 9c7h EV 是多少？", "7d7h");
  const blocked = storedValueCheck(q, view);
  assert.equal(blocked?.gap, "NUMERIC_TARGET_BOARD_BLOCKED");
  assert.equal(
    blocked?.accepts("combo.inspect", { ...row, combo: "9c7h" }),
    false,
  );
  const other = storedValueCheck(
    { ...q, question: "当前 OOP 的 7h7s EV 是多少？" },
    view,
  );
  assert.ok(other);
  const absent = {
    ...row,
    combo: "7s7h",
    jointMass: 0,
    blocked: false,
    ev: null,
    eq: null,
    strategy: null,
    actionEv: null,
  };
  assert.ok(other.zeroReach("combo.inspect", absent));
  assert.ok(!other.zeroReach("node.inspect", absent));
  for (const change of [
    { combo: "7d7h" },
    { seat: 1 },
    { jointMass: 1 },
    { blocked: true },
    {
      node: {
        ...ready,
        harnessIdentity: { ...ready.harnessIdentity, studyId: "d".repeat(64) },
      },
    },
  ])
    assert.ok(!other.zeroReach("combo.inspect", { ...absent, ...change }));
});
test("a requested opening size must exist on the cbb grid for stored and deferred EV", () => {
  const { q, view } = ask("当前 OOP 的 7d7h 下注 60% 底池 EV 是多少？", "7d7h");
  const lazy = {
    ...view,
    node: {
      ...node,
      harnessIdentity: {
        ...id,
        archiveKind: "policy-lossless-1",
        valueAvailability: "deferred",
      },
    },
  };
  for (const [size, missing] of [
    ["下注 33% 底池", false],
    ["下注 75% 底池", false],
    ["下注 33.02% 和 75.02% 底池", false],
    ["下注 60% 底池", true],
    ["下注 33% 和 60% 底池", true],
    ["下注 75.1% 底池", true],
    ["打 60％ 底池", true],
    ["bet 60% of the pot", true],
    ["bet 75% pot", false],
    ["下注 60% 的频率", false],
  ] as const) {
    const question = {
      ...q,
      question: "当前 OOP 7d7h " + size + " 的 EV 多少？",
    };
    const stored = storedValueCheck(question, view);
    assert.ok(stored);
    assert.equal(stored.accepts("combo.inspect", row), !missing, size);
    assert.equal(
      currentNumericPlan(question, lazy)?.menuMissing,
      missing,
      size,
    );
  }
  const faced = { ...id, actions: ["fold", "call", "raise-to:8900"] };
  const current = {
    ...view,
    node: { ...node, potBb: 39.38, harnessIdentity: faced },
  };
  const reply = {
    ...row,
    node: {
      ...ready,
      harnessIdentity: { ...faced, valueAvailability: "archived-ready" },
    },
  };
  const prompt = {
    ...q,
    question: "面对下注 75% 底池，当前 7d7h 跟注和弃牌的 EV 各是多少？",
  };
  assert.ok(storedValueCheck(prompt, current)?.accepts("combo.inspect", reply));
});
test("verified bet sizes carry pot fractions and never treat a raise-to total as a fresh bet", () => {
  const text = comboMetrics(row);
  assert.ok(text?.includes("33.02%") && text.includes("75.02%"));
  const raised = comboMetrics({
    ...row,
    node: {
      ...ready,
      potBb: 39.38,
      actions: ["fold", "call", "raise-to:8900"],
    },
  });
  assert.ok(raised);
  assert.ok(raised.includes("89 bb"));
  assert.doesNotMatch(raised, /226\.0/);
});

test("a sibling archive with the same game and context cannot discharge the current request", () => {
  const { q, view } = ask("当前 7d7h 过牌和下注的 EV 各多少？", "7d7h");
  const active = { ...view, node: ready, facts: { combo: row } };
  const check = storedValueCheck(q, active);
  assert.ok(check);
  assert.ok(check.accepts("view.current", active));
  for (const patch of [
    { studyId: "d".repeat(64) },
    { path: [0] },
    { seat: 1 },
    { board: ["9c", "6s", "2h"] },
    { actions: ["check", "bet-to:743"] },
  ]) {
    assert.ok(
      !check.accepts("combo.inspect", {
        ...row,
        node: {
          ...ready,
          harnessIdentity: { ...ready.harnessIdentity, ...patch },
        },
      }),
    );
  }
  for (const patch of [
    { jointMass: 0 },
    { actionEv: null },
    { actionEv: [0, null, 1] },
    { combo: "7c7s" },
  ]) {
    assert.ok(!check.accepts("combo.inspect", { ...row, ...patch }));
  }
});

test("locked river values require the window's own evaluation receipt", () => {
  const { q, view } = ask("选中的牌 EV 多少？", "7d7h");
  const board = ["9c", "6s", "2d", "Ac", "3h"];
  const anchor = {
    ...id,
    rootBoard: board,
    board,
    archiveKind: "policy-explicit-river-window/1",
    valueAvailability: "deferred",
    scope: "complete-subtree",
    encoding: "normalized-policy-fp64/1",
  };
  const evaluatorSha256 = "e".repeat(64);
  const start = { ...view, node: { ...node, board, harnessIdentity: anchor } };
  const check = storedValueCheck(q, start);
  assert.ok(check);
  const evaluation = {
    archiveSha256: at.studyId,
    evaluatorSha256,
    method: "explicit-river-window-fixed-policy/1",
  };
  const proof = {
    ...ready,
    board,
    evaluation,
    harnessIdentity: {
      ...anchor,
      evaluatorSha256,
      valueAvailability: "fixed-policy-ready",
    },
  };
  assert.ok(!check.accepts("view.current", start));
  assert.ok(check.accepts("combo.inspect", { ...row, node: proof }));
  for (const patch of [
    { archiveSha256: "d".repeat(64) },
    { evaluatorSha256: "f".repeat(64) },
    { method: "fixed-subtree-native/1" },
  ])
    assert.ok(
      !check.accepts("combo.inspect", {
        ...row,
        node: { ...proof, evaluation: { ...evaluation, ...patch } },
      }),
    );
  for (const patch of [
    { actor: 1 },
    { actions: [...proof.actions].reverse() },
    { board: [...board.slice(0, 4), "3s"] },
  ])
    assert.ok(
      !check.accepts("combo.inspect", { ...row, node: { ...proof, ...patch } }),
    );
});

test("embedded assistant rejects a wrong archive, suit or seat before reading or drawing an EV chart", async () => {
  const { embeddedAgent } = await import("../../runtime/research/embedded.ts");
  const { EventEmitter } = await import("node:events");
  const { outcome } = await import("../../contracts/research-agent.ts");
  const focus = { ...at, panel: "strategy", combo: "7d7h" };
  for (const [question, patch] of [
    ["当前 7d7h 过牌和下注的 EV 各是多少？", { studyId: "d".repeat(64) }],
    ["当前 7s7h 过牌和下注的 EV 各是多少？", {}],
    ["当前 IP 的 7d7h 过牌和下注的 EV 各是多少？", {}],
    ["当前 IP 的过牌与下注 EV 是多少？", {}],
    ["当前 7d7h 过牌和下注的 EV 各是多少？", { path: [0] }],
  ] as const) {
    const lines: string[] = [],
      reads: string[] = [];
    const response = Object.assign(new EventEmitter(), {
      writeHead() {},
      write(s: string) {
        lines.push(s);
      },
      end() {},
      destroyed: false,
      writableEnded: false,
    }) as unknown as import("node:http").ServerResponse;
    let rejected = false;
    const agent = embeddedAgent(
      async (name, _, __, local) => {
        reads.push(name);
        const current = { ...ready, evidence: at };
        return {
          ok: true,
          data: {
            focus,
            revision: local?.revision,
            node: current,
            facts: { combo: row },
          },
        };
      },
      () => true,
      async (_, __, execute) => {
        const result = await execute("combo.inspect", {
          ...at,
          combo: "7d7h",
          includeValues: true,
          ...patch,
        });
        rejected = !result.ok && result.code === "INFORMATION_RESTRICTED";
        return "需要核实位置。";
      },
    );
    try {
      await agent.serve(
        {
          turn: randomUUID(),
          question,
          focus,
          history: [],
          config: {
            provider: "compatible",
            model: "local",
            key: "",
            endpoint: "http://127.0.0.1:3100/chat/completions",
            grant: { read: "library", plans: true },
          },
        },
        response,
      );
    } finally {
      agent.close();
    }
    const result = outcome.parse(
      lines.map((s) => JSON.parse(s)).find((e) => e.type === "done")?.result,
    );
    assert.ok(rejected);
    assert.deepEqual(reads, ["view.current"]);
    assert.equal(result.trace?.events.at(-1)?.status, "denied");
    if (question.includes("IP") || question.includes("7s7h"))
      assert.ok(!result.visuals?.length);
  }
});
