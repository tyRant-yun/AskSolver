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
  FramePage,
  GameTool,
  HandView,
  ResearchSource,
} from "../../src/modules/play/domain.ts";

import { practiceSeed } from "../../src/modules/analysis/practice-origin.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { practiceSnapshotSchema } from "../../src/modules/play/practice-snapshot.ts";

import {
  example,
  preparePractice,
} from "../../src/modules/play/practice-draft.ts";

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

    // The folded small blind is not an extra 25 cbb from each survivor.
    const flop = await g.call("game_practice_start", {
      ...ask(snapshot),
      source: { ...ask(snapshot).source, board: board.slice(0, 3) },
    });
    const jam = await g.call("game_act", {
      handId: flop.id,
      handRevision: 0,
      kind: "raise",
      amount: 9750,
    });
    assert(jam.complete);
    const net = jam.stacks.map((x) => x - 10000);
    assert.equal(net[0] + net[1], 50);
    const [item] = await g.call<{ net: number }[]>("game_list");
    assert.equal(item.net, net[0]);
    assert.deepEqual(jam.practice?.result, {
      basis: "preflop",
      netCbb: net,
      deadCbb: 50,
      awardedCbb: jam.events.at(-1)?.kind === "fold" ? 550 : 20050,
    });
    g.reopen();
    assert.deepEqual(
      (await g.call("game_get", { handId: flop.id })).practice?.result,
      jam.practice?.result,
    );
    const replay = await g.call("game_review", {
      handId: flop.id,
      decision: 0,
    });
    assert.equal(replay.practice?.result, undefined);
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
      for (const opponent of [
        "balanced",
        "tight",
        "loose",
        "aggressive",
        "teacher",
        "pool",
      ]) {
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
              d.executed === "hu-practice/" + opponent + "/2" &&
              !!d.method,
          ),
        );
      }
    assert(actions >= 12);
  } finally {
    f.close();
  }
});
test("preflight of a full river practice keeps all 1081 physical combos and the actual effective price", async () => {
  const f = fixture();
  try {
    const river = [...board, "4s"],
      free = deck.filter((c) => !river.includes(c));
    const weights = Object.fromEntries(
      free.flatMap((a, i) => free.slice(i + 1).map((b) => [a + b, 0.75])),
    );
    const h = await f.call("game_practice_start", {
      ...request,
      source: { ...source, board: river, ranges: [weights, weights] },
    });
    const handId = h.id;
    const hand = await f.call("game_act", {
      handId,
      handRevision: 0,
      kind: "raise",
      amount: 1225,
    });
    assert(hand.complete);
    const link = await f.call<ResearchSource>("game_research", {
      handId,
      decision: 0,
    });
    const saved = await f.call<ResearchSource>("game_study_get", {
      studyId: link.id,
    });
    const { draft } = practiceSeed(saved, hand);
    assert.equal(draft.model, "compressed");
    assert.equal(draft.stack, "8.5");
    const frame = compactFrame(draft).split("\n");
    for (const handList of frame.slice(5, 7))
      assert.equal(handList.split(",").length, 1081);
    assert.equal(frame[7], "0/16966/-/-/-");
    const wrong = {
      ...saved,
      root: { ...saved.root!, pot: 20000, stack: 5000 },
    };
    assert.throws(() => practiceSeed(wrong, hand), /金额/);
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

const preflop = {
  line: "3bp",
  depth: "100",
  open: "2.5",
  three: "8",
  four: "21",
  table: "hu",
  first: "BTN/SB",
  second: "BB",
} as const;

test("closed preflop paths conserve chips and bind actual seats, amounts and input weights", () => {
  for (const [line, paid] of [
    ["limp", 100],
    ["iso", 250],
    ["srp", 250],
    ["3bp", 800],
    ["4bp", 2100],
  ] as const) {
    const { source, details } = preparePractice(
      { ...example, preflop: { ...preflop, line } },
      "ranges",
    );
    assert.equal(source.kind, "snapshot");
    assert.equal(details?.line, line);
    assert.deepEqual(details?.seats, { oop: "BB", ip: "BTN/SB" });
    assert.equal(details?.potCbb, paid * 2);
    assert.equal(details?.stackCbb, 10000 - paid);
    assert.equal(details?.history.at(-1)?.toCbb, paid);
    assert.equal(Object.keys(details!.oop).length, 24);
  }
  const seats = preparePractice(
    {
      ...example,
      preflop: {
        ...preflop,
        table: "6max",
        first: "BTN",
        second: "BB",
        line: "srp",
      },
    },
    "ranges",
  ).details!;
  assert.equal(seats.potCbb, 550);
  assert.equal(seats.history.filter((h) => h.action === "fold").length, 4);
  assert.deepEqual(seats.seats, { oop: "BB", ip: "BTN" });
  for (const bad of [
    { three: "3.99" },
    { depth: "8" },
    { open: "2.501" },
    { second: "BTN/SB" as const },
  ]) {
    assert.throws(() =>
      preparePractice(
        { ...example, preflop: { ...preflop, ...bad } },
        "ranges",
      ),
    );
  }
  assert.throws(() =>
    preparePractice({ ...example, preflop, board: "As 3s 4s 8s" }, "ranges"),
  );
});

test("random flops follow private ranges, survive reopen, replay exactly and exchange seats only on a new deal", async () => {
  const f = fixture(),
    g = fixture();
  try {
    async function finish(h: HandView) {
      for (let i = 0; i < 8 && !h.complete; i++) {
        const kind = h.legal.find(
          (x) => x.kind === "check" || x.kind === "call",
        )?.kind;
        assert(kind);
        h = await f.call("game_act", {
          handId: h.id,
          handRevision: h.revision,
          kind,
        });
      }
      assert(h.complete);
      return h;
    }
    const ask = { ...request, source: { ...source, board: "random" } };
    const h = await f.call("game_practice_start", ask);
    assert.equal(h.practice?.randomFlop, true);
    assert.equal(new Set([...h.board, ...h.heroCards]).size, 5);
    assert(!("seed" in h || "ranges" in h.practice! || "root" in h.practice!));
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId: h.id }), h);
    const done = await finish(h);
    const getSnapshot = async (handId: string) =>
      practiceSnapshotSchema.parse(
        await f.call("game_practice_snapshot", { handId }),
      );
    const snap = await getSnapshot(h.id);
    assert.deepEqual(snap.root.board, h.board);
    assert.equal(
      new Set([
        ...snap.board,
        ...snap.combos.flatMap((c) => [c.slice(0, 2), c.slice(2)]),
      ]).size,
      9,
    );
    const repeat = await f.call("game_practice_repeat", {
      handId: h.id,
      mode: "decision",
      decision: 0,
    });
    assert.deepEqual(repeat.board, h.board);
    assert.deepEqual(repeat.heroCards, h.heroCards);
    assert.deepEqual((await finish(repeat)).events, done.events);
    const fresh = await f.call("game_practice_repeat", {
      handId: h.id,
      mode: "fresh",
    });
    assert.equal(fresh.practice?.randomFlop, true);
    assert.equal(fresh.practice?.repeatFrom, undefined);
    assert.equal(fresh.practice?.hero, 0);
    await finish(fresh);
    assert.deepEqual((await getSnapshot(fresh.id)).root.board, fresh.board);
    const swap = await f.call("game_practice_repeat", {
      handId: h.id,
      mode: "swap",
    });
    assert.equal(swap.practice?.hero, 1);
    assert.equal(swap.practice?.repeatFrom, undefined);
    assert(!("botDecisions" in swap || "root" in swap.practice!));
    await finish(swap);
    const sameSeed = await f.call("game_practice_start", ask);
    assert.deepEqual(h.board, sameSeed.board);
    assert.deepEqual((await finish(sameSeed)).board, done.board);
    const draft = preparePractice(
      { ...example, randomFlop: true, preflop },
      "ranges",
    );
    assert(draft.source.kind === "snapshot");
    assert.equal(draft.source.board, "random");
    const custom = await f.call("game_practice_start", {
      ...request,
      source: draft.source,
    });
    assert.equal(custom.practice?.potCbb, 1600);
    assert.deepEqual(custom.practice?.stacksCbb, [9200, 9200]);
    await finish(custom);
    const customSnapshot = await getSnapshot(custom.id);
    assert.deepEqual(JSON.parse(customSnapshot.root.rangeSnapshot!).history, [
      { seat: "BTN/SB", action: "raise", toCbb: 250 },
      { seat: "BB", action: "raise", toCbb: 800 },
      { seat: "BTN/SB", action: "call", toCbb: 800 },
    ]);
    const backup = await f.call("game_export");
    await g.call("game_import", { backup });
    assert.deepEqual(
      await g.call("game_practice_snapshot", { handId: custom.id }),
      customSnapshot,
    );
    assert(
      !(
        await f.raw("game_practice_start", {
          ...ask,
          source: { kind: "study", studyId: "a".repeat(64), board: "random" },
        })
      ).ok,
    );
  } finally {
    f.close();
    g.close();
  }
});

