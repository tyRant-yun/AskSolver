/**
 * Independent one-hand BTN counterfactual. No conditional pair matrices.
 * Opponents are frozen. A split sample tests executable BTN deviations.
 * @license AGPL-3.0-or-later
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classFor, dealer } from "./solve-sixmax-study.ts";
import { readReference } from "./sixmax-reconstruct.ts";
import { cardId, strengthOn } from "../src/modules/analysis/studio-strength.ts";
import { handClasses } from "../src/modules/study/domain.ts";

const replayDigests = new Map([
  [
    20261229,
    "d36de83d1bfeab28f846ebcd61064309111b0a993c0cf561b7fe813e2fa8fc1c",
  ],
  [1669889, "a22718d0f49871c6f58be313569fa464cf56777221141b88b97e5e6936aa31bf"],
]);
type Leaf = { paidCbb: number[]; active: number };
type Move = {
  seat: "BTN" | "SB" | "BB";
  actions: string[];
  children: ActionTree[];
  policy: number[][];
};
type ActionTree = Leaf | Move;
type Payoff = (sb: number, bb: number, shares: Float64Array) => number;

function compile(node: ActionTree, btn: number): Payoff {
  if ("paidCbb" in node) {
    const paid = node.paidCbb[3] / 100;
    const pot = node.paidCbb.reduce((a, b) => a + b) / 100;
    if (![8, 16, 24, 32, 40, 48, 56].includes(node.active))
      throw Error("Unexpected live seats");
    return (_sb, _bb, shares) => shares[node.active] * pot - paid;
  }
  if (
    !["BTN", "SB", "BB"].includes(node.seat) ||
    node.policy.length !== 169 ||
    node.actions.length !== node.children.length ||
    node.policy.some(
      (row) =>
        row.length !== node.actions.length ||
        row.some((p) => !Number.isFinite(p) || p < 0 || p > 1) ||
        Math.abs(row.reduce((a, b) => a + b) - 1) > 1e-11,
    )
  )
    throw Error("Invalid reconstructed policy");
  const children = node.children.map((child) => compile(child, btn));
  return (sb, bb, shares) => {
    const row =
      node.policy[node.seat === "BTN" ? btn : node.seat === "SB" ? sb : bb];
    let net = 0;
    for (let i = 0; i < row.length; i++)
      net += row[i] * children[i](sb, bb, shares);
    return net;
  };
}

export class WeightedMean {
  w = 0;
  w2 = 0;
  sum = 0;
  square = 0;
  cross = 0;
  n = 0;

  add(w: number, x: number) {
    this.w += w;
    this.w2 += w * w;
    this.sum += w * x;
    this.cross += w * w * x;
    this.square += w * w * x * x;
    this.n++;
  }

  result() {
    if (!(this.w > 0) || this.n < 2) throw Error("Unobserved path");
    const mean = this.sum / this.w;
    const ss = this.square - 2 * this.cross * mean + mean * mean * this.w2;
    return {
      mean,
      se: Math.sqrt((Math.max(0, ss) * this.n) / (this.n - 1)) / this.w,
      effectiveDeals: (this.w * this.w) / this.w2,
      reachGivenHand: this.w / this.n,
    };
  }
}

// A BTN deviation is a plan per PUBLIC history. The first quarter selects
// one plan at each decision, the rest measures that fixed joint deviation.
function move(node: ActionTree, seat: Move["seat"], actions: string) {
  if (
    !("seat" in node) ||
    node.seat !== seat ||
    node.actions.join() !== actions
  )
    throw Error("Unexpected public branch");
  return node;
}

function deviations(tree: Move, h: number, deals: number) {
  const bb = move(tree.children[0], "BB", "fold,call,raise-to-1000");
  const cold = move(tree.children[2], "BB", "fold,call");
  function response(
    path: string,
    node: ActionTree,
    p: (sb: number, bb: number) => number,
    raiseSeat?: "SB" | "BB",
  ) {
    const btn = move(
      node,
      "BTN",
      raiseSeat ? "fold,call,raise-to-2400" : "fold,call",
    );
    const base = compile(btn, h);
    const candidates = btn.children
      .slice(0, 2)
      .map((child) => compile(child, h));
    const names = ["fold", "call"];
    if (raiseSeat) {
      const opp = move(btn.children[2], raiseSeat, "fold,call,raise-to-10000");
      const facing = move(opp.children[2], "BTN", "fold,call");
      for (const [i, leaf] of facing.children.entries()) {
        const fixed = { ...opp, children: [...opp.children.slice(0, 2), leaf] };
        candidates.push(compile(fixed, h));
        names.push(i === 0 ? "four-fold" : "four-call");
      }
    }
    const gains = names.map(() => new WeightedMean());
    const test = new WeightedMean();
    let chosen = -1;
    return {
      sample(
        w: number,
        sb: number,
        big: number,
        share: Float64Array,
        choose: boolean,
      ) {
        const chance = p(sb, big);
        const value = base(sb, big, share);
        if (choose) {
          for (let i = 0; i < candidates.length; i++)
            gains[i].add(w, chance * (candidates[i](sb, big, share) - value));
          return 0;
        }
        if (chosen === -1) {
          const net = gains.map((g) => g.sum);
          chosen = net.indexOf(Math.max(...net));
        }
        const delta = chance * (candidates[chosen](sb, big, share) - value);
        test.add(w, delta);
        return delta;
      },
      result() {
        return { path, plan: names[chosen], gainPerOpen: test.result() };
      },
    };
  }
  const routes = [
    response(
      "SB fold, BB 3-bet",
      bb.children[2],
      (s, k) => tree.policy[s][0] * bb.policy[k][2],
      "BB",
    ),
    response(
      "SB 3-bet, BB fold",
      cold.children[0],
      (s, k) => tree.policy[s][2] * cold.policy[k][0],
      "SB",
    ),
    response(
      "SB 3-bet, BB call",
      cold.children[1],
      (s, k) => tree.policy[s][2] * cold.policy[k][1],
    ),
  ];
  const cut = Math.floor(deals / 4);
  const net = new WeightedMean(),
    gain = new WeightedMean(),
    frozen = new WeightedMean();
  return {
    observe(
      j: number,
      w: number,
      sb: number,
      big: number,
      share: Float64Array,
      prior: number,
    ) {
      let delta = 0;
      for (const r of routes) delta += r.sample(w, sb, big, share, j < cut);
      if (j >= cut) {
        frozen.add(w, prior);
        gain.add(w, delta);
        net.add(w, prior + delta);
      }
    },
    result() {
      return {
        selectDeals: cut,
        scoreDeals: deals - cut,
        plans: routes.map((r) => r.result()),
        frozen: frozen.result(),
        gainPerOpen: gain.result(),
        selectedNet: net.result(),
      };
    },
  };
}

export function auditOpen(
  raw: string,
  recovered: string,
  label: string,
  deals: number,
  seed: number,
) {
  const { packet, packetSha256 } = readReference(raw);
  const snap = JSON.parse(recovered);
  const h = packet.hands.indexOf(label);
  if (
    h < 0 ||
    !Number.isSafeInteger(deals) ||
    deals < 8 ||
    deals > 100_000_000 ||
    !Number.isInteger(seed) ||
    seed <= 0 ||
    seed > 0xffffffff
  )
    throw Error("Expected hand, number of deals and 32-bit seed");
  if (
    createHash("sha256").update(recovered).digest("hex") !==
      replayDigests.get(packet.run.seed) ||
    snap.format !== "asksolver-research/btn-unrefined/1" ||
    snap.packetSha256 !== packetSha256 ||
    snap.checked !== 845 ||
    snap.seed !== packet.run.seed ||
    snap.afterOpen?.seat !== "SB" ||
    snap.afterOpen.actions.join() !== "fold,call,raise-to-1000" ||
    snap.afterOpen.policy.some(
      (row: number[], i: number) => row[0] !== packet.folds.SB[i],
    )
  )
    throw Error("Inconsistent reconstructed prefix");

  const trained: Move = snap.afterOpen;
  const refined = structuredClone(trained);
  let current = refined.children[0];
  for (const row of packet.nodes.slice(1)) {
    if (
      !("policy" in current) ||
      current.seat !== row.actor ||
      current.actions.join() !== row.actions.join() ||
      row.policy.some((p) => !p)
    )
      throw Error("Continuation mismatch");
    current.policy = row.policy as number[][];
    current = current.children.at(-1)!;
  }
  const choices = deviations(refined, h, deals);
  const before = compile(trained, h);
  const after = compile(refined, h);
  const conditional = compile(refined.children[0], h);
  // Suit permutations preserve the prior, all six policies and terminal payouts.
  const combo = handClasses[h].combos[0];
  const a = cardId(combo.slice(0, 2)),
    b = cardId(combo.slice(2));
  const draw = dealer(seed, 8);
  const c = new Uint8Array(50);
  const board = new Array<number>(5);
  const shares = new Float64Array(64);
  shares[8] = 1;
  const counts = [
    new WeightedMean(),
    new WeightedMean(),
    new WeightedMean(),
    new WeightedMean(),
  ];
  const { UTG, HJ, CO, SB } = packet.folds;
  // Deleting a fixed BTN pair from a full permutation preserves uniformity.
  // Average four disjoint boards within each observation before estimating SE.
  const runouts = 4;
  for (let j = 0; j < deals; j++) {
    const pack = draw();
    for (let i = 0, k = 0; i < 52; i++)
      if (pack[i] !== a && pack[i] !== b) c[k++] = pack[i];
    const w =
      UTG[classFor(c[0], c[1])] *
      HJ[classFor(c[2], c[3])] *
      CO[classFor(c[4], c[5])];
    const sb = classFor(c[6], c[7]),
      bb = classFor(c[8], c[9]);
    shares[40] = shares[24] = shares[56] = 0;
    for (let t = 0; t < runouts; t++) {
      for (let i = 0; i < 5; i++) board[i] = c[10 + 5 * t + i];
      const rank = strengthOn(board);
      const x = rank(a, b),
        y = rank(c[6], c[7]),
        z = rank(c[8], c[9]);
      shares[24] += (x > y ? 1 : x === y ? 0.5 : 0) / runouts;
      shares[40] += (x > z ? 1 : x === z ? 0.5 : 0) / runouts;
      if (x >= y && x >= z)
        shares[56] += 1 / (runouts * (1 + Number(x === y) + Number(x === z)));
    }
    const p = before(sb, bb, shares),
      q = after(sb, bb, shares);
    choices.observe(j, w, sb, bb, shares, q);
    counts[0].add(w, p);
    counts[1].add(w, q);
    counts[2].add(w, q - p);
    counts[3].add(w * SB[sb], conditional(sb, bb, shares));
  }
  return {
    packetSha256,
    label,
    representative: combo,
    deals,
    seed,
    runouts,
    openFrequency: packet.nodes[0].policy[h]![1],
    original: counts[0].result(),
    refined: counts[1].result(),
    pairedShift: counts[2].result(),
    sbFoldOnly: counts[3].result(),
    selectedPlans: choices.result(),
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [input, replay, label, deals, seed, out] = process.argv.slice(2);
  if (!out)
    throw Error(
      "Expected packet, replay, label, deals, seed and unused output",
    );
  const summary = auditOpen(
    readFileSync(input, "utf8"),
    readFileSync(replay, "utf8"),
    label,
    Number(deals),
    Number(seed),
  );
  writeFileSync(out, JSON.stringify(summary, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(summary));
}
