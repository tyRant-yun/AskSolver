// Offline: node --import tsx scripts/range-calibration-audit.mjs DIR
//   <develop|validate> FILE.json. See docs/design/range-calibration.md.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { handClasses } from "../src/modules/study/domain.ts";
import { orderedHandClasses } from "../src/modules/analysis/range-builder-model.ts";
import { handMorphology } from "../src/modules/analysis/range-studio-calibration.ts";
import {
  automaticDecision,
  profileAllocation,
} from "../src/modules/analysis/range-studio-profile.ts";
import {
  defaultPreset,
  decisionContext,
  presetTargets,
} from "../src/modules/analysis/studio-presets.ts";
import { analyzeBoard } from "../src/modules/analysis/studio-equity.ts";
import { fitGroups, sig } from "./range-logistic.mjs";
const [dir, mode, file] = process.argv.slice(2);
assert(dir && file && ["develop", "validate"].includes(mode));
const read = (n) => JSON.parse(readFileSync(resolve(dir, n)));
const { rows, labels, counts } = read("observations.json");
const equities = read("showdown.json");
assert.deepEqual(
  handClasses.map((h) => h.label),
  labels,
);
assert.deepEqual(
  handClasses.map((h) => h.combos.length),
  counts,
);
const group = (arr, fn) => Object.entries(Object.groupBy(arr, fn));
const total = (a) => a.reduce((s, x) => s + x, 0);
const mean = (a) => total(a) / a.length;
const mass = (p) => total(p.map((x, i) => x * counts[i]));
const weighted = (p, x) => total(p.map((n, i) => n * x[i]));
const vec = (fn) => labels.map((label, i) => fn(i, label));
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, b) => a.map((v, i) => v * b[i]);
const ratio = (a, b) => a.map((v, i) => (b[i] > 0 ? v / b[i] : 0));
const abs = (v) => v.map(Math.abs);
const expand = (p) =>
  Object.fromEntries(
    handClasses.flatMap((h, i) =>
      p[i] > 0 ? h.combos.map((c) => [c, 10000 * p[i]]) : [],
    ),
  );
const compress = (w) =>
  handClasses.map((h) => mean(h.combos.map((c) => (w[c] ?? 0) / 10000)));
const pos = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
const number = (n) => Math.round(n * 1e5) / 1e5;
const pairKey = (r) => r.opener + "-" + r.responder;
const key = (label) =>
  ["AA", "KK", "QQ", "AKs", "AQs", "KQs", "A5s", "76s", "22"].includes(label);
