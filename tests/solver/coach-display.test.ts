import assert from "node:assert/strict";
import test from "node:test";
import {
  resultEv,
  resultFrequency,
} from "../../src/modules/analysis/coach-display.ts";
test("preserve both tails of an action mix and show certain actions only when exact", () => {
  const strategy = 0.0000113378667;
  assert.equal(resultFrequency(strategy, 1), "0.00113%");
  assert.equal(resultFrequency(1 - strategy, 1), "99.99887%");
  assert.notEqual(resultFrequency(1 - 1e-13), "100%");
  assert.equal(resultFrequency(1, 1), "100.0%");
  assert.equal(resultFrequency(0), "0%");
  assert.equal(resultFrequency(null), "—");
});
test("preserve a small signed EV as evidence without grading it", () => {
  assert.equal(resultEv(-0.0002, undefined, " bb"), "-0.0002 bb");
  assert.equal(resultEv(0, undefined, " bb"), "0 bb");
  assert.equal(resultEv(0.007, undefined, " bb"), "0.007 bb");
  assert.equal(resultEv(null, undefined, " bb"), "—");
});
