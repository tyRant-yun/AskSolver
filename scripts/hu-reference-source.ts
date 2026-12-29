/** Offline reader for two immutable, public, MIT-licensed HU blueprints.
 * No remote access, user archives, hand charts or code execution.
 * Input and license pins: docs/design/hu-reference-audit.md
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { compatiblePairs, labels, ordered } from "./hu-physical-equity.ts";

export const origin = "f78f1b2bc338dd8cbb5226ecb8398bbdb3635676";
export const manifestPin =
  "a2caeb1ba9d20a970445dde102f85958d7ba330b6ffb3a8aef465ff0bddf1666";
export const equityPin =
  "f5c9aabff6a6ff5a5be639b2a99749882d775e784a5cc566e50d7117239af544";
export const licensePin =
  "5eb65665809f5f7449c5e347207c7a87fb869a390e63d5e2fa6fd815f6510aa2";
export const compressedPins = {
  20: "449feb7271b816b1ce2158c76f593aa280129ab846e0b610a7a894ab69b3f988",
  100: "f2d2271128fd084ac17a5a2b0329ede965d94c1150000374f8387b30531ee9d1",
};
export type Depth = keyof typeof compressedPins;
export type Move = number | "fold" | "check" | "call" | "limp" | "jam";
export type PublicNode = {
  history: string;
  actor: 0 | 1;
  paid: [number, number];
  actions: Move[];
  policy: number[][];
  children: (PublicNode | undefined)[];
};
export function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}
function pinned(base: string, name: string, sha: string) {
  const bytes = readFileSync(join(base, name));
  assert.equal(digest(bytes), sha, "wrong bytes: " + name);
  return bytes;
}
export function readSource(base: string, depth: Depth) {
  const manifest = JSON.parse(
    pinned(base, "manifest.json", manifestPin).toString(),
  );
  const license = pinned(base, "LICENSE", licensePin).toString();
  const row = manifest.shards.find(
    (x: { stack_bb: number; ante_bb: number }) =>
      x.stack_bb === depth && x.ante_bb === 0,
  );
  assert.equal(
    row.filename,
    "preflop_169class_" + depth + "bb_anteNone.json.gz",
  );
  const compressed = pinned(base, row.filename, compressedPins[depth]);
  assert.equal(row.file_size_bytes, compressed.length);
  const bytes = gunzipSync(compressed, { maxOutputLength: 3 * 1024 * 1024 });
  assert.equal(digest(bytes), row.sha256);
  const source = JSON.parse(bytes.toString());
  assert.equal(source.schema_version, "v1.0");
  assert.deepEqual(source.config, {
    stack_bb: depth,
    ante_bb: 0,
    iterations: 25000,
    alpha: 1.5,
    beta: 0,
    gamma: 2,
    preflop_open_sizes_bb: [2, 3, 4, 5],
    preflop_reraise_multipliers: [2, 3, 4, 5],
    preflop_raise_cap: 4,
    small_blind_bb: 0.5,
  });
  assert.equal(source.convergence.final_exploitability_bb100, null);
  const tree = parseTree(source.infosets, depth);
  return { tree, license, sha256: row.sha256 as string, depth };
}

type RawNode = { actions: string[]; strategy: Record<string, number[]> };
// Independently regenerate every prefix and menu, including the BB option after
// a limp. The cap counts the BB as the first wager. A capped 4-bet therefore
// does NOT face a 5-bet. A jam is a distinct action, never a sized raise.
export function parseTree(
  infosets: Record<string, RawNode>,
  depth: Depth,
): PublicNode {
  const seen = new Set<string>();
  function visit(
    history: string,
    actor: 0 | 1,
    paid: [number, number],
    raises: number,
    last: number,
  ): PublicNode {
    assert(!seen.has(history));
    seen.add(history);
    const key = "||p|" + history,
      raw = infosets[key],
      to = paid[1 - actor];
    assert(raw, "absent node " + key);
    const actions: Move[] =
      history === "c" ? ["check"] : ["fold", history ? "call" : "limp"];
    const opening = raises === 0;
    if (raises < 3 && to < depth) {
      const sizes = [2, 3, 4, 5].map((m) => (opening ? m : to + m * last));
      actions.push(...sizes.filter((v) => v < depth), "jam");
    }
    const expected = actions.map((a) =>
      typeof a === "number"
        ? (opening ? "open_to_" : "raise_to_") + 100 * a
        : a === "jam"
          ? "all_in"
          : a === "limp"
            ? "call"
            : a,
    );
    assert.deepEqual(raw.actions, expected, "different menu at " + key);
    assert.equal(Object.keys(raw.strategy).length, 169);
    const policy = labels.map((h) => {
      const p = raw.strategy[h];
      assert(p && p.length === actions.length, "bad strategy row " + h);
      assert(p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
      assert(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
      return p;
    });
    const children = actions.map((move) => {
      if (move === "limp") return visit("c", 1, [1, 1], 0, 1);
      if (typeof move !== "number" && move !== "jam") return undefined;
      const wager = move === "jam" ? depth : move;
      assert(
        wager > to && wager <= depth && (wager === depth || wager - to >= last),
      );
      const next: [number, number] = [...paid];
      next[actor] = wager;
      return visit(
        history + (move === "jam" ? "A" : (opening ? "b" : "r") + 100 * wager),
        actor === 0 ? 1 : 0,
        next,
        raises + 1,
        wager - to,
      );
    });
    return { history, actor, paid, actions, policy, children };
  }
  const tree = visit("", 0, [0.5, 1], 0, 1);
  assert.equal(seen.size, Object.keys(infosets).length);
  assert.equal(seen.size, depth === 100 ? 206 : 100);
  return tree;
}

// This is a reader for the pinned, single-entry NPZ only. Do not unzip user
// files. The class index is pairs, then all suited, then all offsuit.
function readTable(base: string) {
  const zip = pinned(base, "preflop_equity_169x169.npz", equityPin);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt16LE(8), 8);
  const name = zip.readUInt16LE(26),
    offset = 30 + name + zip.readUInt16LE(28);
  assert.equal(zip.toString("utf8", 30, 30 + name), "equity.npy");
  const matrix = inflateRawSync(
    zip.subarray(offset, offset + zip.readUInt32LE(18)),
    { maxOutputLength: 700000 },
  );
  const start = 10 + matrix.readUInt16LE(8);
  assert.match(
    matrix.toString("ascii", 10, start),
    /'descr': '<f8', 'fortran_order': False, 'shape': \(169, 169, 3\)/,
  );
  assert.equal(matrix.length - start, 8 * 169 * 169 * 3);
  return (i: number, j: number, s: number) =>
    matrix.readDoubleLE(start + 8 * ((i * 169 + j) * 3 + s));
}
export const DEALS = 1326 * 1225;
export function matchups(base: string) {
  const read = readTable(base),
    counts: number[] = [],
    equity: number[] = [];
  let fallback = 0,
    maxSwapped = 0,
    mostAsymmetric = "";
  for (let i = 0; i < 169; i++) {
    for (let j = 0; j < 169; j++) {
      const pairs = compatiblePairs(i, j);
      let sum = 0;
      for (const [a, b, c, d] of pairs) {
        const mask =
          ((1 << (a & 3)) | (1 << (b & 3))) & ((1 << (c & 3)) | (1 << (d & 3)));
        const shared = !mask ? 0 : mask & (mask - 1) ? 2 : 1;
        let p = read(i, j, shared);
        if (Number.isNaN(p)) {
          fallback++;
          p = read(i, j, 0);
        }
        assert(p >= 0 && p <= 1);
        sum += p;
      }
      assert(pairs.length > 0);
      counts.push(pairs.length);
      equity.push(sum / pairs.length);
    }
    assert.equal(
      counts.slice(169 * i).reduce((a, b) => a + b, 0),
      ordered[i].combos.length * 1225,
    );
  }
  for (let i = 0; i < 169; i++)
    for (let j = 0; j < 169; j++) {
      const a = 169 * i + j,
        b = 169 * j + i;
      assert.equal(counts[a], counts[b]);
      const gap = Math.abs(equity[a] + equity[b] - 1);
      if (gap > maxSwapped) {
        maxSwapped = gap;
        mostAsymmetric = labels[i] + "/" + labels[j];
      }
    }
  return { counts, equity, fallback, maxSwapped, mostAsymmetric };
}
