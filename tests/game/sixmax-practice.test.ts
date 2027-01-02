import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { GameService } from "../../runtime/game/service.ts";
import { makeSeating } from "../../runtime/game/seating.ts";
import {
  seatContext,
  sixmaxPositions,
} from "../../src/modules/play/seating.ts";
import {
  sixmaxFixture,
  deck,
  multi,
  check,
  call,
  fold,
  raise,
} from "./sixmax-fixture.ts";
import { DiskStore, hash } from "../../runtime/store.ts";
import { AnalysisService } from "../../runtime/service.ts";
import type {
  HandView,
  GameAction,
  HandSummary,
  ResearchSource,
  FramePage,
} from "../../src/modules/play/domain.ts";
import type { HeroReferenceRange } from "../../src/modules/play/review.ts";
import { policyContext } from "../../src/modules/play/standard-hero-range.ts";
import {
  actionText,
  betSizes,
  previewSeats,
  pricedEvents,
  raiseTo,
  settlement,
  sixmaxReference,
  sixmaxStudyBlock,
} from "../../src/modules/play/sixmax-practice.ts";

const open = (directory: string) => {
  const service = new AnalysisService(new DiskStore(directory, "local"));
  const raw = (tool: string, input = {}) =>
    service.executeAsync(tool, {
      workspaceId: "local",
      expectedRevision: service.state.revision,
      requestId: crypto.randomUUID(),
      ...input,
    });
  const execute = async <T>(tool: string, input = {}): Promise<T> => {
    const r = await raw(tool, input);
    assert(r.ok, JSON.stringify(r));
    return r.data as T;
  };
  return { raw, execute, close: () => service.close() };
};
async function importHand(
  app: ReturnType<typeof open>,
  actions: GameAction[],
  hero = 5,
) {
  const { handId, backup } = await sixmaxFixture(actions, hero);
  await app.execute("game_import", { backup });
  return handId;
}

test("pre-deal positions match the real layout, without predicting random seats", () => {
  assert.deepEqual(previewSeats("random"), Array(6).fill("—"));
  for (let fixedPosition = 0; fixedPosition < 6; fixedPosition++) {
    const layout = makeSeating(6, {
      fixedPosition,
      positionMode: "fixed",
      botId: "sixmax-reference/0.2",
    });
    assert.deepEqual(
      previewSeats(String(fixedPosition)),
      seatContext(layout).positions,
    );
    if (fixedPosition === 5)
      assert.deepEqual(previewSeats("rotate"), seatContext(layout).positions);
  }
});

