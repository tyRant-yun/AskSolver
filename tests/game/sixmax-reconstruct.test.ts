/** These tests need Node 24 only. They never run the full training budget. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditOpen, WeightedMean } from "../../scripts/sixmax-open-audit.ts";
import {
  describeTrainingTree,
  readReference,
  verifyPrefix,
} from "../../scripts/sixmax-reconstruct.ts";
import { buildSixTree, train } from "../../scripts/solve-sixmax-study.ts";
import { sixSeats } from "../../src/modules/analysis/sixmax-study-model.ts";

const raw = readFileSync(
  new URL(
    "../../src/modules/analysis/sixmax-100-checkdown-v1.json",
    import.meta.url,
  ),
  "utf8",
);

test("the pinned source prevents switching deal counts or relabeling hidden information", () => {
  const { packet } = readReference(raw);
  assert.equal(packet.run.seed, 20261229);
  const resized = { ...packet, run: { ...packet.run, batches: 8 } };
  assert.throws(
    () => readReference(JSON.stringify(resized)),
    /original full or replicate/,
  );
  const other = readReference(raw).packet;
  other.folds.HJ[0] = 0;
  assert.throws(
    () => readReference(JSON.stringify(other)),
    /original full or replicate/,
  );
});

test("all five prefix factors must agree before a side branch may be recovered", () => {
  const { packet } = readReference(raw);
  const tree = buildSixTree();
  assert.throws(() => verifyPrefix(tree, packet), /differs/);
  for (const { node, action } of tree.route[1].steps) {
    const actor = sixSeats[node.actor];
    if (actor === "BB") throw Error("unexpected first action");
    for (let h = 0; h < 169; h++) {
      node.policy[h * node.actions.length + action] =
        actor === "BTN"
          ? packet.nodes[0].policy[h]![1]
          : packet.folds[actor][h];
    }
  }
  assert.equal(verifyPrefix(tree, packet), 845);
  tree.route[1].steps[4].node.policy[3 * 168] += 1e-10;
  assert.throws(() => verifyPrefix(tree, packet), /SB 22/);
});

test("unrefined training preserves cold calls and three-way showdown pots", () => {
  const tree = buildSixTree();
  const { packet } = readReference(raw);
  train(tree, { ...packet.run, batchSize: 64, batches: 3 });
  const sb = tree.route[0].node.children[1];
  assert.ok("policy" in sb);
  assert.deepEqual(sb.actions, ["fold", "call", "raise-to-1000"]);
  const flat = sb.children[1];
  const raise = sb.children[2];
  assert.ok("policy" in flat && "policy" in raise);
  const cold = raise.children[1];
  assert.ok("policy" in cold);
  assert.deepEqual(cold.actions, ["fold", "call"]);
  for (const [leaf, pot] of [
    [flat.children[1], 750],
    [cold.children[1], 3000],
  ] as const) {
    assert.ok("paid" in leaf);
    assert.equal(leaf.active, 56);
    assert.equal(leaf.pot, pot);
  }
  for (const node of [sb, flat, raise, cold]) {
    for (let h = 0; h < 169; h++) {
      const n = node.actions.length;
      const total = node.policy
        .slice(h * n, (h + 1) * n)
        .reduce((a, b) => a + b);
      assert.ok(Math.abs(total - 1) < 1e-12);
    }
  }
});

test("a deal is one observation, including zero-weight upstream folds", () => {
  const summary = new WeightedMean();
  summary.add(0, 999);
  summary.add(0.5, -1);
  summary.add(1, 2);
  const out = summary.result();
  assert.equal(out.mean, 1);
  assert.equal(out.reachGivenHand, 0.5);
  assert.equal(out.effectiveDeals, 1.8);
  assert.ok(Math.abs(out.se - Math.sqrt(3) / 1.5) < 1e-12);
});

test("the independent replay fixture covers all nodes in dependency order", () => {
  const sample = describeTrainingTree(raw);
  assert.equal(sample.button, 3);
  assert.equal(sample.nodes.length, 428);
  assert.equal(
    sample.small.policySha256,
    "fc3093a4eede74e8bf46ecf0360b62cb354f7f1ee94c28443ee2e5e796312aa9",
  );
  const counts = new Uint32Array(sample.nodes.length);
  for (const [id, row] of sample.nodes.entries()) {
    assert.equal(row.length, 12);
    if (id < 191) {
      assert.ok(row[0] >= 0 && row[0] < 6);
      assert.ok(row[1] === 2 || row[1] === 3);
      for (const to of row.slice(2, 2 + row[1])) {
        assert.ok(Number.isInteger(to) && to > id && to < counts.length);
        counts[to]++;
      }
    } else {
      assert.equal(row[0], -1);
      assert.ok(row[5] > 0 && row[5] < 64);
      assert.ok(row.slice(6).reduce((a, b) => a + b) > 0);
    }
  }
  assert.ok(counts.slice(1).every((n) => n === 1));
});

test("the action audit refuses a missing small-blind subtree", () => {
  assert.throws(() => auditOpen(raw, "{}", "J9s", 1000, 1), /prefix/);
  assert.throws(() => auditOpen(raw, "{}", "J9", 1000, 1), /Expected hand/);
});
