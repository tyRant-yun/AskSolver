import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  decodeHuSnapshot,
  huRate,
  nodeAt,
  validateHuSnapshot,
} from "../../src/modules/analysis/hu-reference.ts";
import type {
  HuDepth,
  HuSource,
} from "../../src/modules/analysis/hu-reference-types.ts";

function bytes(file: string) {
  return readFileSync(
    new URL("../../src/modules/analysis/hu-data/" + file, import.meta.url),
    "utf8",
  );
}
function read(source: HuSource, depth: HuDepth) {
  return decodeHuSnapshot(bytes(source + "-" + depth + ".json"), source, depth);
}
const near = (v: number, target: number, accuracy = 1e-8) =>
  assert(Math.abs(v - target) < accuracy, `${v} vs ${target}`);

test("HU snapshots pin the public license and reject changed, relabelled or missing files", async () => {
  assert.equal(
    createHash("sha256").update(bytes("ashen-LICENSE.txt")).digest("hex"),
    "5eb65665809f5f7449c5e347207c7a87fb869a390e63d5e2fa6fd815f6510aa2",
  );
  const raw = bytes("published-100.json");
  await assert.rejects(
    decodeHuSnapshot(
      raw.replace('"depth":100', '"depth":50'),
      "published",
      100,
    ),
    /hu-digest/,
  );
  await assert.rejects(decodeHuSnapshot(raw, "published", 20), /hu-digest/);
  await assert.rejects(decodeHuSnapshot(raw, "single", 100), /hu-digest/);
  await assert.rejects(decodeHuSnapshot(raw, "published", 50), /hu-uncovered/);
  const d = await read("published", 100);
  assert.equal(
    d.reference,
    "f67e520d269221522526041b24c58444c879c45f90671b1f75daa929f126ae0c",
  );
  assert.equal(d.games[0].nodes.length, 57);
  assert(Object.isFrozen(d.games[0].nodes[0].actions[0].probability));
  const tampered = structuredClone(d);
  tampered.games[0].nodes[0].actions[0].probability[0] = 1;
  assert.throws(
    () => validateHuSnapshot(tampered, "published", 100),
    /hu-invalid/,
  );
});

test("Published 100 bb case reproduces physical pair enumeration, including the capped fourth bet", async () => {
  const source = await read("published", 100);
  const game = source.games[0],
    root = nodeAt(game, [])!,
    bb = nodeAt(game, [3])!;
  assert.deepEqual(
    root.actions.map((a) => a.move),
    ["fold", "limp", 2, 3, 4, 5, "jam"],
  );
  assert.deepEqual(
    bb.actions.map((a) => a.move),
    ["fold", "call", 7, 9, 11, 13, "jam"],
  );
  assert.equal(nodeAt(game, [2.5]), undefined);
  assert.equal(nodeAt(game, [3, 10]), undefined);
  assert.equal(nodeAt(game, [3, 9, 21, "jam"]), undefined);
  const btn = nodeAt(game, [3, 9])!,
    last = nodeAt(game, [3, 9, 21])!;
  near(bb.reach, 0.2177402058196562);
  near(btn.reach, 0.009012921648322118);
  near(last.reach, 0.00002550451150959032, 1e-12);
  assert.deepEqual(
    last.actions.map((x) => x.move),
    ["fold", "call"],
  );
  for (const ev of last.actions[0].netBb) near(ev, -9);
  const rates = huRate(last, last.actions[1]);
  near(rates.joint, 0.93049095511262);
  assert(Math.abs(rates.joint - rates.own) > 1e-4);
  assert(game.nashConvBb < 0.00002 && game.revaluedNashConvBb > 0.002);
  const rare = nodeAt(game, [2, 6, 14])!;
  assert(rare.reach < 2e-10 && rare.reach > 0);
  assert(rare.localGainBb > 0.13);
  const aa = source.hands.indexOf("AA");
  near(btn.own[aa], root.actions[3].probability[aa]);
  assert.notEqual(btn.own[aa], btn.share[aa]);
  assert.equal(root.actions[3].second, undefined);
});

test("20 bb preserves root limp, jam, rare branches and does not substitute a nearby non-jam", async () => {
  const {
    games: [game],
  } = await read("published", 20);
  assert.equal(game.nodes.length, 37);
  near(
    huRate(nodeAt(game, [])!, nodeAt(game, [])!.actions[1]).joint,
    0.678779,
    1e-6,
  );
  assert(nodeAt(game, [2])!.reach < 1e-8);
  assert.deepEqual(
    nodeAt(game, [3, 9])!.actions.map((a) => a.move),
    ["fold", "call", "jam"],
  );
  assert(!nodeAt(game, [3, 9, 21]));
  assert(nodeAt(game, [3, 9, "jam"]));
  assert(nodeAt(game, ["limp"]));
  assert(nodeAt(game, ["jam"]));
});

test("Nine single-size models: all five decisions, two training streams and conditional net values", async () => {
  for (const depth of [20, 50, 100] as const) {
    const receipt = await read("single", depth);
    assert.deepEqual(
      receipt.games.map((g) => g.sizes!.open),
      [2, 2.5, 3],
    );
    for (const g of receipt.games) {
      const { open: o, three: t, four: f } = g.sizes!;
      assert(g.nashConvBb < 0.0001 && g.revaluedNashConvBb < 0.0002);
      assert.equal(g.nodes.length, 5);
      const path = [o, t, f];
      assert.deepEqual(
        nodeAt(g, path)!.actions.map((a) => a.move),
        ["fold", "call", "jam"],
      );
      assert.deepEqual(
        nodeAt(g, [...path, "jam"])!.actions.map((a) => a.move),
        ["fold", "call"],
      );
      assert.equal(nodeAt(g, [o, t, f, depth]), undefined);
      const contributions = [0.5, 1, o, t, f];
      for (const [i, node] of g.nodes.entries()) {
        assert(node.actions[0].netBb.every((x) => x === -contributions[i]));
        assert(node.actions.every((a) => a.second?.length === 169));
      }
      if (depth === 100 && o === 2.5) {
        near(nodeAt(g, [o])!.reach, 0.5872845307998);
        const third = nodeAt(g, [o, t])!,
          aa = receipt.hands.indexOf("AA");
        near(
          third.actions[2].netBb[aa] - third.actions[1].netBb[aa],
          14.224309,
          2e-6,
        );
      }
    }
  }
});

test("paired river example is attached only to the reviewed 100 bb single-size data", async () => {
  const file = await read("single", 100);
  const sample = JSON.parse(bytes("river-case.json"));
  assert.equal(
    sample.upstream,
    createHash("sha256")
      .update(bytes("single-100.json").trimEnd())
      .digest("hex"),
  );
  assert.equal(sample.hand, "42o");
  const game = file.games.find((g) => g.sizes?.open === 2.5)!;
  const bb = nodeAt(game, [2.5])!;
  const action = bb.actions.find((a) => a.move === "call")!;
  const hand = file.hands.indexOf(sample.hand);
  near(action.probability[hand], 0.9993624653);
  near(action.netBb[hand] + 1, 0.072089);
  assert.equal(sample.samples.length, 2);
  assert.notEqual(sample.samples[0].seed, sample.samples[1].seed);
  for (const row of sample.samples) {
    near(row.option - row.check, row.change, 2e-7);
    assert(row.change < -0.14 && row.change > -0.17);
    assert(row.se > 0 && row.se < 0.01);
  }
});
