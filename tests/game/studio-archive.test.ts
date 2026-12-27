import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type {
  ArchivedStudyView,
  OfflineTurnRow,
} from "../../contracts/solver/offline-turn-source.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";
import {
  archiveRangeDraft,
  copyAmounts,
} from "../../src/modules/analysis/studio-archive.ts";

import {
  currentStudyPair,
  draftFromScene,
  sceneFromDraft,
} from "../../src/modules/analysis/studio-handoff.ts";
import {
  changeSeat,
  swapSeats,
} from "../../src/modules/analysis/studio-pair.ts";
import {
  buildStep,
  importedStep,
} from "../../src/modules/analysis/studio-scene.ts";

import {
  saveWorkspace,
  openWorkspace,
} from "../../src/modules/analysis/studio-workspace.ts";
import {
  preparePractice,
  example,
} from "../../src/modules/play/practice-draft.ts";
import { readSource } from "../../runtime/research/agent-sources.ts";

function pair() {
  const { rootStrategy }: { rootStrategy: ArchivedStudyView } = JSON.parse(
    readFileSync(
      new URL(
        "../fixtures/policy-ui/public-root-and-river.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const tiny = 1e-9;
  // KK is possible alone but has no compatible opponent. Its own reach must
  // still survive. The board does not contain either of these kings.
  const z = (0.37125 + tiny) * 0.5;
  const row = (
    combo: string,
    ownReachWeight: number,
    compatibleMass: number,
  ): OfflineTurnRow => ({
    combo,
    ownReachWeight,
    compatibleMass,
    conditionalProbability: compatibleMass / z,
    hand: "",
    availability: compatibleMass ? "available" : "unreachable",
    allocation: null,
    equity: null,
    evBb: null,
    actionEvBb: null,
  });
  const side = (player: 0 | 1, rows: OfflineTurnRow[]): ArchivedStudyView => ({
    ...structuredClone(rootStrategy),
    player,
    rows,
    blockedRows: [],
  });
  return [
    side(0, [
      row("AdAs", 0.37125, 0.37125 * 0.5),
      row("3c5s", tiny, tiny * 0.5),
      row("KhKs", 0.25, 0),
    ]),
    side(1, [row("KhAc", 0.5, z)]),
  ] as const;
}

test("archive copy transfers each seat's unfiltered reach, including tiny and opponent-blocked hands", () => {
  const [left, right] = pair(),
    before = JSON.stringify([left, right]);
  const d = archiveRangeDraft(right, left);
  assert.deepEqual(parseRange(d.oop), {
    AsAd: 3712.5,
    "5s3c": 1e-5,
    KsKh: 2500,
  });
  assert.deepEqual(parseRange(d.ip), { AcKh: 5000 });
  assert.deepEqual([d.board, d.pot, d.stack], ["Jh 9d 2d", "2", "9"]);
  assert.equal(d.preflopTableContext, "");
  assert.ok(d.preflopSource.includes(left.identity));
  assert.equal(JSON.stringify([left, right]), before);
});
test("facing a bet, IP acting after check, or missing stacks only transfers ranges and board", () => {
  for (const edit of [
    { investedBb: [2.5, 0], stacksBb: [6.5, 9] },
    { actor: 1 },
    { stacksBb: null },
  ] as const) {
    const [l, r] = pair();
    Object.assign(l, edit);
    Object.assign(r, edit);
    assert.equal(copyAmounts(l), false);
    const d = archiveRangeDraft(l, r);
    assert.deepEqual([d.board, d.pot, d.stack], ["Jh 9d 2d", "", ""]);
  }
});
test("mixed archive seats, distorted probabilities and zero reach are rejected before navigation", () => {
  const [l, r] = pair();
  for (const changed of [
    { player: 0 },
    { identity: "c".repeat(64) },
    { path: [1] },
    { potBb: 3 },
    { actor: 1 },
    { stacksBb: [1, 2] },
    { study: { ...r.study, gameId: "b".repeat(64) } },
    { kind: "terminal" },
    { study: { ...r.study, absoluteReach: 0 } },
    { rows: [{ ...r.rows![0], conditionalProbability: 0.5 }] },
    { rows: [{ ...r.rows![0], ownReachWeight: 1.5 }] },
    { rows: [{ ...r.rows![0], combo: "JhTc" }] },
    { rows: [] },
  ] as const)
    assert.throws(() =>
      archiveRangeDraft(l, Object.assign(structuredClone(r), changed)),
    );
  const noReach = pair();
  for (const v of noReach) v.study.absoluteReach = 0;
  assert.throws(() => archiveRangeDraft(...noReach));
});

test("archive reach keeps its own OOP/IP, source node and manual changes through a new seat mapping", async () => {
  for (const en of [false, true]) {
    const [l, r] = pair();
    const copy = archiveRangeDraft(r, l, en);
    const raw = currentStudyPair(copy);
    const verify = (s: typeof raw.snapshot) => {
      assert.equal(s.line, "custom");
      assert.deepEqual(s.history, []);
      assert.equal(s.startStackCbb, null);
      assert.ok(s.source.label.includes(l.identity + "/root"), s.source.label);
      assert.ok(s.source.label.includes("OOP/IP"));
      assert.ok(s.source.label.length <= 120);
    };
    assert.equal(raw.snapshot.source.kind, "imported");
    verify(raw.snapshot);
    const edited = {
      ...raw,
      snapshot: changeSeat(raw.snapshot, "oop", {
        ...raw.snapshot.oop,
        AsAd: 2200,
      }),
    };
    const changed = buildStep(
      {
        line: "custom",
        table: "6max",
        first: "HJ",
        second: "CO",
        pot: "3.25",
        stack: "8.75",
      },
      edited,
    );
    verify(changed.snapshot);
    assert.deepEqual(changed.snapshot.seats, { oop: "HJ", ip: "CO" });
    assert.deepEqual(changed.snapshot.overrides.oop, ["AsAd"]);
    assert.deepEqual(changed.snapshot.oop, edited.snapshot.oop);
    assert.deepEqual(changed.snapshot.ip, raw.snapshot.ip);
    const saved = await draftFromScene(changed);
    const { step } = await sceneFromDraft(saved);
    assert.deepEqual(step.snapshot, changed.snapshot);
    verify(currentStudyPair(saved).snapshot);
    const template = await saveWorkspace(step, "after remapping");
    const reopened = await openWorkspace(JSON.stringify(template));
    assert.deepEqual(reopened.snapshot, step.snapshot);
    const json = JSON.stringify(reopened.snapshot);
    const { source } = preparePractice(
      { ...example, snapshot: json, board: copy.board },
      "snapshot",
    );
    assert.equal(source.kind, "snapshot");
    if (source.kind === "snapshot")
      assert.deepEqual(JSON.parse(source.snapshot), step.snapshot);
    const { packet } = await readSource({
      kind: "range",
      board: copy.board.split(" "),
      json,
    });
    assert.equal(packet.kind, "range");
    if (packet.kind === "range") {
      assert.equal(packet.snapshotId, template.snapshotId);
      assert.equal(packet.source, "imported");
      assert.deepEqual(packet.history, []);
      assert.deepEqual(packet.seats, step.snapshot.seats);
      assert.equal(JSON.stringify(packet).includes(l.identity), false);
    }
    const moved = swapSeats(step.snapshot);
    verify(moved);
    assert.deepEqual(moved.oop, step.snapshot.ip);
    assert.deepEqual(moved.ip, step.snapshot.oop);
    verify(
      importedStep(step, "oop", { AsAd: 1200 }, "fraction", "intersection")
        .snapshot,
    );
    assert.equal(copy.preflopTableContext, "");
  }
});

test("a facing-bet archive preserves its route while amounts are blank, without inventing a preflop line", async () => {
  const [l, r] = pair();
  for (const view of [l, r])
    Object.assign(view, { path: [1], investedBb: [1, 0], stacksBb: [8, 9] });
  const d = archiveRangeDraft(l, r);
  const raw = currentStudyPair(d);
  assert.equal(raw.snapshot.potCbb, 0);
  assert.equal(raw.snapshot.stackCbb, 0);
  await assert.rejects(draftFromScene(raw));
  assert.ok(raw.form.line === "custom");
  const complete = buildStep({ ...raw.form, pot: "3", stack: "8" }, raw);
  assert.ok(complete.snapshot.source.label.includes(l.identity + "/1"));
  assert.deepEqual(
    (await sceneFromDraft(await draftFromScene(complete))).step.snapshot,
    complete.snapshot,
  );
  assert.equal(
    currentStudyPair({ ...d, preflopSource: "Archive reach · invalid" })
      .snapshot.source.kind,
    "manual",
  );
});