test("six seats · the street root must already be heads-up, including old notes and imported roots", async () => {
  const dir = mkdtempSync(join(tmpdir(), "six-study-"));
  const app = open(dir),
    restored = open(join(dir, "new"));
  try {
    const handId = await importHand(app, multi);
    const view = await app.execute<HandView>("game_get", { handId });
    assert.deepEqual(settlement(view), { pot: 1347, returned: 0, seat: 1 });
    assert.equal(pricedEvents(view)[2].openingBet, false);
    assert.equal(pricedEvents(view)[6].openingBet, true);
    assert.deepEqual(
      pricedEvents(view)
        .filter((e) => e.kind === "call")
        .map((e) => e.added),
      [267, 167, 137, 111],
    );
    const prefix = await app.execute<HandView>("game_review", {
      handId,
      decision: 8,
    });
    assert.equal(prefix.events.length, 8);
    assert.equal(prefix.actor, prefix.hero);
    assert.equal(prefix.active.filter(Boolean).length, 2);
    assert.equal(prefix.pot, 988);
    assert.equal(prefix.board.length, 3);
    assert.deepEqual(prefix.revealed, []);
    assert.equal(prefix.trainingRevealed, undefined);
    assert.equal(sixmaxStudyBlock(prefix), "multiway-root");
    const source = (decision: number) =>
      app.execute<ResearchSource>("game_research", { handId, decision });
    for (const i of [3, 6, 8]) {
      const record = await source(i);
      assert.equal(record.eligible, false);
      assert.equal(record.root, undefined);
    }
    const turn = await source(10);
    assert.equal(turn.eligible, true);
    assert.equal(turn.snapshot.board.length, 4);
    assert.equal(turn.root!.pot, 1125);
    assert.equal(turn.root!.stack, 9596);
    assert.equal(turn.root!.heroPlayer, 1);
    assert.deepEqual(turn.root!.path, [check(1)]);
    assert.equal(sixmaxStudyBlock(turn.snapshot), undefined);
    const river = await source(12);
    assert.deepEqual(river.root!.path, [raise(1, 111)]);
    assert.equal(river.root!.pot, 1125);
    assert.equal(river.snapshot.pot, 1236);
    const unavailable = await app.execute<HeroReferenceRange>(
      "game_review_hero_range",
      { handId, decision: 10 },
    );
    assert.equal(unavailable.status, "unavailable");
    assert.equal(unavailable.weights, undefined);
    assert.equal(unavailable.heroPosition, "BTN");
    assert.deepEqual(unavailable.path, [
      { position: "UTG", kind: "fold" },
      { position: "HJ", kind: "fold" },
      { position: "CO", kind: "raise", amount: 267 },
      { position: "BTN", kind: "call" },
      { position: "SB", kind: "fold" },
      { position: "BB", kind: "call" },
    ]);
    assert.equal(
      (await app.raw("game_review_hero_range", { handId, decision: 9 })).ok,
      false,
    );
    assert.deepEqual(await app.execute("game_review_bot_theory", { handId }), {
      engineId: "unavailable",
      handId,
      nodes: [],
    });
    // Simulate a legacy cached study and a backup which both advertise an invalid HU root.
    const old = await source(8);
    const legacy = {
      ...old,
      eligible: true,
      root: turn.root,
      note: "remember the third player",
    };
    const db = new DatabaseSync(join(dir, "hands.sqlite"));
    try {
      db.prepare("UPDATE studies SET document=? WHERE id=?").run(
        JSON.stringify(legacy),
        old.id,
      );
    } finally {
      db.close();
    }
    const verify = (value: ResearchSource) => {
      assert.equal(value.note, legacy.note);
      assert.equal(value.eligible, false);
      assert.equal(value.root, undefined);
    };
    verify(
      await app.execute<ResearchSource>("game_study_get", { studyId: old.id }),
    );
    const backup = await app.execute("game_export");
    await restored.execute("game_import", { backup });
    verify(
      await restored.execute<ResearchSource>("game_study_get", {
        studyId: old.id,
      }),
    );
    verify(await source(8));
    assert.deepEqual(
      (
        await restored.execute<ResearchSource>("game_study_get", {
          studyId: turn.id,
        })
      ).root,
      turn.root,
    );
  } finally {
    app.close();
    restored.close();
    rmSync(dir, { force: true, recursive: true });
  }
});

