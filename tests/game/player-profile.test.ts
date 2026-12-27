import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { PracticeProgressStore } from "../../runtime/game/practice-progress.ts";
import {
  boardTopics,
  profileDetail,
  summarizeProfile,
  topicsFor,
} from "../../runtime/game/player-profile.ts";
import { riverContext } from "../../runtime/game/practice-roles.ts";
import { playerProfileSchema } from "../../src/modules/play/player-profile.ts";
import {
  assessPractice,
  type PracticeEvidence,
} from "../../src/modules/play/practice-evidence.ts";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";

const sample: PracticeEvidence = {
  evaluatorSha256: "f".repeat(64),
  version: "practice-review/1",
  handId: "cb803be0-33ab-4cfd-9980-7878a02a1c91",
  revision: 1,
  decision: 0,
  rootHash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  seat: 0,
  hero: 0,
  combo: "7d7h",
  board: ["Jh", "9d", "2d", "3c"],
  potCbb: 501,
  stacksCbb: [3000, 850],
  betsCbb: [0, 0],
  prefix: [],
  actual: {
    actor: 0,
    street: 2,
    kind: "raise",
    toCbb: 425,
    addedCbb: 425,
    callCbb: 0,
    contestablePotCbb: 501,
    uncallableCbb: 0,
  },
  study: {
    studyId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    gameId: "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    contextId:
      "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    policySha256:
      "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
    sourceKind: "cpu-physical-average/2",
    rounds: 400,
  },
  path: [],
  indexPath: "",
  coverage: "exact",
  quality: {
    state: "met",
    basis: "physical",
    actualPct: 0.02,
    targetPct: 0.1,
    stop: "target",
  },
  reach: 0.7,
  jointMass: 0.35,
  share: 0.1,
  actions: [
    {
      label: "check",
      frequency: 1,
      evBb: 3,
    },
    {
      label: "bet-to:425",
      frequency: 0,
      evBb: 2.75,
    },
  ],
  selectedIndex: 1,
  guided: false,
};
const root: PracticeRoot = {
  board: sample.board,
  potCbb: 501,
  stacksCbb: [3000, 850],
  minBetCbb: 100,
  ranges: [{ "7d7h": 1 }, { AcAd: 1 }],
};
const review = assessPractice(sample);

test("position, starting stack, flop texture and public action opportunities remain distinct", () => {
  assert.deepEqual(boardTopics(["As", "2h", "3d"]), ["dynamic"]);
  assert.deepEqual(boardTopics(["Kc", "Qh", "2d", "4d", "3c"]), ["dry"]);
  assert.deepEqual(boardTopics(["Jh", "9h", "2h"]), ["monotone"]);
  assert.deepEqual(boardTopics(["Ac", "Ah", "5h"]), ["paired", "dynamic"]);
  assert.deepEqual(topicsFor(review, root), [
    "oop",
    "dynamic",
    "turn",
    "shallow",
    "unopened",
  ]);
  const bet = {
    ...review.actual,
    actor: 1 as const,
    kind: "raise" as const,
    addedCbb: 600,
    toCbb: 600,
  };
  const check = {
    ...review.actual,
    kind: "check" as const,
    addedCbb: 0,
    toCbb: 0,
  };
  const facing = topicsFor(
    {
      ...review,
      prefix: [check, bet],
      betsCbb: [0, 600],
      actual: { ...review.actual, kind: "fold", callCbb: 600 },
    },
    root,
  );
  for (const label of ["check-raise", "vs-bet", "vs-overbet"] as const)
    assert.ok(facing.includes(label));
  const second = {
    ...review,
    prefix: [{ ...review.actual, street: 1 as const }],
  };
  assert.ok(topicsFor(second, root).includes("double-barrel"));
  assert.ok(
    topicsFor(
      {
        ...second,
        prefix: [...second.prefix, review.actual],
        actual: { ...review.actual, street: 3 },
      },
      root,
    ).includes("triple-barrel"),
  );
  assert.ok(
    !topicsFor(review, root).includes("cbet"),
    "never guess who raised preflop",
  );
});

