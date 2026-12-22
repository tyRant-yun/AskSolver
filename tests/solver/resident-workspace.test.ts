import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkRanges,
  comparison,
  exportStudy,
  readSaved,
  saveView,
  savedView,
} from "../../runtime/engines/resident-workspace.ts";

test("GPU bookmarks round-trip independently of the policy and reject stale bindings", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "resident-view-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = { id: "example", manifest: "current" };
  const view = savedView.parse({
    path: [{ kind: "action", index: 0 }],
    player: 1,
    hero: "KsQh",
    metric: "ev",
    name: "turn",
    note: "mixed",
  });
  assert.equal(await readSaved(dir, key.manifest), undefined);
  await saveView(dir, key, view);
  assert.deepEqual(await readSaved(dir, key.manifest), view);
  await assert.rejects(readSaved(dir, "old"), /CUDA_REOPEN_FAILED/);
  await writeFile(join(dir, "study.json"), "{");
  await assert.rejects(readSaved(dir, key.manifest), SyntaxError);
  await saveView(dir, key, { ...view, note: "recovered" });
  assert.equal((await readSaved(dir, key.manifest))?.note, "recovered");
  await assert.rejects(exportStudy(dir, dir, key), /CUDA_EXPORT_FAILED/);
  assert.deepEqual(await readdir(join(dir, "gpu-exports")), []);
});

test("GPU comparison requires identical pre-board ranges and menu, including blocked hands", () => {
  const input: Parameters<typeof comparison>[0] = {
    board: ["2c", "3d", "4s"],
    pot: 200,
    stack: 900,
    minBet: 100,
    streetMenus: {},
    ranges: [{ AsAh: 0.8 }, { KsKh: 1 }],
  };
  const full: Record<string, number>[] = [
    { AsAh: 0.8, "2c2d": 0.4 },
    { KsKh: 1 },
  ];
  checkRanges(full, input);
  assert.throws(
    () => checkRanges([{ AsAh: 1 }, full[1]], input),
    /CUDA_QUERY_BINDING_FAILED/,
  );
  const weight = comparison(input, full);
  assert.equal(weight(input), undefined);
  assert.equal(weight({ ...input, minBet: 50 }, full), undefined);
  assert.equal(weight(input, full)!.mass, 0.8);
  assert.ok(
    weight({ ...input, board: ["3c", "7c", "8s"] }, full)!.coverage >
      weight(input, full)!.coverage,
  );
});
