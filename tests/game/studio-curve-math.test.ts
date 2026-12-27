import test from "node:test";
import assert from "node:assert/strict";
import {
  curveExp,
  curveLog,
} from "../../src/modules/analysis/studio-curve-math.ts";
import { defaultPreset } from "../../src/modules/analysis/studio-presets.ts";
import {
  saveWorkspace,
  openWorkspace,
} from "../../src/modules/analysis/studio-workspace.ts";
import { buildStep } from "../../src/modules/analysis/studio-scene.ts";

test("portable curve math retains double precision across clipped logistic and custom log-odds inputs", () => {
  let expError = 0,
    logError = 0,
    last = -1;
  for (let i = 0; i <= 65536; i++) {
    const x = i / 1024 - 64;
    const actual = curveExp(x);
    assert(actual > last);
    last = actual;
    expError = Math.max(expError, Math.abs(actual - Math.exp(x)) / Math.exp(x));
    const y = 2 ** (i / 1024 - 32);
    if (y !== 1)
      logError = Math.max(
        logError,
        Math.abs((curveLog(y) - Math.log(y)) / Math.log(y)),
      );
  }
  assert.equal(curveExp(0), 1);
  assert.equal(curveLog(1), 0);
  assert.equal(curveLog(1 + Number.EPSILON), Math.log(1 + Number.EPSILON));
  assert(expError <= 3 * Number.EPSILON, "exp relative error: " + expError);
  assert(logError <= 3 * Number.EPSILON, "log relative error: " + logError);
  assert.throws(() => curveLog(0));
  assert.throws(() => curveLog(Infinity));
  assert.throws(() => curveExp(1));
  assert.throws(() => curveExp(NaN));
});
test("portable recipe identity is explicit and legacy recipes still replay with native curves", async () => {
  const f = defaultPreset();
  assert.equal(f.curveMath, "binary64/1");
  const modern = await saveWorkspace(buildStep(f), "Test");
  const initial = { ...f };
  delete initial.curveMath;
  const old = await saveWorkspace(buildStep(initial), "Test");
  assert.notEqual(old.identity, modern.identity);
  const legacy = await openWorkspace(JSON.stringify(old));
  assert.deepEqual(legacy.form, initial);
  assert.deepEqual(legacy.snapshot, old.snapshot);
  const mismatch = structuredClone(modern);
  mismatch.snapshot.oop.AsAh += 1e-12;
  await assert.rejects(
    openWorkspace(JSON.stringify(mismatch)),
    /range-workspace-modified/,
  );
});
