/**
 * Research-only reconstruction of the unrefined policy below BTN open.
 * The public five-node packet omits both SB non-fold branches. Replaying
 * training recovers them without modifying its generator or trusted packet.
 * @license AGPL-3.0-or-later
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSixTree, train } from "./solve-sixmax-study.ts";
import {
  sixSeats,
  type SixPacket,
} from "../src/modules/analysis/sixmax-study-model.ts";

const approved = new Map([
  [
    20261229,
    "3ef2d869437819c370bebe2ea7060f6a85b7e16e07e64855600812eade122404",
  ],
  [1669889, "4d8fa23cbaa1b3913d18bee82938eb2602640e50c824216cc3fd23c4fcd45eb7"],
]);

export function readReference(raw: string) {
  const packet = JSON.parse(raw) as SixPacket;
  const packetSha256 = createHash("sha256").update(raw.trimEnd()).digest("hex");
  if (packetSha256 !== approved.get(packet.run.seed))
    throw Error("Expected an original full or replicate six-seat study");
  return { packet, packetSha256 };
}

type SixTree = ReturnType<typeof buildSixTree>;
type Branch = SixTree["nodes"][number]["children"][number];

function serialize(node: Branch): object {
  if (!("policy" in node)) return { active: node.active, paidCbb: node.paid };
  return {
    seat: sixSeats[node.actor],
    actions: node.actions,
    policy: Array.from({ length: 169 }, (_, h) => [
      ...node.policy.slice(
        h * node.actions.length,
        (h + 1) * node.actions.length,
      ),
    ]),
    children: node.children.map(serialize),
  };
}

export function verifyPrefix(tree: SixTree, packet: SixPacket) {
  const path = tree.route[1].steps;
  if (path.length !== 5) throw Error("Changed public history");
  let checked = 0;
  for (const { node, action } of path) {
    const seat = sixSeats[node.actor];
    if (seat === "BB") throw Error("BB cannot precede its own action");
    const expected =
      seat === "BTN"
        ? packet.nodes[0].policy.map((p) => p?.[1])
        : packet.folds[seat];
    for (let h = 0; h < 169; h++) {
      if (node.policy[h * node.actions.length + action] !== expected[h])
        throw Error(`Training replay differs at ${seat} ${packet.hands[h]}`);
      checked++;
    }
  }
  return checked;
}

/** Input for an optional second implementation of the training trace.
 * No strategy from a running application is read. A small seeded reference
 * covers every decision, including unobserved rows in the finite sample.
 */
export function describeTrainingTree(raw: string) {
  const { packet, packetSha256 } = readReference(raw);
  const tree = buildSixTree();
  const order: Branch[] = [...tree.nodes, ...tree.terminals];
  const ids = new Map(order.map((branch, i) => [branch, i]));
  const nodes = order.map((branch) => {
    if ("policy" in branch) {
      const children = branch.children.map((c) => ids.get(c));
      return [
        branch.actor,
        children.length,
        ...children,
        ...Array(3 - children.length).fill(-1),
        0,
        0,
        0,
        0,
        0,
        0,
        0,
      ];
    }
    return [-1, 0, -1, -1, -1, branch.active, ...branch.paid];
  });
  const run = { ...packet.run, batches: 16, batchSize: 256 };
  train(tree, run);
  const digest = createHash("sha256");
  for (const node of tree.nodes) {
    digest.update(
      new Uint8Array(
        node.policy.buffer,
        node.policy.byteOffset,
        node.policy.byteLength,
      ),
    );
  }
  return {
    format: "asksolver-research/six-tree/1",
    packetSha256,
    button: ids.get(tree.route[0].node),
    nodes,
    small: {
      seed: run.seed,
      batches: run.batches,
      batchSize: run.batchSize,
      policySha256: digest.digest("hex"),
    },
  };
}

export function reconstruct(raw: string) {
  const { packet, packetSha256 } = readReference(raw);
  const tree = buildSixTree();
  const opener = tree.route[0].node;
  const start = performance.now();
  const trace: object[] = [];
  train(tree, packet.run, (done) => {
    const hands = ["J9s", "A3o", "KTs", "72o", "AA"].map((label) => {
      const h = packet.hands.indexOf(label);
      const n = opener.sum[2 * h] + opener.sum[2 * h + 1];
      return { label, averageOpen: n ? opener.sum[2 * h + 1] / n : null };
    });
    trace.push({ done, hands });
    console.log("deals", done, "seconds", (performance.now() - start) / 1000);
  });
  const checked = verifyPrefix(tree, packet);
  return {
    format: "asksolver-research/btn-unrefined/1",
    seed: packet.run.seed,
    packetSha256,
    checked,
    trace,
    afterOpen: serialize(opener.children[1]),
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [input, output, mode] = process.argv.slice(2);
  if (!input || !output) throw Error("Expected packet and new research file");
  if (mode !== undefined && mode !== "--structure")
    throw Error("Unknown reconstruction mode");
  const raw = readFileSync(input, "utf8");
  if (mode === "--structure") {
    const shape = describeTrainingTree(raw);
    writeFileSync(output, JSON.stringify(shape) + "\n", { flag: "wx" });
    console.log(
      "Research topology",
      shape.nodes.length,
      "small policy digest",
      shape.small.policySha256,
    );
  } else {
    const snapshot = reconstruct(raw);
    writeFileSync(output, JSON.stringify(snapshot) + "\n", { flag: "wx" });
    console.log(
      "Prefix entries matched",
      snapshot.checked,
      "seed",
      snapshot.seed,
    );
  }
}
