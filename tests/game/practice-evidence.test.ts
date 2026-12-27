import { test } from "node:test";
import { riverShowdown } from "../../runtime/game/practice-showdown.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { PracticeProgressStore } from "../../runtime/game/practice-progress.ts";
import assert from "node:assert/strict";
import {
  assessPractice,
  practiceReviewSchema,
  practiceTeachingSchema,
  type PracticeEvidence,
} from "../../src/modules/play/practice-evidence.ts";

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

test("a non-zero strategy tail is decisive only with a verified all-in river and unanimous blocker-aware outcomes", () => {
  const board = ["2c", "8s", "Jh", "3c", "4d"];
  const root = { AcAd: 1, AhAs: 1, "7d7s": 1, "2c2s": 1, "4c4s": 0 };
  const proof = riverShowdown(board, ["7d", "7h"], root);
  assert.deepEqual(proof, {
    rule: "all-in-river/1",
    outcome: "lose",
    compatible: 2,
  });
  assert.equal(
    riverShowdown(board, ["7d", "7h"], { ...root, "6d6s": 0.0000001 }),
    undefined,
  );
  assert.equal(
    riverShowdown(board, ["7d", "7h"], { ...root, "7c7s": 1 }),
    undefined,
  );
  assert.equal(riverShowdown(board, ["7d", "7h"], { "7d9s": 1 }), undefined);
  assert.equal(riverShowdown(board.slice(0, 4), ["7d", "7h"], root), undefined);
  const win = riverShowdown(board, ["Ac", "Ad"], { "7d7h": 1 });
  assert.equal(win?.outcome, "win");
  const tail = 0.000011337866701148028;
  const facing: PracticeEvidence = {
    ...sample,
    seat: 1,
    hero: 1,
    decision: 1,
    board,
    stacksCbb: [0, 500],
    betsCbb: [500, 0],
    potCbb: 1000,
    prefix: [
      {
        actor: 0,
        street: 3,
        kind: "raise",
        toCbb: 500,
        addedCbb: 500,
        callCbb: 0,
        contestablePotCbb: 500,
        uncallableCbb: 0,
      },
    ],
    actual: {
      actor: 1,
      street: 3,
      kind: "call",
      toCbb: 500,
      addedCbb: 500,
      callCbb: 500,
      contestablePotCbb: 1000,
      uncallableCbb: 0,
    },
    path: [1],
    indexPath: "1",
    actions: [
      { label: "fold", frequency: 1 - tail, evBb: 0 },
      { label: "call", frequency: tail, evBb: -5 },
    ],
  };
  assert.equal(assessPractice(facing).verdict, "in-mix");
  const evidence = { ...facing, terminalProof: proof };
  const rated = assessPractice(evidence);
  assert.equal(rated.verdict, "loss");
  assert.equal(rated.lossBb, 5);
  assert.equal(
    assessPractice({ ...evidence, quality: { state: "unknown" } }).lossBb,
    null,
  );
  assert.equal(assessPractice({ ...evidence, guided: true }).lossBb, null);
  assert.equal(
    assessPractice({
      ...evidence,
      actions: [
        { label: "fold", frequency: 0.7, evBb: 0 },
        { label: "call", frequency: 0.3, evBb: -5 },
      ],
    }).reason,
    "residual",
  );
  assert.equal(
    practiceReviewSchema.safeParse({ ...rated, terminalProof: win }).success,
    false,
  );
  assert.equal(
    practiceReviewSchema.safeParse({ ...rated, stacksCbb: [100, 600] }).success,
    false,
  );
  assert.equal(
    practiceReviewSchema.safeParse({
      ...rated,
      actions: [facing.actions[0], { ...facing.actions[1], evBb: -4 }],
    }).success,
    false,
  );
  const fold = assessPractice({
    ...facing,
    combo: "AcAd",
    selectedIndex: 0,
    terminalProof: win,
    actual: { ...facing.actual, kind: "fold", toCbb: 0, addedCbb: 0 },
    actions: [
      { label: "fold", frequency: tail, evBb: 0 },
      { label: "call", frequency: 1 - tail, evBb: 10 },
    ],
  });
  assert.equal(fold.lossBb, 10);
});

