"use strict";
const f = require("node:fs"),
  p = require("node:path"),
  c = require("node:crypto"),
  z = require("node:zlib"),
  a = require("node:assert/strict");
const { Worker } = require("node:worker_threads");
const { calculateShowdownEquity } = require("./offline-showdown-equity.cjs");
const { performance } = require("node:perf_hooks");
const equityWorkerCode =
  'const {workerData,parentPort}=require("node:worker_threads");' +
  'parentPort.postMessage((' + calculateShowdownEquity.toString() + ')(workerData));';
let activeEquityJobs = 0;

async function runEquityWorker(input, signal) {
  if (signal?.aborted) throw exc("EQUITY_CANCELLED");
  if (activeEquityJobs >= 2) throw exc("EQUITY_BUSY");
  activeEquityJobs++;
  try {
    const worker = new Worker(equityWorkerCode, {
      eval: true,
      workerData: input,
      resourceLimits: { maxOldGenerationSizeMb: 32 },
    });
    return await new Promise((resolve, reject) => {
      const stop = () => reject(exc("EQUITY_CANCELLED"));
      signal?.addEventListener("abort", stop, { once: true });
      const timeout = setTimeout(() => reject(exc("EQUITY_TIMEOUT")), 12_000);
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(exc("EQUITY_FAILED")));
      if (signal?.aborted) stop();
      worker.once("exit", () => {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", stop);
      });
    }).finally(() => worker.terminate());
  } finally {
    activeEquityJobs--;
  }
}
const sh = (x) => c.createHash("sha256").update(x).digest("hex"),
  MB = 1 << 20,
  S = 4095;
const N = "manifest.json";
const DYNAMIC_PROFILE = "fo10-dynamic-low-spr-v1";
const EXPLICIT_PROFILE = "explicit-postflop-menu/1";
const {parseFrame,validateGraph} = require("./offline-menu-contract.cjs");
const LEGACY_RULE = "if legal and matched SPR<=1.5 add JAM (including exhausted ordinary raise cap); river facing with auto-JAM excludes ordinary raises only; per-seat openings unchanged";
const EARLY_EXPANDED_RULE = "if legal and matched SPR<=1.5 add JAM (including exhausted ordinary raise cap); river facing with auto-JAM excludes ordinary raises only; BB flop adds 50%";
const limits=profile=>profile===EXPLICIT_PROFILE?{policy:128*MB,nav:256*MB,compressedNav:64*MB,manifest:512*1024}:profile===DYNAMIC_PROFILE?{policy:16*MB,nav:64*MB,compressedNav:8*MB,manifest:65536}:{policy:4*MB,nav:16*MB,compressedNav:8*MB,manifest:32768};
// The original private range export is not a generic contract for other input files.
// Match both the project-verified source export and a frozen frame digest.
const FO10_RANGE_TEMPLATE = "430daea9bfb83ed922b05eee4f26f1da91e0f2f467dd7684fc0e5f90bffe7982";
const FO10_ENTRY_FRAMES = new Set([
  "abadfd379e1aa0e1ad99835dd8a852754521fc20ed8268c018941c90ac2bf9d2",
  "5856b11e10941086aa5a5dea834a2c0738cdff536fc79ff91d87c637ad800e99",
  "3154ed75eae42284ab53bafed5f77011f8cb898a58e33e4965da9932d0d958e6",
  "0c2fda77bf2fa846db55e6d0b59296cc6acbcf3849cae7b7cd6657079ceb222e",
  "88349969cfd456ad6b925255267233dce7fc6f1a01fee448eda521872a10e906",
  "07646848abb5c8d470c6ee6f6956c456ecd3038e930aca0d229d5d0bf287f342",
]);
const BOARD_KEY = /^(?:[2-9TJQKA][cdhs]){3}$/;
const SAFE_FOLDER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const HEX = /^[a-f0-9]{64}$/;
function archiveManifest(m, allowDynamic) {
  a.equal(m.schema, "riverline-offline-turn-study/2");
  a.equal(m.visibility, "private");
  a(m.archive && m.source && BOARD_KEY.test(m.canonical?.key));
  a(Array.isArray(m.board) && m.board.length === 3 && m.board.every(c=>ids.has(c)) && new Set(m.board).size === 3);
  a.equal(m.board.slice().sort().join(""),m.canonical.key.match(/../g).sort().join(""));
  const profile=m.source.actionProfile;
  a(profile===undefined || (allowDynamic && (profile===DYNAMIC_PROFILE || profile===EXPLICIT_PROFILE)));
  if(profile) {
    a(m.source.turnOnly===true &&
      Number.isSafeInteger(m.source.rounds) && m.source.rounds>=1 && m.source.rounds<=1_000_000 &&
      m.source.algorithm==="alternating-cfr-plus-linear" &&

      Number.isFinite(m.source.halfNashConvCbb) && m.source.halfNashConvCbb>=0 &&
      HEX.test(m.source.frameSha256));
  }
  if(profile===DYNAMIC_PROFILE) a([LEGACY_RULE,EARLY_EXPANDED_RULE].includes(m.source.rule));
  if(profile===EXPLICIT_PROFILE) {
    const rules=m.source.treeRules;
    a(rules?.schema==="nlhe-hu-centibb/1"&&rules.autoSprNumerator===3&&rules.autoSprDenominator===2&&
      ["coexist","replace-facing"].includes(rules.riverFacing));
  }
  return profile;
}
const suit = "cdhs",
  alias = "dhcs",
  deck = [..."23456789TJQKA"].flatMap((r) => [...suit].map((s) => r + s)),
  ids = new Map(deck.map((x, i) => [x, i]));
