import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DiskStore, hash } from "../../runtime/store.ts";
import { GameService } from "../../runtime/game/service.ts";
import {
  normalizedRoot,
  practiceDeck,
} from "../../runtime/game/practice-deal.ts";
import { Rules } from "../../runtime/game/rules.ts";
import type {
  GameTool,
  HandView,
  ResearchSource,
} from "../../src/modules/play/domain.ts";

import { practiceSnapshotSchema } from "../../src/modules/play/practice-snapshot.ts";

const board = ["Jh", "9d", "2d", "3c"];
const cards = [
  "7d",
  "7h",
  "As",
  "Qs",
  "2s",
  ...board.slice(0, 3),
  "3h",
  board[3],
  "4h",
  "4d",
];
const deck = [
  ...cards,
  ...[..."23456789TJQKA"]
    .flatMap((r) => [..."cdhs"].map((s) => r + s))
    .filter((c) => !cards.includes(c)),
];
const source = {
  kind: "ranges",
  board,
  potCbb: 501,
  stacksCbb: [3000, 850],
  ranges: [
    { AdKc: 0.125, "7h7d": 0.7, JhJs: 0.25 },
    { AcQc: 0.9, AsQs: 0.9, "9hTd": 1 },
  ],
};
test("joint sampling removes physical blockers before weighting either seat", () => {
  const root = normalizedRoot({
    board,
    potCbb: 501,
    stacksCbb: [900, 900],
    minBetCbb: 100,
    ranges: [
      { AcKc: 0.5, AhKh: 1, JhJs: 1 },
      { AcQd: 1, AsQs: 0.5 },
    ],
  });
  const counts = new Map<string, number>();
  for (let i = 0; i < 4800; i++) {
    const deck = practiceDeck({ root, seed: String(i), hero: 0 });
    assert.equal(new Set(deck).size, 52);
    const key = deck.slice(0, 4).join("");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // AcKc has only one partner, AhKh two. Product weights are .25, 1 and .5.
  assert.equal(counts.size, 3);
  for (const [key, p] of Object.entries({
    AcKcAsQs: 1 / 7,
    AhKhAcQd: 4 / 7,
    AhKhAsQs: 2 / 7,
  })) {
    const actual = (counts.get(key) ?? 0) / 4800;
    assert(Math.abs(actual - p) < 0.02, key + " " + actual);
  }
});

test("an imported spot cannot be relabelled by removing Bot records, inserting old audit or attaching future pause data", async () => {
  const f = fixture(),
    g = fixture();
  try {
    const h = await f.call("game_practice_start", request);
    await f.call("game_act", {
      handId: h.id,
      handRevision: 0,
      kind: "raise",
      amount: 1225,
    });
    const backup = await f.call<{
      payload: {
        hands: {
          practice: Record<string, unknown>;
          botDecisions?: unknown[];
          botAudit?: unknown[];
        }[];
      };
      checksum: string;
    }>("game_export");
    for (const change of ["missing", "legacy", "pause"]) {
      const forged = structuredClone(backup),
        v = forged.payload.hands[0];
      if (change === "missing") delete v.botDecisions;
      if (change === "legacy") v.botAudit = [];
      if (change === "pause") v.practice.pause = "off-tree";
      forged.checksum = hash(forged.payload);
      assert.equal(
        (await g.raw("game_import", { backup: forged })).ok,
        false,
        change,
      );
    }
    await g.call("game_import", { backup });
    const list = await g.call<HandView[]>("game_list", { position: "OOP" });
    assert.equal(list[0]?.id, h.id);
    assert.deepEqual(await g.call("game_list", { position: "BB" }), []);
  } finally {
    f.close();
    g.close();
  }
});

const request = {
  source,
  hero: 0,
  heroCombo: "7d7h",
  seed: "repeat-27",
  opponent: "balanced",
};

test("PokerKit starts a study at its exact street, price and physical board; no invented actions or runout", async () => {
  const rules = new Rules();
  try {
    const setup = {
      players: 2 as const,
      deck,
      stacks: [3000, 850],
      spot: { board, potCbb: 501, minBetCbb: 1 },
    };
    const root = await rules.replay({
      ...setup,
      actions: [],
      trace: { includeInitial: true, afterActions: 0, offset: 0, limit: 16 },
    });
    assert.deepEqual(root.board, board);
    assert.deepEqual(root.stacks, setup.stacks);
    assert.equal(root.pot, 501);
    assert.deepEqual(root.bets, [0, 0]);
    assert.equal(root.actor, 0);
    assert.deepEqual(
      root.legal.map((a) => a.kind),
      ["check", "raise"],
    );
    await assert.rejects(
      rules.replay({ ...setup, actions: [{ actor: 0, kind: "fold" }] }),
    );
    await assert.rejects(
      rules.replay({
        ...setup,
        actions: [
          { actor: 0, kind: "check" },
          { actor: 1, kind: "fold" },
        ],
      }),
    );
    assert.equal(root.street, 2);
    assert.equal(root.legal.find((a) => a.kind === "raise")?.min, 1);
    assert.deepEqual(root.events, []);
    assert(
      root.trace?.frames.every(
        (f) =>
          f.snapshot.street === 2 && f.snapshot.board.join() === board.join(),
      ),
    );
    const off = await rules.replay({
      ...setup,
      actions: [{ actor: 0, kind: "raise", amount: 1225 }],
    });
    assert.equal(off.legal.find((a) => a.kind === "call")?.amount, 850);
    assert(!off.legal.some((a) => a.kind === "raise"));
    const called = await rules.replay({
      ...setup,
      actions: [...off.events, { actor: 1, kind: "call" }],
    });
    assert(called.complete);
    assert.deepEqual(called.board, [...board, "4d"]);
    assert.equal(called.stacks[0] + called.stacks[1], 4351);
    assert.deepEqual(called.stacks, [4351, 0]);
    const short = await rules.replay({
      ...setup,
      actions: [
        { actor: 0, kind: "raise", amount: 550 },
        { actor: 1, kind: "raise", amount: 850 },
      ],
    });
    assert.deepEqual(short.legal, [
      { kind: "fold" },
      { kind: "call", amount: 300 },
    ]);
    for (const spot of [
      { ...setup.spot, board: ["As", "9d", "2d"] },
      { ...setup.spot, potCbb: 0 },
      { ...setup.spot, minBetCbb: 0 },
    ])
      await assert.rejects(rules.replay({ ...setup, spot, actions: [] }));
  } finally {
    rules.close();
  }
});

test("Range Studio v1 replays a six-seat preflop ledger, then saves two actual surviving ranges and no invented actions", async () => {
  const snapshot = {
    format: "asksolver.range-snapshot/1",
    table: "6max",
    line: "srp",
    seats: { oop: "BB", ip: "BTN" },
    startStackCbb: 10000,
    potCbb: 550,
    stackCbb: 9750,
    anteCbb: 0,
    rake: "none",
    history: [
      { seat: "UTG", action: "fold", toCbb: 0 },
      { seat: "HJ", action: "fold", toCbb: 0 },
      { seat: "CO", action: "fold", toCbb: 0 },
      { seat: "BTN", action: "raise", toCbb: 250 },
      { seat: "SB", action: "fold", toCbb: 50 },
      { seat: "BB", action: "call", toCbb: 250 },
    ],
    oop: { AsAh: 3712.5, JsJh: 150 },
    ip: { KsKh: 10000 },
    source: { kind: "manual", label: "合成范围" },
    overrides: { oop: ["AsAh"], ip: ["KsKh"] },
  };
  const f = fixture(),
    g = fixture();
  try {
    const ask = (data: unknown) => ({
      hero: 0,
      source: { kind: "snapshot", snapshot: JSON.stringify(data), board },
      seed: "range-1",
    });
    assert.equal(
      (await f.raw("game_practice_start", ask({ ...snapshot, potCbb: 500 })))
        .ok,
      false,
    );
    const h = await f.call("game_practice_start", ask(snapshot));
    assert.equal(h.pot, 550);
    assert.deepEqual(h.stacks, [9750, 9750]);
    assert.equal(h.events.length, 0);
    assert.deepEqual(h.heroCards, ["Ah", "As"]);
    assert(!JSON.stringify(h).includes("KsKh"));
    const handId = h.id;
    await f.call("game_mark", { handId, decision: 0 });
    assert.equal(
      (
        await f.raw("game_practice_control", {
          handId,
          handRevision: 0,
          operation: "stop",
        })
      ).ok,
      false,
    );
    const stopped = await f.call("game_practice_control", {
      handId,
      handRevision: 1,
      operation: "stop",
    });
    assert(stopped.stopped && !stopped.complete);
    assert.equal(stopped.events.length, 0);
    const backup = await f.call<{
      payload: {
        hands: { practice: { root: { ranges: Record<string, number>[] } } }[];
      };
      checksum: string;
    }>("game_export");
    assert.deepEqual(backup.payload.hands[0].practice.root.ranges, [
      { AhAs: 0.37125 },
      { KhKs: 1 },
    ]);
    const forged = structuredClone(backup);
    forged.payload.hands[0].practice.root.ranges[0].AhAs = 1;
    forged.checksum = hash(forged.payload);
    assert.equal((await g.raw("game_import", { backup: forged })).ok, false);
    assert.deepEqual(await g.call("game_list"), []);
    await g.call("game_import", { backup });
    g.reopen();
    assert.deepEqual(await g.call("game_get", { handId }), stopped);
  } finally {
    f.close();
    g.close();
  }
});
test("seeded positions, legal actions and intervening restarts hold across multi-street games and style opponents", async () => {
  const f = fixture();
  try {
    let actions = 0;
    for (const hero of [0, 1])
      for (const opponent of ["balanced", "tight", "aggressive"]) {
        let hand = await f.call("game_practice_start", {
          hero,
          opponent,
          seed: opponent + "-" + hero,
          source: {
            ...source,
            board: board.slice(0, 3),
            betPotFractions: [0.5, 0.6, 0.7],
          },
        });
        const handId = hand.id;
        let restored = false;
        while (!hand.complete) {
          assert.equal(hand.actor, hero);
          assert(hand.legal.length > 0);
          assert(!hand.trainingRevealed);
          assert.equal(hand.pot + hand.stacks[0] + hand.stacks[1], 4351);
          assert.equal(
            new Set([...hand.board, ...hand.heroCards]).size,
            hand.board.length + 2,
          );
          if (!restored && hand.street === 2) {
            f.reopen();
            assert.deepEqual(await f.call("game_get", { handId }), hand);
            restored = true;
          }
          const action = hand.legal.find(
            (a) => a.kind === "check" || a.kind === "call",
          );
          assert(action);
          const previous = hand;
          hand = await f.call("game_act", {
            handId,
            handRevision: hand.revision,
            kind: action.kind,
          });
          assert.equal(hand.revision, previous.revision + 1);
          assert.deepEqual(
            hand.events.slice(0, previous.events.length),
            previous.events,
          );
          actions++;
        }
        assert.equal(hand.board.length, 5);
        assert.equal(
          new Set([
            ...hand.heroCards,
            ...hand.board,
            ...hand.trainingRevealed![1 - hero],
          ]).size,
          9,
        );
        assert.equal(hand.stacks[0] + hand.stacks[1], 4351);
        assert(
          hand.botDecisions?.every(
            (d) =>
              d.actor !== hero &&
              d.executed === "hu-practice/" + opponent + "/1",
          ),
        );
      }
    assert(actions >= 12);
  } finally {
    f.close();
  }
});
test("finished snapshots reconcile actual refunds and repeated prefixes without exposing a live or undealt card", async () => {
  const f = fixture();
  try {
    const h = await f.call("game_practice_start", request);
    const handId = h.id;
    const denied = await f.raw("game_practice_snapshot", { handId });
    assert(!denied.ok && denied.code === "INFORMATION_RESTRICTED");
    const done = await f.call("game_act", {
      handId,
      handRevision: 0,
      kind: "raise",
      amount: 1225,
    });
    assert(done.complete);
    const snapshot = practiceSnapshotSchema.parse(
      await f.call("game_practice_snapshot", { handId }),
    );
    const origin = await f.call<ResearchSource>("game_research", {
      handId,
      decision: 0,
    });
    const full = await f.call<ResearchSource>("game_study_get", {
      studyId: origin.id,
    });
    assert.deepEqual(full.practiceOrigin?.ranges, snapshot.root.ranges);
    assert.equal(full.practiceOrigin?.rootHash, snapshot.rootHash);
    assert.equal(full.root?.stack, 850);
    assert.equal(full.snapshot.board.length, 4);
    assert.equal(snapshot.version, "practice-snapshot/1");
    assert.equal(snapshot.root.potCbb, 501);
    assert.equal(snapshot.combos[0], "7d7h");
    assert.equal(snapshot.actions[0].toCbb, 1225);
    assert.equal(snapshot.actions[1].callCbb, 850);
    assert.equal(snapshot.actions[1].uncallableCbb, 375);
    assert.equal(
      snapshot.returnedCbb[0],
      done.events[1].kind === "call" ? 375 : 1225,
    );
    assert.deepEqual(snapshot.finalStacksCbb, done.stacks);
    assert.deepEqual(snapshot.board, done.board);
    assert(!("seed" in snapshot || "deck" in snapshot));
    assert(
      !practiceSnapshotSchema.safeParse({ ...snapshot, returnedCbb: [0, 0] })
        .success,
    );
    assert(
      !practiceSnapshotSchema.safeParse({
        ...snapshot,
        combos: ["7d7h", "7h7d"],
      }).success,
    );
    assert(
      !practiceSnapshotSchema.safeParse({
        ...snapshot,
        actions: [
          { ...snapshot.actions[0], addedCbb: 12 },
          snapshot.actions[1],
        ],
      }).success,
    );
    const bot = await f.raw("game_practice_repeat", {
      handId,
      mode: "decision",
      decision: 1,
    });
    assert(!bot.ok);
    const again = await f.call("game_practice_repeat", {
      handId,
      mode: "decision",
      decision: 0,
    });
    assert.notEqual(again.id, handId);
    assert.deepEqual(again.heroCards, h.heroCards);
    assert.deepEqual(again.board, h.board);
    assert.deepEqual(again.legal, h.legal);
    assert.equal(again.practice?.repeatFrom, 0);
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId: again.id }), again);
    const repeated = await f.call("game_act", {
      handId: again.id,
      handRevision: again.revision,
      kind: "raise",
      amount: 1225,
    });
    assert.deepEqual(repeated.events, done.events);
    assert.deepEqual(repeated.stacks, done.stacks);
    const guided = await f.call<{ guided: boolean }>("game_practice_review", {
      handId: again.id,
      decision: 0,
    });
    assert.equal(guided.guided, true);
    assert.deepEqual(
      await f.call("game_practice_snapshot", { handId }),
      snapshot,
    );
    const fresh = await f.call("game_practice_repeat", {
      handId,
      mode: "fresh",
    });
    assert.equal(fresh.practice?.repeatFrom, undefined);
    assert.deepEqual(fresh.practice?.stacksCbb, h.practice?.stacksCbb);
    assert(!("combos" in fresh) && !("root" in fresh.practice!));
  } finally {
    f.close();
  }
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "as-practice-"));
  let store = new DiskStore(directory, "local"),
    game = new GameService(store);
  const close = () => {
    game.close();
    store.close();
  };
  const raw = (tool: GameTool, input: Record<string, unknown> = {}) =>
    game.execute(tool, {
      workspaceId: "local",
      requestId: crypto.randomUUID(),
      expectedRevision: store.state.revision,
      ...input,
    });
  async function call<T = HandView>(
    tool: GameTool,
    input: Record<string, unknown> = {},
  ): Promise<T> {
    const reply = await raw(tool, input);
    assert(reply.ok, JSON.stringify(reply));
    return reply.data as T;
  }
  return {
    raw,
    call,
    reopen() {
      close();
      store = new DiskStore(directory, "local");
      game = new GameService(store);
    },
    close() {
      close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
test("weighted HU practice persists in the hand store, hides the deal, rejects conflicting starts and restores deterministically", async () => {
  const f = fixture();
  try {
    for (const bad of [
      { ...request, source: { ...source, board: ["9d", "9d", "2d"] } },
      {
        ...request,
        source: { ...source, ranges: [{ AsQs: 1, QsAs: 0.2 }, { AcQc: 1 }] },
      },
      {
        ...request,
        source: { ...source, ranges: [{ "7d7h": 1 }, { "7dJs": 1 }] },
      },
      { ...request, source: { ...source, potCbb: -1 } },
      { ...request, source: { ...source, stacksCbb: [0, 900] } },
      {
        ...request,
        source: { ...source, ranges: [{ "7d7h": 1.01 }, { AcQc: 1 }] },
      },
      { ...request, heroCombo: "JhJs" },
      { ...request, hero: "random" },
      { ...request, opponent: "policy" },
    ])
      assert.equal((await f.raw("game_practice_start", bad)).ok, false);
    const start = await f.call("game_practice_start", request);
    assert.equal(start.actor, 0);
    assert.equal(start.hero, 0);
    assert.deepEqual(start.heroCards, ["7d", "7h"]);
    assert.deepEqual(start.board, board);
    assert.equal(start.pot, 501);
    assert.deepEqual(start.stacks, [3000, 850]);
    assert(
      !/repeat-27|AsQs|AcQc|deck|ranges":\[|trainingRevealed/.test(
        JSON.stringify(start),
      ),
    );
    assert.equal(start.legal.find((a) => a.kind === "raise")?.min, 100);
    const handId = start.id;
    assert.equal((await f.raw("game_practice_start", request)).ok, false);
    assert.equal((await f.raw("game_export")).ok, false);
    assert.equal(
      (await f.raw("game_review", { handId, decision: 0 })).ok,
      false,
    );
    assert.equal(
      (
        await f.raw("game_act", {
          handId,
          handRevision: 0,
          kind: "raise",
          amount: 99,
        })
      ).ok,
      false,
    );
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId }), start);
    const end = await f.call("game_act", {
      handId,
      handRevision: 0,
      kind: "raise",
      amount: 1225,
    });
    assert(end.complete);
    assert.equal(end.events[0].amount, 1225);
    assert(["fold", "call"].includes(end.events[1].kind));
    assert.equal(end.stacks[0] + end.stacks[1], 4351);
    const review = await f.call("game_review", { handId, decision: 0 });
    assert.deepEqual(review.board, board);
    assert.equal(review.events.length, 0);
    const again = await f.call("game_practice_start", request);
    const replay = await f.call("game_act", {
      handId: again.id,
      handRevision: 0,
      kind: "raise",
      amount: 1225,
    });
    assert.deepEqual(replay.events, end.events);
    assert.deepEqual(replay.board, end.board);
    assert.deepEqual(replay.trainingRevealed, end.trainingRevealed);
  } finally {
    f.close();
  }
});
