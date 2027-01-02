// Read-only cross-check of the two public projections; no model, solver or archive writes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? fileURLToPath(new URL("../../tests/solver/fixtures/public-05/", import.meta.url));
const data = async name => JSON.parse(await readFile(resolve(base, name + ".json"), "utf8"));
const [flop, lock, faced] = await Promise.all(["bb77-root", "river-lock-root", "river-lock-bet"].map(data));
assert.deepEqual(flop.actions, ["check","bet-to:563","bet-to:1688"]);
assert.deepEqual(flop.board, ["Qs","8h","4d"]);
const row = (a,b) => {
  const match = flop.original.rows[flop.actor].filter(r => [a+b,b+a].includes(r[0]));
  assert.equal(match.length,1,"Expected one physical combo");
  return match[0];
};
const pct = (x,d=3) => (100*x).toFixed(d);
const seven = row("7s","7h");
assert.equal(pct(flop.original.frequencies[1],2), "40.17");
assert.equal(pct(seven[5][1],2), "92.42");
assert.equal(pct(row("7s","7d")[5][1],2), "77.11");
assert.equal((seven[6][1]-seven[6][2]).toFixed(5), "0.00481");
const idx=lock.actions.indexOf("bet-to:1500"), fold=faced.actions.indexOf("fold");
assert.ok(idx>=0 && fold>=0);
assert.deepEqual(faced.path,[idx]);
assert.equal(pct(lock.original.frequencies[idx]),"22.482");
assert.equal(pct(lock.locked.frequencies[idx]),"52.012");
assert.equal(pct(faced.original.frequencies[fold]),"45.433");
assert.equal(pct(faced.locked.frequencies[fold]),"53.529");
console.log("Verified both public projections: range, suited variants, EV gap and matched river lock.");