function at(...x) {
  return p.join(...x);
}
const id = (card) => {
  const n = ids.get(card);
  a(n >= 0);
  return n;
};
const mask = (cards) => cards.reduce((v, x) => v | (1n << BigInt(id(x))), 0n);
const renameCard = (x, inverse = false) =>
  x[0] + (inverse ? suit[alias.indexOf(x[1])] : alias[suit.indexOf(x[1])]);
const H = (b, sha) => {
  a.equal(sh(b), sha);
  return b;
};
const exc = (code) => Object.assign(Error(code), { code });
function read(fd, n, off) {
  const b = Buffer.alloc(n);
  a.equal(f.readSync(fd, b, 0, n, off), n);
  return b;
}
function row(b, i, n) {
  const ar = [];
  let u = S;
  for (let j = 0; j < n - 1; j++) {
    const k = i * (n - 1) + j,
      x = 3 * (k >> 1),
      m =
        k & 1
          ? (b[x + 1] >>> 4) | (b[x + 2] << 4)
          : b[x] | ((b[x + 1] & 15) << 8);
    ar.push(m);
    u -= m;
  }
  a(u >= 0 && u <= S);
  ar.push(u);
  return ar;
}
const zd = (bytes, limit) =>
  z.zstdDecompressSync(bytes, { maxOutputLength: limit });
function plain(path, directory = false) {
  const stat = f.lstatSync(path),
    actual = f.realpathSync(path),
    expected = p.resolve(path);
  const same =
    process.platform === "win32"
      ? actual.toLowerCase() === expected.toLowerCase()
      : actual === expected;
  a(
    same &&
      !stat.isSymbolicLink() &&
      (directory ? stat.isDirectory() : stat.isFile()),
  );
  return stat;
}
function small(path, max) {
  const n = plain(path).size;
  a(n > 0 && n <= max);
  const b = f.readFileSync(path);
  a.equal(b.length, n);
  return b;
}
function openPolicy(root, meta, ceiling) {
  a.equal(meta.path, "turn-policy.q12.blocks");
  a.equal(meta.format, "riverline-turn-policy-blocks/1");
  a(
    Number.isSafeInteger(meta.bytes)&&meta.bytes > 0 &&
      meta.bytes <= ceiling &&
      Number.isSafeInteger(meta.decoded)&&meta.decoded > 0 && meta.decoded <= ceiling &&
      Array.isArray(meta.blocks) && meta.blocks.length > 0 &&
      meta.blocks.length <= ceiling/131072,
  );
  const path = at(root, meta.path);
  a.equal(plain(path).size, meta.bytes);
  let start = 0,
    stored = 0;
  for (const block of meta.blocks) {
    a(
      block.start === start &&
        block.offset === stored &&
        Number.isSafeInteger(block.decoded) && block.decoded > 0 &&
        block.decoded <= 131072 &&
        Number.isSafeInteger(block.bytes) && block.bytes > 0 &&
        block.bytes <= 140000,
    );
    a(
      /^[a-f0-9]{64}$/.test(block.sha256) &&
        /^[a-f0-9]{64}$/.test(block.decodedSha256),
    );
    start += block.decoded;
    stored += block.bytes;
  }
  a.equal(start, meta.decoded);
  a.equal(stored, meta.bytes);
  const cache = new Map();
  let loaded = 0;
  function readBlock(i) {
    if (cache.has(i)) return cache.get(i);
    const q = meta.blocks[i];
    a(q);
    const fd = f.openSync(path, "r");
    let plain;
    try {
      a.equal(f.fstatSync(fd).size, meta.bytes);
      plain = H(
        zd(H(read(fd, q.bytes, q.offset), q.sha256), q.decoded),
        q.decodedSha256,
      );
      a.equal(plain.length, q.decoded);
    } finally {
      f.closeSync(fd);
    }
    loaded++;
    if (cache.size >= 2) cache.delete(cache.keys().next().value);
    cache.set(i, plain);
    return plain;
  }
  return {
    at(offset, length) {
      a(
        Number.isInteger(offset) &&
          offset >= 0 &&
          length > 0 &&
          offset + length <= meta.decoded,
      );
      const first = meta.blocks.findIndex(
          (x) => offset >= x.start && offset < x.start + x.decoded,
        ),
        last = meta.blocks.findIndex(
          (x) =>
            offset + length - 1 >= x.start &&
            offset + length - 1 < x.start + x.decoded,
        );
      a(first >= 0 && last >= first && last - first <= 1);
      const b = readBlock(first),
        from = offset - meta.blocks[first].start;
      return first === last
        ? b.subarray(from, from + length)
        : Buffer.concat([
            b.subarray(from),
            readBlock(last).subarray(0, length - (b.length - from)),
          ]);
    },
    stats() {
      return {
        policyBlockSize: 131072,
        verifiedPolicyBlocks: loaded,
        totalBlocks: meta.blocks.length,
      };
    },
  };
}

