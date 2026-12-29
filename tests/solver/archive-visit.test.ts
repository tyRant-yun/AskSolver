import assert from "node:assert/strict";
import { test } from "node:test";
import { position, study, targetPath } from "../fixtures/archive-readiness.ts";
import {
  positionWriter,
  readVisit,
  rememberVisit,
  restoreInspection,
  resumeVisit,
  type ArchiveVisit,
} from "../../src/modules/analysis/archive-visit.ts";

const view = position();
const entry: ArchiveVisit = {
  studyId: view.identity,
  seat: 0,
  path: targetPath,
  physical: view.study.path,
  board: view.publicBoard,
  combo: "8sTs",
  hand: "T8s",
};

test("only an explicit selection on a matching board, physical deal, seat and study can resume", () => {
  const rows = view.rows!;
  assert.deepEqual(
    readVisit({ ...entry, answer: "old", ev: 0 }, study, targetPath),
    entry,
  );
  assert.equal(readVisit(entry, study, "0.0.0"), undefined);
  assert.equal(readVisit(entry, study, targetPath, 1), undefined);
  assert.equal(readVisit(entry, study + "0", targetPath), undefined);
  assert.deepEqual(restoreInspection(entry, view, rows), {
    hand: "T8s",
    combo: "Ts8s",
  });
  for (const patch of [
    { studyId: "a".repeat(64) },
    { physical: [0, 0, "2h"] },
    { path: "0.0.0" },
    { seat: 1 as const },
    { board: ["2h", "Jh", "9d", "2d"] },
    { hand: "75o" },
    { combo: "Th8h" },
  ]) {
    assert.deepEqual(restoreInspection({ ...entry, ...patch }, view, rows), {});
  }
  for (const state of [
    { availability: "dead" },
    { conditionalProbability: 0 },
    { conditionalProbability: null },
  ]) {
    assert.deepEqual(
      restoreInspection(entry, view, [{ ...rows[0], ...state }]),
      {},
    );
  }
  assert.deepEqual(restoreInspection(entry, view, []), {});
  assert.deepEqual(restoreInspection(undefined, view, rows), {});
  assert.deepEqual(
    restoreInspection({ ...entry, combo: undefined }, view, rows),
    { hand: "T8s" },
  );
  rememberVisit(entry);
  assert.deepEqual(resumeVisit(entry.studyId, entry.path), entry);
  assert.equal(resumeVisit(entry.studyId, ""), undefined);
  assert.equal(resumeVisit("b".repeat(64), entry.path), undefined);
});

test("a late write cannot overwrite the latest line; coalesce waiting writes but never serialize different archives", async () => {
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const write = positionWriter(async (id, path) => {
    calls.push(id + ":" + path);
    if (id === "a" && path === "0") await gate;
    return { path };
  });
  const old = write("a", "0");
  await Promise.resolve();
  const intermediate = write("a", "0.1");
  const latest = write("a", "0.1.1");
  assert.equal(write("a", "0.1.1"), latest);
  assert.equal(await write("b", ""), true);
  assert.deepEqual(calls, ["a:0", "b:"]);
  release();
  assert.deepEqual(await Promise.all([old, intermediate, latest]), [
    true,
    false,
    true,
  ]);
  assert.deepEqual(calls, ["a:0", "b:", "a:0.1.1"]);
});

test("wrong acknowledgement and transport failure never mark a line saved or block retry", async () => {
  let n = 0;
  const write = positionWriter(async (_, path) => {
    if (++n === 1) throw Error("offline");
    return { path: n === 2 ? "0" : path };
  });
  assert.equal(await write("a", "1"), false);
  assert.equal(await write("a", "1"), false);
  assert.equal(await write("a", "1"), true);
});