test("a rare path cannot be graded from a large share alone", () => {
  const thin = assessPractice({ ...sample, reach: 1e-8, share: 1 });
  assert.equal(thin.reason, "low-reach");
  assert.equal(thin.lossBb, null);
  const rare = { ...sample, nodeReach: 1e-9, share: 1 };
  assert.equal(assessPractice(rare).reason, "low-reach");
  assert.equal(assessPractice(rare).gapBb, 0.25);
  assert.equal(
    practiceReviewSchema.safeParse({ ...assessPractice(sample), nodeReach: 0 })
      .success,
    false,
  );
});

test("an exact zero-weight action requires a resolved value vector and credible physical reach", () => {
  const decisive = assessPractice(sample);
  assert.equal(decisive.lossBb, 0.25);
  assert.equal(decisive.verdict, "loss");
  assert.equal(decisive.reason, "resolved");
  assert.deepEqual(practiceReviewSchema.parse(decisive), decisive);
  assert.deepEqual(practiceTeachingSchema.parse(decisive), decisive);
  const changes: Partial<PracticeEvidence>[] = [
    { guided: true },
    { quality: { state: "unknown" } },
    {
      quality: {
        state: "unmet",
        basis: "training",
        stop: "rounds",
        targetPct: 0.02,
        actualPct: 0.03,
      },
    },
    {
      quality: {
        state: "met",
        basis: "physical",
        stop: "rounds",
        targetPct: 0.4,
        actualPct: 0.3,
      },
    },
    { actions: [sample.actions[0], { ...sample.actions[1], evBb: null }] },
    { share: 0.000009 },
  ];
  for (const change of changes) {
    const r = assessPractice({ ...sample, ...change });
    assert.equal(r.verdict, "unrated");
    assert.equal(r.lossBb, null);
    assert.equal(r.gapBb, change.actions ? null : 0.25);
  }
  const r = assessPractice({
    ...sample,
    coverage: "off-tree",
    selectedIndex: null,
  });
  assert.equal(r.gapBb, null);
  assert.equal(r.lossBb, null);
  assert.equal(r.reason, "off-tree");
});

test("mixed, tiny, tied and unreliable action values do not become mistakes", () => {
  function decide(f: number, gap: number) {
    return assessPractice({
      ...sample,
      actions: [
        { ...sample.actions[0], frequency: 1 - f },
        { ...sample.actions[1], frequency: f, evBb: 3 - gap },
      ],
    });
  }
  assert.equal(decide(0, 0).verdict, "best");
  assert.equal(decide(0, 0.00099).verdict, "close");
  assert.equal(decide(0.000001, 0.25).verdict, "in-mix");
  assert.equal(decide(0.25, 0.25).lossBb, null);
  assert.equal(decide(0, 0.25).lossBb, 0.25);
  const local = assessPractice({
    ...sample,
    actions: [
      { ...sample.actions[0], frequency: 0.6 },
      sample.actions[1],
      { label: "bet-to:500", frequency: 0.4, evBb: 2 },
    ],
  });
  assert.equal(local.reason, "residual");
  assert.equal(local.lossBb, null);
  const huge = assessPractice({
    ...sample,
    potCbb: 100000,
    actual: { ...sample.actual, contestablePotCbb: 100000 },
    actions: [sample.actions[0], { ...sample.actions[1], evBb: 2.994 }],
  });
  assert.equal(huge.verdict, "close");
});

