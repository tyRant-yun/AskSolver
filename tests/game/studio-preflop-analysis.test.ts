import assert from "node:assert/strict";
import test from "node:test";
import { allCombos } from "../../src/modules/study/domain.ts";
import {
  samplePreflop,
  describeStructure,
} from "../../src/modules/analysis/studio-preflop-analysis.ts";

test("preflop sampling conditions on compatible physical pairs and marks its standard error", () => {
  const pair = {
    oop: { AsAh: 10000, AsAd: 5000 },
    ip: { KsKh: 10000, AsAc: 10000 },
  };
  const r = samplePreflop(pair);
  assert.equal(r.method, "sampled-showdown");
  assert.equal(r.samples, 49152);
  assert.equal(r.jointMass, 1.5);
  assert.ok(r.oop.equity > 0.8 && r.oop.equity < 0.84);
  assert.ok(r.standardError > 0 && r.standardError < 0.0023);
  assert.ok(Math.abs(r.oop.equity + r.ip.equity - 1) < 1e-12);
  assert.deepEqual(r, samplePreflop(pair));
  const sparse = samplePreflop({
    oop: { AsAh: 10000 },
    ip: { AsAd: 10000, KsKh: 1e-15 },
  });
  assert.ok(sparse.oop.equity > 0.8 && sparse.oop.equity < 0.84);
  assert.throws(
    () => samplePreflop({ oop: { AsAh: 1 }, ip: { AsAd: 1 } }),
    /range-analysis-incompatible/,
  );
});

test("structure gives independent type shares and live mass before removal by the opponent", () => {
  const full = Object.fromEntries(allCombos.map((c) => [c, 10000]));
  const s = describeStructure(full, []);
  assert.equal(s.live, 1326);
  assert.equal(s.pairs, 78);
  assert.equal(s.suited, 312);
  assert.equal(s.offsuit, 936);
  assert.equal(s.high, 190);
  const live = describeStructure(
    { AsAh: 10000, AsKs: 2500, AdKh: 1000, "9s8s": 17 },
    ["Ah", "9s", "2c"],
  );
  assert.equal(live.raw, 1.3517);
  assert.equal(live.live, 0.35);
  assert.equal(live.high, 0.35);
  assert.equal(live.suited, 0.25);
  assert.equal(live.pairs, 0);
  assert.equal(live.offsuit, 0.1);
});
