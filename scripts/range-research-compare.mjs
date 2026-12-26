import fs from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
// Run against an explicit worktree. The comparison source never supplies weights
// to the current UI. All predictions and raw observations stay under ref.
const root = process.cwd();
const file = (p) =>
  import(pathToFileURL(resolve(root, "src/modules/analysis/" + p + ".ts")));
const { handClasses } = await file("../study/domain");
const { automaticDecision, profileAllocation, profileEntries } = await file(
  "range-studio-profile",
);
const { orderedHandClasses } = await file("range-builder-model");
const { handMorphology } = await file("range-studio-calibration");
const ref = process.argv[2],
  mode = process.argv[3];
assert(
  ref && ["baseline", "fit", "evaluate", "product", "report"].includes(mode),
  "expected sample folder and mode",
);
const { rows, labels, counts } = JSON.parse(
  fs.readFileSync(resolve(ref, "range-samples.json")),
);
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
const at = (ns, p) =>
  ns.toSorted((a, b) => a - b)[
    Math.min(ns.length - 1, Math.floor(ns.length * p))
  ];
const summarize = (items) => {
  const result = {};
  for (const [key, groupRows] of group(items, (r) => r.set + "-" + r.stage)) {
    const k = groupRows.filter((s) => s.err === undefined);
    result[key] = { n: groupRows.length, fail: groupRows.length - k.length };
    if (!k.length) continue;
    for (const prop of [
      "tv",
      "call",
      "raise",
      "continued",
      "moved",
      "mass",
      "jam",
      "extra",
      "mix",
      "realmix",
    ])
      result[key][prop] = number(mean(k.map((s) => s[prop])));
    result[key].p90 = number(
      at(
        k.map((s) => s.tv),
        0.9,
      ),
    );
    result[key].worst = number(Math.max(...k.map((s) => s.tv)));
    result[key].pooled = number(
      (total(k.map((s) => s.moved)) / total(k.map((s) => s.mass))) * 100,
    );
  }
  return result;
};
function spec(r) {
  const { table, stage, opener, responder, stack, open, three, four } = r;
  const context = {
    slot: ["open", "call", "defend", "last"][stage],
    pair: table === "6max" ? [opener, responder] : undefined,
    sizes: {
      stack: String(stack),
      open: String(open),
      three: String(three ?? ""),
      four: String(four ?? ""),
    },
  };
  const occupied = mass(r.parent);
  const basis = "parent",
    pc = (mass(r.call) / occupied) * 100,
    pr = (mass(r.raise) / occupied) * 100;
  const call = { shape: "condensed", basis, percent: pc };
  const raise = { shape: "polar", basis, percent: pr };
  return { context, occupied, pc, pr, call, raise, capacity: expand(r.parent) };
}
function baseline(r, slowplay = 0, shape = "polar") {
  const { context, occupied, call, raise, capacity } = spec(r);
  if (r.stage === 0 || r.stage === 3) {
    const attack = r.stage === 0;
    const w = profileAllocation({
      ...(attack ? raise : call),
      shape: attack ? "linear" : "condensed",
      context,
      capacity,
      parentMass: occupied,
    }).weights;
    return {
      call: attack ? vec(() => 0) : compress(w),
      raise: attack ? compress(w) : vec(() => 0),
    };
  }
  const split = automaticDecision(
    capacity,
    context,
    { call, raise: { ...raise, shape } },
    { premiumSlowplay: slowplay },
  );
  return { call: compress(split.call), raise: compress(split.raise) };
}
function observe(row) {
  // For a named action menu isolate its support. All other sizes and jam
  // are left untouched. The actor's earlier choices remain in all factors.
  const r = { ...row };
  if (r.stage === 0) r.call = vec(() => 0);
  if (r.stage === 3) r.raise = vec(() => 0);
  r.set =
    r.source === "ashen"
      ? [20, 60, 150].includes(r.stack)
        ? "hu-dev"
        : "hu-test"
      : r.source;
  r.key = [
    r.source,
    r.opener,
    r.responder,
    r.stack,
    r.open,
    r.three,
    r.four,
    r.stage,
  ].join("/");
  return r;
}
function metrics(r, pred) {
  let m = mass(r.parent);
  const dc = sub(pred.call, r.call),
    dr = sub(pred.raise, r.raise);
  const call = mass(abs(dc)),
    raise = mass(abs(dr)),
    continued = mass(abs(add(dc, dr)));
  assert(Math.abs(mass(dc)) < 1e-7 && Math.abs(mass(dr)) < 1e-7);
  for (let i = 0; i < 169; i++)
    assert(
      pred.call[i] >= 0 &&
        pred.raise[i] >= 0 &&
        pred.call[i] + pred.raise[i] <= r.parent[i] + 1e-12,
    );
  const moved = (call + raise + continued) / 2;
  const mix = (p) =>
    (mass(
      vec((i) =>
        p.call[i] > r.parent[i] * 0.01 && p.raise[i] > r.parent[i] * 0.01
          ? r.parent[i]
          : 0,
      ),
    ) /
      m) *
    100;
  return {
    tv: (moved * 100) / m,
    call: (call * 100) / m,
    raise: (raise * 100) / m,
    continued: (continued * 100) / m,
    moved,
    mass: m,
    jam: r.jam,
    extra: r.extra,
    mix: mix(pred),
    realmix: mix(r),
  };
}
const observed = rows.map(observe);
function evaluate(r, fn) {
  const id = { key: r.key, set: r.set, stage: r.stage };
  try {
    const pred = fn(r);
    return { ...id, ...metrics(r, pred), pred };
  } catch (e) {
    if (e.code === "ERR_ASSERTION") throw e;
    return { ...id, err: e.message };
  }
}
function run(name, fn, filter = () => true) {
  const results = observed.filter(filter).map((r) => evaluate(r, fn));
  const summary = summarize(results);
  fs.writeFileSync(
    resolve(ref, name + ".json"),
    JSON.stringify({ summary, results }),
  );
  console.log(
    name,
    Object.entries(summary)
      .map(([k, v]) => k + "=" + v.tv + "(" + v.fail + ")")
      .join(" "),
  );
  const errors = results.filter((r) => r.err);
  if (errors.length)
    console.log(
      Object.entries(Object.groupBy(errors, (x) => x.err)).map(([k, v]) => [
        k,
        v.length,
        v[0]?.key,
      ]),
    );
}
if (mode === "baseline") {
  run("a13", (r) => baseline(r));
  run("a13-linear", (r) => baseline(r, 0, "linear"));
  run("a13-slow", (r) => baseline(r, 20));
}