test("custom pressure respects closed frequency budgets, hides methods live and replays its own profile", async () => {
  const f = fixture(),
    g = fixture();
  try {
    const tuning = { kind: "custom", betPct: 100, foldPct: 0, raisePct: 0 };
    const ask = {
      source: { ...source, board: [...board, "4d"] },
      hero: 1,
      opponent: "custom",
      seed: "pressure",
      tuning,
    };
    for (const invalid of [
      { ...ask, tuning: undefined },
      { ...ask, tuning: { ...tuning, raisePct: 60, foldPct: 41 } },
      { ...ask, tuning: { ...tuning, betPct: -1 } },
      { ...ask, tuning: { ...tuning, heroCards: ["Ad", "Kc"] } },
      { ...ask, opponent: "balanced" },
      { ...ask, opponent: "teacher" },
    ])
      assert(!(await f.raw("game_practice_start", invalid)).ok);
    const h = await f.call("game_practice_start", ask);
    assert.deepEqual(h.events, [
      { kind: "raise", actor: 0, amount: 376, street: 3 },
    ]);
    assert(
      !(
        "botDecisions" in h ||
        "tuning" in h.practice! ||
        "elapsedMs" in h.practice!
      ),
    );
    assert.equal(h.practice?.opponent, "custom");
    f.reopen();
    const end = await f.call("game_act", {
      handId: h.id,
      handRevision: 0,
      kind: "call",
    });
    assert(end.complete);
    const snap = practiceSnapshotSchema.parse(
      await f.call("game_practice_snapshot", { handId: h.id }),
    );
    assert.deepEqual(snap.tuning, tuning);
    assert.equal(snap.bot[0].executed, "hu-practice/custom/2");
    assert.equal(snap.bot[0].method, "fixed");
    const backup = await f.call<{
      checksum: string;
      payload: {
        hands: {
          practice: { tuning: typeof tuning };
          botDecisions: { method: string }[];
        }[];
      };
    }>("game_export");
    for (const field of ["method", "tuning"]) {
      const forged = structuredClone(backup),
        hand = forged.payload.hands[0];
      if (field === "method") hand.botDecisions[0].method = "archive";
      else hand.practice.tuning.betPct = 0;
      forged.checksum = hash(forged.payload);
      assert(!(await g.raw("game_import", { backup: forged })).ok, field);
    }
    await g.call("game_import", { backup });
    const replay = await g.call("game_practice_repeat", {
      handId: h.id,
      mode: "decision",
      decision: 1,
    });
    assert.deepEqual(replay.events, h.events);
    const swap = await f.call("game_practice_repeat", {
      handId: h.id,
      mode: "swap",
    });
    assert.equal(swap.practice?.hero, 0);
    const settled = await f.call("game_act", {
      handId: swap.id,
      handRevision: 0,
      kind: "raise",
      amount: 100,
    });
    assert.equal(settled.events[1]?.kind, "call");
    assert.equal(settled.practice?.opponent, "custom");
  } finally {
    f.close();
    g.close();
  }
});

