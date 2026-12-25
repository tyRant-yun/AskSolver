import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readFileSync,
  mkdtempSync,
  copyFileSync,
  appendFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { PolicyArchiveReader, policyImportSourceQuality } from "../../runtime/engines/policy-archive-reader.ts";
import { StudyReader } from "../../runtime/engines/offline-study-reader.ts";

const hostRoot = process.env.POLICY_QA_CORE;
const fixtureRoot = process.env.POLICY_QA_FILES;
const available = !!hostRoot && !!fixtureRoot && !!process.env.POLICY_QA_PYTHON;
const host = {
  python: process.env.POLICY_QA_PYTHON!,
  evaluationRoot: hostRoot!,
  compact: true as const,
};
function entry(path: string, receipt: string) {
  const info = JSON.parse(readFileSync(join(fixtureRoot!, receipt), "utf8"));
  return {
    archive: join(fixtureRoot!, path),
    manifestSha256: info.manifestSha256,
    label: path,
  };
}

test(
  "explicit policy archive adapter separates strategy, values, producer basis and cancellation",
  { skip: !available },
  async (tc) => {
    const cpu = entry("small-policy-v2.rls", "lazy-receipt-v2.json");
    const old = entry("small-full.rls", "full-receipt.json");
    const start = performance.now();
    const reader = await PolicyArchiveReader.open(host, cpu);
    tc.after(() => reader.close());
    assert.equal(reader.meta.sourceKind, "cpu-physical-average/2");
    assert.equal(reader.meta.qualityBasis, "training-source");
    const rootTime = performance.now() - start;
    const p: [number, number, string, number, number, string] = [
      0,
      0,
      "Ac",
      0,
      0,
      "8c",
    ];
    const strategy = await reader.range(p, 0);
    assert.equal(strategy.node.valueStatus, "deferred");
    assert.deepEqual(strategy.node.ev, [null, null]);
    assert.ok(
      strategy.rows.some(
        (r) => r.jointMass > 0 && r.strategy !== null && r.actionEv === null,
      ),
    );
    const chance = await reader.chance([0, 0, "Ac", 0, 0]);
    assert.equal(chance.cards.length, 48);
    assert.ok(chance.cards.every((c) => c.ev.every((v) => v === null)));
    const [a, b] = await Promise.all([
      reader.metricRange(p, 0),
      reader.metricRange(p, 0),
    ]);
    assert.deepEqual(a, b);
    assert.equal(a.node.valueStatus, "ready");
    assert.ok(a.rows.some((r) => r.actionEv?.length));
    assert.equal((await reader.metricRange(p, 1)).evaluation.cacheHit, true);
    const full = new StudyReader(host, old);
    tc.after(() => full.close());
    await full.start();
    const r = await full.request(
      (await import("../../contracts/solver/offline-study.ts")).studyRange,
      { op: "range", path: p, seat: 0 },
    );
    for (const [x, y] of a.rows.map((row, i) => [row, r.rows[i]])) {
      assert.equal(x.combo, y.combo);
      assert.equal(x.reach, y.reach);
      assert.deepEqual(x.strategy, y.strategy);
      for (const k of ["ev", "eq"] as const) assert.equal(x[k], y[k]);
      assert.deepEqual(x.actionEv, y.actionEv);
    }
    const abort = new AbortController();
    const cancelled = reader.metricRange([], 0, abort.signal);
    const timed = performance.now();
    const navigation = await reader.range([0, 0, "Ac"], 0);
    assert.equal(navigation.node.valueStatus, "deferred");
    const navigationTime = performance.now() - timed;
    abort.abort();
    await assert.rejects(cancelled, /abort|cancel/i);
    const after = await reader.metricRange(p, 0);
    assert.equal(after.node.valueStatus, "ready");
    assert.equal((await reader.node([])).valueStatus, "deferred");
    const dupe = mkdtempSync(join(tmpdir(), "policy-archive-test-"));
    tc.after(() => rmSync(dupe, { recursive: true, force: true }));
    const archive = join(dupe, "policy.rls");
    copyFileSync(cpu.archive, archive);
    const stale = await PolicyArchiveReader.open(host, { ...cpu, archive });
    await stale.range([], 0);
    appendFileSync(archive, "x");
    await assert.rejects(stale.range([], 0), /changed/);
    await stale.close();
    // Historical reader never silently interprets deferred values as archived EV.
    const historical = new StudyReader(host, cpu);
    await assert.rejects(historical.start(), /layout|reader/i);
    await historical.close();
    console.log(
      JSON.stringify({
        rootTimeMs: rootTime,
        navigationWhileMetricsMs: navigationTime,
        archive: cpu.manifestSha256,
        cacheHit: true,
      }),
    );
  },
);

test(
  "authenticated GPU strategy and lazy metrics through the same Product adapter",
  { skip: !available },
  async (tc) => {
    const gpu = entry("gpu-fixture.rls", "gpu-fixture-receipt.json");
    const reader = await PolicyArchiveReader.open(host, gpu);
    tc.after(() => reader.close());
    assert.equal(reader.meta.sourceKind, "resident-policy/1");
    assert.equal(reader.meta.qualityBasis, "gpu-checkpoint-not-evaluated");
    assert.equal(reader.meta.sourceQuality.quality, "not-evaluated");
    const path = [0, 0, "2d", 0, 0, "2h"];
    const strategy = await reader.range(path, 0);
    const metrics = await reader.metricRange(path, 0);
    assert.equal(metrics.node.valueStatus, "ready");
    assert.equal(metrics.node.absoluteReach, strategy.node.absoluteReach);
    assert.deepEqual(
      metrics.rows.map((x) => x.strategy),
      strategy.rows.map((x) => x.strategy),
    );
    assert.ok(metrics.evaluation.evaluatorSha256);
  },
);

test("policy imports preserve CPU stop reasons but never elevate GPU checkpoint metadata to assessed quality",async()=>{
  const {workbenchQuality}=await import("../../contracts/study-quality.ts");
  const claims={scoreSource:"training" as const,halfCbb:79,targetCbb:0.5,targetMet:false,stop:"rounds",rounds:100};
  assert.deepEqual(workbenchQuality({pot:500,...policyImportSourceQuality("cpu-physical-average/2",claims)},5),{
    state:"unmet",actualPct:15.8,targetPct:0.1,basis:"training",stop:"rounds",
  });
  const checkpoint={...claims,quality:"not-evaluated" as const,checkpointHalfPct:0.2};
  assert.deepEqual(policyImportSourceQuality("resident-policy/1",checkpoint),{source:"GPU",rounds:100});
  assert.deepEqual(workbenchQuality({pot:500,...policyImportSourceQuality("resident-policy/1",checkpoint)},5),{state:"unknown"});
});
