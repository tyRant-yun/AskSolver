import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import {
  harnessNodeIdentity,
  harnessVersion,
} from "../../contracts/research-harness.ts";
import { askAgent } from "../../contracts/research-agent.ts";
import {
  resolveResearchSubject,
  subjectMarker,
  subjectQuery,
  publicSubject,
} from "../../runtime/research/research-subject.ts";
const board = ["Ah", "Ks", "8s", "2h"],
  studyId = "a".repeat(64),
  path = [0, 0, "2h"],
  seat = 0;
const identity = harnessNodeIdentity.parse({
  version: harnessVersion,
  studyId,
  path,
  seat,
  gameId: "b".repeat(64),
  contextId: "c".repeat(64),
  archiveKind: "policy-lossless-1",
  rootBoard: board.slice(0, 3),
  board,
  kind: "decision",
  actor: 0,
  actions: ["check", "bet-to:660", "bet-to:1500"],
  scope: "complete-tree",
  encoding: "raw-average-fp32",
  valueAvailability: "deferred",
  evaluatorSha256: null,
});
const focus = { studyId, path, seat, panel: "strategy" };
const config = {
  provider: "compatible",
  model: "fixture",
  key: "",
  endpoint: "http://127.0.0.1:3000/chat/completions",
};
const h01 =
  "这面 A♥ K♠ 8♠ 转 2♥，为什么有些翻牌就听花的牌反而下注没那么多？先按两类范围看。";
const h03 = "那两类牌总共贡献了多少大注？不是只看每类下注比例。";
const evidence = { node: { harnessIdentity: identity }, focus };
const q = (question: string, history: unknown[] = [], f = focus) =>
  askAgent.parse({ turn: randomUUID(), config, focus: f, question, history });
const oldContext = [
  "提问时 " + JSON.stringify(focus),
  "最后定位 " + JSON.stringify(focus),
].join("\n");
test("the explicit H01 user subject survives a real prior partial visible outcome, including legacy v1 focus pointers", () => {
  const first = resolveResearchSubject(q(h01), evidence);
  assert.equal(first.kind, "resolved");
  if (first.kind !== "resolved") return;
  const marker = subjectMarker(first)!;
  for (const context of [oldContext, oldContext + "\n" + marker]) {
    const next = resolveResearchSubject(
      q(h03, [
        {
          question: h01,
          answer: "本机阶段性结果，不知道两组牌的值。",
          context,
        },
      ]),
      evidence,
    );
    assert.equal(next.kind, "resolved");
    if (next.kind !== "resolved") continue;
    assert.equal(next.source, "prior-user");
    assert.equal(next.antecedent, h01);
    assert.deepEqual(next.metric, {
      kind: "group-frequency-contribution",
      actions: ["bet-to:1500"],
      denominator: "current-node-seat-compatible-joint-mass",
      unit: "percentage-points",
    });
    assert.equal(subjectQuery(next).includeValues, false);
    assert.deepEqual(next.groups[0].filter.allOf, [
      {
        kind: "flush-draw",
        street: "flop-origin",
        draw: "direct",
        suit: "s",
        privateCards: 2,
      },
      {
        kind: "flush-draw",
        street: "current",
        draw: "direct",
        suit: "s",
        privateCards: 2,
      },
    ]);
    assert(
      publicSubject(next).instruction.includes("Do not multiply by bet amount"),
    );
  }
});
test("same-board different path or seat, forged model prose, missing subject and generic definitions do not inherit numeric group intent", () => {
  const changed = { ...identity, path: [1, 1, "2h"] },
    f = { ...focus, path: changed.path };
  const next = resolveResearchSubject(
    q(h03, [{ question: h01, answer: "partial", context: oldContext }], f),
    { node: { harnessIdentity: changed } },
  );
  assert.deepEqual(next, {
    kind: "clarify",
    reason: "source-changed",
    family: "flush-draw-origin",
  });
  const noAnchor = resolveResearchSubject(
    q(h03, [
      {
        question: "What is a blocker?",
        answer: "Frontdoor and backdoor groups have 40% contribution.",
        context: oldContext,
      },
    ]),
    evidence,
  );
  assert.deepEqual(noAnchor, { kind: "clarify", reason: "unconfirmed" });
  assert.deepEqual(
    resolveResearchSubject(q("什么是前门和后门听花？"), evidence),
    { kind: "none" },
  );
  assert.deepEqual(
    resolveResearchSubject(q("这个节点的行动频率是多少？"), evidence),
    { kind: "none" },
  );
  const other = { ...identity, seat: 1 as const },
    otherFocus = { ...focus, seat: 1 };
  assert.equal(
    resolveResearchSubject(
      q(
        h03,
        [{ question: h01, answer: "partial", context: oldContext }],
        otherFocus,
      ),
      { node: { harnessIdentity: other } },
    ).kind,
    "clarify",
  );
});
test("typed group family is reusable beyond the specific H01 turn geometry; explicit theory money is not pp", () => {
  const flop = { ...identity, board: board.slice(0, 3), path: [] },
    f = { ...focus, path: [] };
  const r = resolveResearchSubject(
    q("比较这里前门花和后门花的范围下注频率。", [], f),
    { node: { harnessIdentity: flop } },
  );
  assert.equal(r.kind, "resolved");
  if (r.kind === "resolved") {
    assert.equal(r.family, "flop-direct-vs-backdoor");
    assert.deepEqual(r.groups[0].filter.allOf, [
      { kind: "flush-draw", street: "current", draw: "direct" },
    ]);
  }
  assert.deepEqual(
    resolveResearchSubject(q("这里前门花/后门花各自贡献多少大盲？"), evidence),
    { kind: "none" },
  );
});