test("Balanced v3 hides its route in play, restores the actual menu and rejects altered search receipts", async () => {
  const f = fixture(),
    g = fixture();
  try {
    const config = {
      source: {
        kind: "ranges",
        board: ["2c", "8s", "Jh", "3c", "4d"],
        potCbb: 500,
        stacksCbb: [500, 500],
        betPotFractions: [0.5, 0.66, 1],
        ranges: [{ "7c7h": 1 }, { AcAd: 1, "6c6d": 1 }],
      },
      opponent: "balanced",
      hero: 0,
      heroCombo: "7c7h",
      seed: "balanced-v3",
      tuning: { kind: "balanced", search: true },
    };
    const h = await f.call("game_practice_start", config);
    assert(!("botDecisions" in h || "tuning" in h.practice! || "search" in h));
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId: h.id }), h);
    const play = (hand: HandView, amount: number) =>
      f.call("game_act", {
        handId: hand.id,
        handRevision: hand.revision,
        kind: "raise",
        amount,
      });
    const end = await play(h, 500);
    assert(end.complete);
    const snap = practiceSnapshotSchema.parse(
      await f.call("game_practice_snapshot", { handId: h.id }),
    );
    assert.equal(snap.bot[0].executed, "hu-practice/balanced/3");
    assert.equal(snap.bot[0].method, "sweep");
    assert.deepEqual(snap.bot[0].search, {
      status: "used",
      rounds: 1024,
      priceCbb: 500,
    });
    const backup = await f.call<{
      checksum: string;
      payload: { hands: { botDecisions: typeof snap.bot }[] };
    }>("game_export");
    for (const patch of [
      { method: "archive" },
      { search: { status: "used", rounds: 16, priceCbb: 500 } },
      { search: { status: "used", rounds: 1024, priceCbb: 499 } },
      { method: "local", search: { status: "v2", reason: "price" } },
    ]) {
      const forged = structuredClone(backup);
      Object.assign(forged.payload.hands[0].botDecisions[0], patch);
      forged.checksum = hash(forged.payload);
      assert(
        !(await g.raw("game_import", { backup: forged })).ok,
        JSON.stringify(patch),
      );
    }
    await g.call("game_import", { backup });
    assert.deepEqual(
      await g.call("game_practice_snapshot", { handId: h.id }),
      snap,
    );
    const repeat = await g.call("game_practice_repeat", {
      handId: h.id,
      mode: "decision",
      decision: 0,
    });
    const again = await g.call("game_act", {
      handId: repeat.id,
      handRevision: repeat.revision,
      kind: "raise",
      amount: 500,
    });
    assert.deepEqual(again.events, end.events);
    assert.deepEqual(again.botDecisions?.[0].search, snap.bot[0].search);
    const different = await play(
      await f.call("game_practice_start", config),
      499,
    );
    const done = different.complete
      ? different
      : await f.call("game_act", {
          handId: different.id,
          handRevision: different.revision,
          kind: "call",
        });
    assert(done.complete);
    assert.deepEqual(done.botDecisions?.[0].search, {
      status: "v2",
      reason: "price",
    });
    const old = await play(
      await f.call("game_practice_start", { ...config, tuning: undefined }),
      500,
    );
    assert.equal(old.botDecisions?.[0].executed, "hu-practice/balanced/2");
    assert.equal(old.botDecisions?.[0].search, undefined);
  } finally {
    f.close();
    g.close();
  }
});