function open(dir, one) {
  const root = one.archiveRoot ?? at(dir, one.key);
  plain(root, true);
  const manifestBytes=H(small(at(root,N),one.archiveRoot?limits(EXPLICIT_PROFILE).manifest:32768),one.manifestSha256);
  const m=JSON.parse(manifestBytes), A=m.archive;
  const profile=archiveManifest(m,Boolean(one.archiveRoot)), dynamic=Boolean(profile), cap=limits(profile);
  a(manifestBytes.length<=cap.manifest);
  const paths = [
    "input.frame",
    "turn-policy.q12.zst",
    "turn-topology.json.zst",
  ];
  const verified = (x) => {
      a(paths.includes(x.path) && Number.isSafeInteger(x.bytes)&&x.bytes > 0 && x.bytes <= cap.compressedNav);
      const b = H(small(at(root, x.path), x.bytes), x.sha256);
      a.equal(b.length, x.bytes);
      return b;
    },
    un = (x) => {
      a(Number.isInteger(x.decoded) && x.decoded > 0 && x.decoded <= cap.nav);
      return H(zd(verified(x), x.decoded), x.decodedSha256);
    };
  const policy = openPolicy(root, A.policy, cap.policy),
    G = JSON.parse(un(A.nav)),
    rawInput = verified(A.input),
    L = rawInput.toString("ascii").trim().split(/\r?\n/),
    ranges = L.slice(5, 7).map((x) =>
      x.split(",").map((y) => {
        const [hand, w] = y.split(":"),
          cards = [hand.slice(0, 2), hand.slice(2)];
        return { cards, m: mask(cards), w: Number(w) };
      }),
    );
  a.deepEqual(
    L.slice(5, 7).map((x) => sh(x)),
    m.source.orderedSeatRangeSha256,
  );
  if(dynamic) {
    a.equal(sh(rawInput),m.source.frameSha256);
    const frame=parseFrame(L,m.board,profile===EXPLICIT_PROFILE?m.source.treeRules:undefined);
    validateGraph(G,ranges,frame,A.policy.decoded);
  }
  const onlyOopCheck = (n) => n?.kind === "d" && n.base === 0 &&
    n.edges.length === 1 && n.edges[0].action === "Check";
  const turnRoots = Object.values(G).filter(n => n.kind === "c" && n.d === 3)
    .flatMap(n => n.edges.filter(e => e.action === "Deal").map(e => G[e.ch]));
  const fixedOopFirstCheck = onlyOopCheck(G[0]) && turnRoots.length > 0 &&
    turnRoots.every(onlyOopCheck);
  return {
    m,
    G,
    policy,
    ranges,
    fixedOopFirstCheck,
    dynamic, profile,
    inputWeightOrigin:
      m.source.rangeTemplateSha256===FO10_RANGE_TEMPLATE &&
      m.source.frameSha256===A.input.sha256 &&
      (FO10_ENTRY_FRAMES.has(A.input.sha256)|| (dynamic &&
        m.source.orderedSeatRangeSha256?.join("/") === "a13ad00604dec6d0640ee0276b6bf4cc13a33e0e9746a396e26f38f9b360f35c/d0e42b308264475968564e57cb618f5cb51be7929b4e818425fbc36e65fc2e4c"))
        ? "fo10-preflop-input/1" : undefined,
    lines: L,
    openingPot: +L[2],
    startStack: +L[3],
  };
}
function distribution(x, node, pub) {
  const n = x.G[node];
  if (!n || n.d >= 5) throw exc("RIVER_RESOLVE_REQUIRED");
  if (n.kind !== "d") throw exc("NOT_A_DECISION");
  const dead = mask(pub),
    rights = x.ranges[n.base].filter((row) => !(row.m & dead));
  const p = n.policy;
  if (!p) {
    a.equal(n.edges.length, 1);
    return rights.map(({ cards, w }) => ({ cards, w, probs: [1] }));
  }
  const b = H(x.policy.at(p.at, p.len), p.sha256);
  a.equal(rights.length, p.rows);
  return rights.map(({ cards, w }, i) => ({
    cards,
    w,
    probs: row(b, i, p.arity).map((x) => x / S),
  }));
}
const cmp = (x) => x.toSorted().join("");

