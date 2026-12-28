import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { checkedSheet } from "../../runtime/research/contributions.ts";
import { bindEvidence } from "../../runtime/research/evidence.ts";
import { comboMetrics } from "../../runtime/research/agent-result.ts";
import { evidenceCards } from "../../runtime/research/agent-visuals.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import {
  verifyRequestedSheet,
  EVReportRequest,
} from "../../contracts/research-contributions.ts";

const at = { studyId: "a".repeat(64), path: [0, 0, "6h"], seat: 0 as const };
const target = { ...at, combo: "7d7h" };
const board = ["Jh", "9d", "2d", "3c", "6h"];
const node = {
  ...at,
  evidence: at,
  actor: 0,
  kind: "decision",
  absoluteReach: 0.005,
  board,
  potBb: 4,
  actions: ["check", "bet-to:200"],
  frequencies: [0.5, 0.5],
  ev: [null, null],
  valueMethod: "fixed-policy-only-not-re-solved",
  reportCapabilities: { contributions: true },
};
const row = {
  combo: target.combo,
  strategy: [0.25, 0.75],
  ev: null,
  eq: null,
  jointMass: 0.4,
  actionEv: null,
};
const parts = [
  { action: 0, outcome: "showdown", probability: 0.25, ev: -0.0002 },
  { action: 1, outcome: "opponentFold", probability: 0.25, ev: 1 },
  { action: 1, outcome: "showdown", probability: 0.5, ev: 0.5 },
];
const reader = {
  key: "study-" + at.studyId,
  path: "0.0.14",
  seat: 0,
  combo: target.combo,
  parts,
  totalEv: 1.4998,
  nodeEv: 1.4998,
};
const hand = {
  ...at,
  node,
  ...row,
  result: checkedSheet(node, reader.path, 0, row, reader),
};
const range = {
  ...at,
  node,
  jointMass: 1,
  classes: { "77": { share: 1 } },
  contributions: checkedSheet(node, reader.path, 0, undefined, {
    ...reader,
    combo: null,
    parts: parts.map((p, i) => ({ ...p, probability: [0.5, 0.25, 0.25][i] })),
  }),
};
const request = (subject: "range" | "combo") =>
  EVReportRequest.parse({
    action: "read-contributions",
    focus: { ...target, panel: "strategy" },
    subject,
    board,
  });
test("reject a nested foreign study, numeric route, seat, combo, partial or double-counted bucket and wrong EV", () => {
  for (const bad of [
    { key: "study-" + "b".repeat(64) },
    { path: "0.0.13" },
    { seat: 1 },
    { combo: "8d8h" },
    { parts: parts.slice(1) },
    { parts: [parts[0], parts[1], { ...parts[2], outcome: "opponentFold" }] },
    { totalEv: 1.52 },
    { nodeEv: 1.4 },
  ]) {
    assert.throws(
      () => checkedSheet(node, reader.path, 0, row, { ...reader, ...bad }),
      { code: "EVIDENCE_MISMATCH" },
    );
  }
  assert.throws(
    () =>
      checkedSheet(node, reader.path, 0, undefined, { ...reader, combo: null }),
    { code: "EVIDENCE_MISMATCH" },
  );
  assert.throws(
    () => checkedSheet(node, reader.path, 0, { ...row, ev: 3 }, reader),
    { code: "EVIDENCE_MISMATCH" },
  );
});
test("hand and whole-range projections bind scope, board and declared action weights separately", () => {
  assert.equal(
    verifyRequestedSheet(request("combo"), hand.result).nodeEv,
    1.4998,
  );
  assert.throws(() => verifyRequestedSheet(request("range"), hand.result));
  assert.throws(() =>
    verifyRequestedSheet(
      { ...request("combo"), board: [...board.slice(0, 4), "9h"] },
      hand.result,
    ),
  );
  assert.throws(
    () =>
      bindEvidence("combo.contributions", target, {
        ...hand,
        strategy: [0.5, 0.5],
      }),
    { code: "EVIDENCE_MISMATCH" },
  );
  assert.throws(() => bindEvidence("range.report", at, range), {
    code: "EVIDENCE_MISMATCH",
  });
  assert.equal(
    bindEvidence("range.report", { ...at, includeContributions: true }, range)
      .length,
    1,
  );
  const cards = evidenceCards();
  cards.collect("combo.inspect", hand, hand.result);
  cards.collect("range.report", range);
  const [one, many] = cards.items;
  assert(one.kind === "strategy" && many.kind === "range");
  assert.equal(one.ev, 1.4998);
  assert.equal(one.actionEv, null);
  assert.equal(one.eq, null);
  assert.deepEqual(many.contributions?.weights, [0.5, 0.5]);
  const proof = comboMetrics(hand, hand.result)!;
  assert.match(proof,/按原策略/);
  assert.match(proof,/联合概率.*不能当胜率.*已乘动作频率/);
  assert.doesNotMatch(proof, /单手 EV 未知/);
  assert.match(proof, /-0\.0002 bb/);
});
test("the local control never authorizes computation and verifies the explicitly chosen subject", async () => {
  const calls: string[] = [];
  const agent = embeddedAgent(
    async (name, input, compute) => {
      assert.equal(compute, false);
      calls.push(name);
      if (name === "combo.contributions") return { ok: true, data: hand };
      assert.equal(name, "range.report");
      assert.deepEqual(input, { ...at, includeContributions: true });
      return { ok: true, data: range };
    },
    () => true,
  );
  const control = async (raw: unknown) => {
    let result = "";
    const res = Object.assign(new EventEmitter(), {
      writeHead() {},
      end(s: string) {
        result = s;
      },
    }) as unknown as ServerResponse;
    await agent.serve(raw, res);
    return JSON.parse(result);
  };
  try {
    const one = await control(request("combo"));
    assert(one.ok);
    assert.equal(one.data.combo, target.combo);
    const many = await control(request("range"));
    assert(many.ok);
    assert.equal(many.data.combo, null);
    assert.equal(
      (await control({ ...request("combo"), submit: true })).ok,
      false,
    );
    assert.equal(
      (await control({ ...request("combo"), board: ["Ah", "7h", "9h", "6h"] }))
        .ok,
      false,
    );
    assert.deepEqual(calls, [
      "combo.contributions",
      "range.report",
      "combo.contributions",
    ]);
  } finally {
    agent.close();
  }
});
