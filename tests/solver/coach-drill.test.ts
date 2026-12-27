import test from "node:test";
import assert from "node:assert/strict";
import {
  drillTarget,
  suggestedTopic,
  reviewRoute,
  addGoal,
} from "../../src/modules/analysis/coach-drill.ts";

const handId = "edf7da9b-66c3-48e2-a111-2859795b4152";
const focus = { handId, decision: 0, lossBb: 1.5 };

test("prefer repeatable spots in D's priority order, never rank a few similar decisions as a weakness", () => {
  const top = { topic: "bluff-catch", support: "few", focus } as const;
  const other = { topic: "turn", support: "limited", focus: null } as const;
  assert.equal(suggestedTopic([top, other]), undefined);
  assert.equal(
    suggestedTopic([
      top,
      other,
      { topic: "ip", support: "limited", focus },
      { topic: "flop", support: "broader", focus },
    ]),
    "ip",
  );
});

test("a local drill can select just one completed decision, never carry profile, loss or answer data", () => {
  assert.deepEqual(drillTarget(focus), { handId, decision: 0 });
  assert.equal(drillTarget(null), undefined);
  assert.equal(drillTarget({ ...focus, decision: 300 }), undefined);
  assert.equal(
    drillTarget({ ...focus, handId: "not a local record" }),
    undefined,
  );
});
test("a return to Practice requires the exact decision from the D launcher with no side effects", () => {
  const url = "/play?hand=" + handId + "&decision=0&review=1";
  assert.equal(
    reviewRoute(focus, () => url),
    url,
  );
  for (const other of [
    url + "&deal=1",
    url.replace("=0", "=1"),
    "https://example.invalid" + url,
    "/play",
  ]) {
    assert.equal(
      reviewRoute(focus, () => other),
      undefined,
    );
  }
  assert.equal(reviewRoute(focus, undefined), undefined);
  assert.equal(
    reviewRoute(focus, () => {
      throw Error("disabled");
    }),
    undefined,
  );
});

test("drafting a goal preserves previous notes and never truncates them", () => {
  assert.equal(addGoal("已有偏好", "练习转牌"), "已有偏好\n练习转牌");
  assert.equal(addGoal("已有偏好\n练习转牌", "练习转牌"), "已有偏好\n练习转牌");
  assert.equal(addGoal("a".repeat(2998), "12"), undefined);
  assert.equal(addGoal("", "练习转牌"), "练习转牌");
});