function compatibleIndex(rows, reach, dead) {
  const perCard = new Float64Array(52);
  const byCombo = new Map();
  let total = 0;
  for (const h of rows) {
    if (h.m & dead) continue;
    const key = cmp(h.cards),
      w = reach.get(key) ?? 0;
    if (!(w > 0)) continue;
    total += w;
    perCard[id(h.cards[0])] += w;
    perCard[id(h.cards[1])] += w;
    byCombo.set(key, w);
  }
  return (cards) => {
    const key = cmp(cards);
    return Math.max(
      0,
      total -
        perCard[id(cards[0])] -
        perCard[id(cards[1])] +
        (byCombo.get(key) ?? 0),
    );
  };
}
function jointMass(x, reach, pub, actor = 0) {
  const dead = mask(pub),
    compatible = compatibleIndex(x.ranges[1 - actor], reach[1 - actor], dead);
  let sum = 0;
  for (const h of x.ranges[actor]) {
    if (!(h.m & dead))
      sum += (reach[actor].get(cmp(h.cards)) ?? 0) * compatible(h.cards);
  }
  return sum;
}
function ratio(part, whole) {
  if (!(whole > 0)) return null;
  a(Number.isFinite(part) && part >= 0 && part <= whole * (1 + 1e-9) + 1e-12);
  return Math.min(1, part / whole);
}
const multiply = (u, v) =>
  u === 0 || v === 0 ? 0 : u === null || v === null ? null : u * v;

function position(x, path) {
  let node = 0,
    pub = x.m.board.slice(),
    pot = x.openingPot,
    stack = [x.startStack, x.startStack],
    streetPaid = [0, 0];
  const original = x.ranges.map(
      (rr) => new Map(rr.map(({ cards, w }) => [cmp(cards), w])),
    ),
    weights = original.map((mm) => new Map(mm)),
    steps = [];
  let actionProduct = 1,
    fullProduct = 1,
    priorAction;
  for (const req of path) {
    const v = x.G[node];
    a(v);
    const k = v.edges.findIndex(
      (e) =>
        e.action === req.action &&
        (req.sizeCbb === undefined || e.sizeCbb === req.sizeCbb) &&
        (req.card === undefined || deck[e.card] === req.card),
    );
    a(k >= 0);
    const e = v.edges[k];
    let probability = null;
    if (v.kind === "d") {
      const who = v.base,
        own = weights[who],
        pb = mask(pub),
        compatible = compatibleIndex(x.ranges[1 - who], weights[1 - who], pb);
      const d = distribution(x, node, pub),
        live = new Set(),
        contributions = [];
      let before = 0,
        after = 0;
      for (const hand of d) {
        const key = cmp(hand.cards),
          w = own.get(key) ?? 0,
          share = w * compatible(hand.cards),
          f = hand.probs[k];
        before += share;
        after += share * f;
        if (share > 0)
          contributions.push({
            combo: hand.cards.join(""),
            reach: share,
            frequency: f,
          });
        own.set(key, w * f);
        live.add(key);
      }
      for (const key of own.keys()) if (!live.has(key)) own.set(key, 0);
      probability = ratio(after, before);
      priorAction = {
        actor: who,
        action: encodeAction(e,x.dynamic),
        conditionalProbability: probability,
        forced: v.edges.length === 1,
        comboContributions: contributions.map((r) => ({
          ...r,
          reach: r.reach / before,
        })),
      };
      actionProduct = multiply(actionProduct, probability);
      if (e.action === "Bet" || e.action === "Raise" || e.action === "Call") {
        const delta = e.sizeCbb - streetPaid[who];
        a(delta >= 0 && delta <= stack[who]);
        stack[who] -= delta;
        pot += delta;
        streetPaid[who] = e.sizeCbb;
      }
    } else {
      a(
        v.kind === "c" &&
          e.action === "Deal" &&
          e.card >= 0 &&
          streetPaid[0] === streetPaid[1],
      );
      const before = jointMass(x, weights, pub),
        afterBoard = [...pub, deck[e.card]];
      const denom = 52 - pub.length - 4;
      if (v.base === denom && denom > 0) {
        const eligible = ratio(jointMass(x, weights, afterBoard), before);
        probability = eligible === null ? null : eligible / denom;
      }
      pub = afterBoard;
      streetPaid = [0, 0];
    }
    fullProduct = multiply(fullProduct, probability);
    steps.push({
      action: e.action,
      sizeCbb: e.sizeCbb,
      card: e.card >= 0 ? deck[e.card] : null,
      conditionalProbability: probability,
      forced: v.kind === "d" && v.edges.length === 1,
      ...(x.dynamic && e.allIn ? { allIn: true } : {}),
    });
    node = e.ch;
    if (e.boundary) {
      const dead = mask(pub),
        reach = x.ranges.map((rs, s) =>
          rs.flatMap((h) => {
            const w = weights[s].get(cmp(h.cards));
            return w > 0 && !(h.m & dead) ? [{ cards: h.cards, w }] : [];
          }),
        );
      if (!reach.every((z) => z.length)) throw exc("ZERO_REACH");
      return {
        code: "RIVER_RESOLVE_REQUIRED",
        node,
        publicBoard: pub,
        potCbb: pot,
        stacksCbb: stack,
        streetPaid,
        reach,
        steps,
        history: { actionProduct, fullProduct, priorAction },
      };
    }
  }
  return {
    node,
    publicBoard: pub,
    potCbb: pot,
    stacksCbb: stack,
    streetPaid,
    reach: weights,
    original,
    steps,
    history: { actionProduct, fullProduct, priorAction },
  };
}
const mapping = {
  Check: "过牌",
  Fold: "弃牌",
  Call: "跟注",
  Bet: "下注",
  Raise: "加注",
  Deal: "发牌",
};
const encodeAction = (e,dynamic=false) =>
  e.action === "Deal"
    ? deck[e.card]
    : e.action === "Bet" || e.action === "Raise"
      ? (dynamic && e.allIn ? "AllIn" : e.action) + "(" + e.sizeCbb + ")"
      : e.action;