test("Balanced v4 restores a raised hand, accounts for a short shove and checks both receipts", async () => {
  const f = fixture(),
    g = fixture();
  try {
    const config = {
      source: {
        kind: "ranges",
        board: ["2s", "Jc", "Qh", "9s", "As"],
        potCbb: 1000,
        stacksCbb: [2300, 2300],
        betPotFractions: [0.5, 0.66, 0.5],
        ranges: [
          { "8cTc": 1, "2cJs": 0.3, "7sKc": 0.5, "2cQs": 0.1 },
          {
            "3s6d": 0.5,
            "4c6s": 0.9,
            "2d5d": 1,
            "5sJs": 0.5,
            "4sKc": 0.9,
            "7cJs": 0.3,
          },
        ],
      },
      opponent: "balanced",
      hero: 0,
      heroCombo: "8cTc",
      seed: "balanced-v4-2",
      tuning: { kind: "balanced", search: true, raises: true },
    };
    const bet = (h: HandView, amount: number) =>
      f.call("game_act", {
        handId: h.id,
        handRevision: h.revision,
        kind: "raise",
        amount,
      });
    const h = await f.call("game_practice_start", config);
    const raised = await bet(h, 500);
    assert.deepEqual(
      raised.events.map((a) => a.amount),
      [500, 1500],
    );
    assert(
      !raised.complete &&
        !("botDecisions" in raised || "tuning" in raised.practice!),
    );
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId: h.id }), raised);
    const done = await bet(raised, 2300);
    assert(done.complete);
    const snap = practiceSnapshotSchema.parse(
      await f.call("game_practice_snapshot", { handId: h.id }),
    );
    assert.deepEqual(snap.tuning, config.tuning);
    const frames = await f.call<FramePage>("game_transition_query", {
      handId: done.id,
      handRevision: done.revision,
      batchId: done.transition!.batchId,
    });
    assert(
      frames.items.some(
        ({ view }) => !view.complete && view.events.length >= 3,
      ),
    );
    for (const { view } of frames.items) {
      if (!view.complete) {
        assert.equal(
          view.botDecisions,
          undefined,
          "unfinished practice replay must hide strategy and elapsed time",
        );
        assert.equal(view.trainingRevealed, undefined);
        assert(!view.practice?.result);
      }
    }
    assert.deepEqual(frames.items.at(-1)?.view.botDecisions, done.botDecisions);

    assert.deepEqual(
      snap.actions.map((a) => [a.kind, a.toCbb, a.addedCbb, a.callCbb]),
      [
        ["raise", 500, 500, 0],
        ["raise", 1500, 1500, 500],
        ["raise", 2300, 1800, 1000],
        ["call", 2300, 800, 800],
      ],
    );
    assert.equal(snap.bot.length, 2);
    const receipt = {
      status: "raises",
      fraction: 0.5,
      targetsCbb: [500, 1500, 2300],
      rounds: 768,
    };
    for (const [i, b] of snap.bot.entries()) {
      assert.equal(b.sequence, 2 * i + 1);
      assert.equal(b.executed, "hu-practice/balanced/4");
      assert.equal(b.method, "sweep");
      assert.deepEqual(b.search, receipt);
    }
    const backup = await f.call<{
      checksum: string;
      payload: { hands: { botDecisions: typeof snap.bot }[] };
    }>("game_export");
    for (const [i, patch] of [
      { fraction: 0.49 },
      { rounds: 16 },
      { targetsCbb: [500, 1500, 2299] },
    ].entries()) {
      const forged = structuredClone(backup);
      Object.assign(forged.payload.hands[0].botDecisions[i % 2], {
        search: { ...receipt, ...patch },
      });
      forged.checksum = hash(forged.payload);
      assert(
        !(await g.raw("game_import", { backup: forged })).ok,
        JSON.stringify(patch),
      );
    }
    await g.call("game_import", { backup });
    assert.deepEqual(
      await g.call("game_practice_snapshot", { handId: h.id }),
      snap,
    );
    const retry = await g.call("game_practice_repeat", {
      handId: h.id,
      mode: "decision",
      decision: 2,
    });
    assert.deepEqual(retry.events, raised.events);
    const replay = await g.call("game_act", {
      handId: retry.id,
      handRevision: retry.revision,
      kind: "raise",
      amount: 2300,
    });
    assert.deepEqual(replay.events, done.events);
    assert.deepEqual(
      replay.botDecisions?.map((b) => b.search),
      [receipt, receipt],
    );
    const off = await bet(await f.call("game_practice_start", config), 499);
    const end = off.complete
      ? off
      : await f.call("game_act", {
          handId: off.id,
          handRevision: off.revision,
          kind: "call",
        });
    assert.deepEqual(end.botDecisions?.[0].search, {
      status: "v2",
      reason: "price",
    });
  } finally {
    f.close();
    g.close();
  }
});