test("teaching accepts only the acting user's pre-decision evidence and recomputes ratings", () => {
  const r = assessPractice(sample);
  for (const bad of [
    { hero: 1 },
    { deck: ["8d"] },
    { botCombo: "AcQc" },
    { decision: 1 },
    { combo: "JhJs" },
    { gapBb: 2 },
    { lossBb: 0 },
    { coverage: "off-tree" },
    { actual: { ...r.actual, toCbb: 426 } },
    { quality: { state: "unknown" } },
  ]) {
    assert.equal(
      practiceTeachingSchema.safeParse({ ...r, ...bad }).success,
      false,
      JSON.stringify(bad),
    );
  }
  const synthetic = {
    version: "practice-review/1",
    handId: "cb803be0-33ab-4cfd-9980-7878a02a1c91",
    revision: 1,
    decision: 0,
    rootHash:
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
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
      toCbb: 1225,
      addedCbb: 1225,
      callCbb: 0,
      contestablePotCbb: 501,
      uncallableCbb: 375,
    },
    study: null,
    path: null,
    indexPath: null,
    coverage: "approximate",
    quality: { state: "unknown" },
    reach: null,
    jointMass: null,
    share: null,
    actions: [],
    selectedIndex: null,
    gapBb: null,
    lossBb: null,
    verdict: "unrated",
    reason: "approximate",
    guided: false,
  };
  assert.deepEqual(practiceTeachingSchema.parse(synthetic), synthetic);
});

test("only unique local unassisted decisions count, with separate sample, frequency and per-error cost", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const records = new PracticeProgressStore(db);
    const add = (e: PracticeEvidence, seed: string, register = true) => {
      const id = randomUUID();
      if (register) records.register(id, seed);
      const review = assessPractice({ ...e, handId: id });
      const entry = records.prepare(review);
      if (entry.sample) records.record(entry.sample);
      return { review, status: entry.status };
    };
    const a = add(sample, "same");
    assert.equal(a.status, "counted");
    assert.equal(add(sample, "same").status, "duplicate");
    assert.equal(records.prepare(a.review).status, "duplicate");
    assert.equal(add(sample, "imported", false).status, "excluded");
    assert.equal(add({ ...sample, guided: true }, "guided").status, "unrated");
    assert.equal(add({ ...sample, hero: 1 }, "bot").status, "excluded");
    assert.equal(
      add({ ...sample, quality: { state: "unknown" } }, "missing").status,
      "unrated",
    );
    const best = {
      ...sample,
      actual: {
        ...sample.actual,
        kind: "check" as const,
        addedCbb: 0,
        toCbb: 0,
      },
      selectedIndex: 0,
    };
    assert.equal(add(best, "other").status, "counted");
    assert.equal(
      add(
        {
          ...sample,
          actions: [
            { ...sample.actions[0], frequency: 0.99 },
            { ...sample.actions[1], frequency: 0.01 },
          ],
        },
        "mix",
      ).status,
      "counted",
    );
    const river = {
      ...sample,
      actual: { ...sample.actual, street: 3 },
      board: [...sample.board, "5d"],
      actions: [sample.actions[0], { ...sample.actions[1], evBb: 2.8 }],
    };
    const r = add(river, "river");
    const first = records.read();
    assert.equal(first.opportunities, 4);
    assert.equal(first.errors, 2);
    assert.equal(first.groups.length, 2);
    assert.deepEqual(
      first.groups.map((g) => [g.street, g.errors, g.opportunities]),
      [
        [2, 1, 3],
        [3, 1, 1],
      ],
    );
    assert.equal(first.groups[0].errorRate, 1 / 3);
    assert.equal(first.groups[0].meanLossBb, 0.25);
    assert.equal(first.groups[0].focus?.handId, a.review.handId);
    assert.equal(first.groups[1].focus?.handId, r.review.handId);
    const bigger = add(
      {
        ...river,
        actions: [sample.actions[0], { ...sample.actions[1], evBb: 1.5 }],
      },
      "large",
    );
    const second = new PracticeProgressStore(db).read();
    assert.equal(second.groups[0].street, 3);
    assert.equal(second.groups[0].focus?.handId, bigger.review.handId);
    assert(Math.abs(second.groups[0].meanLossBb! - 0.85) < 1e-9);
    records.reset();
    assert.equal(records.read().opportunities, 0);
    assert.equal(records.prepare(a.review).status, "excluded");
    assert.equal(add(sample, "same").status, "counted");
  } finally {
    db.close();
  }
});