const cached = new WeakMap();
function scenario(r) {
  if (cached.has(r)) return cached.get(r);
  const f = defaultPreset(
    r.table,
    ["srp", "srp", "3bp", "4bp"][r.stage],
    r.table === "6max" ? { first: r.opener, second: r.responder } : undefined,
  );
  f.sizes = {
    ...f.sizes,
    stack: String(r.stack),
    open: String(r.open),
    ...(r.three && { three: String(r.three) }),
    ...(r.four && { four: String(r.four) }),
  };
  if (r.ante) f.costs = { ante: String(r.ante), rake: "none" };
  if (r.stage === 3) f.targets.five = "0";
  const basis = "parent";
  const occupied = mass(r.parent);
  const call = {
    shape: "condensed",
    basis,
    percent: (100 * mass(r.call)) / occupied,
  };
  const raise = {
    shape: "polar",
    basis,
    percent: (100 * mass(r.raise)) / occupied,
  };
  const context =
    r.stage === 0
      ? {
          slot: "open",
          sizes: f.sizes,
          table: f.table,
          pair: f.table === "hu" ? undefined : [f.first, f.second],
        }
      : decisionContext(f, ["", "call", "defend", "last"][r.stage]);
  const result = {
    f,
    context,
    occupied,
    call,
    raise,
    capacity: expand(r.parent),
  };
  cached.set(r, result);
  return result;
}
function product(r, slow = 0, prefs = {}, rankedFees = false) {
  const { context, occupied, call, raise, capacity } = scenario(r);
  if (r.stage === 0)
    return {
      call: vec(() => 0),
      raise: compress(
        profileAllocation({
          context,
          capacity,
          parentMass: occupied,
          ...raise,
          shape: "linear",
        }).weights,
      ),
    };
  if (r.stage === 3)
    return {
      call: compress(
        profileAllocation({ context, capacity, parentMass: occupied, ...call })
          .weights,
      ),
      raise: vec(() => 0),
    };
  const w = automaticDecision(
    capacity,
    rankedFees ? context : { ...context, feeResponse: undefined },
    { call, raise },
    { premiumSlowplay: slow, ...prefs },
  );
  return { call: compress(w.call), raise: compress(w.raise) };
}
// "Other" includes jams and alternative sizes where applicable. VPIP in
// this table means continue at the current decision, not cumulative reach.
function baseErrors(r) {
  const { f, call, raise } = scenario(r);
  const rates = presetTargets(f);
  const c = [0, rates.call, rates.defend, rates.last][r.stage],
    a = [rates.open, rates.three, rates.four, 0][r.stage];
  const denominator = mass(r.parent);
  return {
    selected: Math.abs(c + a - call.percent - raise.percent),
    call: Math.abs(c - call.percent),
    raise: Math.abs(a - raise.percent),
    other: (100 * (r.jam + r.extra)) / denominator,
    vpip: Math.abs(
      c +
        a -
        call.percent -
        raise.percent -
        (100 * (r.jam + r.extra)) / denominator,
    ),
  };
}
function average(data) {
  assert(data.length);
  return Object.fromEntries(
    Object.keys(data[0]).map((k) => [k, number(mean(data.map((r) => r[k])))]),
  );
}
function metrics(r, p) {
  const m = mass(r.parent),
    d = 100 / m;
  const ca = sub(p.call, r.call),
    ra = sub(p.raise, r.raise),
    cont = add(ca, ra);
  assert(Math.abs(mass(ca) * d) < 1e-6 && Math.abs(mass(ra) * d) < 1e-6);
  assert(
    p.call.every(
      (q, i) =>
        q >= -1e-12 &&
        p.raise[i] >= -1e-12 &&
        q + p.raise[i] <= r.parent[i] + 1e-12,
    ),
  );
  const actions = r.stage === 0 || r.stage === 3 ? 1 : 2;
  const tv = mul(add(add(abs(ca), abs(ra)), abs(cont)), counts).map(
    (v) => v / 2,
  );
  const mask = (fn) => vec((i, l) => +fn(l));
  const k = mask(key),
    km = mass(mul(k, r.parent));
  const type = (fn) =>
    ((Math.abs(mass(mul(mask(fn), ca))) +
      Math.abs(mass(mul(mask(fn), ra))) +
      Math.abs(mass(mul(mask(fn), cont)))) *
      d) /
    2;
  return {
    tv: total(tv) * d,
    combo: ((mass(abs(ca)) + mass(abs(ra))) * d) / actions,
    key: km > 0 ? (100 * weighted(k, tv)) / km : 0,
    broadway: type((l) => l.length > 2 && "TJQKA".includes(l[1])),
    suited: type((l) => l.endsWith("s")),
    pair: type((l) => l.length === 2),
  };
}
const clip = (x, max = 1) => (x < 0 ? 0 : x > max ? max : x);
const unit = (x) => clip((sig(x) - 1e-4) / 0.9998);
function selectShift(weights, score, total, fn = unit) {
  if (total <= 0) return score.map(() => 0);
  let lo = -Math.max(...score) - 20,
    hi = -Math.min(...score) + 20;
  for (let step = 0; step < 49; step++) {
    const mid = (hi + lo) / 2;
    let n = 0;
    for (let i = 0; i < score.length; i++) n += weights[i] * fn(score[i] + mid);
    if (n < total) lo = mid;
    else hi = mid;
  }
  return score.map((x) => fn(x + hi));
}
const ranks = "23456789TJQKA";
const rankIdx = labels.map((l) =>
  orderedHandClasses.findIndex((h) => h.label === l),
);
const inputs = vec((i, label) => {
  const m = handMorphology(label);
  const hi = ranks.indexOf(label[0]),
    lo = ranks.indexOf(label[1]);
  const blocker = (c) => (c === "A" || c === "K" ? 7 : c === "Q" ? 3 : 0);
  const block =
    (blocker(label[0]) +
      blocker(label[1]) -
      Number(["AA", "KK", "QQ", "AKs", "AKo"].includes(label))) /
    13;
  const conn = m.pair ? 0 : Math.max(0, 4 - hi + lo) / 3,
    wheel = m.ace && lo <= 3 ? (lo + 1) / 4 : 0;
  const [random, wide, tight] = equities[label];
  const strength = -Math.log(0.035 + rankIdx[i] / 169);
  const plain = [
    strength,
    m.high,
    m.low,
    m.suited,
    m.pair,
    m.pairRank,
    m.pairRank ** 2,
    m.pairRank ** 4,
    m.ace,
    block,
    wheel,
    wheel * m.suited,
    Number(!m.pair && lo >= 8),
    conn,
    conn * m.suited,
    m.midCall,
    m.valuePeak,
    m.ace * m.suited,
    Number(label[0] === "K") * m.suited,
  ];
  const show = [
    (random - 0.5) * 6,
    (wide - 0.42) * 6,
    (tight - 0.32) * 6,
    (tight - 0.32) ** 2 * 12,
  ];
  const relative = [
    block,
    m.suited,
    m.pair,
    conn,
    m.midCall,
    m.ace,
    m.pairRank,
    show[2],
  ];
  return { plain, show, relative, strength };
});
function vector(r, variant) {
  const close = Number(r.responder === "BB"),
    blind = Number(["BB", "SB"].includes(r.responder));
  const late = (pos.indexOf(r.opener) - 2) / 2;
  return inputs.map(({ plain, show, relative }) => {
    if (variant === "plain") return plain;
    const hand = variant === "position" ? plain : plain.concat(show);
    if (variant === "showdown") return hand;
    const terms = r.stage === 0 ? [late] : [late, close, blind];
    return hand.concat(
      ...terms.map((x) =>
        relative.slice(0, variant === "position" ? 7 : 8).map((v) => x * v),
      ),
    );
  });
}
function fit(batch, variant, ridge) {
  const train = (split) => {
    const groups = batch
      .map((r) => {
        const C = add(r.call, r.raise);
        const cap = split ? C : r.parent;
        const y = split ? r.raise : C;
        const m = mass(cap);
        return {
          X: vector(r, variant),
          w: mul(counts, cap).map((n) => n / m),
          p: ratio(y, cap),
          t: mass(y) / m,
        };
      })
      .filter((g) => g.t > 1e-6 && g.t < 1 - 1e-6);
    return groups.length ? fitGroups(groups, ridge) : undefined;
  };
  return { onward: train(false), response: train(true) };
}
function pred(r, model, variant, scale = 1, aggression = scale) {
  const X = vector(r, variant);
  const allocate = (parent, coefs, t, n) =>
    mul(
      parent,
      selectShift(
        mul(parent, counts),
        X.map((x) => weighted(x, coefs) * n),
        t,
      ),
    );
  const source = allocate(
    r.parent,
    model.onward,
    mass(r.call) + mass(r.raise),
    scale,
  );
  const raise =
    r.stage === 0
      ? source
      : r.stage === 3
        ? vec(() => 0)
        : allocate(source, model.response, mass(r.raise), aggression);
  return { call: sub(source, raise), raise };
}
function rank(r) {
  const get = (parent, t) => {
    let n = t;
    const out = vec(() => 0);
    for (const { label } of orderedHandClasses) {
      const i = labels.indexOf(label);
      const q = Math.min(parent[i], n / counts[i]);
      n = Math.max(0, n - q * counts[i]);
      out[i] = q;
    }
    return out;
  };
  const raise = get(r.parent, mass(r.raise));
  return { call: get(sub(r.parent, raise), mass(r.call)), raise };
}
assert.equal(rows.length, 1045);
assert.deepEqual(Object.keys(equities).sort(), labels.toSorted());
assert(
  Object.values(equities).every(
    (q) => q.length === 3 && q.every((p) => p > 0 && p < 1),
  ),
);
const dev = rows.filter((r) => r.source === "zimmer");
const splits = ["plain", "showdown", "position", "combined"];
function develop() {
  const report = [];
  for (const [stage, batch] of group(dev, (r) => r.stage)) {
    const bench = (model, fn) => {
      const e = average(batch.map((r) => metrics(r, fn(r))));
      report.push({ stage, model, ...e });
    };
    bench("rank", rank);
    bench("current", (r) => product(r));
    bench("slow20", (r) => product(r, 20));
    for (const variant of splits)
      for (const ridge of [0.0001, 0.001, 0.01]) {
        const trained = Object.fromEntries(
          group(batch, (r) => r.opener).map(([opener]) => [
            opener,
            fit(
              batch.filter((r) => r.opener !== opener),
              variant,
              ridge,
            ),
          ]),
        );
        for (const scale of [1, 1.6, 2.2])
          bench([variant, ridge, scale].join("/"), (r) =>
            pred(r, trained[r.opener], variant, scale),
          );
      }
    const ranked = report
      .filter((r) => r.stage === stage)
      .sort((a, b) => a.tv - b.tv);
    for (const prefix of ["rank", "current", "slow20", ...splits]) {
      const x = ranked.find((x) => x.model.startsWith(prefix));
      console.log(stage, x.model, x.tv, x.key);
    }
  }
  return report;
}
if (mode === "develop")
  writeFileSync(file, JSON.stringify(develop(), null, 2) + "\n");

