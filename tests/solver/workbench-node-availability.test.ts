import assert from "node:assert/strict";
import test from "node:test";
import { locateArchiveNode } from "../../src/modules/analysis/resident-archive-route.ts";
import {
  lockBlock,
  existingReduced,
  registeredStudy,
} from "../../src/modules/analysis/node-availability.ts";

test("explain each real lock boundary; decoded references can enter but must still be confirmed in the editor", () => {
  const river = {
    kind: "decision" as const,
    publicBoard: ["2s", "7s", "Jh", "Ah", "Kd"],
    study: {
      compactPosition: true,
      actions: ["check", "b75"],
      absoluteReach: 0.01,
      lockReference:{policy:"exact" as const,encoding:"raw-average-fp32",requiresOptIn:false},
    },
  };
  assert.equal(lockBlock(river, true, false), undefined);
  assert.equal(lockBlock({...river,study:{...river.study,lockReference:undefined}},true,false),"encoding");
  assert.equal(lockBlock({...river,study:{...river.study,lockReference:{policy:"unsupported",encoding:"normalized-policy-fp64/1",requiresOptIn:false}}},true,false),"encoding");
  assert.equal(lockBlock({...river,study:{...river.study,lockReference:{policy:"decoded",encoding:"river-positive-simplex/1",requiresOptIn:true}}},true,false),undefined);
  assert.equal(lockBlock(river, false, false), "unmanaged");
  assert.equal(
    lockBlock(
      { ...river, study: { ...river.study, compactPosition: false } },
      true,
      false,
    ),
    "unmanaged",
  );
  assert.equal(lockBlock(river, true, true), "loading");
  assert.equal(
    lockBlock(
      { ...river, publicBoard: river.publicBoard.slice(0, 4) },
      true,
      false,
    ),
    undefined,
  );
  assert.equal(lockBlock({ ...river, kind: "terminal" }, true, false), "decision");
  assert.equal(
    lockBlock(
      { ...river, study: { ...river.study, actions: ["check"] } },
      true,
      false,
    ),
    "forced",
  );
  assert.equal(
    lockBlock(
      { ...river, study: { ...river.study, absoluteReach: 0 } },
      true,
      false,
    ),
    "unreachable",
  );
});
test("open only from a registered receipt, never route with the RLP id/manifest or an unrelated cached study", () => {
  const source = "a".repeat(64),
    study = "b".repeat(64);
  assert.equal(registeredStudy({ study }), study);
  for (const reply of [
    undefined,
    { id: source, manifest: source },
    { study: "study-" + study },
    { study: "bad" },
  ])
    assert.throws(() => registeredStudy(reply));
  const row = {
    available: true,
    receipt: {
      source: "GPU",
      sourceManifestSha256: source,
      mode: "standard",
      manifestSha256: study,
    },
  };
  assert.equal(existingReduced({ entries: [row] }, source, "standard"), study);
  assert.equal(
    existingReduced({ entries: [row] }, study, "standard"),
    undefined,
  );
  assert.equal(
    existingReduced({ entries: [row] }, source, "compact"),
    undefined,
  );
  assert.equal(existingReduced({ entries: [row] }, source, "full"), undefined);
  assert.equal(
    existingReduced(
      {
        entries: [
          { ...row, trash: true },
          { ...row, available: false },
        ],
      },
      source,
      "standard",
    ),
    undefined,
  );
});
test("convert physical chance cards rather than copying indices; reject changed board, duplicate deal or stale source/path", async () => {
  const from = {
    path: [
      { kind: "action" as const, index: 0 },
      { kind: "deal" as const, card: "Ah" },
    ],
    board: ["2s", "7s", "Jh", "Ah"],
    seat: 1 as const,
  };
  const study = "a".repeat(64),
    base = {
      key: "study-" + study,
      identity: study,
      nonterminalEv: "ARCHIVED" as const,
    };
  const chance = {
    ...base,
    kind: "chance" as const,
    publicBoard: from.board.slice(0, 3),
    path: [0],
    study: { path: [0] },
    menu: [{ index: 13, card: "Ah" }],
  };
  const final = {
    ...base,
    kind: "decision" as const,
    publicBoard: from.board,
    path: [0, 13],
    study: { path: [0, "Ah"] },
  };
  assert.equal(
    await locateArchiveNode(study, from, async (p) =>
      p === "0" ? chance : final,
    ),
    "0.13",
  );
  for (const bad of [
    { ...final, identity: "b".repeat(64) },
    { ...final, study: { path: [0, "Ad"] } },
    { ...final, publicBoard: from.board.slice(0, 3) },
  ])
    await assert.rejects(() =>
      locateArchiveNode(study, from, async (p) => (p === "0" ? chance : bad)),
    );
  await assert.rejects(() =>
    locateArchiveNode(study, from, async () => ({
      ...chance,
      menu: [...chance.menu, ...chance.menu],
    })),
  );
});
