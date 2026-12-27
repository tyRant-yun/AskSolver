import { DatabaseSync } from "node:sqlite";
import { DrillStore, localDay } from "../../runtime/game/practice-drills.ts";
import { PracticeProgressStore } from "../../runtime/game/practice-progress.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makeExercise,
  markExercise,
} from "../../runtime/game/practice-exercises.ts";
import {
  drillKind,
  drillResultSchema,
} from "../../src/modules/play/practice-drills.ts";
import { splitCombo } from "../../runtime/game/practice-deal.ts";

test("physical drills have finite reproducible answers, mixed blocked weights and legal raise-to amounts", () => {
  let state = 12345;
  const draw = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  for (const kind of drillKind.options) {
    for (const level of [1, 2, 3]) {
      const expected = new Set<string>();
      for (let i = 0; i < 32; i++) {
        const q = makeExercise(kind, level, draw);
        for (const combo of [
          ...(q.candidates ?? []),
          ...(q.range ?? []).map((r) => r.combo),
          ...(q.hero ? [q.hero] : []),
        ])
          assert.equal(
            new Set([...q.board, ...splitCombo(combo)]).size,
            7,
            combo,
          );
        const trial = markExercise(
          q,
          kind === "sizing"
            ? { amountCbb: 1 }
            : kind === "frequency"
              ? { percent: 1 }
              : q.candidates
                ? { combos: [q.candidates[0]] }
                : { choice: "fold" },
        );
        drillResultSchema.parse({ ...trial, id: q.id, nextDue: null });
        const answer = trial.expected!;
        expected.add(JSON.stringify(answer));
        assert.equal(markExercise(q, answer).correct, true);
        if ("amountCbb" in answer) {
          assert(Number.isInteger(answer.amountCbb));
          assert(
            answer.amountCbb >= q.callCbb * 2 &&
              answer.amountCbb <= q.stacksCbb![1],
          );
          assert.equal(
            (answer.amountCbb - q.callCbb) * 100,
            (q.potCbb + q.callCbb) * q.sizePct!,
          );
        }
        if ("combos" in answer)
          assert(
            answer.combos.length > 0 &&
              answer.combos.length < q.candidates!.length,
          );
      }
      assert(expected.size > 1, kind + " " + level);
    }
  }
});
test("a blocked combo counts once and a missing opponent combo is never assigned uniform weight", () => {
  const q = makeExercise("blocker", 1, () => 0);
  const range = [
    { combo: "AhAd", units: 5, betPct: 100 },
    { combo: "6s6d", units: 1, betPct: 25 },
    { combo: "8d8h", units: 3, betPct: 75 },
  ];
  const board = ["2c", "8s", "Jh", "3c", "4d"];
  const blocked = markExercise(
    { ...q, range, board, candidates: ["AhAd", "6s8d"] },
    { combos: ["AhAd"] },
  );
  assert.equal(blocked.correct, true);
  assert.equal(blocked.breakdown![0].share, 5 / 9);
  const freq = {
    ...q,
    range,
    board,
    hero: "AhAd",
    kind: "frequency" as const,
    tolerancePct: 1,
  };
  assert.equal(markExercise(freq, { percent: 62.5 }).correct, true);
  assert.equal(markExercise(freq, { percent: 60 }).correct, false);
  const tie = markExercise(
    {
      ...q,
      board,
      kind: "choice",
      hero: "7h7d",
      range: [{ combo: "7c7s", units: 1 }],
      menu: ["call", "fold"],
      callCbb: 400,
      potCbb: 800,
    },
    { choice: "call" },
  );
  assert.equal(tie.breakdown![0].evBb, 2);
});

test("a repeat is due on the next local date, successful recalls space out and reset clears the schedule", async () => {
  const db = new DatabaseSync(":memory:");
  const now = new Date(2028, 1, 28, 23, 55);
  const progress = new PracticeProgressStore(db);
  const drills = new DrillStore(
    db,
    progress,
    async () => {
      throw Error("No source");
    },
    () => now,
  );
  try {
    const first = await drills.start("sizing");
    first.save();
    const q = first.data;
    const miss = await drills.answer(q.id, { amountCbb: 0 });
    miss.save();
    assert.equal(miss.data.nextDue, "2028-02-29");
    assert.equal(drills.plan().dueCount, 0);
    now.setMinutes(65);
    assert.equal(localDay(now), "2028-02-29");
    for (const days of [2, 4, 8, 16, 0]) {
      const p = drills.plan();
      assert.equal(p.next.mode, "due");
      assert.equal(p.today.completed, 0);
      const again = await drills.start("daily");
      again.save();
      assert.deepEqual({ ...again.data, id: q.id }, q);
      const r = await drills.answer(again.data.id, {
        amountCbb: q.callCbb + ((q.potCbb + q.callCbb) * q.sizePct!) / 100,
      });
      r.save();
      assert.equal(r.data.correct, true);
      assert.equal(drills.plan().dueCount, 0);
      now.setDate(now.getDate() + days);
      assert.equal(r.data.nextDue, days ? localDay(now) : null);
    }
    assert.equal(
      drills.plan().skills.find((s) => s.kind === "sizing")?.due,
      null,
    );
    drills.reset();
    for (let i = 0; i < 8; i++) {
      const item = await drills.start("sizing");
      item.save();
      assert.equal(item.data.level, i < 4 ? 1 : 2);
      const v = item.data;
      const r = await drills.answer(v.id, {
        amountCbb: v.callCbb + ((v.potCbb + v.callCbb) * v.sizePct!) / 100,
      });
      r.save();
    }
    assert.equal(
      drills.plan().skills.find((s) => s.kind === "sizing")?.level,
      3,
    );
    drills.reset();
    assert.equal(drills.plan().today.completed, 0);
  } finally {
    db.close();
  }
});
