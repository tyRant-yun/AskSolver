/**
 * Read only pinned public research artifacts. Run in an isolated folder using the
 * commands in docs/design/range-studio-joint-model.md. No source ranges ship.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const expanded = process.argv[4] === "--additional-hu";
const base = process.argv[2],
  output = process.argv[3];
assert(base && output, "expected input directory, output observations");
function checked(path, hash, zip = false) {
  const data = readFileSync(resolve(base, path));
  const bytes = zip ? gunzipSync(data) : data;
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hash, path);
  return bytes;
}
const seats = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
const rows = [],
  labels = [],
  counts = [];
for (let i = 0; i < 13; i++)
  for (let j = 0; j < 13; j++) {
    const ranks = "AKQJT98765432";
    labels.push(
      ranks[Math.min(i, j)] +
        ranks[Math.max(i, j)] +
        (i === j ? "" : i < j ? "s" : "o"),
    );
    counts.push(i === j ? 6 : i < j ? 4 : 12);
  }
const full = labels.map(() => 1);
const mass = (v) => v.reduce((n, x, i) => n + x * counts[i], 0);
// Each row contains the player's own reach. Additional sizes and jams are
// separate from the ordinary raise, never relabelled as a call or fold.
function add(meta, parent, choices, acts) {
  const call = [],
    raise = [],
    remaining = [],
    jam = [];
  for (let i = 0; i < 169; i++) {
    const p = parent[i],
      row = choices[i];
    const sum = row.reduce((a, b) => a + b, 0);
    assert(
      row.length === acts.length &&
        row.every((x) => x >= 0 && x <= 1) &&
        Math.abs(sum - 1) < 0.00003,
    );
    assert(p >= 0 && p <= 1);
    const selected = (kind) =>
      (p * row.reduce((n, q, j) => n + (acts[j] === kind ? q : 0), 0)) / sum;
    call.push(selected("call"));
    raise.push(selected("raise"));
    remaining.push(selected("other"));
    jam.push(selected("jam"));
  }
  assert(parent.length === 169 && mass(parent) > 0);
  rows.push({
    ...meta,
    parent,
    call,
    raise,
    extra: mass(remaining),
    jam: mass(jam),
    ...(expanded && { jamByHand: jam, otherByHand: remaining }),
  });
}

// Alfred Zimmer & Joey Xu. The final response may have been omitted by
// the upstream pruning rule. Keep only explicitly trained non-rare nodes.
const A = JSON.parse(
  checked(
    "preflop_6max.json",
    "80dfae138fb85fbd046edcac0603a0526b6dbb1cb86280ab48ac0a66ac88cb7c",
  ),
);
assert.deepEqual(A.config.positions, seats);
const order = labels.map((l) => A.classes.indexOf(l));
assert(order.every((i) => i >= 0));
const byPath = new Map(A.nodes.map((n) => [n.path, n]));
const probs = (n, i) => n.strategy.map((a) => a[order[i]]);
for (const n of A.nodes) {
  if (n.rare || !n.trained) continue;
  const steps = n.path ? n.path.split(" ") : [];
  const actions = steps
    .filter((step) => !step.endsWith(":f"))
    .map((s) => s.split(":"));
  if (actions.some(([, a]) => !a.startsWith("r")) || actions.length > 3)
    continue;
  const stage = actions.length;
  const opener = actions[0]?.[0] ?? n.position;
  const responder = actions[1]?.[0] ?? (stage ? n.position : "BB");
  if (
    (stage === 2 && n.position !== opener) ||
    (stage === 3 && n.position !== responder)
  )
    continue;
  const parent = full.slice();
  for (let j = 0; j < steps.length; j++) {
    const [seat, act] = steps[j].split(":");
    if (seat !== n.position) continue;
    const previous = byPath.get(steps.slice(0, j).join(" "));
    assert.equal(seat, previous.position);
    assert(previous.trained && !previous.rare);
    labels.forEach((_, i) => {
      const p = probs(previous, i);
      parent[i] *=
        p[previous.actions.indexOf(act)] / p.reduce((a, b) => a + b, 0);
    });
  }
  const sizes = [
    ...actions.map(([, a]) => a),
    ...n.actions.filter((a) => a.startsWith("r")),
  ].map((a) => +a.slice(1));
  const [open, three, four] = sizes;
  const kinds = n.actions.map((a) =>
    a === "f"
      ? "fold"
      : a === "c"
        ? "call"
        : a.startsWith("a")
          ? "jam"
          : a.startsWith("r")
            ? "raise"
            : "?",
  );
  assert(!kinds.includes("?"));
  add(
    {
      source: "zimmer",
      table: "6max",
      stack: 100,
      stage,
      opener,
      responder,
      open,
      three,
      four,
    },
    parent,
    labels.map((_, i) => probs(n, i)),
    kinds,
  );
}

// SolomonLoveOrange: use the audited, fixed DFS reader after checking both
// dependencies. Do not use its flopSpot text path (a lossy display export).
checked(
  "table.js",
  "94d14a80b2f5bff4f59fe14239f6cb50ceb3616767d13f1f5e4275df152edff8",
);
checked(
  "poker.js",
  "ac9c810a529242325d95e712b96dc8e930ae9a82e053617b7f6f07c8e77773fc",
);
const { decodeTable, buildTable, rangesAt, chance } = await import(
  pathToFileURL(resolve(base, "table.js")).href
);
const { CLASS_NAMES } = await import(
  pathToFileURL(resolve(base, "poker.js")).href
);
assert.deepEqual(CLASS_NAMES, labels);
const B = decodeTable(
  buildTable(),
  gunzipSync(
    checked(
      "table6.bin",
      "90e56b3bfdf05ae4817eadede68cc5c75ef0b255007855d43edc644e9dd4d7a1",
    ),
  ),
);
assert.equal(B.nodes.length, 16137);
function step(n, action) {
  const i = n.actions.findIndex((a) => a.kind === action);
  assert(i >= 0);
  return n.children[i];
}
function take(n, opener, responder) {
  const stage = n.level;
  const parent = Array.from(rangesAt(n)[n.player]);
  const sizes = [];
  for (let cur = n; cur.parent; cur = cur.parent)
    if (cur.bet !== cur.parent.bet) sizes.unshift(cur.bet);
  if (n.actions.some((a) => a.kind === "raise"))
    sizes.push(step(n, "raise").bet);
  const [open, three, four] = sizes;
  const acts = n.actions.map((a) => (a.kind === "allin" ? "jam" : a.kind));
  add(
    {
      source: "solomon",
      table: "6max",
      stack: 100,
      stage,
      opener,
      responder,
      open,
      three,
      four,
    },
    parent,
    labels.map((_, i) => n.actions.map((_, j) => chance(n, j, i))),
    acts,
  );
}
for (let i = 0, n = B.root; i < 5; i++, n = step(n, "fold")) {
  take(n, seats[i], "BB");
  for (let j = i + 1, r = step(n, "raise"); j < 6; j++, r = step(r, "fold")) {
    take(r, seats[i], seats[j]);
    let facingThree = step(r, "raise");
    while (facingThree.player !== i) facingThree = step(facingThree, "fold");
    take(facingThree, seats[i], seats[j]);
    take(step(facingThree, "raise"), seats[i], seats[j]);
  }
}

// Ashen HU. Match each open and each non-jam three-bet individually.
// Do not convert a 3bb open into a 2.5bb open. Do not count other sizes as folds.
const manifest = JSON.parse(
  checked(
    "manifest.json",
    "a2caeb1ba9d20a970445dde102f85958d7ba330b6ffb3a8aef465ff0bddf1666",
  ),
);
for (const s of manifest.shards) {
  if (expanded) {
    if (s.ante_bb !== 0 && ![40, 100, 175].includes(s.stack_bb)) continue;
  } else if (
    s.ante_bb !== 0 ||
    ![20, 40, 60, 100, 150, 200].includes(s.stack_bb)
  )
    continue;
  const { config, infosets } = JSON.parse(checked(s.filename, s.sha256, true));
  assert.equal(config.stack_bb, s.stack_bb);
  assert.equal(config.ante_bb, s.ante_bb);
  const stack = s.stack_bb,
    common = {
      source: "ashen",
      ...(expanded && { ante: s.ante_bb }),
      table: "hu",
      stack,
      opener: "SB",
      responder: "BB",
    };
  const root = infosets["||p|"];
  const actionKinds = (node, action) =>
    node.actions.map((a) =>
      a === "fold"
        ? "fold"
        : a === "call"
          ? "call"
          : a === "all_in"
            ? "jam"
            : a === action
              ? "raise"
              : "other",
    );
  const prob = (node) => labels.map((l) => node.strategy[l]);
  // The pinned engine posts both antes into the player's contribution.
  // Decode the action actually offered; do not use the nominal menu (the
  // engine changes it on some ante shards). Convert to raise-to ex ante.
  for (const label of root.actions.filter((a) => a.startsWith("open_to_"))) {
    const opening = Number(label.slice(8));
    const open = opening / 100 - s.ante_bb;
    if (open < 2 || opening >= stack * 100) continue;
    assert(root.actions.includes(label));
    add(
      { ...common, stage: 0, open },
      full,
      prob(root),
      actionKinds(root, label),
    );
    const node = infosets["||p|b" + opening];
    for (const size of node.actions.filter((a) => a.startsWith("raise_to_"))) {
      const third = Number(size.slice(9));
      const three = third / 100 - s.ante_bb;
      if (three < 2 * open - 1 || third >= stack * 100) continue;
      add(
        { ...common, stage: 1, open, three },
        full,
        prob(node),
        actionKinds(node, size),
      );
      const facing = infosets["||p|b" + opening + "r" + third];
      const parent = prob(root).map((v) => v[root.actions.indexOf(label)]);
      for (const next of facing.actions.filter((a) =>
        a.startsWith("raise_to_"),
      )) {
        const fourth = Number(next.slice(9));
        const four = fourth / 100 - s.ante_bb;
        if (four < 2 * three - open || fourth >= stack * 100) continue;
        add(
          { ...common, stage: 2, open, three, four },
          parent,
          prob(facing),
          actionKinds(facing, next),
        );
      }
    }
  }
}
// GTOpen publishes only seat-averaged values. This is an aggregate shape
// check only, not an extra 36 independent position-specific decisions.
const g = checked(
  "reference.rs",
  "0e64245491dc46a6f7d0d5e23e13fbe4da933c5576e5317015ed2c2e1fe83b48",
).toString();
function score(field) {
  const body = g.split("pub const " + field + "_SCORE:")[1].split("];")[0];
  const map = new Map(
    [...body.matchAll(/([0-9.]+),\s*\/\/ ([2-9TJQKA]{2}[so]?)/g)].map((m) => [
      m[2],
      +m[1],
    ]),
  );
  assert.equal(map.size, 169);
  return labels.map((label) => map.get(label));
}
const meta = {
  source: "gtopen",
  table: "9max",
  stack: 100,
  opener: "average",
  responder: "average",
  open: 2.5,
  three: 7.5,
};
const calls = score("CALL"),
  raises = score("THREEBET");
add(
  { ...meta, stage: 0 },
  full,
  score("OPEN").map((x) => [1 - x, x]),
  ["fold", "raise"],
);
const aggregate = calls.map((x, i) => [
  Math.max(0, 1 - x - raises[i]),
  x,
  raises[i],
]);
for (const a of aggregate) {
  const sum = a[0] + a[1] + a[2];
  assert(Math.abs(sum - 1) <= 0.00011);
  if (sum > 1) {
    a[1] /= sum;
    a[2] /= sum;
  }
}
add({ ...meta, stage: 1 }, full, aggregate, ["fold", "call", "raise"]);
const groups = Object.groupBy(rows, (s) => s.source + "-" + s.stage);
console.log(
  Object.fromEntries(
    Object.entries(groups).map(([key, value]) => [key, value.length]),
  ),
);
for (const row of rows.filter(
  (s) => s.opener === "BTN" && s.responder === "BB" && s.stage === 1,
))
  console.log(
    row.source,
    row.open,
    row.three,
    mass(row.call),
    mass(row.raise),
    row.jam,
  );
writeFileSync(output, JSON.stringify({ rows, labels, counts }));