const maskKey = (s) => mask([s.slice(0, 2), s.slice(2)]);

function knownPath(x, steps) {
  let n = 0;
  return steps.map((req) => {
    const g = x.G[n],
      i = g.edges.findIndex(
        (e) =>
          e.action === req.action &&
          (req.sizeCbb === undefined || e.sizeCbb === req.sizeCbb) &&
          (req.card === undefined || deck[e.card] === req.card),
      );
    a(i >= 0);
    n = g.edges[i].ch;
    return i;
  });
}
function decodePath(x, idx) {
  let node = 0;
  return idx.map((i) => {
    const g = x.G[node],
      e = g?.edges[i];
    if (!e) throw exc("INVALID_PATH");
    node = e.ch;
    return {
      action: e.action,
      sizeCbb: e.sizeCbb,
      card: e.card >= 0 ? deck[e.card] : undefined,
    };
  });
}

function classReachInputs(x, st, player) {
  const dead = mask(st.publicBoard),
    initial = compatibleIndex(
      x.ranges[1 - player],
      st.original[1 - player],
      dead,
    ),
    current = compatibleIndex(x.ranges[1 - player], st.reach[1 - player], dead);
  return x.ranges[player].flatMap((h) => {
    if (h.m & dead) return [];
    const key = cmp(h.cards),
      denominator = h.w * initial(h.cards);
    return denominator > 0
      ? [
          {
            combo: h.cards.join(""),
            denominator,
            numerator: (st.reach[player].get(key) ?? 0) * current(h.cards),
          },
        ]
      : [];
  });
}

function buildView(x, idx, requestedPlayer) {
  const path = decodePath(x, idx),
    st = position(x, path),
    shape = {
      publicBoard: st.publicBoard,
      potBb: st.potCbb / 100,
      stacksBb: st.stacksCbb.map((v) => v / 100),
      steps: st.steps,
      actionHistory: st.history,
      nonterminalEv: "NOT_MATERIALIZED",
    };
  if (st.code === "RIVER_RESOLVE_REQUIRED")
    return {
      kind: "river",
      ...shape,
      reachCombos: st.reach.map((r) => r.length),
      // The dynamic worker normalizes each seat by its river-entry mass.
      // Expose that mass only when the archive attests absolute preflop inputs.
      ...(x.dynamic && x.inputWeightOrigin === "fo10-preflop-input/1"
        ? { riverEntryMass: st.reach.map(side => side.reduce((sum, row) => sum + row.w, 0)) }
        : {}),
      code: st.code,
    };
  const g = x.G[st.node];
  if (!g) throw exc("INVALID_PATH");
  const menu = g.edges.map((e, i) => ({
    index: i,
    action: encodeAction(e,x.dynamic),
    kind: e.action,
    label: mapping[e.action],
    sizeCbb: e.sizeCbb,
    card: e.card >= 0 ? deck[e.card] : null,
  }));
  if (g.kind === "c") return { kind: "chance", ...shape, menu };
  if (g.kind === "f")
    return {
      kind: "fold",
      ...shape,
      terminalEvBb:
        g.base === 0
          ? [-g.terminal / 100, g.terminal / 100]
          : [g.terminal / 100, -g.terminal / 100],
    };
  if (g.kind !== "d") return { kind: "terminal", ...shape };
  const selected = requestedPlayer ?? g.base;
  const pub = mask(st.publicBoard),
    weight = st.reach[selected],
    opponent = [...st.reach[1 - selected]].flatMap(([k, w]) => {
      const m = maskKey(k);
      return w > 0 && !(pub & m) ? [{ m, w }] : [];
    });
  const d =
    selected === g.base
      ? distribution(x, st.node, st.publicBoard)
      : x.ranges[selected]
          .filter((r) => !(r.m & pub))
          .map((r) => ({ cards: r.cards, probs: null }));
  const sums = Array(g.edges.length).fill(0);
  let mass = 0;
  const rows = d.map(({ cards, w, probs }) => {
    const handMask = mask(cards),
      own = weight.get(cmp(cards)) ?? 0;
    let compat = 0;
    if (own > 0) {
      for (const op of opponent) if (!(handMask & op.m)) compat += op.w;
    }
    const jw = own * compat;
    mass += jw;
    if (probs) for (let j = 0; j < probs.length; j++) sums[j] += jw * probs[j];
    return {
      combo: cards.join(""),
      hand: "",
      conditionalProbability: null,
      ownReachWeight: own,
      compatibleMass: jw,
      allocation: probs,
      equity: null,
      evBb: null,
      actionEvBb: null,
      availability:
        own > 0 && compat === 0
          ? "unreachable"
          : selected === g.base
            ? "available"
            : "not-actor",
      jointWeight: jw,
    };
  });
  for (const r of rows)
    if (mass > 0) r.conditionalProbability = r.jointWeight / mass;
  return {
    kind: "decision",
    ...shape,
    rows,
    menu: menu.map((q, i) => ({
      ...q,
      frequency: mass > 0 && selected === g.base ? sums[i] / mass : null,
    })),
    actor: g.base,
    player: selected,
    reachCombos: rows.filter((r) => r.jointWeight > 0).length,
    investedBb: st.streetPaid.map((v) => v / 100),
    lineReachInputs: classReachInputs(x, st, selected),
  };
}

