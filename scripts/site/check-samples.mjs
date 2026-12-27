// Runs on a clean checkout before npm ci. The complete input manifest, physical
// blocker accounting and unrounded aggregates are checked independently here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = new URL("../../site/samples/", import.meta.url);
const text = (name) =>
  readFileSync(new URL(name, directory), "utf8").replaceAll("\r\n", "\n");
export const catalog = JSON.parse(text("index.json"));
export const sampleFile = (id, key) => id + "-" + key + ".json";
export const sampleFiles = ["index.json", "pair.json"];
for (const [id, c] of Object.entries(catalog.cases)) {
  assert(["bb77", "river-lock"].includes(id));
  sampleFiles.push(id + ".input.json");
  for (const name of Object.keys(c.paths)) {
    assert(/^[a-z0-9-]+$/.test(name));
    sampleFiles.push(sampleFile(id, name));
  }
}
export function sample(name, digest) {
  assert(sampleFiles.includes(name));
  const bytes = text(name);
  if (digest)
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      digest,
      name,
    );
  return JSON.parse(bytes);
}
const close = (a, b, e = 1e-9) =>
  assert(
    Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < e,
    a + " != " + b,
  );
const sum = (x) => x.reduce((a, b) => a + b, 0);
const chance = (x) => assert(Number.isFinite(x) && x >= 0 && x <= 1);
function vector(v, n) {
  assert.equal(v.length, n);
  v.forEach(chance);
  close(sum(v), 1);
}
function profile(f, p, hands) {
  const n = f.actions.length;
  vector(p.frequencies, n);
  assert.equal(p.rows.length, 2);
  close(sum(p.ev), f.potBb, 2e-6);
  close(sum(p.eq), 1, 1e-7);
  for (const [side, rows] of p.rows.entries()) {
    const m = sum(rows.map((r) => r[2]));
    assert(m > 0);
    const seen = new Set();
    for (const r of rows) {
      const [combo, reach, joint, eq, ev, mix, values] = r;
      assert.equal(r.length, 7);
      assert(hands.has(combo) && !seen.has(combo), combo);
      seen.add(combo);
      if (f.board.some((c) => combo.includes(c))) assert.equal(reach, 0);
      chance(reach);
      const a = combo.slice(0, 2),
        b = combo.slice(2);
      const other = sum(
        p.rows[1 - side].map(([c, w]) =>
          c.includes(a) || c.includes(b) ? 0 : w,
        ),
      );
      close(joint, reach * other);
      if (joint === 0) {
        assert.deepEqual(r.slice(3), [null, null, null, null]);
        continue;
      }
      chance(eq);
      assert(Number.isFinite(ev));
      if (side !== f.actor) {
        assert.deepEqual([mix, values], [null, null]);
        continue;
      }
      vector(mix, n);
      assert.equal(values.length, n);
      assert(values.every(Number.isFinite));
      // Independent FP32 reads of EV and action values can differ by a few ULP.
      close(ev, sum(mix.map((x, i) => x * values[i])), 2e-5);
    }
    const weighted = (select) =>
      sum(rows.map((r) => (r[2] ? r[2] * select(r) : 0))) / m;
    close(
      p.eq[side],
      weighted((r) => r[3]),
    );
    close(
      p.ev[side],
      weighted((r) => r[4]),
    );
    if (side === f.actor)
      p.frequencies.forEach((x, i) =>
        close(
          x,
          weighted((r) => r[5][i]),
        ),
      );
  }
}
export function checkSamples() {
  const { hands, cases } = catalog;
  assert.deepEqual(Object.keys(cases).sort(), ["bb77", "river-lock"]);
  assert.equal(Object.keys(hands).length, 169);
  const combos = new Set(Object.values(hands).flat());
  assert.equal(combos.size, 1326);
  assert.equal(catalog.matrix.length, 169);
  assert.deepEqual([...catalog.matrix].sort(), Object.keys(hands).sort());
  let decisions = 0,
    reports = 0,
    rows = 0;
  for (const [id, c] of Object.entries(cases)) {
    const input = sample(id + ".input.json", c.planSha256);
    const frames = new Map();
    for (const [key, ref] of Object.entries(c.paths)) {
      const v = sample(sampleFile(id, key), ref.sha256);
      assert.equal(v.key, key);
      assert.equal(v.id, id);
      assert.equal(v.original.studyId, c.manifestSha256);
      assert.deepEqual(v.path, ref.path);
      assert.deepEqual(v.board, [
        ...input.board,
        ...v.path.filter((k) => typeof k === "string"),
      ]);
      assert.deepEqual(
        v.history.map((s) => s.index ?? s.card),
        v.path,
      );
      assert(!frames.has(v.path.join()));
      frames.set(v.path.join(), v);
      if (v.kind === "chance") {
        reports++;
        assert.equal(v.cards.length, 52 - v.board.length);
        assert.equal(
          new Set([...v.board, ...v.cards.map((c) => c.card)]).size,
          52,
        );
        close(sum(v.cards.map((c) => c.probability)), 1);
        for (const card of v.cards) {
          chance(card.probability);
          vector(card.frequencies, card.actions.length);
        }
        continue;
      }
      assert.equal(v.kind, "decision");
      decisions++;
      assert.deepEqual(
        [...v.order].sort(),
        v.actions.map((_, i) => i),
      );
      for (const [i, label] of v.actions.entries()) {
        if (label.includes("-to:"))
          close(Number(label.split(":")[1]), 100 * v.moves[i].toBb);
        if (label === "call") close(v.callCostBb, v.moves[i].addedBb);
      }
      if (c.lock) assert.equal(v.locked.studyId, c.lock.studyId);
      for (const p of [v.original, v.locked].filter(Boolean)) {
        rows += p.rows[0].length + p.rows[1].length;
        profile(v, p, combos);
      }
      for (const s of v.breakdown ?? []) {
        close(sum(s.parts.map((r) => r.probability)), 1);
        close(sum(s.parts.map((r) => r.ev)), s.totalEv);
        close(s.nodeEv, s.totalEv, 1e-6);
        const ev = s.combo
          ? v.original.rows[v.actor].find((r) => r[0] === s.combo)[4]
          : v.original.ev[v.actor];
        close(s.nodeEv, ev);
      }
    }
    for (const f of frames.values()) {
      if (!f.path.length) continue;
      const parent = frames.get(f.path.slice(0, -1).join()),
        step = f.path.at(-1);
      assert(parent, "Orphan " + f.key);
      let p;
      if (typeof step === "number") {
        assert.equal(f.history.at(-1).action, parent.actions[step]);
        close(f.potBb, parent.potBb + parent.moves[step].addedBb);
        p = parent.original.frequencies[step];
      } else {
        const card = parent.cards.find((x) => x.card === step);
        assert.deepEqual(card.actions, f.actions);
        card.frequencies.forEach((x, i) => close(x, f.original.frequencies[i]));
        p = card.probability;
      }
      close(f.original.absoluteReach, parent.original.absoluteReach * p, 1e-7);
    }
  }
  const river = cases["river-lock"];
  const pair = sample("pair.json", river.pairHash);
  assert.equal(pair.referenceStudyId, river.manifestSha256);
  assert.equal(pair.plan.paired.policySha256, river.policySha256);
  assert(pair.bothMet && pair.units === "centered-bb");
  const [root, ip] = pair.views;
  assert.deepEqual(root.path, []);
  assert.deepEqual(ip.path, [1]);
  assert.equal(Object.keys(pair.plan.rule.rows).length, 9);
  for (const [combo, row] of Object.entries(pair.plan.rule.rows)) {
    assert.deepEqual(row, { fold: 1 });
    const r = ip.locked.rows.find(
      (x) => x[0].includes(combo.slice(0, 2)) && x[0].includes(combo.slice(2)),
    );
    assert(hands.AJo.includes(r[0]));
    assert.deepEqual(r[5], [1, 0, 0]);
  }
  close(pair.deltaBb, root.locked.evBb[0] - root.baseline.evBb[0]);
  assert(
    pair.deltaBoundsBb[0] <= pair.deltaBb &&
      pair.deltaBoundsBb[1] >= pair.deltaBb,
  );
  return { decisions, reports, rows, files: sampleFiles.length };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  console.log(checkSamples());
