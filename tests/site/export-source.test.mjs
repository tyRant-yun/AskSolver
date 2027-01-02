import assert from "node:assert/strict";
import test from "node:test";
import { frozenAstraSource } from "../../scripts/site/astra-source.mjs";

const node = { gameId: "e46ca34e4dc79a1fa063c12a4fe68b79b5adf3c4b7598787e3f1cddd5b892ba4" };
const sample = { node, ledger: {} };
test("matching the board or game does not authorize a different study", () => {
  const src = frozenAstraSource();
  src.add("root.json", sample);
  for (const key of ["studyId", "archiveSha256", "manifestSha256"]) {
    const wrong = { [key]: "f".repeat(64) };
    for (const row of [{ ...sample, ...wrong }, { ...sample, node: { ...node, ...wrong } }, { node, ledger: wrong }])
      assert.throws(() => src.add("1.json", row), /Conflicting/);
  }
  assert.throws(() => src.add("1.json", { node: {} }), /Unexpected gameId/);
  assert.throws(() => src.verify(), /Incomplete/);
});
test("unidentified legacy frames require the entire pinned content", () => {
  const src = frozenAstraSource();
  for (let i = 0; i < 404; i++) src.add(i + ".json", sample);
  assert.throws(() => src.verify(), /Unrecognized/);
});