const ranks = "23456789TJQKA";
const rankIdx = labels.map((l) =>
  orderedHandClasses.findIndex((h) => h.label === l),
);
const points = vec((i, l) => {
  const m = handMorphology(l),
    hi = ranks.indexOf(l[0]),
    lo = ranks.indexOf(l[1]),
    gap = hi - lo;
  const blocked =
    ([l[0], l[1]].filter((c) => "AK".includes(c)).length * 7 +
      [l[0], l[1]].filter((c) => c === "Q").length * 3 -
      (["AA", "KK", "QQ", "AKs", "AKo"].includes(l) ? 1 : 0)) /
    13;
  const suited = m.suited,
    connector = m.pair ? 0 : Math.max(0, 4 - gap) / 3;
  const middle = +(!m.pair && lo >= 8);
  const wheel = hi === 12 && lo <= 3 ? (lo + 1) / 4 : 0;
  const score = -Math.log(0.035 + rankIdx[i] / 169);
  return [
    score,
    m.high,
    m.low,
    suited,
    m.pair,
    m.pairRank,
    m.pairRank ** 2,
    m.ace,
    blocked,
    wheel,
    suited * wheel,
    middle,
    connector,
    suited * connector,
    m.midCall,
    m.valuePeak,
    +!!(m.ace && suited),
    +(l[0] === "K") * suited,
    m.pairRank ** 4,
  ];
});
const solve = (A, b) => {
  const a = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < a.length; i++) {
    const row = a[i],
      scale = row[i];
    assert(Math.abs(scale) > 1e-14);
    for (let j = i; j <= a.length; j++) row[j] /= scale;
    for (let k = 0; k < a.length; k++)
      if (k !== i) {
        const old = a[k],
          m = old[i];
        for (let j = i; j <= a.length; j++) old[j] -= m * row[j];
      }
  }
  return a.map((r) => r.at(-1));
};
const sig = (t) => 1 / (1 + Math.exp(-t));
function fit(train, role, ridge = 0.001) {
  const X = points;
  const k = X[0].length;
  const groups = train
    .map((r) => {
      const C = add(r.call, r.raise);
      const cap = role === "raise" ? C : r.parent;
      const y = role === "raise" ? r.raise : role === "last" ? r.call : C;
      const total = mass(cap);
      return {
        w: mul(counts, cap).map((n) => n / total),
        p: ratio(y, cap),
        t: mass(y) / total,
      };
    })
    .filter((g) => g.t > 1e-6 && g.t < 1 - 1e-6);
  let b = new Array(k).fill(0);
  for (let step = 0; step < 30; step++) {
    const H = b.map((v, i) => b.map((u, j) => (i === j ? ridge : 0)));
    const g = b.map((v) => -ridge * v);
    const scores = X.map((x) => weighted(b, x));
    for (const { w, p, t } of groups) {
      // Solve a free intercept for each decision to compare composition at given mass.
      let lo = -120,
        hi = 120;
      for (let round = 0; round < 40; round++) {
        const mid = (lo + hi) / 2;
        let a = 0;
        for (let i = 0; i < w.length; i++) a += w[i] * sig(scores[i] + mid);
        if (a < t) lo = mid;
        else hi = mid;
      }
      const local = b.map(() => 0);
      let scale = 0;
      for (let i = 0; i < w.length; i++)
        if (w[i]) {
          const pred = sig(scores[i] + hi),
            s = w[i] * pred * (1 - pred),
            error = w[i] * (p[i] - pred),
            x = X[i];
          scale += s;
          for (let j = 0; j < k; j++) {
            if (!x[j]) continue;
            g[j] += x[j] * error;
            local[j] += s * x[j];
            for (let k2 = 0; k2 < k; k2++) H[j][k2] += s * x[j] * x[k2];
          }
        }
      if (scale > 0)
        for (let j = 0; j < k; j++)
          for (let k2 = 0; k2 < k; k2++)
            H[j][k2] -= (local[j] * local[k2]) / scale;
    }
    const delta = solve(H, g);
    const max = Math.max(...abs(delta));
    b = add(
      b,
      delta.map((x) => x * Math.min(1, 3 / max)),
    );
    if (max < 1e-7) break;
  }
  return b.map(number);
}
function training(filter, ridge = 0.001) {
  const model = {};
  for (const stage of [1, 2, 3]) {
    const train = observed.filter((r) => filter(r) && r.stage === stage);
    model[stage] = {};
    for (const k of stage === 3 ? ["last"] : ["continue", "raise"])
      model[stage][k] = fit(train, k, ridge);
  }
  return model;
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
function prediction(r, model, opts = {}) {
  const { stage } = r;
  const modelGroup = model[stage];
  const parent = r.parent;
  const W = mul(parent, counts);
  const scored = (k) => points.map((x) => weighted(x, modelGroup[k]));
  const t = opts.t ?? 1;
  if (r.stage === 3) {
    return {
      call: mul(
        parent,
        selectShift(
          W,
          scored("last").map((x) => x * t),
          mass(r.call),
        ),
      ),
      raise: vec(() => 0),
    };
  }
  const { context } = spec(r);
  const lin = profileEntries("linear", context);
  const cap = vec(
    (i, l) =>
      1 -
      (["AA", "KK", "QQ", "AKs", "AKo"].includes(l) ? (opts.floor ?? 0) : 0),
  );
  const T = mass(r.call) + mass(r.raise);
  const linear = vec((i) => {
    const p = lin[rankIdx[i]];
    return -(p.onset + p.width * 0.5) / 1.65;
  });
  const q = vec((i) => weighted(points[i], modelGroup.continue) * t);
  const x = opts.blend ?? 0;
  const u = vec((i) => q[i] * (1 - x) + x * linear[i]);
  const curve = vec((i, l) => {
    const m = handMorphology(l);
    const value = weighted(points[i], modelGroup.raise) * (opts.a ?? 1);
    const wild =
      m.wheelAce * 0.9 +
      m.suitedLowKing * 0.4 +
      m.suitedConnection * 0.65 -
      m.midCall * 0.8;
    return value + (opts.bias ?? 0) * wild;
  });
  const R = mass(r.raise);
  let l = -100,
    h = 100;
  let call, raise;
  const k = opts.k ?? 0;
  function update(offset) {
    const z = curve.map((s, i) => Math.min(cap[i], unit(offset + s)));
    const A = vec((i) => u[i] + k * Math.log1p(Math.exp(offset + curve[i])));
    const C = mul(parent, selectShift(W, A, T));
    raise = mul(C, z);
    call = sub(C, raise);
    return mass(raise);
  }
  if (!k) {
    const C = mul(parent, selectShift(W, u, T));
    for (let j = 0; j < 47; j++) {
      const m = (l + h) / 2;
      const z = curve.map((s, i) => Math.min(cap[i], unit(m + s)));
      raise = mul(C, z);
      call = sub(C, raise);
      if (mass(raise) < R) l = m;
      else h = m;
    }
  } else {
    for (let j = 0; j < 47; j++) {
      const m = (l + h) / 2;
      if (update(m) < R) l = m;
      else h = m;
    }
  }
  if (Math.abs(mass(raise) - R) > 1e-7) throw Error("infeasible");
  return { call, raise };
}
if (mode === "fit") {
  const shapes = [
    {},
    { t: 1.8, a: 1.6 },
    { blend: 0.5 },
    { blend: 1 },
    { bias: 1.3 },
    { t: 1.5, a: 1.7, k: 0.35 },
  ];
  for (const source of ["zimmer", "hu-dev"]) {
    const rows = observed.filter((r) => r.set === source && r.stage > 0);
    const key = (r) => (source === "zimmer" ? r.opener : r.stack);
    for (const ridge of [0.0001, 0.001, 0.01]) {
      const trained = training((r) => r.set === source, ridge);
      const held = Object.fromEntries(
        group(rows, key).map(([k]) => [
          k,
          training((r) => r.set === source && String(key(r)) !== k, ridge),
        ]),
      );
      fs.writeFileSync(
        resolve(ref, source + "-" + ridge + ".json"),
        JSON.stringify({ trained, held }, null, 2),
      );
      for (const opt of shapes) {
        const out = summarize(
          rows.map((r) => evaluate(r, (r) => prediction(r, held[key(r)], opt))),
        );
        console.log(
          source,
          ridge,
          opt,
          Object.values(out)
            .map((v) => [v.tv, v.call, v.raise, v.continued, v.fail].join("/"))
            .join(" "),
        );
      }
    }
  }
}

if (mode === "evaluate") {
  const read = (name) =>
    JSON.parse(fs.readFileSync(resolve(ref, name + ".json")));
  const M = read("zimmer-0.001").trained;
  const H = read("hu-dev-0.001").trained;
  const baseOpt = { t: 1.8, a: 1.6 };
  for (const [name, opt] of Object.entries({
    ridge: baseOpt,
    joint: { t: 1.5, a: 1.7, k: 0.35 },
    blended: { t: 1.8, a: 1.6, blend: 0.5 },
    polarized: { ...baseOpt, bias: 1.6 },
    stable: { t: 1, a: 1 },
    regularized: { t: 1.8, a: 1.6, bias: 2.2, floor: 0.2 },
    // Diagnostic only. Unconstrained prototype before selecting a domain.
    prototype: { t: 1.8, a: 1.6, blend: 0.25, bias: 2.2 },
  })) {
    run(
      name,
      (r) => prediction(r, r.table === "hu" ? H : M, opt),
      (r) =>
        r.stage > 0 &&
        (r.table !== "hu" || name !== "joint" || r.stack === 100),
    );
  }
  const r0 = observed.find(
    (r) =>
      r.source === "zimmer" &&
      r.opener === "BTN" &&
      r.responder === "BB" &&
      r.stage === 1,
  );
  const r = { ...r0, call: vec(() => 0.34), raise: vec(() => 0.096) };
  for (const bias of [0, 1.6, 3, 4]) {
    const p = prediction(r, M, { ...baseOpt, bias, floor: 0.2 });
    console.log(
      "bias",
      bias,
      [
        "AA",
        "KK",
        "QQ",
        "AKs",
        "AJs",
        "KQs",
        "KJs",
        "TT",
        "99",
        "A5s",
        "A4s",
        "A5o",
        "65s",
        "72o",
      ]
        .map(
          (l) =>
            l +
            ":" +
            [p.call, p.raise]
              .map((v) => number(v[labels.indexOf(l)] * 100))
              .join("/"),
        )
        .join(" "),
    );
  }
}

if (mode === "product") {
  for (const [name, slow, shape] of [
    ["product", 0, "polar"],
    ["product-linear", 0, "linear"],
    ["product-slow", 20, "polar"],
  ]) {
    run(name, (r) => baseline(r, slow, shape));
    const r0 = observed.find(
      (r) =>
        r.source === "zimmer" &&
        r.opener === "BTN" &&
        r.responder === "BB" &&
        r.stage === 1,
    );
    const p = baseline(
      { ...r0, call: vec(() => 0.34), raise: vec(() => 0.096) },
      slow,
      shape,
    );
    console.log(
      name,
      "user",
      [
        "AA",
        "KK",
        "QQ",
        "AKs",
        "AJs",
        "KQs",
        "KJs",
        "TT",
        "99",
        "A5s",
        "A4s",
        "A5o",
        "65s",
        "72o",
      ]
        .map(
          (l) =>
            l +
            ":" +
            [p.call, p.raise]
              .map((v) => number(v[labels.indexOf(l)] * 100))
              .join("/"),
        )
        .join(" "),
    );
  }
}
if (mode === "report") {
  const read = (name) =>
    JSON.parse(fs.readFileSync(resolve(ref, name + ".json")));
  const names = [
    "a13",
    "a13-linear",
    "a13-slow",
    "ridge",
    "blended",
    "joint",
    "polarized",
    "regularized",
    "prototype",
    "product",
    "product-linear",
    "product-slow",
  ];
  const summary = Object.fromEntries(
    names.map((name) => [name, read(name).summary]),
  );
  const pairs = ["", "-slow", "-linear"];
  const keymap = new Map(observed.map((r) => [r.key, r]));
  assert.equal(keymap.size, observed.length);
  const deltas = {},
    classes = {};
  for (const variant of pairs) {
    const before = read("a13" + variant).results,
      after = read("product" + variant).results;
    assert.equal(before.length, after.length);
    const matched = before.map((a, i) => {
      const b = after[i],
        r = keymap.get(a.key);
      assert.equal(a.key, b.key);
      if (a.err || b.err) throw Error(a.key);
      return { a, b, r };
    });
    const key = "polar" + (variant || "-0");
    deltas[key] = matched.map(({ a, b, r }) => ({
      id: a.key,
      source: r.source,
      set: r.set,
      stage: r.stage,
      table: r.table,
      stack: r.stack,
      opener: r.opener,
      responder: r.responder,
      open: r.open,
      three: r.three,
      four: r.four,
      rake: "none",
      ante: 0,
      reach: number(a.mass),
      call: number(mass(r.call)),
      raise: number(mass(r.raise)),
      other: number(a.extra),
      jam: number(a.jam),
      a13: number(a.tv),
      product: number(b.tv),
      delta: number(b.tv - a.tv),
      moved: number(b.moved),
      callMae: number(b.call),
      raiseMae: number(b.raise),
      mixed: number(b.mix),
      referenceMixed: number(a.realmix),
    }));
    for (const [index, items] of group(
      matched,
      ({ r }) => r.set + "-" + r.stage,
    )) {
      const output = (classes[key + "-" + index] = {});
      for (let i = 0; i < labels.length; i++) {
        const score = (pred, r) => {
          const c = pred.call[i] - r.call[i],
            u = pred.raise[i] - r.raise[i];
          return (
            ((Math.abs(c) + Math.abs(u) + Math.abs(c + u)) * counts[i]) / 2
          );
        };
        const v = (which) =>
          number(mean(items.map((x) => score(x[which].pred, x.r))));
        output[labels[i]] = { a13: v("a"), product: v("b") };
      }
    }
  }

  const write = (file, value) =>
    fs.writeFileSync(resolve(ref, file), JSON.stringify(value, null, 2) + "\n");
  write("validation-summary.json", summary);
  write("validation-spots.json", deltas);
  write("validation-classes.json", classes);
  for (const k of ["solomon-1", "solomon-2"]) {
    for (const name of ["a13", "a13-slow", "product", "product-slow"]) {
      const v = summary[name][k];
      console.log(
        k,
        name,
        [v.tv, v.p90, v.worst, v.call, v.raise, v.mix, v.realmix, v.jam].join(
          " ",
        ),
      );
    }
    const best = Object.entries(classes["polar-0-" + k])
      .map(([h, v]) => [h, number(v.product - v.a13)])
      .sort((a, b) => a[1] - b[1]);
    console.log(k, "moves", best.slice(0, 4), best.slice(-4));
    const spots = deltas["polar-0"].filter((x) => x.set + "-" + x.stage === k);
    console.log(
      "improved/unchanged/worse",
      [-1, 0, 1].map(
        (n) => spots.filter((x) => Math.sign(x.delta) === n).length,
      ),
    );
  }
}
