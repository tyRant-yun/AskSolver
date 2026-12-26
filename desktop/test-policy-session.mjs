// Invoked only by rehearse-policy-sessions in a fresh process and scratch profile.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { once } from "node:events";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startRuntime } from "../runtime/server.ts";
import { managedStudies } from "../runtime/analysis/managed-studies.ts";
import { PolicyArchiveReader } from "../runtime/engines/policy-archive-reader.ts";
import { authenticatePolicyImport } from "../runtime/engines/policy-publication.ts";
import { verifyStorageTargetBinding } from "../runtime/engines/storage-target-binding.ts";
import { StudyReader } from "../runtime/engines/offline-study-reader.ts";
import { studyDigest, studyMeta, studyRange } from "../contracts/solver/offline-study.ts";

const phase = process.argv[2];
const json = file => JSON.parse(readFileSync(file, "utf8"));
const { directory, compact, fixtures, wide } = json(join(import.meta.dirname, "session.json"));
const python = join(compact.root, "compact/python/python.exe");
const host = { python, evaluationRoot: join(compact.root, "compact/solver"), compact: true };
const [cpu, gpu] = fixtures.map((dir, i) => {
  const p = json(join(dir, "policy.json"));
  const source = p.frozenSource;
  assert.equal(source.backend, ["cpu", "gpu"][i]);
  const street = ["flop", "turn", "river"][p.provenance.sourceBoard.length - 3];
  const target = verifyStorageTargetBinding(p.targetIntent, source, p.targetWitness, street, p.logicalPolicyBytesConsumed);
  assert.equal(target.physicalPolicySha256, p.physicalPolicySha256);
  return { dir, id: p.manifestSha256, source, target, file: join(dir, "policy.rls") };
});
assert.notEqual(cpu.id, gpu.id);
if (phase === "interrupt") {
  const book = managedStudies(directory, { checkpoint(step) {
    if (step === "after-archive") {
      writeFileSync("checkpoint", step, { flush: true });
      process.kill(process.pid, "SIGKILL");
    }
  } });
  const id = randomUUID(), file = join(book.library, id + ".rls");
  copyFileSync(cpu.file, file);
  const { receipt, identity } = await authenticatePolicyImport(host, file, cpu.id);
  book.publishGpu(id, { ...receipt, jobId: id }, "CPU", identity);
  assert.fail("Expected the publication checkpoint");
}

const result = { phase, ms: {} };
const now = () => performance.now();
async function timed(key, run) {
  const start = now();
  const value = await run();
  result.ms[key] = +(now() - start).toFixed(2);
  return value;
}

// Observe real child process lifetimes, including the independent strategy reader.
const workers = new Set();
let hybrids = 0;
channel("child_process").subscribe(({ process: child }) => {
  child.once("spawn", () => {
    if (child.spawnfile !== python) return;
    workers.add(child);
    if (child.spawnargs.includes("hybrid")) hybrids++;
    child.once("close", () => workers.delete(child));
  });
});

if (phase === "wide") {
  // Historical synthetic fixtures predate native frozen-source receipts.
  const receipt = json(join(wide, "freeze-receipt.json"));
  const entry = { archive: join(wide, "policy.rls"), manifestSha256: receipt.manifestSha256, label: "wide" };
  const reader = await timed("open", () => PolicyArchiveReader.open({ ...host, evaluationProtocol: "fixed-policy-hybrid/1" }, entry));
  try {
    const { provenance, gameId } = reader.meta;
    assert.equal(gameId, receipt.gameId);
    assert.equal(provenance.policySha256, receipt.provenance.policySha256);
    assert.equal(provenance.nodes, receipt.provenance.nodes);
    const first = await timed("firstStrategy", () => reader.range([], 0));
    assert.equal(first.node.valueStatus, "deferred");
    const eq = await timed("equity", () => reader.equityRange([], 0));
    assert.equal(eq.evaluation.archiveSha256, entry.manifestSha256);
    await timed("verify", () => reader.verify());
    Object.assign(result, { archive: entry.manifestSha256, nodes: provenance.nodes, policy: provenance.policySha256,
      producer: provenance.frozenSource?.sourceCommit ?? null, rows: first.rows.length, equity: eq.node.eq });
  } finally { await reader.close(); }
} else {
  await exerciseRuntime();
}
result.workersAfterExit = workers.size;
assert.equal(workers.size, 0);
writeFileSync(phase + ".json", JSON.stringify(result));