test("interrupted or expired range search commits neither side nor a successful receipt", async (t) => {
  const f = fixture();
  try {
    const h = await f.call("game_practice_start", {
      source: {
        kind: "ranges",
        board: ["2c", "8s", "Jh", "3c", "4d"],
        potCbb: 1000,
        stacksCbb: [2300, 2300],
        betPotFractions: [0.5, 0.66, 0.5],
        ranges: [{ "7c7h": 1 }, { AcAd: 1, "6c6d": 1 }],
      },
      hero: 0,
      seed: "stop-and-retry",
      opponent: "balanced",
      tuning: { kind: "balanced", search: true, raises: true },
    });
    const input = {
      handId: h.id,
      handRevision: h.revision,
      requestId: crypto.randomUUID(),
      kind: "raise",
      amount: 500,
    };
    // All replays use the real rules worker. Arrange an interruption after
    // replay of the human action, while the public search has yielded.
    const replay = Rules.prototype.replay;
    const now = performance.now.bind(performance);
    let elapsed = 0;
    const clock = t.mock.method(performance, "now", () => now() + elapsed);
    for (const close of [false, true]) {
      let interrupted = false;
      const hook = t.mock.method(
        Rules.prototype,
        "replay",
        async function (this: Rules, input: Parameters<typeof replay>[0]) {
          const row = await replay.call(this, input);
          if (input.actions.length === 1)
            setImmediate(() => {
              if (close) f.reopen();
              else elapsed += 1000;
              interrupted = true;
            });
          return row;
        },
      );
      const denied = await f.raw("game_act", input);
      hook.mock.restore();
      assert(interrupted);
      assert(!denied.ok);
      assert.match(denied.message, close ? /取消河牌搜索/ : /河牌搜索超时/);
      if (!close) f.reopen();
      assert.deepEqual(await f.call("game_get", { handId: h.id }), h);
    }
    clock.mock.restore();
    const retry = await f.call("game_act", input);
    assert.equal(retry.revision, h.revision + 1);
    assert.equal(retry.events[0].amount, 500);
    assert.equal(retry.events.length, 2);
    assert.deepEqual(await f.call("game_act", input), retry);
  } finally {
    f.close();
  }
});

