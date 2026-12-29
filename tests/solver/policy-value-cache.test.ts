import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import {
  PolicyArchiveReader,
  type PolicyHost,
} from "../../runtime/engines/policy-archive-reader.ts";
import { PolicyValueCache } from "../../runtime/engines/policy-value-cache.ts";
import type { StudyReader } from "../../runtime/engines/offline-study-reader.ts";

const evaluators = { values: "e".repeat(64), equity: "f".repeat(64) };
function directory(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "policy-cache-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("authenticated compressed records bind the host, evaluator, lane, physical path and archive generation", (t) => {
  const dir = directory(t),
    cache = new PolicyValueCache(dir, "host", evaluators);
  const key = cache.key("a", [0, "Ac"], "values");
  cache.write(key, { value: 42 });
  assert.deepEqual(cache.read(key), { value: 42 });
  for (const other of [
    cache.key("b", [0, "Ac"], "values"),
    cache.key("a", [0, "Ac"], "equity"),
    cache.key("a", [0, "As"], "values"),
    cache.key("a", [1, "Ac"], "values"),
    new PolicyValueCache(dir, "other", evaluators).key(
      "a",
      [0, "Ac"],
      "values",
    ),
    new PolicyValueCache(dir, "host", {
      ...evaluators,
      values: evaluators.equity,
    }).key("a", [0, "Ac"], "values"),
  ])
    assert.notEqual(key, other);
  const file = join(dir, "policy-values/pairs.sqlite");
  const db = new DatabaseSync(file);
  try {
    db.prepare("UPDATE pairs SET id='other'").run();
    assert.equal(cache.read("other"), undefined);
    db.exec("BEGIN IMMEDIATE");
    cache.write(key, { value: 100 });
    db.exec("ROLLBACK");
    assert.equal(cache.read(key), undefined);
    cache.write(key, { value: 43 });
    db.prepare("UPDATE pairs SET payload=randomblob(length(payload))").run();
    assert.equal(cache.read(key), undefined);
  } finally {
    db.close();
  }
  cache.write(key, { value: 44 });
  const other = directory(t),
    foreign = new PolicyValueCache(other, "host", evaluators);
  foreign.write(key, { value: 45 });
  copyFileSync(file, join(other, "policy-values/pairs.sqlite"));
  assert.equal(foreign.read(key), undefined);
  writeFileSync(file, "broken");
  assert.equal(cache.read(key), undefined);
  cache.write(key, { value: 46 });
  assert.equal(cache.read(key), undefined);
});

test("the storage budget evicts whole pairs and never replaces an answer with oversized data", (t) => {
  const cache = new PolicyValueCache(directory(t), "host", evaluators, 256);
  const large = randomBytes(160).toString("hex");
  cache.write("old", large);
  assert.equal(cache.read("old"), large);
  cache.write("new", large);
  assert.equal(cache.read("old"), undefined);
  cache.write("new", randomBytes(1024).toString("hex"));
  assert.equal(cache.read("new"), large);
});