async function exerciseRuntime() {
  const rt = await timed("startRuntime", async () => {
    const runtime = startRuntime({ directory, workspaceId: "policy-stage", compact, port: 0 });
    await once(runtime.server, "listening");
    return runtime;
  });
  const base = "http://127.0.0.1:" + rt.server.address().port;
  let token;
  async function request(path, body, signal) {
    const res = await fetch(base + "/api/" + path, {
      signal, ...(body ? { method: "POST", headers: { "x-riverline-session": token, "Content-Type":
        Buffer.isBuffer(body) ? "application/octet-stream" : "application/json" },
        body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {}),
    });
    const data = await res.json();
    assert.equal(res.status, 200, path + " " + JSON.stringify(data).slice(0, 300));
    return data;
  }
  const command = (action, fields) => request("compact", { action, ...fields });
  async function root(sample, action) {
    const state = await request("analysis/policy-evaluation", { studyId: sample.id, action });
    assert.equal(state.archiveSha256, sample.id);
    return state;
  }
  async function view(sample, seat = 0, lane, signal) {
    const q = new URLSearchParams({ profile: "solutions", board: "study-" + sample.id, player: String(seat), path: "" });
    if (lane) q.set(lane, "1");
    const v = await request("analysis/offline-turn?" + q, undefined, signal);
    const s = v.study;
    assert.equal(v.identity, sample.id);
    assert.equal(s.gameId, sample.source.gameId);
    assert.deepEqual(s.provenance.frozenSource, sample.source);
    assert.equal(s.provenance.policySha256, sample.target.physicalPolicySha256);
    assert.equal(s.provenance.frozenSourceSha256, sample.target.frozenSourceSha256);
    assert.equal(s.policyEvaluationProtocol, "fixed-policy-hybrid/1");
    assert.equal(s.valueStatus, lane === "values" ? "ready" : lane === "equity" ? "equity-ready" : "deferred");
    if (lane) assert.equal(s.evaluation.archiveSha256, sample.id);
    if (!lane) assert.deepEqual(s.equity, [null, null]);
    if (lane !== "values") assert.deepEqual(s.evBb, [null, null]);
    return v;
  }

  async function recover() {
    const pending = await command("publication-recovery");
    assert.equal(pending.manifestSha256, cpu.id);
    assert.equal(pending.blocked, false);
    const ack = await timed("recover", () => command("recover-publication", { id: pending.id, manifestSha256: cpu.id }));
    assert.equal(ack.study, cpu.id);
    await timed("importGpuArchive", () => request("compact/import?name=GPU&digest=" + gpu.id, readFileSync(gpu.file)));
  }
  async function verifyCatalog() {
    assert.equal(await command("publication-recovery"), null);
    const { entries } = await command("list");
    assert.equal(entries.length, 2);
    for (const sample of [cpu, gpu]) {
      assert.ok(entries.some(e => e.available && e.receipt.manifestSha256 === sample.id));
      const archive = managedStudies(directory).find(sample.id).archive;
      assert.deepEqual(readFileSync(archive), readFileSync(sample.file));
    }
    result.catalogEntries = entries.length;
  }

  // Compare projected Product rows against the independent stored Full values,
  // including non-actor nulls. Match the frozen input, not just the policy bytes.
  async function compareFull(sample, strategies, equities, values) {
    const manifestSha256 = json(join(sample.dir, "full.json")).manifestSha256;
    const full = new StudyReader(host, { archive: join(sample.dir, "full.rls"), manifestSha256, label: "Full" });
    const errors = { evBb: 0, equity: 0, actionEvBb: 0 };
    function compare(key, actual, expected) {
      if (Array.isArray(expected)) {
        assert.equal(actual.length, expected.length);
        expected.forEach((v, i) => compare(key, actual[i], v));
      } else if (expected === null) assert.equal(actual, null);
      else {
        assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 2e-6, key + ": " + actual + " vs " + expected);
        errors[key] = Math.max(errors[key], Math.abs(actual - expected));
      }
    }
    try {
      await full.start();
      const meta = await full.request(studyMeta.extend({
        provenance: studyMeta.shape.provenance.extend({ physicalPolicySha256: studyDigest, frozenSourceSha256: studyDigest }),
      }), { op: "meta" });
      assert.equal(meta.gameId, sample.source.gameId);
      assert.equal(meta.provenance.physicalPolicySha256, sample.target.physicalPolicySha256);
      assert.equal(meta.provenance.frozenSourceSha256, sample.target.frozenSourceSha256);
      for (const seat of [0, 1]) {
        const ref = await full.request(studyRange, { op: "range", path: [], seat });
        compare("evBb", values[seat].study.evBb, ref.node.ev);
        compare("equity", equities[seat].study.equity, ref.node.eq);
        for (const page of [strategies[seat], equities[seat], values[seat]]) {
          const rows = [...page.rows, ...page.blockedRows];
          assert.equal(rows.length, ref.rows.length);
          assert.deepEqual(page.study.actions, ref.node.actions);
          for (const r of ref.rows) {
            const row = rows.find(x => x.combo === r.combo);
            assert.ok(row);
            assert.deepEqual([row.storedStrategy, row.ownReachWeight, row.opponentMass, row.compatibleMass],
              [r.strategy, r.reach, r.opponentMass, r.jointMass]);
            if (page !== strategies[seat]) compare("equity", row.equity, r.eq);
            if (page === values[seat]) {
              compare("evBb", row.evBb, r.ev);
              compare("actionEvBb", row.actionEvBb, r.jointMass > 0 ? r.actionEv : null);
            }
          }
        }
      }
    } finally { await full.close(); }
    return { manifestSha256, errors };
  }

  async function examine(sample) {
    const key = sample.source.backend, before = hybrids;
    const first = await timed(key + "OpenToStrategy", () => view(sample));
    assert.equal(hybrids, before);
    const strategies = [first, await view(sample, 1)];
    const equities = [await timed(key + "Equity", () => view(sample, 0, "equity")), await view(sample, 1, "equity")];
    const values = [await timed(key + "Values", () => view(sample, 0, "values")), await view(sample, 1, "values")];
    const warm = await timed(key + "WarmValues", () => view(sample, 0, "values"));
    assert.deepEqual(warm.rows, values[0].rows);
    assert.equal(hybrids - before, 1);
    const full = await compareFull(sample, strategies, equities, values);
    result[key] = {
      archive: sample.id, producer: sample.source.sourceCommit, sourceBuild: sample.source.buildSha256,
      frozenSource: sample.target.frozenSourceSha256, policy: sample.target.physicalPolicySha256,
      nodes: sample.source.publicNodes, rows: strategies.map(s => s.rows.length + s.blockedRows.length),
      evBb: warm.study.evBb, equity: warm.study.equity, evaluator: warm.study.evaluation.evaluatorSha256,
      equityEvaluator: equities[0].study.evaluation.evaluatorSha256, full,
    };
  }

  // Cancel an accepted foreground subscription while the other seat still
  // needs the same job. Observe the real protocol without changing its responses.
  async function switchAndCancel() {
    const before = hybrids;
    await timed("switchToCpu", () => view(cpu, 0, "equity"));
    const controller = new AbortController();
    const original = StudyReader.prototype.request;
    let accepted, released, subscription;
    StudyReader.prototype.request = async function (schema, req) {
      const data = await original.call(this, schema, req);
      if (req.op === "subscribe" && req.seat === 1 && req.metric === "values") {
        subscription = data.subscription;
        accepted = now();
        controller.abort();
      }
      if (req.op === "release" && subscription && req.subscription === subscription) released = now();
      return data;
    };
    try {
      const survivor = view(gpu, 0, "values");
      const cancelled = view(gpu, 1, "values", controller.signal);
      const [page] = await Promise.all([survivor, assert.rejects(cancelled, { name: "AbortError" })]);
      assert.deepEqual(page.study.evBb, result.gpu.evBb);
      assert.ok(released >= accepted);
      result.ms.abortToRelease = +(released - accepted).toFixed(2);
      assert.equal(hybrids - before, 2);
    } finally { StudyReader.prototype.request = original; }
  }

  async function reopen(sample) {
    const first = await timed("openToStrategy", () => view(sample));
    assert.equal(hybrids, 0);
    result.archive = first.identity;
    if (phase === "cold-root") {
      let state = await root(sample, "start-root");
      const job = state.jobId;
      for (let i = 0; i < 200 && ["queued", "running"].includes(state.status); i++) {
        await delay(50);
        state = await root(sample, "status");
      }
      assert.equal(state.status, "complete");
      assert.equal(state.jobId, job);
      result.evBb = (await timed("rootRead", () => view(sample, 1, "values"))).study.evBb;
    } else {
      result.equity = (await timed("equity", () => view(sample, 1, "equity"))).study.equity;
    }
    assert.equal(hybrids, 1);
    result.workersBeforeIdle = workers.size;
    assert.equal(workers.size, 2);
    // A status-only observer must neither cancel active work nor pin a terminal cache.
    await delay(10500);
    result.status = (await root(sample, "status")).status;
    assert.equal(result.status, phase === "cold-root" ? "complete" : "idle");
    await delay(11100);
    result.workersAfterIdle = workers.size;
    assert.equal(workers.size, 0);
    assert.equal((await root(sample, "status")).status, phase === "cold-root" ? "evicted" : "idle");
  }

  try {
    token = (await request("analysis/session")).token;
    if (phase === "recover") await recover();
    await verifyCatalog();
    if (phase === "recover") {
      await examine(cpu);
      await examine(gpu);
      await switchAndCancel();
      const pids = [...workers].map(w => w.pid);
      result.workersBeforeExit = pids.length;
      assert.ok(pids.length > 0);
      const shell = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0");
      result.workerRssBytes = Number(execFileSync(join(shell, "powershell.exe"), ["-NoProfile", "-Command",
        "(Get-Process -Id " + pids.join(",") + " | Measure-Object WorkingSet64 -Sum).Sum"], {
        windowsHide: true, env: { ...process.env, PSModulePath: join(shell, "Modules") },
      }));
      assert.ok(result.workerRssBytes > 0);
    } else await reopen(phase === "cold-equity" ? cpu : gpu);
  } finally {
    await timed("close", () => rt.close());
  }
}
