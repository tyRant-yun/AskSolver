import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseFinishedHand,
  manualHand,
} from "../../src/modules/play/history-text.ts";
import { replayHistory } from "../../runtime/game/history-replay.ts";
import { historyRecord } from "../../src/modules/play/history-record.ts";
import { stars, gg, manual } from "./history-fixtures.ts";
test("finished Stars hand matches manual replay with names removed and no invented showdown", () => {
  const h = parseFinishedHand(stars);
  const m = manualHand(manual);
  assert(!/Redacted|Demo|Synthetic|2001122334/.test(JSON.stringify(h)));
  assert.deepEqual(h.cards, ["7d7h", null]);
  const a = replayHistory(h),
    b = replayHistory(m);
  assert.deepEqual(a, b);
  assert.equal(a.steps.length, 10);
  assert.deepEqual(a.refund, { seat: 1, cbb: 1200 });
  assert.deepEqual(a.netCbb, [-600, 550]);
  assert.equal(a.steps[9].callCbb, 1200);
  assert.equal(a.steps[9].potCbb, 2400);
  assert.equal(a.steps[9].owedCbb, 1200);
  assert.equal(a.steps[9].board.length, 5);
  assert.equal(a.steps[4].board.length, 3);
  assert.equal(a.steps[6].initial.potCbb, 1200);
  assert.equal(a.steps[4].hero, 0);
  assert.equal(a.showdown, "fold");
  assert(a.key.includes(9));
});
test("GG hand preserves dead blind and true raise-to with actual physical showdown", () => {
  const h = parseFinishedHand(gg);
  const r = replayHistory(h);
  assert.equal(h.hero, 1);
  assert.equal(h.cards[5], "KcKs");
  assert.equal(r.steps[6].potCbb, 650);
  assert.deepEqual(r.steps[6].initial.seats, [1, 5]);
  assert.equal(r.steps[8].toCbb, 3700);
  assert.equal(r.steps[8].paidCbb, 3700);
  assert.equal(r.steps[8].callCbb, 350);
  assert.deepEqual(r.netCbb, [-50, 3850, 0, 0, 0, -4000]);
  assert.equal(r.showdown, "verified");
  assert.equal(r.refund, null);
});
test("incomplete, mismatched, side-pot or ambiguous hands fail closed", () => {
  for (const text of [
    stars.split("*** SUMMARY")[0],
    stars.replace("calls $2", "calls $3"),
    stars.replace("raises $2", "raises $3"),
    stars.replace("returned to Demo B", "returned to Redacted A"),
    stars.replace("($12) returned", "($6) returned"),
    stars.replace("Total pot $12", "Total pot $24"),
    stars.replace("collected $11.50", "collected $11.55"),
    stars.replace("Redacted A: checks", "Demo B: checks"),
    stars.replace("calls $3", "calls $3 and is all-in"),
    stars.replace("4s]", "7d]"),
    stars.replace("Jh 9d 2d] [3c", "Jh 9d 2c] [3c"),
    stars.replace("small blind $0.50", "small blind $0.25"),
    stars.replace("No Limit", "Pot Limit"),
    gg.replace("Hero collected", "BTNPlayer collected"),
    gg.replace("Jackpot $0", "Jackpot $0.01"),
    gg.replace("and is all-in", "and is all-in\nHero: cash out"),
    stars + "\n" + gg,
  ])
    assert.throws(
      () => replayHistory(parseFinishedHand(text)),
      text.slice(0, 38),
    );
  const h = manualHand(manual);
  assert.throws(() => historyRecord.parse({ ...h, raw: stars }));
  assert.throws(() => replayHistory({ ...h, potCbb: 1 }));
  assert.throws(() =>
    manualHand({ ...manual, streets: ["3 C", "X 3", "X", ""] }),
  );
});