// A minimal JSONL transport exercises the real strategy and hybrid adapters
// without starting Python or requiring a private archive.
type Request = Parameters<StudyReader["request"]>[1];
function fixture(t: TestContext) {
  const dir = directory(t),
    archive = join(dir, "study.rls");
  const raw = Buffer.from(JSON.stringify({ layout: "policy-lossless-1" }));
  const digest = createHash("sha256").update(raw).digest(),
    manifestSha256 = digest.toString("hex");
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(raw.length));
  const magic = Buffer.from("RLSTUDY3");
  writeFileSync(archive, Buffer.concat([magic, raw, digest, length, magic]));
  const entry = { archive, manifestSha256, label: "test" };
  const meta = {
    gameId: manifestSha256,
    contextId: manifestSha256,
    scope: "complete-tree",
    mode: "fixed-policy",
    analysis: "riverline-policy-evaluation/2",
    currency: "bb",
    units: {
      amount: "cbb",
      ev: "display-bb",
      quality: "centred-bb",
      frequency: "fraction",
      equity: "fraction",
    },
    game: { board: ["Ks", "7d", "6h"], paidBb: [1, 1], potBb: 2 },
    provenance: {
      nodes: 100,
      policySha256: manifestSha256,
      topologySha256: manifestSha256,
    },
    analysisProfile: "fixed-policy-lazy/1",
    strategyEncoding: "raw-average-fp32",
    storageMode: "compact",
    metricsState: "not-materialized",
    sourceKind: "cpu-physical-average/2",
    qualityBasis: "training-source",
    sourceQuality: {},
    capabilities: ["strategy", "reach"],
  };
  const control = {
    workers: 0,
    handoffs: 0,
    subscribers: 0,
    releases: 0,
    cancels: 0,
    waiting: false,
    missing: false,
    mismatch: false,
    foreignEvaluator: false,
    wrongSeat: false,
    wrongMethod: false,
    malformed: false,
    job: "1".repeat(32),
    onState: () => {},
    disconnect: () => {},
    pressure: () => {},
  };
  const subs = new Map<string, Request>();
  function answer(q: Request) {
    if (q.op === "meta") return meta;
    if (q.op === "subscribe") {
      const subscription = String(++control.subscribers).padStart(32, "0");
      subs.set(subscription, q);
      return { subscription };
    }
    if (q.op === "release") {
      control.releases++;
      return { ok: true };
    }
    if (q.op === "cancel") {
      control.cancels++;
      return { ok: true };
    }
    const req =
      "subscription" in q && q.subscription ? subs.get(q.subscription)! : q;
    const path = req.path!,
      seat = req.seat ?? 0;
    const equity = "metric" in req && req.metric === "equity",
      evaluated = q.op === "result",
      values = evaluated && !equity;
    const evaluatorSha256 = control.foreignEvaluator
      ? "b".repeat(64)
      : equity ? evaluators.equity : evaluators.values;
    if (q.op === "state") {
      control.onState();
      return {
        jobId: control.job,
        status: control.cancels
          ? "cancelled"
          : control.waiting
            ? "running"
            : "ready",
        error: null,
        archiveSha256: manifestSha256,
        physicalPath: path,
        seat,
        requested: equity ? "equity" : "values",
        evaluatorSha256,
        readiness:
          control.waiting || control.cancels
            ? { ev: "deferred", equity: "deferred", "action-ev": "deferred" }
            : {
                ev: equity ? "deferred" : "ready",
                equity: "ready",
                "action-ev": equity
                  ? "deferred"
                  : seat
                    ? "not-applicable"
                    : "ready",
              },
        attempts: 1,
        preemptions: 0,
        shared: true,
        bankProgress: { completed: 1, total: 1 },
      };
    }
    const node = {
      gameId: manifestSha256,
      path,
      board: [...meta.game.board, ...path.filter((s) => typeof s === "string")],
      actor: 0,
      kind: "decision",
      potBb: 2,
      absoluteReach: 1,
      actions: ["check", "bet-to:100"],
      frequencies: [0.4, 0.6],
      valueStatus: values ? "ready" : evaluated ? "equity-ready" : "deferred",
      ev: values ? [1, 1] : [null, null],
      eq: evaluated ? [0.5, 0.5] : [null, null],
      eqr: [null, null],
    };
    if (q.op === "node") return node;
    const row = {
      combo: seat ? "QsQd" : "JhJd",
      handClass: seat ? "QQ" : "JJ",
      reach: 1,
      jointMass: 1,
      opponentMass: 1,
      blocked: false,
      strategy: seat
        ? null
        : evaluated && control.mismatch
          ? [0.2, 0.8]
          : [0.4, 0.6],
      ev: values ? 1 : null,
      eq: evaluated && !control.missing ? 0.5 : null,
      eqr: null,
      actionEv: values && !seat ? [0.25, 1.5] : null,
      bestEvBb: null,
      actionLossBb: null,
      strategyLossBb: null,
    };
    const range = { node, seat, jointMass: 1, rows: [row], classes: {} };
    if (q.op === "range") return range;
    assert.equal(q.op, "result");
    if (control.malformed) return { result: {} };
    return {
      result: {
        ...range,
        seat: control.wrongSeat ? 1 - seat : seat,
        evaluation: {
          cacheHit: false,
          evaluatorSha256,
          archiveSha256: manifestSha256,
          estimatedBytes: 10,
          method: equity
            ? "fixed-reached-equity-native/1"
            : control.wrongMethod ? "explicit-river-window-fixed-policy/1" : "fixed-subtree-native/1",
        },
      },
    };
  }
  const host: PolicyHost = {
    compact: true,
    python: "unused",
    evaluationRoot: "unused",
    evaluationProtocol: "fixed-policy-hybrid/1",
    valueCache: new PolicyValueCache(dir, "host", evaluators),
    readers: {
      prepare() {},
      releaseHybrid() {
        // Observe eligibility, decline the transfer and require normal close.
        control.handoffs++;
        return false;
      },
      onPressure(cb) {
        control.pressure = cb;
        return () => {};
      },
      take(_file, _digest, mode) {
        if (mode === "hybrid") control.workers++;
        const stream = new Duplex({
          read() {},
          write(data, _encoding, done) {
            stream.push(
              JSON.stringify(answer(JSON.parse(data.toString()))) + "\n",
            );
            done();
          },
        });
        if (mode === "hybrid") control.disconnect = () => stream.destroy();
        stream.push(
          JSON.stringify({
            ready: true,
            profile: meta.analysisProfile,
            mode,
            ...(mode === "hybrid" ? { protocol: host.evaluationProtocol } : {}),
          }) + "\n",
        );
        return stream;
      },
    },
  };
  async function open() {
    const reader = await PolicyArchiveReader.open(host, entry);
    t.after(() => reader.close());
    return reader;
  }
  return { open, control, entry, dir, meta, cache: host.valueCache! };
}

