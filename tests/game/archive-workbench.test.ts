import assert from "node:assert/strict";
import { test } from "node:test";
import type { OfflineTurnMenu } from "../../contracts/solver/offline-turn-source";
import {
  availableDeals,
  frequency,
  lockAction,
  lockPath,
  versionSummary,
} from "../../src/modules/analysis/archive-display";
import {
  archiveRows,
  needsSeparateEquity,
  readArchive,
} from "../../src/modules/analysis/archive-query";

test("physical flops count once across archive versions, independent of the later streets", () => {
  const versions = [
    { key: "full", label: "整树", board: ["As", "Kh", "4d"] },
    { key: "subset", label: "河牌", board: ["4d", "Kh", "As", "7d", "6d"] },
    { key: "other", label: "整树", board: ["Ac", "Kh", "4d"] },
  ];
  assert.equal(versionSummary(versions), "2 个翻牌面 · 3 个版本");
});

test("the physical deal maps back to its own menu index, including absent and zero probabilities", () => {
  const deal = (
    card: string,
    index: number,
    frequency: number | null,
  ): OfflineTurnMenu => ({
    card,
    index,
    frequency,
    action: "Deal",
    kind: "Deal",
    sizeCbb: -1,
  });
  const options = availableDeals(
    [
      deal("Qh", 4, 0),
      deal("8d", 16, null),
      deal("8d", 32, 0.2),
      deal("As", 28, 0.2),
      deal("3d", 47, 0.03),
    ],
    ["As", "Kh", "4d"],
  );
  assert.deepEqual(
    options.map((x) => [x.card, x.index, x.allowed]),
    [
      ["Qh", 4, false],
      ["8d", 16, true],
      ["3d", 47, true],
    ],
  );
});

test("lock targets use archived sizes and the pot, including the special zero and missing cases", () => {
  const name = lockPath([2], {
    identity: "sample",
    context: { actor: 0, investedBb: [0, 0], potBb: 10 },
    menu: [
      { index: 2, kind: "Bet", action: "Bet(275)", sizeCbb: 275, card: null },
    ],
  });
  assert.equal(
    name + " → " + lockAction("fold"),
    "OOP 下注至 2.75 bb · 27.5%底池 → 弃牌",
  );
  assert.equal(frequency(0), "0%");
  assert.equal(frequency(null), "—");
  assert.notEqual(frequency(1e-10), "0%");
});

test("selecting a second seat uses the resolved path, rejects a different board and preserves inline equity", async (t) => {
  const position = { study: "study-test", profile: "solutions", path: null };
  const first = {
    sourceKind: "offline-turn-policy/1",
    key: position.study,
    identity: "test",
    kind: "decision",
    nonterminalEv: "ARCHIVED",
    player: 1,
    actor: 1,
    steps: [],
    study: { scope: "complete-tree" },
    path: [2],
    publicBoard: ["As", "Kh", "4d"],
    blockedRows: [],
    rows: [
      { combo: "7s6s", equity: 0, evBb: 0, actionEvBb: [0, -1] },
      { combo: "8s7s", equity: null, evBb: null, actionEvBb: null },
    ],
  };
  const replies = [
    first,
    { ...first, player: 0, publicBoard: ["As", "Kh", "4c"] },
    { ...first, player: 0 },
  ];
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    calls.push(url);
    return Promise.resolve(Response.json(replies.shift()));
  });
  const abort = new AbortController();
  const seat = await readArchive(position, abort.signal);
  assert.equal(needsSeparateEquity(seat), false);
  assert.deepEqual(
    archiveRows(seat).map((r) => [r.equity, r.evBb, r.actionEvBb]),
    [
      [0, 0, [0, -1]],
      [null, null, null],
    ],
  );
  await assert.rejects(readArchive(position, abort.signal, seat), /不匹配/);
  assert.equal((await readArchive(position, abort.signal, seat)).player, 0);
  assert.equal(
    calls[2],
    "/api/analysis/offline-turn?board=study-test&profile=solutions&path=2&player=0",
  );
});
