import assert from "node:assert/strict";
import { test } from "node:test";
import type { HandSummary } from "../../src/modules/play/domain.ts";
import {
  emptyQuery,
  visibleHands,
  replayStart,
  handResult,
} from "../../src/modules/play/hand-history.ts";

test("replay resolves hero decisions from the original event indices, with street taking precedence over marks on another street", () => {
  const hand = {
    hero: 1,
    marks: [0, 3],
    events: [1, 0, 0, 1, 0, 1].map((actor, i) => ({
      actor,
      kind: "check" as const,
      street: Math.floor(i / 2),
    })),
  };
  assert.equal(replayStart(hand, emptyQuery), 0);
  assert.equal(
    replayStart(hand, { ...emptyQuery, markedOnly: true, street: "1" }),
    3,
  );
  assert.equal(
    replayStart(hand, { ...emptyQuery, markedOnly: true, street: "2" }),
    5,
  );
  assert.equal(
    replayStart({ ...hand, marks: [3] }, { ...emptyQuery, markedOnly: true }),
    3,
  );
  assert.equal(
    replayStart({ ...hand, hero: 0 }, { ...emptyQuery, street: "0" }),
    1,
  );
});

test("sorting history preserves the original list and distinguishes zero from missing or stopped", () => {
  const rows: HandSummary[] = [null, 0, -15, 105].map((net, index) => ({
    net,
    complete: net !== null,
    players: 2,
    number: 14 - index,
    id: String(index),
    hero: 0,
    marked: 0,
    decisions: 0,
    created: "",
  }));
  assert.deepEqual(
    visibleHands(rows, { ...emptyQuery, order: "gain" }).map((h) => h.number),
    [11, 13, 12, 14],
  );
  assert.deepEqual(
    visibleHands(rows, { ...emptyQuery, order: "loss" }).map((h) => h.number),
    [12, 13, 11, 14],
  );
  assert.deepEqual(visibleHands(rows, { ...emptyQuery, number: "12" }), [
    rows[2],
  ]);
  assert.equal(handResult(rows[1]), "0.00 bb");
  assert.equal(handResult(rows[0]), "进行中");
  assert.equal(handResult({ ...rows[0], stopped: true }), "已停止");
  assert.equal(handResult(rows[3]), "+1.05 bb");
});