test("a long all-in and its decision replay keep every frame below the page limit", async () => {
  const f = fixture();
  try {
    let h = await f.call("game_practice_start", {
      source: {
        kind: "ranges",
        board: ["Jh", "9d", "2d"],
        potCbb: 100,
        stacksCbb: [20000, 20000],
        betPotFractions: [0.1, 0.1, 0.1],
        ranges: [{ "7d7h": 1 }, { AsQs: 1 }],
      },
      hero: 0,
      opponent: "custom",
      seed: "long-postflop",
      tuning: { kind: "custom", betPct: 100, raisePct: 100, foldPct: 0 },
    });
    let final = 0;
    for (let i = 0; !h.complete && i < 100; i++) {
      final = h.events.length;
      const raise = h.legal.find((a) => a.kind === "raise");
      h = await f.call("game_act", {
        handId: h.id,
        handRevision: h.revision,
        ...(raise ? { kind: "raise", amount: raise.min } : { kind: "call" }),
      });
    }
    assert(h.complete && final >= 20);
    const trace = async (hand: HandView) => {
      const events = [];
      let offset = 0;
      for (;;) {
        const page = await f.call<FramePage>("game_transition_query", {
          handId: hand.id,
          handRevision: hand.revision,
          batchId: hand.transition!.batchId,
          offset,
          limit: 16,
        });
        assert(Buffer.byteLength(JSON.stringify(page)) <= 65536);
        assert(page.items.length > 0);
        for (const item of page.items) {
          assert.equal(item.sequence, events.length);
          events.push(item);
        }
        if (page.nextOffset === null) {
          assert.equal(events.length, page.total);
          break;
        }
        assert.equal(page.nextOffset, events.length);
        offset = page.nextOffset;
      }
      assert.deepEqual(events.at(-1)?.view.events, hand.events);
      return events.length;
    };
    assert((await trace(h)) > 1);
    const resumed = await f.call("game_practice_repeat", {
      handId: h.id,
      mode: "decision",
      decision: final,
    });
    assert.deepEqual(resumed.events, h.events.slice(0, final));
    assert((await trace(resumed)) > 16);
  } finally {
    f.close();
  }
});

