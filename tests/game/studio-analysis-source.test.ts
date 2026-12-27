import assert from "node:assert/strict";
import test from "node:test";
import {
  makeAnalysisSource,
  readAnalysisSource,
  readRangeFile,
} from "../../src/modules/analysis/studio-analysis-source.ts";
import {
  parseRangeSnapshot,
  rangeSnapshotId,
} from "../../src/modules/analysis/studio-snapshot.ts";
import {
  generatePreset,
  defaultPreset,
} from "../../src/modules/analysis/studio-presets.ts";
import {
  example,
  preparePractice,
} from "../../src/modules/play/practice-draft.ts";
import { readSource } from "../../runtime/research/agent-sources.ts";

test("a range comparison transfers the verified board and unblocked snapshot to the real consumer modules, without answers", async () => {
  const s = generatePreset(defaultPreset("6max", "3bp")).snapshot;
  const id = await rangeSnapshotId(s),
    board = ["Ac", "9h", "7d"];
  const source = await makeAnalysisSource(s, board);
  assert.equal(source.snapshotId, id);
  assert.deepEqual(Object.keys(source).sort(), [
    "board",
    "format",
    "identity",
    "snapshot",
    "snapshotId",
  ]);
  assert.deepEqual(await readRangeFile(JSON.stringify(s)), {
    json: JSON.stringify(s),
  });
  const attached = await readRangeFile(JSON.stringify(source));
  assert.deepEqual(attached.board, board);
  assert.deepEqual(parseRangeSnapshot(attached.json), s);
  const { packet } = await readSource({
    kind: "range",
    board: attached.board!,
    json: attached.json,
  });
  assert.equal(packet.kind, "range");
  if (packet.kind !== "range") throw Error();
  assert.equal(packet.snapshotId, id);
  assert.ok(packet.oop.effectiveWeight < packet.oop.inputWeight);
  const practice = preparePractice(
    {
      ...example,
      board: attached.board!.join(" "),
      sizes: ["33", "66", "75"],
      snapshot: attached.json,
    },
    "snapshot",
  );
  assert.equal(practice.source.kind, "snapshot");
  assert.deepEqual(practice.board, board);
  const verified = await readAnalysisSource({
    snapshot: s,
    snapshotId: id,
    board,
  });
  assert.equal(verified.json, attached.json);
});
test("tampering, board collisions and invalid lengths are rejected before handoff", async () => {
  const s = generatePreset(defaultPreset("hu")).snapshot,
    board = ["Ac", "9h", "7d"];
  const f = await makeAnalysisSource(s, board);
  for (const other of [
    { ...f, board: ["As", "9h", "7d"] },
    { ...f, snapshotId: "0".repeat(64) },
    { ...f, ev: 30 },
    { ...f, identity: undefined },
  ])
    await assert.rejects(
      readRangeFile(JSON.stringify(other)),
      /range-analysis-source/,
    );
  await assert.rejects(
    readAnalysisSource({ snapshot: s, snapshotId: "0".repeat(64), board }),
    /range-analysis-source/,
  );
  await assert.rejects(makeAnalysisSource(s, ["Ac", "Ac", "7d"]));
  await assert.rejects(makeAnalysisSource(s, []));
  await assert.rejects(makeAnalysisSource({ ...s, oop: { AcAd: 1 } }, board));
});