function createOfflineTurnApi(directory, packagedDirectory) {
  let config, dir;
  const local = at(directory, "offline-turn-library.json");
  if (f.existsSync(local)) {
    const d = JSON.parse(small(local, 16384));
    a.equal(d.schema, "riverline-offline-turn-mount/1");
    a(
      p.isAbsolute(d.root) &&
        !/^[/\\]{2}/.test(d.root) &&
        /^[a-f0-9]{64}$/.test(d.catalogSha256),
    );
    dir = p.resolve(d.root);
    plain(dir, true);
    config = JSON.parse(
      H(small(at(dir, "catalog.json"), 256 * 1024), d.catalogSha256),
    );
  } else if (
    packagedDirectory &&
    f.existsSync(at(packagedDirectory, "catalog.json"))
  ) {
    // Packaged content is already authenticated by the desktop payload SHA.
    dir = packagedDirectory;
    plain(dir, true);
    config = JSON.parse(small(at(dir, "catalog.json"), 256 * 1024));
  } else return undefined;
  a.equal(config.schema, "riverline-offline-turn-catalog/2");
  a(
    Array.isArray(config.entries) &&
      config.entries.length >= 1 &&
      config.entries.length <= 1755,
  );
  const byKey = new Map();
  for (const e of config.entries) {
    a(
      typeof e.key === "string" &&
        /^(?:[2-9TJQKA][cdhs]){3}$/.test(e.key) &&
        !byKey.has(e.key) &&
        typeof e.label === "string" &&
        e.label.length < 63,
    );
    a(
      typeof e.manifestSha256 === "string" &&
        /^[a-f0-9]{64}$/.test(e.manifestSha256),
    );
    byKey.set(e.key, e);
  }
  const boards = at(dir, "boards");
  plain(boards, true);
  return makeArchiveReader(boards,byKey);
}

