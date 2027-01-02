/** Sensitivity experiment, not a poker strategy or production backend.
 * Keep the HU preflop ranges fixed. On a completed board add ONE option:
 * the named seat may bet half pot, and the other seat can fold or call.
 * Compare to a forced showdown using both best responses on the SAME board.
 * All private pairs are integrated exactly, only public boards are sampled.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
  allCombos,
  handByCombo,
  handClasses,
  type RangeWeights,
} from "../src/modules/study/domain.ts";
import { cardId, strengthOn } from "../src/modules/analysis/studio-strength.ts";
import {
  decodeHuSnapshot,
  nodeAt,
} from "../src/modules/analysis/hu-reference.ts";
import { seedHuDraft } from "../src/modules/analysis/hu-reference-draft.ts";
import { emptyLine } from "../src/modules/analysis/range-studio-profile.ts";

const [, , path, n, rounds, seed] = process.argv;
const boards = Number(n),
  steps = Number(rounds);
assert(
  path &&
    seed &&
    Number.isSafeInteger(boards) &&
    boards >= 2 &&
    Number.isSafeInteger(steps) &&
    steps >= 1,
  "Pass a new JSON output path, number of boards, iterations and seed.",
);
const N = 1081; // C(47,2)
const deck = allCombos.map((c, i) => ({
  hand: handClasses.findIndex((h) => h.label === handByCombo[c]),
  a: cardId(c.slice(0, 2)),
  b: cardId(c.slice(2)),
  c,
  i,
}));
const near = (a: number, b: number) =>
  assert(
    Math.abs(a - b) < 1e-8 * Math.max(1, Math.abs(a), Math.abs(b)),
    String(a) + " != " + String(b),
  );
const samples = (index: number) => {
  const used = new Set<number>();
  for (let k = 0; used.size < 5; k++) {
    const bytes = createHash("sha256")
      .update(JSON.stringify(["hu-river-v1", seed, index, k]))
      .digest();
    for (const x of bytes) {
      if (x < 208) used.add(x % 52);
      if (used.size === 5) break;
    }
  }
  return [...used];
};
function boardData(board: number[]) {
  assert.equal(new Set(board).size, 5);
  const rank = strengthOn(board);
  const legal = deck
    .filter((h) => !board.includes(h.a) && !board.includes(h.b))
    .map((h) => ({ ...h, score: rank(h.a, h.b) }))
    .sort((a, b) => a.score - b.score);
  assert.equal(legal.length, N);
  const left = Uint8Array.from(legal, (h) => h.a),
    right = Uint8Array.from(legal, (h) => h.b);
  const groups: number[] = [];
  for (let i = 0; i < N; i++)
    if (i === N - 1 || legal[i + 1].score !== legal[i].score)
      groups.push(i + 1);
  const prefix = new Float64Array(52),
    removed = new Float64Array(52);

  // Let L,T,H be compatible opposing mass below, tied, or above each hand.
  // mode 0: 2H+T (increment when responder always folds).
  // mode -1: L-T-3H (bettor's change if these hands call rather than fold).
  // mode +1: 3L+T-H (responder's gain from calling the given betting range).
  // A rank sweep includes no other-seat private observation in either policy.
  function project(
    w: Float64Array,
    mode: -1 | 0 | 1,
    out: Float64Array,
    masses?: Float64Array,
  ) {
    prefix.fill(0);
    removed.fill(0);
    let total = 0;
    for (let i = 0; i < N; i++) {
      const v = w[i];
      total += v;
      removed[left[i]] += v;
      removed[right[i]] += v;
    }
    let begin = 0,
      below = 0;
    for (const end of groups) {
      for (let i = begin; i < end; i++)
        out[i] = below - prefix[left[i]] - prefix[right[i]];
      for (let i = begin; i < end; i++) {
        const v = w[i];
        below += v;
        prefix[left[i]] += v;
        prefix[right[i]] += v;
      }
      for (let i = begin; i < end; i++) {
        // The identical hand was removed twice from the upper prefix.
        const ab = left[i],
          cd = right[i];
        const mass = total - removed[ab] - removed[cd] + w[i];
        const twiceLowerPlusTie =
          out[i] + below - prefix[ab] - prefix[cd] + w[i];
        if (masses) masses[i] = mass;
        out[i] =
          mode === 0
            ? 2 * mass - twiceLowerPlusTie
            : 2 * twiceLowerPlusTie + (mode - 2) * mass;
      }
      begin = end;
    }
  }
  return { legal, project };
}
function player(weights: Float64Array) {
  const positive = new Float64Array(N),
    negative = new Float64Array(N);
  const policy = new Float64Array(N).fill(0.5),
    sum = new Float64Array(N);
  const selected = new Float64Array(N);
  function strategy(average: boolean) {
    const m = (steps * (steps + 1)) / 2;
    for (let i = 0; i < N; i++)
      selected[i] = weights[i] * (average ? sum[i] / m : policy[i]);
    return selected;
  }
  function update(diff: Float64Array, t: number, base?: Float64Array) {
    for (let i = 0; i < N; i++) {
      const delta = diff[i] + (base ? base[i] : 0);
      const p = policy[i];
      sum[i] += t * p;
      positive[i] = Math.max(0, positive[i] + (1 - p) * delta);
      negative[i] = Math.max(0, negative[i] - p * delta);
      const s = positive[i] + negative[i];
      policy[i] = s > 0 ? positive[i] / s : 0.5;
    }
  }
  return { strategy, update };
}

// Independent O(N²) check of the dual bounds, without suit masks or rank sums.
// Units are one bet, the pot is two bets. Ties refund the extra bet on a call.
function enumerate(
  board: ReturnType<typeof boardData>,
  attacker: Float64Array,
  defender: Float64Array,
  bets: Float64Array,
  calls: Float64Array,
) {
  const fold = new Float64Array(N),
    call = new Float64Array(N);
  const list = board.legal;
  let upper = 0,
    denom = 0,
    count = 0;
  for (let i = 0; i < N; i++) {
    const x = list[i];
    let gain = 0;
    for (let j = 0; j < N; j++) {
      const y = list[j];
      if (x.a === y.a || x.b === y.a || x.a === y.b || x.b === y.b) continue;
      count++;
      const called = Math.sign(x.score - y.score);
      const folded = 1 - called;
      gain += calls[j] * called + (defender[j] - calls[j]) * folded;
      denom += attacker[i] * defender[j];
      fold[j] += bets[i] * folded;
      call[j] += bets[i] * called;
    }
    upper += attacker[i] * Math.max(0, gain);
  }
  assert.equal(count, N * 990);
  let lower = 0;
  for (let j = 0; j < N; j++) lower += defender[j] * Math.min(call[j], fold[j]);
  return { mass: denom, lower, upper };
}

function solve(
  board: ReturnType<typeof boardData>,
  attacker: Float64Array,
  defender: Float64Array,
  verify: boolean,
) {
  const P = player(attacker),
    Q = player(defender);
  const delta = new Float64Array(N),
    massByHand = new Float64Array(N),
    foldAll = new Float64Array(N);
  board.project(defender, 0, foldAll, massByHand);
  for (let t = 1; t <= steps; t++) {
    board.project(Q.strategy(false), -1, delta);
    P.update(delta, t, foldAll);
    board.project(P.strategy(false), 1, delta);
    Q.update(delta, t);
  }
  const bets = P.strategy(true),
    calls = Q.strategy(true);
  let mass = 0,
    lower = 0,
    upper = 0;
  board.project(calls, -1, delta);
  for (let i = 0; i < N; i++) {
    upper += attacker[i] * Math.max(0, foldAll[i] + delta[i]);
    lower += bets[i] * foldAll[i];
    mass += attacker[i] * massByHand[i];
  }
  board.project(bets, 1, delta);
  for (let j = 0; j < N; j++) lower -= defender[j] * Math.max(0, delta[j]);
  assert(mass > 0 && upper >= lower - 1e-7 && upper <= 2 * mass + 1e-7);
  if (verify) {
    const check = enumerate(board, attacker, defender, bets, calls);
    near(check.mass, mass);
    near(check.lower, lower);
    near(check.upper, upper);
  }
  // Always checking is also legal, and guarantees an increment of exactly 0.
  return {
    mass,
    lower: Math.max(0, lower),
    upper,
    bets: lower > 0 ? bets : new Float64Array(N),
  };
}
function branch(a: RangeWeights, b: RangeWeights, paid: number) {
  let mass = 0;
  for (const x of deck)
    for (const y of deck)
      if (x.a !== y.a && x.b !== y.a && x.a !== y.b && x.b !== y.b)
        mass += ((a[x.c] ?? 0) / 10000) * ((b[y.c] ?? 0) / 10000);
  const reach = mass / (1326 * 1225);
  // Sampling the five public cards first has likelihood ratio proportional
  // to compatible surviving private mass. Its mean is known BEFORE sampling.
  return { a, b, paid, reach, expected: reach * N * 990 };
}
function stats(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const se = Math.sqrt(
    values.reduce((s, v) => s + (v - mean) ** 2, 0) /
      (values.length * (values.length - 1)),
  );
  return { mean, se };
}
// Compare BB folding to an open with BB calling and then best responding
// to a fixed feasible BTN river policy. For each class condition on the
// open, NOT on BB's original call probability. Both outcomes use the same boards.
function callAudit(open: RangeWeights, paid: number) {
  const hands = handClasses.map((h) => ({
    label: h.label,
    expected: 0,
    check: [] as number[],
    option: [] as number[],
    change: [] as number[],
  }));
  for (const j of deck)
    for (const i of deck)
      if (i.a !== j.a && i.b !== j.a && i.a !== j.b && i.b !== j.b)
        hands[j.hand].expected += (open[i.c] ?? 0) / 10000;
  for (const row of hands) row.expected *= (N * 990) / (1326 * 1225);
  function evaluate(
    board: ReturnType<typeof boardData>,
    btn: Float64Array,
    bb: Float64Array,
    bets: Float64Array,
    target: number,
  ) {
    const m = new Float64Array(N),
      pay = new Float64Array(N);
    const mb = new Float64Array(N),
      fb = new Float64Array(N),
      response = new Float64Array(N);
    board.project(btn, 0, pay, m);
    board.project(bets, 0, fb, mb);
    board.project(bets, 1, response);
    const before = new Float64Array(169),
      after = new Float64Array(169);
    let totalCost = 0;
    for (let j = 0; j < N; j++) {
      const hand = board.legal[j].hand;
      // BB paid 1 bb already. Checkdown minus folding is 1 + paid * (wins - losses).
      const gap = m[j] + paid * (m[j] - pay[j]);
      const cost = 2 * mb[j] - fb[j] - Math.max(0, response[j]);
      totalCost += bb[j] * cost;
      before[hand] += gap;
      after[hand] += gap - paid * cost;
    }
    near(totalCost, target);
    for (const [h, r] of hands.entries()) {
      r.check.push(before[h] / r.expected);
      r.option.push(after[h] / r.expected);
      r.change.push((after[h] - before[h]) / r.expected);
    }
  }
  return { hands, evaluate };
}

async function main() {
  const file = await decodeHuSnapshot(
    readFileSync(
      new URL(
        "../src/modules/analysis/hu-data/single-100.json",
        import.meta.url,
      ),
      "utf8",
    ),
    "single",
    100,
  );
  const g = file.games.find((game) => game.sizes?.open === 2.5)!;
  const { open, three, four } = g.sizes!;
  assert.deepEqual([open, three, four], [2.5, 10, 24]);
  const r = seedHuDraft(
    {
      ranges: emptyLine(),
      slot: "open",
      anchors: {},
      sizes: { stack: "", open: "", three: "", four: "" },
    },
    file,
    g,
  ).ranges;
  const branches = [
    branch(r.open, r.call, open),
    branch(r.defend, r.three, three),
    branch(r.four, r.last, four),
  ];
  const audit = callAudit(r.open, open);
  const start = performance.now();
  const observations = Array.from({ length: boards }, (_, i) => {
    const cards = samples(i);
    const board = boardData(cards);
    const games = branches.map(({ a, b, paid, reach, expected }) => {
      const view = (r: RangeWeights) =>
        Float64Array.from(board.legal, (h) => (r[h.c] ?? 0) / 10000);
      const btn = view(a),
        bb = view(b);
      const bet = (x: Float64Array, y: Float64Array, auditBB = false) => {
        const v = solve(board, x, y, i === 0 || i === boards - 1);
        if (auditBB) audit.evaluate(board, x, y, v.bets, v.lower);
        return {
          likelihood: v.mass / expected,
          lower: (v.lower * paid) / expected,
          upper: (v.upper * paid) / expected,
        };
      };
      const ip = bet(btn, bb, paid === open),
        oop = bet(bb, btn);
      near(ip.likelihood, oop.likelihood);
      return { paid, reach, ip, oop };
    });
    return { cards, games };
  });
  function summarize(side: "ip" | "oop", line?: number) {
    const weighted = (k: "lower" | "upper") =>
      stats(
        observations.map((o) =>
          line === undefined
            ? o.games.reduce((sum, g) => sum + g.reach * g[side][k], 0)
            : o.games[line][side][k],
        ),
      );
    return { lower: weighted("lower"), upper: weighted("upper") };
  }
  const call = nodeAt(g, [open])!.actions.find((a) => a.move === "call")!;
  const bbCallVsFold = audit.hands.map((row, i) => ({
    label: row.label,
    frequency: call.probability[i],
    original: call.netBb[i] + 1,
    second: call.revaluedBb[i] + 1,
    check: stats(row.check),
    btnOption: stats(row.option),
    change: stats(row.change),
  }));
  const result = {
    bbCallVsFold,
    version: "hu-river-counterexample/1",
    seed,
    boards,
    steps,
    lines: branches.map(({ paid, reach }, i) => ({
      paid,
      reach,
      weight: stats(observations.map((o) => o.games[i].ip.likelihood)),
      btnOption: summarize("ip", i),
      bbOption: summarize("oop", i),
    })),
    root: { btnOption: summarize("ip"), bbOption: summarize("oop") },
    observations,
  };
  writeFileSync(path, JSON.stringify(result) + "\n", { flag: "wx" });
  console.log(
    JSON.stringify(
      {
        ...result,
        bbCallVsFold: bbCallVsFold.filter((row) => row.label === "42o"),
        observations: undefined,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS · best responses checked against direct enumeration on first and last boards · seconds",
    (performance.now() - start) / 1000,
  );
}
await main();