test("queries released together after cache publication share one evaluation", async (t) => {
  const { open, control, cache } = fixture(t);
  const reader = await open();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  const prior = cache.readBarrier;
  cache.readBarrier = () => pending;
  const path = [0, 0, "Ac"];
  const left = reader.metricRange(path, 0);
  const right = reader.metricRange(path, 1);
  const cancel = new AbortController();
  const third = reader.metricRange(path, 1, cancel.signal);
  const rejected = assert.rejects(third, { name: "AbortError" });
  cancel.abort();
  await tick();
  assert.equal(control.subscribers, 0);
  cache.readBarrier = prior;
  release();
  await rejected;
  assert.equal((await left).seat, 0);
  assert.equal((await right).seat, 1);
  assert.equal(control.subscribers, 2);
  await reader.close();
});

test("hot projections stay isolated and are reauthenticated even after pressure", async (t) => {
  const { open, control, dir, cache } = fixture(t);
  const writer = await open();
  const saved = await writer.rootEvaluation("start-root");
  await writer.close();
  const reader = await open();
  let reused = 0;
  const lookup = cache.readVerified.bind(cache);
  cache.readVerified = (key, tag) => {
    const row = lookup(key, tag);
    if (row?.unchanged) reused++;
    return row;
  };
  const first = await reader.metricRange([], 0);
  first.rows[0].actionEv![0] = 500;
  first.node.path.push(9);
  const root = await reader.rootEvaluation("status");
  root.bankProgress.completed = 99;
  assert.deepEqual(await reader.rootEvaluation("status"), saved);
  const next = await reader.metricRange([], 0);
  assert.deepEqual(next.rows[0].actionEv, [0.25, 1.5]);
  assert.deepEqual(next.node.path, []);
  next.rows[0].ev = 900;
  assert.equal((await reader.metricRange([], 0)).rows[0].ev, 1);
  assert.equal((await reader.metricRange([], 1)).rows[0].actionEv, null);
  assert.equal(reused, 5);
  control.pressure();
  await reader.metricRange([], 0);
  assert.equal(reused, 5);
  await reader.metricRange([], 0);
  assert.equal(reused, 6);
  assert.equal(control.subscribers, 2);
  await assert.rejects(reader.metricRange([], 0, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(reused, 6);

  const secret = join(dir, "policy-values.key");
  const previous = readFileSync(secret);
  writeFileSync(secret, randomBytes(32));
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
  writeFileSync(secret, previous);
  assert.deepEqual(await reader.rootEvaluation("status"), saved);
  const db = new DatabaseSync(join(dir, "policy-values/pairs.sqlite"));
  const key = db.prepare("SELECT id FROM pairs").get()!.id as string;
  // Keep the old MAC: comparing just the tag would resurrect the stale root.
  db.exec("UPDATE pairs SET payload=randomblob(length(payload))");
  db.close();
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
  // A fresh, authentic but invalid replacement must go through schema checks.
  cache.write(key, { ranges: [], root: saved });
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
  assert.equal((await reader.metricRange([], 1)).evaluation.cacheHit, false);
  assert.equal(control.subscribers, 4);
});

test("the in-memory limit uses the uncompressed pair size and preserves valid disk hits", async (t) => {
  const { open, control, dir, cache } = fixture(t);
  const writer = await open();
  await writer.rootEvaluation("start-root");
  await writer.close();
  const db = new DatabaseSync(join(dir, "policy-values/pairs.sqlite"));
  const key = db.prepare("SELECT id FROM pairs").get()!.id as string;
  db.close();
  // Compressible extra data is stripped by the range schema. The bound
  // applies to the original bytes before filtering, not the small blob.
  const pair = cache.read(key) as { ranges: Record<string, unknown>[] };
  pair.ranges[0].padding = "x".repeat(1024 * 1024);
  cache.write(key, pair);
  const lookup = cache.readVerified.bind(cache);
  let checks = 0;
  cache.readVerified = (key, tag) => {
    assert.equal(tag, undefined);
    const row = lookup(key, tag);
    assert.ok(row && !row.unchanged && row.size > 1024 * 1024);
    checks++;
    return row;
  };
  const reader = await open();
  for (const seat of [0, 1, 0] as const) {
    const value = await reader.metricRange([], seat);
    assert.equal(value.evaluation.cacheHit, true);
    assert.equal("padding" in value, false);
  }
  assert.equal(checks, 3);
  assert.equal(control.workers, 1);
});

test("a foreign evaluator cannot establish trust on its first receipt", async (t) => {
  const { open, control } = fixture(t);
  const reader = await open();
  control.foreignEvaluator = true;
  await assert.rejects(reader.equityRange([], 1), { code: "POLICY_VALUE_IDENTITY" });
  await assert.rejects(reader.rootEvaluation("start-root"), { code: "POLICY_VALUE_IDENTITY" });
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
  control.foreignEvaluator = false;
  assert.equal((await reader.equityRange([], 1)).evaluation.cacheHit, false);
  assert.equal((await reader.rootEvaluation("start-root")).status, "complete");
});

for (const [fault, label] of [
  ["mismatch", "a different strategy"],
  ["wrongSeat", "swapped seats"],
  ["wrongMethod", "a different value method"],
  ["malformed", "a malformed result"],
] as const) {
  test(`a ready job with ${label} cannot acknowledge completion`, async (t) => {
    const { open, control } = fixture(t);
    const reader = await open();
    control[fault] = true;
    await assert.rejects(reader.rootEvaluation("start-root"), { code: "POLICY_VALUE_IDENTITY" });
    const failed = await reader.rootEvaluation("status");
    assert.equal(failed.status, "error");
    assert.equal(failed.readiness.ev, "deferred");
    assert.equal(failed.jobId, control.job);
    control[fault] = false;
    control.job = "2".repeat(32);
    const retry = await reader.rootEvaluation("start-root");
    assert.equal(retry.status, "complete");
    assert.equal(retry.jobId, control.job);
    assert.equal((await reader.metricRange([], 0)).evaluation.cacheHit, true);
  });
}

test("a stale root receipt on the same archive cannot replace the acknowledged job", async (t) => {
  const { open, control } = fixture(t);
  const reader = await open();
  control.waiting = true;
  const first = await reader.rootEvaluation("start-root");
  control.waiting = false;
  control.job = "2".repeat(32);
  await assert.rejects(reader.rootEvaluation("status"), { code: "POLICY_VALUE_IDENTITY" });
  assert.deepEqual(await reader.rootEvaluation("status"), {
    ...first, status: "error", error: "VALUE_READ_FAILED",
  });
  assert.equal(control.workers, 1);
  assert.equal(control.subscribers, 2);
  control.job = "3".repeat(32);
  const retry = await reader.rootEvaluation("start-root");
  assert.equal(retry.status, "complete");
  assert.equal(retry.jobId, control.job);
  assert.equal(control.workers, 2);
  assert.equal((await reader.metricRange([], 0)).evaluation.cacheHit, true);
});

test("the root must still own both projections when extracting a completed pair", async (t) => {
  const { open, control } = fixture(t);
  const reader = await open();
  let states = 0;
  control.onState = () => {
    // Both seat subscriptions acknowledged job 1. Both now claim job 2.
    if (++states === 3) control.job = "2".repeat(32);
  };
  await assert.rejects(reader.rootEvaluation("start-root"), { code: "POLICY_VALUE_IDENTITY" });
  const failed = await reader.rootEvaluation("status");
  assert.equal(failed.status, "error");
  assert.equal(failed.jobId, "1".repeat(32));
  assert.equal(failed.readiness.ev, "deferred");
  await reader.close();
  const reopened = await open();
  assert.equal((await reopened.rootEvaluation("status")).status, "idle");
  assert.equal((await reopened.metricRange([], 0)).evaluation.cacheHit, false);
});

test("an idle root still saves a verified completion without resubscribing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { open, control } = fixture(t);
  const reader = await open();
  control.waiting = true;
  const original = await reader.rootEvaluation("start-root");
  control.waiting = false;
  t.mock.timers.tick(20_000);
  await tick();
  await reader.close();
  const reopened = await open();
  const saved = await reopened.rootEvaluation("status");
  assert.equal(saved.jobId, original.jobId);
  assert.equal(saved.status, "complete");
  assert.equal((await reopened.metricRange([], 1)).evaluation.cacheHit, true);
  assert.equal(control.workers, 1);
  assert.equal(control.subscribers, 2);
});

for (const phase of ["poll", "extraction"] as const) {
  test(`an idle root rejects a changed job during ${phase} without an HTTP waiter`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { open, control } = fixture(t);
    const reader = await open();
    control.waiting = true;
    const original = await reader.rootEvaluation("start-root");
    let observed = 0;
    control.onState = () => {
      if (++observed === (phase === "poll" ? 1 : 2)) control.job = "2".repeat(32);
    };
    control.waiting = false;
    t.mock.timers.tick(20_000);
    await tick();
    assert.ok(observed >= (phase === "poll" ? 1 : 2));
    assert.deepEqual(await reader.rootEvaluation("status"), {
      ...original, status: "error", error: "VALUE_READ_FAILED",
    });
    assert.equal(control.workers, 1);
    assert.equal(control.subscribers, 2);
    assert.equal(control.cancels, 0);
    await reader.close();
    const reopened = await open();
    assert.equal((await reopened.rootEvaluation("status")).status, "idle");
  });
}