test("explicit action cancellation is bound to the active hand, version and exact request across restart", async (t) => {
  const f = fixture();
  try {
    const h = await f.call("game_practice_start", {
      source: {
        kind: "ranges",
        board: ["2c", "8s", "Jh", "3c", "4d"],
        potCbb: 1000,
        stacksCbb: [2300, 2300],
        betPotFractions: [0.5, 0.66, 0.5],
        ranges: [{ "7c7h": 1 }, { AcAd: 1, "6c6d": 1 }],
      },
      hero: 0,
      opponent: "balanced",
      seed: "cancel-race",
      tuning: { kind: "balanced", search: true, raises: true },
    });
    const id = crypto.randomUUID();
    const act = {
      handId: h.id,
      handRevision: h.revision,
      requestId: id,
      kind: "raise",
      amount: 500,
    };
    const cancel = {
      handId: h.id,
      cancellationId: id,
      actionRevision: h.revision,
    };
    function gate() {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      return { promise, resolve };
    }
    const pending = gate();
    const release = gate();
    const replay = Rules.prototype.replay;
    const hook = t.mock.method(
      Rules.prototype,
      "replay",
      async function (this: Rules, input: Parameters<typeof replay>[0]) {
        const r = await replay.call(this, input);
        if (input.actions.length === 1) {
          pending.resolve();
          await release.promise;
        }
        return r;
      },
    );
    const first = f.raw("game_act", act);
    const duplicate = f.raw("game_act", act);
    let accepted;
    try {
      await Promise.race([
        pending.promise,
        first.then((r) => {
          throw Error("action didn't enter replay " + JSON.stringify(r));
        }),
      ]);
      const rejected = await f.raw("game_practice_cancel", {
        handId: h.id,
        cancellationId: id,
      });
      assert(!rejected.ok && rejected.code === "INFORMATION_RESTRICTED");
      for (const change of [
        { handId: crypto.randomUUID() },
        { actionRevision: 1 },
        { cancellationId: crypto.randomUUID() },
      ]) {
        assert.deepEqual(
          await f.call("game_practice_cancel", { ...cancel, ...change }),
          { cancelled: false },
        );
      }
      accepted = await f.call("game_practice_cancel", cancel);
    } finally {
      hook.mock.restore();
      release.resolve();
      await Promise.all([first, duplicate]);
    }
    assert.deepEqual(accepted, { cancelled: true });
    const ended = await first;
    assert(!ended.ok && ended.code === "CANCELLED");
    assert.deepEqual(await duplicate, ended);
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId: h.id }), h);
    assert.deepEqual(await f.raw("game_act", act), ended);
    const collision = await f.raw("game_act", { ...act, amount: 499 });
    assert(!collision.ok && collision.code === "IDEMPOTENCY_CONFLICT");
    const next = { ...act, requestId: crypto.randomUUID() };
    const committed = await f.call("game_act", next);
    assert.deepEqual(
      await f.call("game_practice_cancel", {
        ...cancel,
        cancellationId: next.requestId,
      }),
      { cancelled: false },
    );
    assert.equal(committed.revision, h.revision + 1);
    assert.deepEqual(await f.call("game_act", next), committed);
    assert.deepEqual(await f.call("game_get", { handId: h.id }), committed);
  } finally {
    f.close();
  }
});

