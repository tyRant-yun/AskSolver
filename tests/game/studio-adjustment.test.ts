import assert from "node:assert/strict";
import { test } from "node:test";
import {
  prepareCallFit,
  prepareTuning,
} from "../../src/modules/analysis/studio-adjustment.ts";
import {
  blankStudio,
  coverage,
  type Pair,
} from "../../src/modules/analysis/studio-session.ts";
import {
  capacity,
  editSlot,
  validateRanges,
} from "../../src/modules/analysis/studio-line.ts";

test("micro adjustments spend mixed weights before admitting or dropping pure hands", () => {
  const max = { AsAh: 8000, AdAc: 5000, KsKh: 9000 };
  const source = { AsAh: 8000, AdAc: 1000 };
  const tune = prepareTuning(source, max);
  assert.deepEqual(tune(coverage(source)), source);
  assert.deepEqual(tune(0), {});
  assert.deepEqual(tune(100), max);
  for (const desired of [8500, 11000]) {
    const w = tune(desired / 132600);
    assert.equal(w.AsAh, 8000);
    assert.equal(w.KsKh, undefined);
    assert.ok(Math.abs(w.AdAc - (desired - 8000)) < 1e-8);
  }
  assert.deepEqual(prepareTuning(source, { AsAh: 1200 })(100), { AsAh: 1200 });
  assert.throws(() => tune(NaN));
});

function sample(pair: Pair) {
  const d = blankStudio(pair);
  d.reference = "sample";
  d.slot = "call";
  d.ranges = {
    open: { AsAh: 9000 },
    call: { KdKc: 8000 },
    three: { KdKc: 2000, KsKh: 7000 },
    defend: { AsAh: 3000 },
    four: { AsAh: 4000 },
    last: { KsKh: 4000 },
  };
  return d;
}
test("call fit excludes all lines sharing the opener, preserves sibling reservations and suit limits", () => {
  const line = sample(["CO", "BB"]);
  const peers = [
    sample(["UTG", "BB"]),
    sample(["HJ", "BB"]),
    sample(["BTN", "BB"]),
  ];
  const extra = sample(["CO", "BTN"]);
  extra.ranges.call = { AdAc: 10000 };
  const fit = prepareCallFit([line, ...peers, extra], line)!;
  assert.equal(fit.samples, 3);
  const r = line.ranges;
  const max = capacity(r, "call");
  const w = fit.allocate(max, 100 / 1326);
  assert.ok(Math.abs(coverage(w) - 100 / 1326) < 1e-10);
  assert.ok(Math.abs(w.KdKc / w.KsKh - 8000 / 3000) < 1e-10);
  assert.deepEqual(
    prepareCallFit([line, ...peers], line)?.allocate(max, 100 / 1326),
    w,
  );
  const next = validateRanges(editSlot(r, "call", w));
  assert.deepEqual(next.three, r.three);
  assert.deepEqual(fit.allocate(max, 0), {});
  assert.deepEqual(fit.allocate(max, 100), max);
  assert.deepEqual(fit.allocate({}, 50), {});
  assert.throws(() => fit.allocate(max, 101));
});
test("a different scheme, position, sizing, incomplete samples or duplicate pair cannot silently seed a fit", () => {
  const line = sample(["CO", "BB"]);
  const pack = [
    line,
    sample(["HJ", "BB"]),
    sample(["BTN", "BB"]),
    sample(["UTG", "BB"]),
  ];
  for (const slot of ["open", "three", "four"] as const)
    assert.equal(prepareCallFit(pack, { ...line, slot }), undefined);
  assert.equal(prepareCallFit(pack, blankStudio()), undefined);
  assert.equal(prepareCallFit(pack, sample(["CO", "BTN"])), undefined);
  assert.equal(
    prepareCallFit(pack, { ...line, sizes: { ...line.sizes, three: "9" } }),
    undefined,
  );
  assert.equal(prepareCallFit([...pack, pack[1]], line), undefined);
  pack[1].reference = "another";
  assert.equal(prepareCallFit(pack, line), undefined);
  pack[1].reference = "sample";
  pack[1].ranges.four = {};
  assert.equal(prepareCallFit(pack, line), undefined);
});