test("both seats reporting a different job during a poll cannot publish a new pair", async (t) => {
  const { open, control } = fixture(t);
  const reader = await open();
  let states = 0;
  control.waiting = true;
  control.onState = () => {
    if (++states === 3) {
      control.waiting = false;
      control.job = "2".repeat(32);
    }
  };
  await assert.rejects(reader.metricRange([], 0), { code: "POLICY_VALUE_IDENTITY" });
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
  assert.equal(control.workers, 1);
  assert.equal((await reader.metricRange([], 0)).evaluation.cacheHit, false);
  assert.equal(control.workers, 2);
});

test("a lost background reader reports failure and requires an explicit restart", async (t) => {
  const { open, control } = fixture(t);
  const reader = await open();
  control.waiting = true;
  const running = await reader.rootEvaluation("start-root");
  assert.equal(running.status, "running");
  control.disconnect();
  await tick();
  const failed = { ...running, status: "error", error: "VALUE_READ_FAILED" };
  assert.deepEqual(await reader.rootEvaluation("status"), failed);
  assert.deepEqual(await reader.rootEvaluation("resume"), failed);
  assert.equal(control.subscribers, 2);
  assert.equal(control.cancels, 0);
  control.waiting = false;
  assert.equal((await reader.rootEvaluation("start-root")).status, "complete");
  assert.equal(control.workers, 2);
});