test("six-max · cents, all-in and uncalled refunds come from physical seats", async () => {
  const dir = mkdtempSync(join(tmpdir(), "six-prices-"));
  const app = open(dir);
  try {
    const handId = await importHand(app, [
      fold(2),
      fold(3),
      fold(4),
      raise(5, 10000),
      fold(0),
      fold(1),
    ]);
    const view = await app.execute<HandView>("game_get", { handId });
    assert.deepEqual(settlement(view), { pot: 250, returned: 9900, seat: 5 });
    assert.equal(
      actionText(pricedEvents(view)[3], false),
      "加注至 100 bb · 全下",
    );
    assert.equal(view.payoffs[5], 150);
    const before = await app.execute<HandView>("game_review", {
      handId,
      decision: 3,
    });
    const menu = before.legal.find((a) => a.kind === "raise")!;
    assert.equal(raiseTo("2.67", menu), 267);
    for (const invalid of [
      "1.999",
      "1.99",
      "100.01",
      "0.1e3",
      "-3",
      "",
      " 2",
      "3,50",
    ])
      assert.equal(raiseTo(invalid, menu), undefined);
    assert.deepEqual(
      betSizes(before).map(([n]) => n),
      [200, 225, 288, 350, 10000],
    );
    const expected = await app.execute<HandView>("game_review", {
      handId,
      decision: 5,
    });
    assert.equal(
      expected.legal.some((a) => a.kind === "raise"),
      false,
    );
    assert.equal(expected.legal.find((a) => a.kind === "call")!.amount, 9900);
    assert.equal(expected.stacks[1], 9900);
  } finally {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("BTN vs BB · a 0.51 bb short opening has a single all-in size and no re-raise", async () => {
  const dir = mkdtempSync(join(tmpdir(), "six-short-"));
  const app = open(dir);
  try {
    const handId = await importHand(
      app,
      [
        fold(2),
        fold(3),
        fold(4),
        raise(5, 250),
        fold(0),
        call(1),
        raise(1, 9699),
        call(5),
        check(1),
        check(5),
        raise(1, 51),
        call(5),
      ],
      1,
    );
    const openBet = await app.execute<HandView>("game_review", {
      handId,
      decision: 10,
    });
    assert.equal(openBet.hero, openBet.actor);
    assert.equal(openBet.stacks[openBet.hero], 51);
    assert.deepEqual(betSizes(openBet), [[51, "all"]]);
    const raiseMenu = openBet.legal.find((a) => a.kind === "raise")!;
    assert.equal(raiseTo("0.50", raiseMenu), undefined);
    assert.equal(raiseTo("0.51", raiseMenu), 51);
    assert.equal(raiseTo("1", raiseMenu), undefined);
    const response = await app.execute<HandView>("game_review", {
      handId,
      decision: 11,
    });
    assert.equal(
      response.legal.some((a) => a.kind === "raise"),
      false,
    );
    assert.equal(response.legal.find((a) => a.kind === "call")?.amount, 51);
    assert.equal(sixmaxStudyBlock(response), "actor");
    const view = await app.execute<HandView>("game_get", { handId });
    const publicLine = pricedEvents(view);
    assert.equal(actionText(publicLine[10], false), "下注至 0.51 bb · 全下");
    assert.equal(actionText(publicLine[11], true), "Call 0.51 bb · All-in");
    assert.equal(settlement(view)!.pot, 20050);
    assert.equal(settlement(view)!.returned, 0);
    assert.equal(
      view.payoffs.reduce((a, b) => a + b),
      0,
    );
  } finally {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("six-max · current mark survives a stopped hand's backup with no synthetic bet or result", async () => {
  const dir = mkdtempSync(join(tmpdir(), "six-archive-"));
  const app = open(dir),
    restored = open(join(dir, "new"));
  try {
    const h = await app.execute<HandView>("game_create", {
      players: 6,
      positionMode: "fixed",
      fixedPosition: 2,
    });
    const handId = h.id;
    assert.equal(h.events.length, 0);
    const marked = await app.execute<HandView>("game_mark", {
      handId,
      decision: 0,
    });
    const stale = await app.raw("game_act", {
      handId,
      handRevision: h.revision,
      kind: "call",
    });
    assert(!stale.ok && stale.code === "REVISION_CONFLICT");
    const archived = await app.execute<HandView>("game_archive_legacy", {
      handId,
      handRevision: marked.revision,
    });
    assert(archived.stopped && !archived.complete);
    assert.equal(archived.events.length, 0);
    assert.equal(archived.trainingRevealed, undefined);
    const backup = await app.execute<{
      payload: { hands: { marks: number[] }[] };
      checksum: string;
    }>("game_export");
    const invalid = structuredClone(backup);
    invalid.payload.hands[0].marks = [1];
    invalid.checksum = hash(invalid.payload);
    const rejected = await restored.raw("game_import", { backup: invalid });
    assert(!rejected.ok);
    assert.match(JSON.stringify(rejected), /疑问记录不是Hero决策/);
    await restored.execute("game_import", { backup });
    const old = await restored.execute<HandView>("game_get", { handId });
    assert.deepEqual(old.marks, [0]);
    assert(
      (await restored.execute<HandSummary[]>("game_list"))[0].net === null,
    );
    assert.equal(
      (await restored.raw("game_research", { handId, decision: 0 })).ok,
      false,
    );
    assert.equal(
      (
        await restored.raw("game_act", {
          handId,
          handRevision: old.revision,
          kind: "fold",
        })
      ).ok,
      false,
    );
  } finally {
    app.close();
    restored.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("six-max review accepts the exact public path only and never counts blocked combinations", async () => {
  const dir = mkdtempSync(join(tmpdir(), "six-range-"));
  const app = open(dir);
  try {
    const handId = await importHand(app, multi);
    const before = await app.execute<HandView>("game_review", {
      handId,
      decision: 10,
    });
    const names = sixmaxPositions(before.session)!;
    // Synthetic response at the review port only. The pinned native HU core still declines.
    const path = before.events
      .filter((e) => e.street === 0)
      .map((e) => ({
        position: names[e.actor],
        kind: e.kind,
        ...(e.kind === "raise" ? { amount: e.amount } : {}),
      }));
    const blocked = before.board[0] + "Kh";
    const sample: HeroReferenceRange = {
      status: "available",
      heroPosition: "BTN",
      source: {
        name: "fixture",
        hash: "f".repeat(64),
        depthBb: 100,
        practice: {
          players: 6,
          purpose: "cash-practice",
          weightUnit: "combo-reach",
        },
      },
      actualDepthBb: 100,
      approximate: false,
      adjustments: [],
      path,
      weights: { AsKd: 0.37, [blocked]: 1 },
    };
    assert.deepEqual(sixmaxReference(before, sample)?.weights, { AsKd: 0.37 });
    const source = sample.source!;
    const two = { AsKd: 0.87, AcKd: 0.98 };
    assert.deepEqual(
      sixmaxReference(before, { ...sample, weights: two })?.weights,
      two,
    );
    const session = seatContext(
      makeSeating(6, {
        fixedPosition: 5,
        positionMode: "fixed",
        botId: "sixmax-reference/0.2",
      }),
    );
    const same = { ...session, heroSeat: 5, dealerSeat: 5, positions: names };
    assert.ok(sixmaxReference({ ...before, session: same }, sample));
    for (const delta of [
      { stackBb: undefined },
      { stackBb: 50 },
      { actor: 4 },
      { hero: 4 },
      { players: 2 },
      { session: { ...same, dealerSeat: 4 } },
      { session: { ...same, heroSeat: 4 } },
      { session: { ...same, positions: ["BB", "BTN/SB"] } },
      {
        session: { ...same, positions: ["BB", "SB", "UTG", "HJ", "CO", "BTN"] },
      },
      { board: Array(4).fill("Ac") },
      { board: ["Ac"] },
      { complete: true },
    ] as Partial<HandView>[])
      assert.equal(sixmaxReference({ ...before, ...delta }, sample), undefined);
    for (const mutation of [
      { source: undefined },
      ...["x", "a".repeat(63), "g".repeat(64), "a".repeat(65)].map((hash) => ({
        source: { ...source, hash },
      })),
      { source: { ...source, name: "  " } },
      { source: { ...source, depthBb: 80 } },
      { source: { ...source, practice: undefined } },
      {
        source: {
          ...source,
          practice: { ...source.practice, purpose: "research-only" },
        },
      },
      {
        source: {
          ...source,
          practice: { ...source.practice, weightUnit: "percent" },
        },
      },
      { source: { ...source, practice: { ...source.practice, players: 2 } } },
      { heroPosition: "BB" },
      { heroPosition: undefined },
      { actualDepthBb: undefined },
      { adjustments: undefined },
      { adjustments: ["raise-to 2.67BB → template 2.5BB"] },
      { canUseActionTemplate: true },
      { path: path.map((a, i) => (i === 3 ? { ...a, amount: 267 } : a)) },
      {
        path: path.map((a, i) => (i === 3 ? { ...a, position: "BTN/SB" } : a)),
      },
      { path: path.map((a, i) => (i === 2 ? { ...a, amount: 266 } : a)) },
      { approximate: true },
      { actualDepthBb: 80 },
      { path: path.slice(1) },
      { path: path.map((a, i) => (i === 2 ? { ...a, amount: 250 } : a)) },
      { weights: { [blocked]: 1 } },
      { weights: { AsKd: 1, KdAs: 1 } },
      { weights: { AsAs: 1 } },
      { weights: { AsKd: NaN } },
      ...[-1, 0, 1.00001, 100, Infinity].map((AsKd) => ({ weights: { AsKd } })),
    ] as Partial<HeroReferenceRange>[]) {
      assert.equal(
        sixmaxReference(before, { ...sample, ...mutation }),
        undefined,
      );
    }
  } finally {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real six-seat play · action frames and the range port expose only the relevant public prefix", async () => {
  const dir = mkdtempSync(join(tmpdir(), "six-frames-"));
  const store = new DiskStore(dir, "local");
  const game = new GameService(store, undefined, { deck: () => deck });
  try {
    const run = async <T>(
      tool: Parameters<GameService["execute"]>[0],
      input = {},
    ) => {
      const r = await game.execute(tool, {
        workspaceId: "local",
        expectedRevision: store.state.revision,
        requestId: crypto.randomUUID(),
        ...input,
      });
      assert(r.ok, JSON.stringify(r));
      return r.data as T;
    };
    let h = await run<HandView>("game_create", {
      players: 6,
      positionMode: "fixed",
      fixedPosition: 2,
    });
    const handId = h.id;
    for (let i = 0; i < 40 && !h.complete; i++) {
      assert.equal(h.actor, h.hero);
      assert.deepEqual(h.revealed, []);
      assert.equal(h.trainingRevealed, undefined);
      const kind = h.legal.some((a) => a.kind === "check") ? "check" : "call";
      h = await run<HandView>("game_act", {
        handId,
        handRevision: h.revision,
        kind,
      });
      let offset: number | null = 0;
      do {
        const page: FramePage = await run<FramePage>("game_transition_query", {
          handId,
          handRevision: h.revision,
          batchId: h.transition!.batchId,
          offset,
          limit: 2,
        });
        for (const { view } of page.items) {
          assert.equal(view.players, 6);
          assert(!("holes" in view));
          if (!view.complete) assert.equal(view.trainingRevealed, undefined);
          assert(
            view.botDecisions!.every((d) => d.sequence < view.events.length),
          );
          assert.deepEqual(view.events, h.events.slice(0, view.events.length));
          assert.deepEqual(view.legal, []);
        }
        offset = page.nextOffset;
      } while (offset !== null);
    }
    assert(h.complete);
    const all = await game.reviewInputs(handId, "all");
    const last = all.at(-1)!;
    const one = await game.reviewInputs(handId, "all", last.sequence);
    assert.deepEqual(one, [last]);
    const ctx = policyContext(last);
    assert.equal(ctx.players, 6);
    assert.equal(ctx.position, h.session!.positions[last.snapshot.hero]);
    assert.deepEqual(ctx.startingStacks, Array(6).fill(10000));
    assert.deepEqual(
      ctx.path.map((a) => a.position),
      last.snapshot.events
        .filter((a) => a.street === 0)
        .map((a) => h.session!.positions[a.actor]),
    );
    assert(!("heroCards" in ctx) && !("revealed" in ctx));
  } finally {
    game.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