function makeArchiveReader(boards,byKey) {
  const cache = new Map();
  const equityCache = new Map();
  function loadPosition(key, path, player) {
    if (!byKey.has(key)) throw exc("UNKNOWN_BOARD");
    if (player !== null && player !== 0 && player !== 1)
      throw exc("INVALID_PLAYER");
    let x = cache.get(key);
    if (!x) {
      x = open(boards, byKey.get(key));
      a.equal(x.m.canonical.key, byKey.get(key).key);
      if (cache.size >= 2) cache.delete(cache.keys().next().value);
      cache.set(key, x);
    }
    let defaultPath = [],
      turnPath = null;
    try {
      if(!x.dynamic) defaultPath = knownPath(x, [{ action: "Check" }]);
    } catch {}
    try {
      turnPath = knownPath(x, [
        { action: "Check" },
        { action: "Bet", sizeCbb: 660 },
        { action: "Call", sizeCbb: 660 },
        { action: "Deal", card: "9s" },
        { action: "Check" },
      ]);
    } catch {}
    const idx =
      path === null
        ? defaultPath
        : path === ""
          ? []
          : path.split(".").map((k) => {
              if (!/^\d{1,2}$/.test(k)) throw exc("INVALID_PATH");
              return +k;
            });
    if (idx.length > 20) throw exc("INVALID_PATH");
    return { x, idx, defaultPath, turnPath };
  }
  const supportsDynamicRiver=(x,identity)=>
    x.dynamic && identity==="fb1ea9c7d7aa3c83bcce9c031e45633700bac278e3a45a705871e2ed881efb77" &&
    x.lines[0]==="riverline-flop-capacity/1" && x.lines[9]==="1/7500/3300,7500/5000/5000" && +x.lines[4]===100;
  const supportsLegacyRiver=x=>!x.dynamic&&x.fixedOopFirstCheck&&
    x.lines[0]==="riverline-flop-capacity/1"&&/^1\/\-\/[0-9,]+\/[0-9,]+\/[0-9,]+$/.test(x.lines[9]??"");
  return {
    riverProtocol(key,path,identity) {
      const pos=loadPosition(key,path,null);
      if(byKey.get(key).manifestSha256!==identity)return null;
      const x=pos.x;
      return supportsDynamicRiver(x,identity)?"river-local-request/2":supportsLegacyRiver(x)?"river-local-request/1":null;
    },
    riverBatchPlan(key,path,identity) {
      const {x,idx}=loadPosition(key,path,null);
      if(byKey.get(key).manifestSha256!==identity||!supportsDynamicRiver(x,identity))return null;
      const st=position(x,decodePath(x,idx)), node=x.G[st.node];
      if(st.code || st.publicBoard.length!==4 || node?.kind!=="c" || Math.min(...st.stacksCbb)<100 ||
        st.stacksCbb[0]!==st.stacksCbb[1] || st.streetPaid[0]!==st.streetPaid[1])return null;
      return node.edges.flatMap((edge,index)=>{
        if(edge.action!=="Deal" || !edge.boundary || edge.card<0)return [];
        const card=deck[edge.card];
        return !st.publicBoard.includes(card) && jointMass(x,st.reach,[...st.publicBoard,card])>0
          ? [{card,index}] : [];
      });
    },
    riverRequest(key, path, expectedIdentity, requestId) {
      const { x, idx } = loadPosition(key, path, null);
      const identity = byKey.get(key).manifestSha256;
      if (identity !== expectedIdentity) throw exc("RIVER_STALE_SOURCE");
      const st = position(x, decodePath(x, idx));
      if (st.code !== "RIVER_RESOLVE_REQUIRED" || st.publicBoard.length !== 5 ||
          st.steps.length !== idx.length || !st.steps.at(-1)?.card) {
        throw exc("RIVER_BOUNDARY_REQUIRED");
      }
      // Only the archived game family attested by this adapter is supported.
      // Starting a different river game would make its EV incomparable.
      const menu = x.lines[9], minimum = +x.lines[4];
      const stack = Math.min(...st.stacksCbb);
      const dynamic=supportsDynamicRiver(x,identity);
      const legacy=supportsLegacyRiver(x);
      if ((!dynamic && !legacy) || x.lines[0] !== "riverline-flop-capacity/1" ||
          !Number.isSafeInteger(minimum) || minimum <= 0 || stack < minimum ||
          st.stacksCbb[0] !== st.stacksCbb[1] ||
          st.streetPaid.some(v => v !== 0)) {
        throw exc("RIVER_UNSUPPORTED_GAME");
      }
      const rows = st.reach.map(rs => rs.map(({cards,w}) => {
        a(Number.isFinite(w) && w > 0);
        return cards.join("") + ":" + String(w);
      }).join(","));
      if (!st.reach[0].some(left =>
        st.reach[1].some(right => !right.cards.some(card => left.cards.includes(card))))) {
        throw exc("ZERO_REACH");
      }
      const frame = ["riverline-river-review/1",st.publicBoard.join(","),st.potCbb,
        stack,minimum,...rows,menu,200,String(st.potCbb / 200)].join("\n") + "\n";
      return {
        schema:dynamic?"river-local-request/2":"river-local-request/1",
        ...(dynamic?{actionProfile:"fo10-dynamic-low-spr-v1"}:{}),
        requestId,
        archiveManifestSha256:identity,
        physicalBoardKey:st.publicBoard.join(""),
        path:st.steps.map(step => step.card ? { action:"Deal", card:step.card }
          : ["Bet","Raise","Call"].includes(step.action) ? {action:step.action,toCbb:step.sizeCbb}
          : {action:step.action}),
        riverFrameSha256:sh(frame),
        riverFrameText:frame,
        legacyCheckOnly:!dynamic,
      };
    },
    async equity(key, path, player, signal) {
      const {x, idx} = loadPosition(key, path, player);
      const st = position(x, decodePath(x, idx));
      if (st.code || x.G[st.node]?.kind !== "d" || ![3,4].includes(st.publicBoard.length)) {
        throw exc("EQUITY_UNSUPPORTED_POSITION");
      }
      const seat = player ?? x.G[st.node].base;
      const identity = byKey.get(key).manifestSha256;
      const cacheKey = [identity, key, idx.join("."), st.publicBoard.join(","), seat].join(":");
      const previous = equityCache.get(cacheKey);
      if (previous) {
        equityCache.delete(cacheKey);
        equityCache.set(cacheKey, previous);
        return { ...previous, cacheHit: true };
      }
      const dead = mask(st.publicBoard);
      function reached(side) {
        return x.ranges[side].flatMap((h) => {
          const w = st.reach[side].get(cmp(h.cards));
          return w > 0 && !(h.m & dead) ? [{ combo:h.cards.join(""), h:[...h.cards.map(id), w] }] : [];
        });
      }
      const hero = reached(seat), opponent = reached(1-seat);
      a(hero.length <= 1326 && opponent.length <= 1326);
      const started = performance.now();
      const result = await runEquityWorker({
        board: st.publicBoard.map(id),
        hero: hero.map(r=>r.h),
        opponent: opponent.map(r=>r.h),
      }, signal);
      const record = {
        identity, key, path:idx, board:st.publicBoard, player:seat,
        method:"exact-showdown-reached-range/1",
        results:hero.map((r,i)=>({combo:r.combo,equity:result.values[i]})),
        runouts:result.runouts, elapsedMs:performance.now()-started, cacheHit:false,
      };
      if (equityCache.size >= 12) equityCache.delete(equityCache.keys().next().value);
      equityCache.set(cacheKey, record);
      return record;
    },

    catalog() {
      return {
        scope: "turn-only",
        title: "翻牌与转牌离线解库",
        entries: [...byKey].map(([id,{ key,label,board,profile }]) => ({
          key:id,
          label,
          board:board??key.match(/../g),
          ...(profile ? {profile} : {}),
        })),
      };
    },
    view(key, path, player = null) {
      const { x, idx, defaultPath, turnPath } = loadPosition(key, path, player);
      return {
        ...buildView(x, idx, player),
        key,
        path: idx,
        defaultPath,
        turnPath,
        identity: byKey.get(key).manifestSha256,
        sourceKind: "offline-turn-policy/1",
        ...(x.dynamic ? {provenance:{
          actionProfile:x.profile,
          rounds:x.m.source.rounds,
          fullTreeRawQualityCbb:x.m.source.halfNashConvCbb,
          frameSha256:x.m.source.frameSha256,
        }} : {}),
        fixedOopFirstCheck: x.fixedOopFirstCheck,
        inputWeightOrigin:x.inputWeightOrigin,
        sourceQualityCbb: x.m.source.halfNashConvCbb,
        qualityScope: "source-full-tree-before-archive",
        usedNoSolver: true,
        readStats: x.policy.stats(),
      };
    },
  };
}
// Explicit file slots; filenames and IDs are not taken from a URL or from paths supplied by an archive.
function createDroppedOfflineTurnApi(root) {
  if(!root || !p.isAbsolute(root) || p.basename(root).toLowerCase()!=="solutions" ||
     root.length>1024 || root.slice(0,2)==="//" ||
     (root.charCodeAt(0)===92 && root.charCodeAt(1)===92)) return undefined;
  const byKey=new Map();
  const reader=makeArchiveReader(undefined,byKey);
  function children(directory,limit) {
    plain(directory,true);
    const fd=f.opendirSync(directory), out=[];
    let seen=0;
    try {
      for(let e;(e=fd.readSync())!==null;){
        if (++seen>limit) break;
        if(e.isDirectory()&&!e.isSymbolicLink()&&SAFE_FOLDER.test(e.name))out.push(e.name);
      }
    } finally { fd.closeSync(); }
    return out.sort();
  }
  function scan() {
    const next=new Map();
    let skipped=0, inspected=0;
    function inspect(directory) {
      inspected++;
      try {
        plain(directory,true);
        const bytes=small(at(directory,N),limits(EXPLICIT_PROFILE).manifest);
        const m=JSON.parse(bytes);
        const profile=archiveManifest(m,true), cap=limits(profile), dynamic=Boolean(profile);
        a(bytes.length<=cap.manifest);
        const fixed=[
          [m.archive.input,"input.frame",512*1024],
          [m.archive.nav,"turn-topology.json.zst",cap.compressedNav],
          [m.archive.policy,"turn-policy.q12.blocks",cap.policy],
        ];
        for(const [item,file,max] of fixed){
          a(item && item.path===file && Number.isSafeInteger(item.bytes) && item.bytes>0 && item.bytes<=max);
          a.equal(plain(at(directory,file)).size,item.bytes);
        }
        const identity=sh(bytes), key=m.canonical.key;
        const archiveId=key+"-"+identity;
        if(!next.has(archiveId)){
          next.set(archiveId,{
            key,board:m.board,manifestSha256:identity,archiveRoot:directory,profile:"solutions",
            label:dynamic ? ("GPU " + m.source.rounds + " rounds") : "Offline study",
          });
        }
      }catch{ skipped++; }
    }
    try {
      for(const name of children(root,96)){
        const directory=at(root,name);
        if(f.existsSync(at(directory,N))) inspect(directory);
        else if(f.existsSync(at(directory,"boards"))){
          try {
            for(const child of children(at(directory,"boards"),96)){
              if(next.size>=64||inspected>=128)break;
              const candidate=at(directory,"boards",child);
              if(f.existsSync(at(candidate,N))) inspect(candidate);
            }
          } catch { skipped++; }
        }
        if(next.size>=64||inspected>=128)break;
      }
    } catch { /* No drop directory or an unsafe one does not affect the starter. */ }
    byKey.clear();
    for(const [key,entry] of next)byKey.set(key,entry);
    return skipped;
  }
  function openIfNeeded(key) {
    if(!byKey.has(key))scan();
  }
  return {
    catalog(){
      const skipped=scan();
      return {...reader.catalog(),skipped};
    },
    view(key,path,player){openIfNeeded(key);return reader.view(key,path,player);},
    riverProtocol(key,path,identity){openIfNeeded(key);return reader.riverProtocol(key,path,identity);},
    riverBatchPlan(key,path,identity){openIfNeeded(key);return reader.riverBatchPlan(key,path,identity);},
    riverRequest(key,path,identity,requestId){openIfNeeded(key);return reader.riverRequest(key,path,identity,requestId);},
    equity(key,path,player,signal){openIfNeeded(key);return reader.equity(key,path,player,signal);},
  };
}
module.exports = { createOfflineTurnApi, createDroppedOfflineTurnApi, runEquityWorker };