test("only a quiet owner can offer its interpreter when the next study needs native work", async (t) => {
  const { open, control } = fixture(t);
  const a = await open(),
    b = await open();
  await a.equityRange([], 0);
  // The second reader can serve this authenticated pair without a switch.
  assert.equal((await b.equityRange([], 1)).evaluation.cacheHit, true);
  assert.equal(control.handoffs, 0);
  await b.equityRange([0], 0);
  assert.equal(control.handoffs, 1);
  assert.equal(control.workers, 2);
  control.waiting = true;
  assert.equal((await b.rootEvaluation("start-root")).status, "running");
  control.waiting = false;
  await a.equityRange([1], 1);
  assert.equal(control.handoffs, 1);
  assert.equal((await b.rootEvaluation("status")).status, "cancelled");
  await a.close();
  assert.equal(control.handoffs, 1);
});

test("root completion alone persists both seats; pressure and reopen do not resubscribe or upgrade lazy reads", async (t) => {
  const { open, control, entry, dir, meta } = fixture(t);
  const reader = await open();
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
  const state = await reader.rootEvaluation("start-root");
  assert.equal(state.status, "complete");
  assert.equal(control.subscribers, 2);
  control.pressure();
  await tick();
  assert.deepEqual(await reader.rootEvaluation("status"), state);
  assert.deepEqual(
    (await reader.metricRange([], 0)).rows[0].actionEv,
    [0.25, 1.5],
  );
  await reader.close();
  const next = await open();
  assert.deepEqual(await next.rootEvaluation("start-root"), state);
  assert.equal((await next.metricRange([], 1)).rows[0].actionEv, null);
  assert.equal((await next.range([], 0)).rows[0].ev, null);
  assert.equal(control.workers, 1);
  assert.equal(control.subscribers, 2);
  await assert.rejects(next.metricRange([], 1, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(
    (await next.equityRange([], 0)).node.valueStatus,
    "equity-ready",
  );
  assert.equal(control.subscribers, 4);
  const db = new DatabaseSync(join(dir, "policy-values/pairs.sqlite"));
  db.exec("UPDATE pairs SET mac=zeroblob(32)");
  db.close();
  assert.equal((await next.rootEvaluation("status")).status, "idle");
  await next.metricRange([], 1);
  assert.equal(control.subscribers, 6);
  await next.close();
  meta.provenance.policySha256 = "1".repeat(64);
  const changed = await open();
  assert.equal((await changed.rootEvaluation("status")).status, "idle");
  await changed.close();
  meta.provenance.policySha256 = entry.manifestSha256;
  const audit = { halfNashConvPctPot: 0 };
  const locked = Object.assign(meta, {
    quality: {
      solution: {
        mode: "response",
        targets: [],
        restricted: audit,
        unlocked: audit,
      },
    },
  });
  const lockReader = await open();
  assert.equal((await lockReader.rootEvaluation("status")).status, "idle");
  await lockReader.close();
  Reflect.deleteProperty(locked, "quality");
  const same = await open();
  assert.equal((await same.rootEvaluation("status")).status, "complete");
  const replacement = join(dir, "replaced.rls");
  writeFileSync(replacement, readFileSync(entry.archive));
  renameSync(replacement, entry.archive);
  await assert.rejects(same.metricRange([], 1), /changed/);
  assert.equal((await (await open()).rootEvaluation("status")).status, "idle");
});

for (const interrupt of ["abort", "close", "replace"] as const) {
  test(`a reader ${interrupt} during compression cannot publish or return a stale pair`, async (t) => {
    const { open, cache, entry } = fixture(t);
    const reader = await open();
    const write = cache.writeAsync.bind(cache);
    let started!: () => void;
    const entered = new Promise<void>((resolve) => (started = resolve));
    let pending!: Promise<void>;
    let storedKey = "";
    cache.writeAsync = (key, pair, current) => {
      storedKey = key;
      // Exercise the real asynchronous encoder with the tiny reader fixture.
      pending = write(
        key,
        { ...(pair as object), padding: "x".repeat(128 * 1024) },
        current,
      );
      started();
      return pending;
    };
    const controller = new AbortController();
    const result = reader.metricRange([0, 0, "Ac"], 0, controller.signal);
    const rejected = assert.rejects(result);
    await entered;
    if (interrupt === "abort") controller.abort();
    if (interrupt === "close") await reader.close();
    if (interrupt === "replace") writeFileSync(entry.archive, "replaced");
    await Promise.all([pending, rejected]);
    assert(storedKey);
    assert.equal(cache.read(storedKey), undefined);
  });
}

test("one cancelled caller cannot cancel the other seat; a lone abort leaves no entry", async (t) => {
  const { open, control } = fixture(t),
    reader = await open();
  const path = [0, 0, "Ac"];
  control.waiting = true;
  const first = new AbortController();
  const left = reader.metricRange(path, 0, first.signal),
    right = reader.metricRange(path, 1);
  await tick();
  first.abort();
  await assert.rejects(left, { name: "AbortError" });
  control.waiting = false;
  assert.equal((await right).seat, 1);
  assert.equal(control.subscribers, 2);
  assert.equal((await reader.metricRange(path, 0)).evaluation.cacheHit, true);
  const other = [0, 0, "As"];
  const last = new AbortController();
  control.waiting = true;
  const task = reader.metricRange(other, 0, last.signal);
  await tick();
  last.abort();
  await assert.rejects(task, { name: "AbortError" });
  await tick();
  control.waiting = false;
  assert.equal((await reader.metricRange(other, 0)).evaluation.cacheHit, false);
  assert.equal(control.subscribers, 6);
  assert.equal((await reader.rootEvaluation("status")).status, "idle");
});

test("a cancelled background job, incomplete EQ and mismatched policy never publish a complete pair", async (t) => {
  const { open, control } = fixture(t),
    reader = await open();
  control.waiting = true;
  await reader.rootEvaluation("start-root");
  assert.equal((await reader.rootEvaluation("cancel")).status, "cancelled");
  assert.equal(control.cancels, 2);
  await reader.close();
  control.cancels = 0;
  control.waiting = false;
  const fresh = await open();
  assert.equal((await fresh.rootEvaluation("status")).status, "idle");
  control.missing = true;
  await assert.rejects(
    fresh.metricRange([], 0),
    /Invalid lazy-policy evidence/,
  );
  assert.equal((await fresh.rootEvaluation("status")).status, "idle");
  control.missing = false;
  control.mismatch = true;
  await assert.rejects(
    fresh.metricRange([], 0),
    /Invalid lazy-policy evidence/,
  );
  assert.equal((await fresh.rootEvaluation("status")).status, "idle");
});

test("an unusable cache directory leaves the managed native reader functional", async (t) => {
  const { open, dir, control } = fixture(t);
  writeFileSync(join(dir, "policy-values"), "occupied");
  const reader = await open();
  assert.equal((await reader.rootEvaluation("start-root")).status, "complete");
  assert.equal((await reader.metricRange([], 0)).rows[0].ev, 1);
  await reader.close();
  const reopened = await open();
  assert.equal((await reopened.rootEvaluation("status")).status, "idle");
  assert.equal((await reopened.metricRange([], 1)).evaluation.cacheHit, false);
  assert.equal(control.workers, 2);
  assert.equal(readFileSync(join(dir, "policy-values"), "utf8"), "occupied");
});