test("v5 prices survive reopen, overage, replay and validated import without an EV answer", async () => {
  const f = fixture(),
    g = fixture();
  try {
    const source = {
      kind: "ranges",
      board: ["2c", "8s", "Jh", "3c", "4d"],
      potCbb: 1000,
      stacksCbb: [3033, 2300],
      betPotFractions: [0.5, 0.66, 0.5],
      ranges: [{ "7c7h": 1 }, { AcAd: 1 }],
    };
    const tuning = {
      kind: "balanced",
      search: true,
      menu: { extraBetBps: 3300, raiseBps: 5000, regularRaises: 2 },
    };
    const h = await f.call("game_practice_start", {
      source,
      opponent: "balanced",
      hero: 0,
      heroCombo: "7c7h",
      seed: "menu-overage",
      tuning,
    });
    assert.deepEqual(h.practice?.riverChoicesCbb, [330, 500, 2300]);
    assert(
      !(
        "botDecisions" in h ||
        "tuning" in h.practice! ||
        "ranges" in h.practice! ||
        "sizesCbb" in h.practice!
      ),
    );
    f.reopen();
    assert.deepEqual(await f.call("game_get", { handId: h.id }), h);
    const done = await f.call("game_act", {
      handId: h.id,
      handRevision: h.revision,
      kind: "raise",
      amount: 3033,
    });
    assert(done.complete);
    assert.deepEqual(
      done.events.map((e) => [e.kind, e.amount]),
      [
        ["raise", 3033],
        ["call", undefined],
      ],
    );
    const snapshot = async (store: typeof f) =>
      practiceSnapshotSchema.parse(
        await store.call("game_practice_snapshot", { handId: h.id }),
      );
    const snap = await snapshot(f);
    assert.deepEqual(snap.returnedCbb, [733, 0]);
    assert.deepEqual(
      snap.actions.map((a) => [a.toCbb, a.callCbb, a.uncallableCbb]),
      [
        [3033, 0, 733],
        [2300, 2300, 733],
      ],
    );
    const receipt = snap.bot[0].search;
    assert(receipt?.status === "menu");
    assert.deepEqual(receipt.targetsCbb, []);
    assert.equal(receipt.effectiveCbb, 2300);
    assert.deepEqual(receipt.added, [
      { step: 0, toCbb: 3033, effectiveCbb: 2300 },
    ]);
    assert.equal(snap.bot[0].executed, "hu-practice/balanced/5");
    const frames = await f.call<FramePage>("game_transition_query", {
      handId: h.id,
      handRevision: done.revision,
      batchId: done.transition!.batchId,
    });
    for (const { view } of frames.items)
      if (!view.complete) {
        assert.equal(view.botDecisions, undefined);
        assert.equal(view.practice?.riverChoicesCbb, undefined);
        assert.equal(view.practice?.result, undefined);
        assert.equal(view.trainingRevealed, undefined);
      }
    const review = await f.call<Record<string, unknown>>(
      "game_practice_review",
      { handId: h.id, decision: 0 },
    );
    assert.equal(review.verdict, "unrated");
    assert.equal(review.coverage, "approximate");
    assert.equal(review.lossBb, null);
    assert.equal(review.gapBb, null);
    assert.equal(review.study, null);
    assert.deepEqual(review.actions, []);
    const backup = await f.call<{
      checksum: string;
      payload: { hands: { botDecisions: typeof snap.bot }[] };
    }>("game_export");
    for (const patch of [
      { effectiveCbb: 2301 },
      { added: [] },
      { targetsCbb: [2300] },
      { rounds: 16 },
      { nodeCount: receipt.nodeCount + 1 },
    ]) {
      const edited = structuredClone(snap);
      Object.assign(edited.bot[0], { search: { ...receipt, ...patch } });
      assert(!practiceSnapshotSchema.safeParse(edited).success);
      const forged = structuredClone(backup);
      Object.assign(forged.payload.hands[0].botDecisions[0], {
        search: { ...receipt, ...patch },
      });
      forged.checksum = hash(forged.payload);
      assert(
        !(await g.raw("game_import", { backup: forged })).ok,
        JSON.stringify(patch),
      );
    }
    await g.call("game_import", { backup });
    g.reopen();
    assert.deepEqual(await snapshot(g), snap);
  } finally {
    f.close();
    g.close();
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
