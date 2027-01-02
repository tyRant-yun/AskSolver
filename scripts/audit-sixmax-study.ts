/**
 * Independent check of the packaged posterior. Uniform physical deals only.
 * Does not call the training dealer, sampling routine or prefix-factor code.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { handClasses } from "../src/modules/study/domain.ts";
import {
  lookupSixStudy,
  loadSixStudy,
  replicateDigest,
  sixSeedAlerts,
  sixRequest,
} from "../src/modules/analysis/sixmax-study.ts";
import {
  sixNodes,
  type SixPacket,
} from "../src/modules/analysis/sixmax-study-model.ts";

const trials = Number(process.argv[2] ?? 8388608);
if (!Number.isSafeInteger(trials) || trials < 65536 || trials > 100000000)
  throw Error("Choose 65536 to 100000000 validation deals.");
const packet = await loadSixStudy(
  readFileSync(
    new URL(
      "../src/modules/analysis/sixmax-100-checkdown-v1.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const replicaPath = process.argv[3];
if (replicaPath) {
  const input = readFileSync(replicaPath, "utf8").trim();
  assert.equal(
    createHash("sha256").update(input).digest("hex"),
    replicateDigest,
  );
  const alt = JSON.parse(input) as SixPacket;
  assert.deepEqual(packet.hands, alt.hands);
  for (const [i, n] of packet.nodes.entries()) {
    const b = alt.nodes[i];
    assert.deepEqual(n.actions, b.actions);
    const flags: Record<string, number> = {};
    for (const [h, hand] of packet.hands.entries()) {
      if (Math.min(n.accepted[h], b.accepted[h]) < 64) continue;
      const delta = Math.max(
        ...n.policy[h]!.map((p, j) => Math.abs(p - b.policy[h]![j])),
      );
      if (delta >= 0.1) flags[hand] = Number((100 * delta).toFixed(2));
    }
    assert.deepEqual(flags, sixSeedAlerts[n.id]);
  }
}
const names = "AKQJT98765432"
  .split("")
  .flatMap((r) => [..."shdc"].map((s) => r + s));
const byCombo = new Map<string, number>();
handClasses.forEach((h, i) =>
  h.combos.forEach((c) => {
    byCombo.set(c, i);
    byCombo.set(c.slice(2) + c.slice(0, 2), i);
  }),
);
const classes = names.map((a) => names.map((b) => byCombo.get(a + b)!));
const sums = sixNodes.map(() => new Float64Array(169));
const squares = sixNodes.map(() => new Float64Array(169));
function observe(i: number, h: number, weight: number) {
  sums[i][h] += weight;
  squares[i][h] += weight * weight;
}
const started = performance.now();
let state = 935117;
function next() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return (t ^ (t >>> 14)) >>> 0;
}
const seen = new Uint32Array(52),
  hole = new Uint8Array(12),
  bound = Math.floor(4294967296 / 52) * 52;
const [opened, bb, btn, four] = packet.nodes;
const { UTG, HJ, CO, SB } = packet.folds;
for (let d = 1; d <= trials; d++) {
  for (let j = 0; j < 12; j++) {
    let r = next();
    while (r >= bound || seen[r % 52] === d) r = next();
    hole[j] = r % 52;
    seen[hole[j]] = d;
  }
  const first =
    UTG[classes[hole[0]][hole[1]]] *
    HJ[classes[hole[2]][hole[3]]] *
    CO[classes[hole[4]][hole[5]]];
  const ip = classes[hole[6]][hole[7]],
    oop = classes[hole[10]][hole[11]];
  observe(0, ip, first);
  const second = first * opened.policy[ip]![1] * SB[classes[hole[8]][hole[9]]];
  observe(1, oop, second);
  const third = second * bb.policy[oop]![2];
  observe(2, ip, third);
  const fourth = third * (btn.policy[ip]?.[2] ?? 0);
  observe(3, oop, fourth);
  observe(4, ip, fourth * (four.policy[oop]?.[2] ?? 0));
}
const sum = (v: Float64Array) => v.reduce((a, b) => a + b, 0);
function compare(
  sample: number,
  estimate: number,
  se: number,
  otherSE: number,
) {
  const combined = Math.hypot(se, otherSE);
  const z = combined
    ? Math.abs(estimate - sample) / combined
    : estimate === sample
      ? 0
      : Infinity;
  return { sample, estimate, combinedSE: combined, distanceInSE: z };
}
const report = packet.nodes.map((node, i) => {
  const publicView = lookupSixStudy(packet, sixRequest(node.id));
  const a = sums[i],
    b = squares[i],
    mass = sum(a),
    reach = mass / trials,
    second = sum(b);
  const testReach = compare(
    publicView.reach,
    reach,
    publicView.reachSE,
    Math.sqrt(Math.max(0, second / trials - reach * reach) / (trials - 1)),
  );
  const actions = publicView.mixes.map(({ action, frequency, se }, index) => {
    const f = (h: number) => node.policy[h]?.[index] ?? 0;
    const estimate = a.reduce((s, w, h) => s + w * f(h), 0) / mass;
    const error =
      Math.sqrt(b.reduce((s, w, h) => s + w * (f(h) - estimate) ** 2, 0)) /
      mass;
    const unblocked = Float64Array.from(
      handClasses.map((hand, h) => hand.combos.length * node.ownReach[h]),
    );
    return {
      action,
      ...compare(frequency, estimate, se, error),
      ignoringOtherSeats:
        unblocked.reduce((s, w, h) => s + w * f(h), 0) / sum(unblocked),
    };
  });
  return {
    id: node.id,
    reach: testReach,
    uniformEffective: (mass * mass) / second,
    accepted: publicView.count,
    actions,
  };
});
const maxSE = Math.max(
  ...report.flatMap((n) => [n.reach, ...n.actions].map((m) => m.distanceInSE)),
);
console.log(
  JSON.stringify(
    {
      trials,
      seconds: (performance.now() - started) / 1000,
      maxSE,
      verifiedSeedAlerts: replicaPath ? sixSeedAlerts : undefined,
      report,
    },
    null,
    2,
  ),
);
// A broad discrepancy screen for this deterministic experiment. It is
// not a statistical test of strategy quality or convergence.
assert.ok(maxSE < 6, "independent posterior check failed");
