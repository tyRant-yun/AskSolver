import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { approvals } from "../../runtime/research/agent-approval.ts";
const previewId = "3".repeat(64);
const receipt = { jobId: randomUUID(), status: "queued" };
const lock = {
  plan: {
    studyId: "4".repeat(64),
    root: [],
    path: [1],
    rounds: 10,
    rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
    mode: "equilibrium",
    referencePolicy: "decoded",
  },
  cost: { estimatedBytes: 30240 },
  intentId: randomUUID(),
  previewId,
};
test("no submission before explicit confirmation, no modified plan, no duplicate job", async () => {
  const calls: unknown[] = [];
  const desk = approvals(async (name, input) => {
    calls.push([name, input]);
    return { ok: true, data: receipt };
  });
  const card = desk.prepare("constraint.preview", lock);
  assert(card?.decoded);
  card.plan = {};
  await assert.rejects(desk.confirm(card.id, false));
  await assert.rejects(desk.confirm(randomUUID(), true));
  assert.equal(calls.length, 0);
  const pair = await Promise.all([
    desk.confirm(card.id, true),
    desk.confirm(card.id, true),
  ]);
  assert.equal(pair[0].jobId, pair[1].jobId);
  assert.deepEqual(calls, [
    [
      "experiment.submit",
      {
        plan: lock.plan,
        intentId: lock.intentId,
        requestId: lock.intentId,
        previewId,
      },
    ],
  ]);
});
test("reject, expiry, blocked cost and cancellation have separate gates", async () => {
  let clock = 100;
  const calls: string[] = [];
  const desk = approvals(
    async (name) => {
      calls.push(name);
      return { ok: true, data: receipt };
    },
    () => clock,
  );
  assert.equal(
    desk.prepare("solve.preview", { ...lock, cost: { blocked: ["memory"] } }),
    undefined,
  );
  const a = desk.prepare("constraint.preview", lock);
  assert(a);
  desk.reject(a.id);
  await assert.rejects(desk.confirm(a.id, true));
  const b = desk.prepare("constraint.preview", lock);
  assert(b);
  clock = b.expires;
  await assert.rejects(desk.confirm(b.id, true));
  const c = await desk.cancel(receipt.jobId);
  assert.deepEqual(calls, ["job.get"]);
  await desk.confirm(c.id, false);
  assert.deepEqual(calls, ["job.get", "job.cancel"]);
});