test("river tags use weights, ties, actual blockers and response policy, not the dealt opponent", () => {
  const board = ["2c", "8s", "Jh", "3c", "4d"],
    own = "7d7h";
  const rows = [
    { combo: "AcAd", reach: 1, blocked: false, strategy: [0, 1] },
    { combo: "6d6h", reach: 0.75, blocked: false, strategy: [0, 1] },
    { combo: "7d7c", reach: 1, blocked: false, strategy: [1, 0] },
    { combo: "7s7c", reach: 0.25, blocked: false, strategy: [0, 1] },
    { combo: "3c6c", reach: 1, blocked: true, strategy: [1, 0] },
  ];
  const facing = riverContext(board, own, rows, 1);
  assert.equal(facing?.equity, (0.75 + 0.25 / 2) / 2);
  assert.equal(facing?.blockedRate, 1);
  assert.equal(facing?.baseRate, 2 / 3);
  const response = riverContext(
    board,
    own,
    [{ ...rows[0], reach: 0.5 }, ...rows.slice(1)],
    1,
  );
  assert.ok(response && response.equity > 0.5 && response.equity < 0.65);
  assert.equal(
    riverContext(board, own, rows, 0),
    undefined,
    "all possible callers blocked",
  );
  assert.equal(
    riverContext(board, own, [{ ...rows[0], strategy: null }], 0),
    undefined,
  );
  assert.equal(riverContext(board, own, [{ ...rows[0], reach: 0 }]), undefined);
});

test("profile accepts one ungraded observation, supports same-hand upgrade and excludes copies or assisted drills", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const store = new PracticeProgressStore(db);
    const ctx = { root, created: "2026-01-01T00:00:00.000Z" };
    assert.equal(store.prepare(review, ctx).status, "excluded");
    store.register(review.handId, "one");
    const missing = assessPractice({
      ...sample,
      quality: { state: "unknown" },
    });
    const observation = store.prepare(missing, ctx);
    assert.equal(observation.status, "unrated");
    store.recordDetail(observation.detail!);
    assert.equal(store.profile().overall.observed, 1);
    assert.equal(store.profile().overall.rated, 0);
    const assisted = store.prepare({ ...review, guided: true }, ctx);
    assert.equal(assisted.detail, undefined);
    const both = store.prepare(review, ctx);
    store.record(both.sample!);
    store.recordDetail(both.detail!);
    assert.equal(store.prepare(review, ctx).status, "duplicate");
    const other = randomUUID();
    store.register(other, "one");
    assert.equal(
      store.prepare({ ...review, handId: other }, ctx).status,
      "duplicate",
    );
    const now = store.profile();
    assert.equal(now.overall.rated, 1);
    assert.equal(now.overall.errors, 1);
    assert.equal(now.overall.observed, 1);
    assert.equal(now.overall.support, "few");
    assert.equal(now.overall.meanLossBb, 0.25);
    assert.equal(now.legacyRated, 0);
    assert.equal(
      playerProfileSchema.safeParse({ ...now, heroCards: "7d7h" }).success,
      false,
    );
    assert.equal(
      playerProfileSchema.safeParse({ ...now, groups: [] }).success,
      false,
    );
    store.reset();
    assert.equal(store.profile().overall.observed, 0);
    assert.equal(store.prepare(review, ctx).status, "excluded");
  } finally {
    db.close();
  }
});

test("trend requires coverage in both windows and denominators follow the menu, mixing is never counted as a mistake", () => {
  const row = profileDetail(review, root, "seed", "2026-01-01");
  const rows = Array.from({ length: 80 }, (_, i) => ({
    ...row,
    deal: String(i),
    spot: String(i % 10),
    ...(i < 20 ? { verdict: "in-mix" as const, lossBb: null } : {}),
    ...(i === 70 ? { actual: "check" as const, reference: { check: 1 } } : {}),
  }));
  const a = summarizeProfile(rows, 82);
  assert.equal(a.legacyRated, 2);
  assert.equal(a.overall.support, "broader");
  assert.deepEqual(a.overall.trend, { recent: 0, previous: 1, size: 20 });
  assert.equal(a.overall.errors, 60);
  assert.equal(a.overall.mixed, 20);
  assert.equal(
    a.overall.frequencies.find((v) => v.action === "bet")?.opportunities,
    79,
  );
  assert.equal(
    a.overall.frequencies.find((v) => v.action === "check")?.actual,
    1 / 80,
  );
  assert.equal(
    summarizeProfile(
      rows.map((r, i) => (i < 20 ? { ...r, spot: "one" } : r)),
      80,
    ).overall.trend,
    null,
  );
  assert.equal(
    summarizeProfile(
      rows.map((r) => ({ ...r, deal: "one" })),
      80,
    ).overall.support,
    "few",
  );
});
