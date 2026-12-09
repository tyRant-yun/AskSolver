import assert from "node:assert/strict";
import { test } from "node:test";
import {
  flopMetric,
  flopEqrOverall,
} from "../../src/modules/analysis/flop-report-metrics.ts";

test("report metrics distinguish zero, missing and non-reaching rows", () => {
  const rows = [
    { coverage: 0.1, value: 0 },
    { coverage: 0.3, value: null },
    { coverage: 0, value: null },
  ];
  const out = flopMetric(rows, (row) => row.value);
  assert.equal(out.average, null);
  assert.equal(out.total, 2);
  assert.equal(out.known, 1);
  assert.equal(out.knownMass, 0.1);
  assert.equal(flopMetric(rows.slice(0, 1), (row) => row.value).average, 0);
  assert.equal(flopMetric(rows.slice(2), (row) => row.value).average, null);
});
test("EQR is a ratio of weighted amounts, not a mean of board ratios", () => {
  const rows = [
    { coverage: 0.1, ev: 2, eq: 0.5, potBb: 4 },
    { coverage: 0.3, ev: 3, eq: 0.25, potBb: 12 },
  ];
  assert.equal(flopEqrOverall(rows), 1);
  const varied = [{ ...rows[0], ev: 1 }, ...rows.slice(1)];
  assert.ok(Math.abs(flopEqrOverall(varied)! - 1 / 1.1) < 1e-12);
  assert.equal(flopEqrOverall([{ ...rows[0], eq: 0 }]), null);
  assert.equal(flopEqrOverall([rows[0], { ...rows[1], eq: null }]), null);
});
