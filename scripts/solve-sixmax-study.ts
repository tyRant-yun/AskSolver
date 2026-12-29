/** A small, reproducible six-player preflop game. No charts, solver archives,
 * practice engines or network data. All players receive distinct cards.
 * Every public action is traversed on each training deal. Chance samples
 * are hidden from policies, which only index the acting player's 169 class.
 * @license AGPL-3.0-or-later
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { handClasses } from "../src/modules/study/domain.ts";
import { strengthOn } from "../src/modules/analysis/studio-strength.ts";
import { refineContinuation } from "./sixmax-continuation.ts";
import {
  referenceRun,
  sixGame,
  sixNodes,
  sixSeats,
  type SamplingRun,
  type SixAction,
  type SixPacket,
  type SixNodeData,
} from "../src/modules/analysis/sixmax-study-model.ts";

const H = 169;
const population = Uint8Array.from({ length: 64 }, (_, mask) => {
  let count = 0;
  while (mask) {
    count++;
    mask &= mask - 1;
  }
  return count;
});

export function classFor(a: number, b: number) {
  const x = 12 - (a >>> 2),
    y = 12 - (b >>> 2);
  const high = Math.min(x, y),
    low = Math.max(x, y);
  return (a & 3) === (b & 3) ? high * 13 + low : low * 13 + high;
}

// Four-word small-fast-counter PRNG, deterministic independent streams.
// Rejection before reduction avoids modulo bias in Fisher-Yates draws.
function rng(seed: number) {
  let x = seed | 0,
    y = 0x9e3779b9,
    z = 0x243f6a88,
    n = 1;
  const random = () => {
    const t = (x + y + n) | 0;
    n = (n + 1) | 0;
    x = y ^ (y >>> 9);
    y = (z + (z << 3)) | 0;
    z = (((z << 21) | (z >>> 11)) + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 24; i++) random();
  return random;
}
export function dealer(seed: number, boards = 1) {
  const random = rng(seed),
    drawCount = 12 + boards * 5;
  const cards = Uint8Array.from({ length: 52 }, (_, i) => i);
  const bounds = Float64Array.from(
    { length: drawCount },
    (_, i) => Math.floor(4294967296 / (52 - i)) * (52 - i),
  );
  return () => {
    for (let i = 0; i < drawCount; i++) {
      let r = random();
      while (r >= bounds[i]) r = random();
      const j = i + (r % (52 - i)),
        tmp = cards[j];
      cards[j] = cards[i];
      cards[i] = tmp;
    }
    return cards;
  };
}

type Payoff = { values: Float64Array };
type Terminal = Payoff & {
  actor: -1;
  active: number;
  paid: number[];
  pot: number;
};
type Decision = Payoff & {
  actor: number;
  actions: SixAction[];
  children: Branch[];
  history: string[];
  policy: Float64Array;
  regret: Float64Array;
  sum: Float64Array;
};
type Branch = Decision | Terminal;
const decision = (v: Branch): v is Decision => "policy" in v;
const raise = (actor: number, amount: number, paid: number[]) =>
  paid.map((p, i) => (i === actor ? amount : p));

// No squeezes after a flat, no cold 4-bet. A cold call of a 3-bet closes
// further raises, but the opener still has the right to call or fold.
export function buildSixTree() {
  const nodes: Decision[] = [],
    terminals: Terminal[] = [];
  function terminal(active: number, paid: number[]): Terminal {
    if (!active) throw Error("empty showdown");
    const leaf: Terminal = {
      actor: -1,
      values: new Float64Array(6),
      active,
      paid,
      pot: paid.reduce((a, b) => a + b, 0),
    };
    terminals.push(leaf);
    return leaf;
  }
  type Branches = Partial<Record<SixAction, (history: string[]) => Branch>>;
  function choice(
    actor: number,
    history: string[],
    branches: Branches,
  ): Decision {
    const actions = Object.keys(branches) as SixAction[];
    const size = H * actions.length;
    const node: Decision = {
      actor,
      history,
      actions,
      values: new Float64Array(6),
      children: [],
      policy: new Float64Array(size).fill(1 / actions.length),
      regret: new Float64Array(size),
      sum: new Float64Array(size),
    };
    nodes.push(node);
    node.children = actions.map((action) =>
      branches[action]!([...history, sixSeats[actor] + ":" + action]),
    );
    return node;
  }
  function fourBet(
    opener: number,
    aggressor: number,
    paid: number[],
    history: string[],
  ): Decision {
    return choice(aggressor, history, {
      fold: () => terminal(1 << opener, paid),
      call: () =>
        terminal(
          (1 << opener) | (1 << aggressor),
          raise(aggressor, 2400, paid),
        ),
      "raise-to-10000": (path) => {
        const jam = raise(aggressor, 10000, paid);
        return choice(opener, path, {
          fold: () => terminal(1 << aggressor, jam),
          call: () =>
            terminal(
              (1 << opener) | (1 << aggressor),
              raise(opener, 10000, jam),
            ),
        });
      },
    });
  }
  function threeBet(
    opener: number,
    aggressor: number,
    actor: number,
    active: number,
    paid: number[],
    history: string[],
  ): Decision {
    if (actor < 6)
      return choice(actor, history, {
        fold: (path) =>
          threeBet(opener, aggressor, actor + 1, active, paid, path),
        call: (path) =>
          threeBet(
            opener,
            aggressor,
            actor + 1,
            active | (1 << actor),
            raise(actor, 1000, paid),
            path,
          ),
      });
    const options: Branches = {
      fold: () => terminal(active ^ (1 << opener), paid),
      call: () => terminal(active, raise(opener, 1000, paid)),
    };
    if (population[active] === 2)
      options["raise-to-2400"] = (path) => {
        return fourBet(opener, aggressor, raise(opener, 2400, paid), path);
      };
    return choice(opener, history, options);
  }
  function opened(
    opener: number,
    actor: number,
    active: number,
    paid: number[],
    history: string[],
  ): Branch {
    if (actor === 6) return terminal(active, paid);
    const options: Branches = {
      fold: (path) => opened(opener, actor + 1, active, paid, path),
      call: (path) =>
        opened(
          opener,
          actor + 1,
          active | (1 << actor),
          raise(actor, 250, paid),
          path,
        ),
    };
    if (population[active] === 1)
      options["raise-to-1000"] = (path) => {
        return threeBet(
          opener,
          actor,
          actor + 1,
          active | (1 << actor),
          raise(actor, 1000, paid),
          path,
        );
      };
    return choice(actor, history, options);
  }
  const blinds = [0, 0, 0, 0, 50, 100];
  function unopened(actor: number, history: string[]): Branch {
    if (actor === 5) return terminal(1 << 5, blinds);
    return choice(actor, history, {
      fold: (path) => unopened(actor + 1, path),
      "raise-to-250": (path) =>
        opened(actor, actor + 1, 1 << actor, raise(actor, 250, blinds), path),
    });
  }
  const root = unopened(0, []);
  const route = sixNodes.map((spec) => {
    let branch: Branch = root;
    const steps: { node: Decision; action: number }[] = [];
    for (const key of spec.history) {
      if (!decision(branch)) throw Error("off-tree");
      const current: Decision = branch;
      const action = current.actions.findIndex(
        (move) => sixSeats[current.actor] + ":" + move === key,
      );
      if (action < 0) throw Error("missing prefix");
      steps.push({ node: current, action });
      branch = current.children[action];
    }
    if (
      !decision(branch) ||
      sixSeats[branch.actor] !== spec.actor ||
      branch.actions.join() !== spec.actions.join()
    )
      throw Error("wrong covered node");
    return { node: branch, steps };
  });
  return { nodes, terminals, root, route };
}

function prepareWinners() {
  const ranks = new Int32Array(6),
    best = new Int32Array(64),
    winners = new Uint8Array(64);
  const board = [0, 0, 0, 0, 0];
  return (cards: Uint8Array, hands: Uint8Array, offset = 12) => {
    for (let d = 0; d < 5; d++) board[d] = cards[d + offset];
    const score = strengthOn(board);
    for (let p = 0; p < 6; p++) {
      const a = cards[2 * p],
        b = cards[2 * p + 1];
      ranks[p] = score(a, b);
      hands[p] = classFor(a, b);
    }
    for (let mask = 1; mask < 64; mask++) {
      const seatBit = mask & -mask,
        rest = mask ^ seatBit;
      const value = ranks[31 - Math.clz32(seatBit)],
        other = best[rest];
      if (value > other) {
        best[mask] = value;
        winners[mask] = seatBit;
      } else {
        best[mask] = other;
        winners[mask] =
          value === other ? winners[rest] | seatBit : winners[rest];
      }
    }
    return winners;
  };
}

function settle(leaf: Terminal, winners: Uint8Array) {
  const mask = winners[leaf.active],
    award = leaf.pot / population[mask];
  for (let p = 0; p < 6; p++)
    leaf.values[p] = ((mask >> p) & 1) * award - leaf.paid[p];
}

export function auditPayoffs(cards: Uint8Array) {
  if (new Set(cards.slice(0, 17)).size !== 17 || cards.some((c) => c >= 52))
    throw Error("card collision");
  const winners = prepareWinners()(cards, new Uint8Array(6));
  return buildSixTree().terminals.map((leaf) => {
    settle(leaf, winners);
    return { paid: leaf.paid, active: leaf.active, values: [...leaf.values] };
  });
}

export function train(
  tree: ReturnType<typeof buildSixTree>,
  run: SamplingRun,
  progress?: (done: number) => void,
) {
  const draw = dealer(run.seed, run.boardsPerDeal),
    hands = new Uint8Array(6),
    score = prepareWinners();
  const share = new Float64Array(64 * 6);
  // Split the 40 unknown cards into eight disjoint, uniformly distributed
  // boards. Marginal showdown values are unbiased. The policy sees none.
  function payoffs(cards: Uint8Array) {
    share.fill(0);
    for (let b = 0; b < run.boardsPerDeal; b++) {
      const winners = score(cards, hands, 12 + 5 * b);
      for (let mask = 1; mask < 64; mask++) {
        let bits = winners[mask];
        const part = 1 / (population[bits] * run.boardsPerDeal);
        while (bits) {
          const bit = bits & -bits;
          share[6 * mask + 31 - Math.clz32(bit)] += part;
          bits ^= bit;
        }
      }
    }
  }
  const reach = new Float64Array(6).fill(1);
  let iteration = 1;
  function traverse(branch: Branch) {
    if (!decision(branch)) {
      for (let i = 0; i < 6; i++)
        branch.values[i] =
          share[6 * branch.active + i] * branch.pot - branch.paid[i];
      return;
    }
    const { actor, children, values, policy, regret, sum } = branch;
    const own = reach[actor],
      count = children.length,
      offset = hands[actor] * count;
    // The acting player's own reach is excluded from counterfactual regret,
    // but is the only reach used to average that player's behaviour.
    let other = iteration;
    for (let i = 0; i < 6; i++) if (i !== actor) other *= reach[i];
    values.fill(0);
    for (let j = 0; j < count; j++) {
      const probability = policy[offset + j];
      reach[actor] = own * probability;
      sum[offset + j] += iteration * reach[actor];
      const child = children[j];
      traverse(child);
      for (let i = 0; i < 6; i++) values[i] += child.values[i] * probability;
    }
    reach[actor] = own;
    for (let j = 0; j < count; j++)
      regret[offset + j] += other * (children[j].values[actor] - values[actor]);
  }
  for (; iteration <= run.batches; iteration++) {
    for (let d = 0; d < run.batchSize; d++) {
      payoffs(draw());
      traverse(tree.root);
    }
    for (const node of tree.nodes) {
      const count = node.actions.length,
        last = iteration === run.batches;
      const accum = last ? node.sum : node.regret;
      for (let i = 0; i < accum.length; i += count) {
        let denominator = 0;
        for (let j = 0; j < count; j++)
          denominator += Math.max(0, accum[i + j]);
        for (let j = 0; j < count; j++)
          node.policy[i + j] = denominator
            ? Math.max(0, accum[i + j]) / denominator
            : 1 / count;
      }
    }
    if (iteration % 512 === 0 || iteration === run.batches)
      progress?.(iteration * run.batchSize);
  }
}

// Each seat proposes its own two cards in proportion to its strategy along
// the public prefix. Reject the WHOLE ticket on collision. Redrawing only
// the blocked seat would bias earlier hands. The accepted tickets follow
// the joint posterior, including the four folded players' removal effects.
function sampler(weights: number[], random: () => number) {
  const left = new Uint8Array(1326),
    right = new Uint8Array(1326),
    cdf = new Float64Array(1326);
  let total = 0,
    index = 0;
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++) {
      left[index] = a;
      right[index] = b;
      total += weights[classFor(a, b)];
      cdf[index++] = total;
    }
  if (!total) throw Error("zero continuation");
  return {
    mean: total / 1326,
    draw(cards: Uint8Array, offset: number) {
      const target =
        (total * ((random() >>> 5) * 67108864 + (random() >>> 6))) /
        9007199254740992;
      let lo = 0,
        hi = 1325;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (target < cdf[mid]) hi = mid;
        else lo = mid + 1;
      }
      cards[offset] = left[lo];
      cards[offset + 1] = right[lo];
    },
  };
}
function evaluate(tree: ReturnType<typeof buildSixTree>, run: SamplingRun) {
  const score = prepareWinners(),
    cards = new Uint8Array(17),
    hands = new Uint8Array(6);
  const random = rng(run.validationSeed);
  const boardRandom = rng(run.validationSeed ^ 0x40651a3b);
  const boardBound = Math.floor(4294967296 / 52) * 52;
  const rows: SixNodeData[] = [];
  const diagnostics = [];
  const folds = {} as SixPacket["folds"];
  function utility(branch: Branch, winners: Uint8Array) {
    if (!decision(branch)) {
      settle(branch, winners);
      return;
    }
    const { children, actor, policy, values } = branch;
    const offset = hands[actor] * children.length;
    values.fill(0);
    for (let j = 0; j < children.length; j++) {
      const child = children[j];
      utility(child, winners);
      for (let p = 0; p < 6; p++)
        values[p] += child.values[p] * policy[offset + j];
    }
  }
  for (let i = 0; i < tree.route.length; i++) {
    const { node, steps } = tree.route[i],
      spec = sixNodes[i],
      count = node.actions.length;
    const factors = sixSeats.map(() => new Array<number>(H).fill(1));
    for (const step of steps) {
      const { actor, actions, policy } = step.node;
      for (let h = 0; h < H; h++)
        factors[actor][h] *= policy[h * actions.length + step.action];
      if (actions[step.action] === "fold") {
        const seat = sixSeats[actor];
        if (seat === "BTN" || seat === "BB") throw Error("invalid folded seat");
        folds[seat] = factors[actor];
      }
    }
    const ownReach = factors[node.actor];
    const row: SixNodeData = {
      id: spec.id,
      actor: spec.actor,
      history: [...spec.history],
      actions: [...node.actions],
      accepted: new Array(H).fill(0),
      ownReach,
      policy: ownReach.map((own, h) =>
        own > 0 ? [...node.policy.slice(count * h, count * (h + 1))] : null,
      ),
    };
    const draws = factors.map((v) => sampler(v, random));
    const boardUsed = new Uint32Array(52);
    const q = new Float64Array(count * H),
      best = new Uint8Array(H);
    let measured = 0,
      gain = 0,
      gain2 = 0;
    // Select a one-node deviation on one half, evaluate it on the other.
    // This check is conditional, not a global best response or Nash bound.
    samples: for (let d = 1; d <= run.validationDeals; d++) {
      if (d === 1 + run.validationDeals / 2) {
        for (let h = 0; h < H; h++)
          for (let j = 1; j < count; j++)
            if (q[count * h + j] > q[count * h + best[h]]) best[h] = j;
      }
      for (let seat = 0; seat < 6; seat++) {
        draws[seat].draw(cards, 2 * seat);
        const a = cards[2 * seat],
          b = cards[2 * seat + 1];
        if (boardUsed[a] === d || boardUsed[b] === d) continue samples;
        boardUsed[a] = boardUsed[b] = d;
      }
      for (let t = 12; t < 17; t++) {
        let r = boardRandom();
        while (r >= boardBound || boardUsed[r % 52] === d) r = boardRandom();
        cards[t] = r % 52;
        boardUsed[cards[t]] = d;
      }
      utility(node, score(cards, hands));
      const h = hands[node.actor];
      row.accepted[h]++;
      if (d <= run.validationDeals / 2) {
        for (let j = 0; j < count; j++)
          q[count * h + j] += node.children[j].values[node.actor];
      } else {
        const gap =
          (node.children[best[h]].values[node.actor] -
            node.values[node.actor]) /
          100;
        measured++;
        gain += gap;
        gain2 += gap * gap;
      }
    }
    rows.push(row);
    const accepted = row.accepted.reduce((a, b) => a + b, 0);
    const normalizer = draws.reduce(
      (prod, seat, k) =>
        (prod * seat.mean * 1326) / (((52 - 2 * k) * (51 - 2 * k)) / 2),
      1,
    );
    const p = accepted / run.validationDeals;
    diagnostics.push({
      id: row.id,
      reach: normalizer * p,
      reachSE: normalizer * Math.sqrt((p * (1 - p)) / run.validationDeals),
      accepted,
      observedClasses: row.accepted.filter((v) => v > 0).length,
      classesWith64: row.accepted.filter((v) => v >= 64).length,
      actions: Object.fromEntries(
        row.actions.map((a, j) => [
          a,
          row.accepted.reduce(
            (s, w, h) => s + w * (row.policy[h]?.[j] ?? 0),
            0,
          ) / accepted,
        ]),
      ),
      crossFitOneDecisionGainBb: gain / measured,
      standardErrorBb: Math.sqrt(
        Math.max(0, gain2 - (gain * gain) / measured) /
          (measured * (measured - 1)),
      ),
    });
  }
  return { rows, diagnostics, folds };
}
export function solveSixStudy(
  run: SamplingRun,
  progress?: (done: number) => void,
) {
  if (
    Object.values(run).some((v) => !Number.isSafeInteger(v) || v < 1) ||
    run.refinementDeals < 131072 ||
    run.validationDeals % 2 ||
    run.boardsPerDeal > 8 ||
    new Set([run.seed, run.validationSeed, run.refinementSeed]).size !== 3 ||
    run.seed > 0xffffffff ||
    run.refinementSeed > 0xffffffff ||
    run.validationSeed > 0xffffffff
  )
    throw Error("Invalid sampling settings");
  const tree = buildSixTree();
  train(tree, run, progress);
  const prior = tree.route[1].steps.map(({ node, action }) =>
    Array.from(
      { length: H },
      (_, h) => node.policy[h * node.actions.length + action],
    ),
  );
  const { policies, gapBb, missing } = refineContinuation(
    dealer(run.refinementSeed, 8),
    classFor,
    [prior[0], prior[1], prior[2], prior[4]],
    prior[3],
    run,
    rng(run.refinementSeed ^ 0x51e0dad1),
  );
  for (const [i, policy] of policies.entries())
    tree.route[i + 1].node.policy.set(policy);
  const { rows, diagnostics, folds } = evaluate(tree, run);
  const packet: SixPacket = {
    model: sixGame,
    run,
    hands: handClasses.map((h) => h.label),
    folds,
    nodes: rows,
  };
  return {
    packet,
    diagnostics,
    continuation: { matrixBestResponseGapBb: gapBb, missingPairs: missing },
    decisionCount: tree.nodes.length,
    terminalCount: tree.terminals.length,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [output, mode = "full"] = process.argv.slice(2);
  if (!output || !["full", "small", "replicate"].includes(mode))
    throw Error("Expected an unused output path and full, small or replicate");
  const run =
    mode === "full"
      ? referenceRun
      : mode === "replicate"
        ? {
            ...referenceRun,
            seed: 1669889,
            validationSeed: 2871103,
            refinementSeed: 2590420,
          }
        : {
            ...referenceRun,
            batches: 32,
            validationDeals: 65536,
            refinementDeals: 262144,
            refinementSteps: 64,
          };
  const start = performance.now();
  console.log("Settings", JSON.stringify(run));
  const { packet, diagnostics, decisionCount, terminalCount, continuation } =
    solveSixStudy(run, (done) => {
      console.log(
        JSON.stringify({
          trained: done,
          seconds: Math.round(performance.now() - start) / 1000,
        }),
      );
    });
  const serialized = JSON.stringify(packet);
  const sha256 = createHash("sha256").update(serialized).digest("hex");
  writeFileSync(output, serialized + "\n", { flag: "wx" });
  console.log(
    JSON.stringify(
      {
        sha256,
        bytes: Buffer.byteLength(serialized, "utf8"),
        decisionCount,
        terminalCount,
        continuation,
        seconds: Math.round(performance.now() - start) / 1000,
        diagnostics,
      },
      null,
      2,
    ),
  );
}