// Lock the choices on leave-one-opener-out. The independent source has
// different sizes and sometimes a shove. Do not refit on these results.
const settings = [
  ["combined", 0.0001],
  ["combined", 0.0001],
  ["showdown", 0.001],
  ["position", 0.0001],
];
const validation = rows.filter((r) => r.source === "solomon");
function bench(r, models) {
  const results = {};
  for (const [name, predict] of Object.entries(models)) {
    const p = predict(r);
    results[name] = metrics(r, p);
  }
  return { position: pairKey(r), errors: baseErrors(r), ...results };
}
function summary(batch) {
  const result = { n: batch.length };
  for (const name of Object.keys(batch[0]).filter((k) => k !== "position"))
    result[name] = average(batch.map((row) => row[name]));
  return result;
}
const scoreCache = new WeakMap();
function conditional(rows) {
  const measured = (r) => {
    if (!scoreCache.has(r))
      scoreCache.set(
        r,
        bench(r, {
          rank,
          current: (r) => product(r),
          ...(r.ante && r.stage === 1
            ? { rankedFees: (r) => product(r, 0, {}, true) }
            : {}),
        }),
      );
    return scoreCache.get(r);
  };
  return Object.fromEntries(
    group(rows, (r) => r.stage).map(([stage, batch]) => [
      stage,
      summary(batch.map(measured)),
    ]),
  );
}
function equity(r) {
  const e = r.oop;
  const histogram = new Array(10).fill(0);
  for (const { equity, share } of e.rows)
    if (share) histogram[Math.min(9, Math.floor(10 * equity))] += share;
  return { eq: e.equity * 100, nuts: e.nuts * 100, histogram };
}
function compareBoards(reference, models) {
  const openings = reference.find((r) => r.opener === "BTN" && r.stage === 0);
  const calls = reference.find((r) => pairKey(r) === "BTN-BB" && r.stage === 1);
  const results = [];
  for (const board of ["Ac9h7d", "JhTh8c", "Ks6c6h", "7d5d2d"]) {
    const out = { board };
    let actual;
    for (const [k, predict] of Object.entries({
      reference: (r) => r,
      ...models,
    })) {
      const pair = {
        oop: expand(predict(calls).call),
        ip: expand(predict(openings).raise),
      };
      const run = analyzeBoard(pair, board.match(/../g));
      const e = equity(run);
      if (!actual) actual = e;
      out[k] = {
        eq: number(e.eq),
        nuts: number(e.nuts),
        histogram: e.histogram.map(number),
        histogramTv: number(
          total(abs(sub(e.histogram, actual.histogram))) * 50,
        ),
      };
    }
    results.push(out);
  }
  return results;
}
function validate() {
  const coefs = settings.map(([variant, ridge], stage) =>
    fit(
      dev.filter((r) => r.stage === stage),
      variant,
      ridge,
    ),
  );
  const candidate = (r) => pred(r, coefs[r.stage], settings[r.stage][0], 2.2);
  const models = {
    rank,
    current: (r) => product(r),
    slow20: (r) => product(r, 20),
    candidate,
  };
  const external = {},
    positions = {};
  for (const [stage, batch] of group(validation, (r) => r.stage)) {
    const measures = batch.map((r) => bench(r, models));
    external[stage] = summary(measures);
    positions[stage] = measures;
    console.log(
      stage,
      ...Object.keys(models).map((k) =>
        [k, external[stage][k].tv, external[stage][k].key].join(":"),
      ),
    );
  }
  const hu = rows
    .filter((r) => r.source === "ashen")
    .map((r) =>
      r.stage === 0
        ? { ...r, extra: r.extra + mass(r.call), call: vec(() => 0) }
        : r,
    );
  // An aggregate observation is not the mean of a known set of positions.
  // Compare only against a generic unpositioned strength ordering.
  const nine = rows
    .filter((r) => r.source === "gtopen")
    .map((r) => ({
      stage: r.stage,
      selected: (100 * (mass(r.call) + mass(r.raise))) / 1326,
      rank: metrics(r, rank(r)),
    }));
  const stacks = Object.fromEntries(
    group(hu, (r) => [r.ante, r.stack].join("/")).map(([key, batch]) => [
      key,
      conditional(batch),
    ]),
  );
  const all = Object.fromEntries(
    [0, 0.5, 1].map((ante) => [
      ante,
      conditional(hu.filter((r) => r.ante === ante)),
    ]),
  );
  const flops = compareBoards(validation, models);
  const sizing = Object.fromEntries(
    group(
      hu.filter((r) => r.stage === 1),
      (r) => [r.ante, r.open].join("/"),
    ).map(([k, batch]) => [k, conditional(batch)[1]]),
  );
  return {
    settings,
    coefs,
    external,
    positions,
    all,
    stacks,
    sizing,
    nine,
    flops,
  };
}
if (mode === "validate")
  writeFileSync(file, JSON.stringify(validate(), null, 2) + "\n");
