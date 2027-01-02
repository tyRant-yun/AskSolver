import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { deflateRawSync } from "node:zlib";
import { build } from "esbuild";
import { PolicyValueCache } from "../../runtime/engines/policy-value-cache.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const modulePath = new URL(
  "../../desktop/go/host/policy-writer.mjs",
  import.meta.url,
);
const { bundlePolicyWriter } = await import(modulePath.href);
const writer = await bundlePolicyWriter(build, root);
const host = await build({
  absWorkingDir: root,
  entryPoints: ["runtime/engines/policy-value-cache.ts"],
  platform: "node",
  format: "esm",
  target: "node24",
  write: false,
  bundle: true,
  define: { __GO_POLICY_WRITER__: JSON.stringify(writer.url) },
});
const {
  PolicyValueCache: Bundled,
}: typeof import("../../runtime/engines/policy-value-cache.ts") = await import(
  "data:text/javascript;base64," +
    Buffer.from(host.outputFiles[0].contents).toString("base64")
);

function fixture(t: TestContext, limit?: number) {
  const path = mkdtempSync(join(tmpdir(), "policy-cache-writer-"));
  const ev = { values: "a".repeat(64), equity: "b".repeat(64) };
  const size = deflateRawSync(JSON.stringify("one"), { level: 1 }).length;
  const cache = new Bundled(path, "host", ev, limit ?? 2 * size);
  const direct = new PolicyValueCache(path, "host", ev);
  t.after(async () => {
    await cache.close();
    rmSync(path, { force: true, recursive: true });
  });
  return { cache, direct, file: join(path, "policy-values", "pairs.sqlite") };
}

function observe(t: TestContext) {
  const threads = new Set<Worker>();
  let sent = 0;
  let exited = 0;
  let next = (_thread: Worker) => {};
  const post = Worker.prototype.postMessage;
  t.mock.method(
    Worker.prototype,
    "postMessage",
    function (this: Worker, ...args: Parameters<typeof post>) {
      if (args[0]?.decision instanceof Int32Array) {
        sent++;
        if (!threads.has(this)) {
          threads.add(this);
          this.once("exit", () => exited++);
        }
        next(this);
      }
      return Reflect.apply(post, this, args);
    },
  );
  return {
    stats: () => ({ sent, workers: threads.size, exited }),
    posted: () => new Promise<Worker>((resolve) => (next = resolve)),
  };
}

test("one bundled writer persists both directions and drains on close", async (t) => {
  const { cache, direct } = fixture(t);
  const monitor = observe(t);
  direct.write("old", "one");
  assert.equal(cache.read("old"), "one");
  await cache.writeAsync("new", "two", () => true);
  assert.equal(direct.read("new"), "two");
  assert.equal(cache.read("old"), "one");
  await cache.writeAsync("third", "six", () => true);
  assert.equal(direct.read("new"), undefined);
  assert.equal(direct.read("old"), "one");
  await cache.close();
  await cache.writeAsync("closed", "ten", () => true);
  assert.equal(direct.read("closed"), undefined);
  assert.deepEqual(monitor.stats(), { sent: 2, workers: 1, exited: 1 });
});

test("revocation at commit rolls back eviction and preserves pending authenticated hits", async (t) => {
  const { cache, direct } = fixture(t);
  const monitor = observe(t);
  direct.write("hot", "one");
  direct.write("other", "two");
  assert.equal(cache.read("hot"), "one");
  let denied = false;
  await cache.writeAsync("deny", "six", () => {
    if (monitor.stats().sent) {
      denied = true;
      throw Error("Reader replaced");
    }
    return true;
  });
  assert(denied);
  assert.equal(direct.read("deny"), undefined);
  assert.equal(direct.read("hot"), "one");
  assert.equal(direct.read("other"), "two");
  await cache.writeAsync("retry", "six", () => true);
  assert.equal(direct.read("hot"), "one");
  assert.equal(direct.read("other"), undefined);
  assert.equal(direct.read("retry"), "six");
});

test("hits during a write remain recent and a busy database is retried on a later request", async (t) => {
  const { cache, direct, file } = fixture(t);
  const monitor = observe(t);
  direct.write("hot", "one");
  const posted = monitor.posted();
  const pending = cache.writeAsync("next", "two", () => true);
  await posted;
  assert.equal(cache.read("hot"), "one");
  await pending;
  const db = new DatabaseSync(file);
  try {
    db.exec("BEGIN IMMEDIATE");
    await cache.writeAsync("skip", "six", () => true);
    db.exec("ROLLBACK");
  } finally {
    db.close();
  }
  assert.equal(direct.read("skip"), undefined);
  await cache.writeAsync("keep", "six", () => true);
  assert.equal(direct.read("hot"), "one");
  assert.equal(direct.read("next"), undefined);
  assert.equal(direct.read("keep"), "six");
});

test("shutdown while a dispatched transaction is pending vetoes publication and joins its thread", async (t) => {
  const { cache, direct } = fixture(t);
  const monitor = observe(t);
  const posted = monitor.posted();
  const pending = cache.writeAsync("closing", "one", () => true);
  await posted;
  await Promise.all([cache.close(), pending]);
  assert.equal(direct.read("closing"), undefined);
  assert.deepEqual(monitor.stats(), { sent: 1, workers: 1, exited: 1 });
});

test("only lookups overlapping a local transaction yield and each can abort", async (t) => {
  const { cache, direct } = fixture(t);
  const monitor = observe(t);
  let waiting: Promise<void> | undefined;
  let cancelled: Promise<void> | undefined;
  let ready = false;
  assert.equal(cache.readBarrier(), undefined);
  await cache.writeAsync("new", "one", () => {
    if (monitor.stats().sent) {
      const controller = new AbortController();
      const pending = cache.readBarrier(controller.signal);
      if (pending) {
        cancelled = assert.rejects(pending, { name: "AbortError" });
        controller.abort();
      }
      waiting = cache.readBarrier()?.then(() => {
        ready = true;
        assert.equal(direct.read("new"), "one");
      });
    }
    return !ready;
  });
  assert(waiting && cancelled);
  await Promise.all([waiting, cancelled]);
  assert(ready);
  assert.equal(cache.readBarrier(), undefined);
});

test("queued large writes transfer private snapshots and preserve the raw DEFLATE wire", async (t) => {
  const { cache, direct } = fixture(t, 1024 * 1024);
  const monitor = observe(t);
  const one = { row: "♣♦♥♠".repeat(20_000), seat: 0 };
  const two = { row: "x".repeat(600_000), seat: 1 };
  const first = cache.writeAsync("first", one, () => true);
  const next = cache.writeAsync("next", two, () => true);
  one.seat = two.seat = 7;
  await Promise.all([first, next]);
  assert.deepEqual(direct.read("first"), { ...one, seat: 0 });
  assert.deepEqual(direct.read("next"), { ...two, seat: 1 });
  assert.deepEqual(monitor.stats(), { sent: 2, workers: 1, exited: 0 });
});

test("an interrupted worker releases its queue and the next write starts a clean thread", async (t) => {
  const { cache, direct } = fixture(t);
  const monitor = observe(t);
  direct.write("old", "one");
  const posted = monitor.posted();
  const first = cache.writeAsync("lost", "two", () => true);
  // The owner has not authorized a commit. Simulate losing the worker.
  const thread = await posted;
  await thread.terminate();
  await first;
  assert.equal(direct.read("lost"), undefined);
  assert.equal(direct.read("old"), "one");
  await cache.writeAsync("retry", "two", () => true);
  assert.equal(direct.read("retry"), "two");
  await cache.close();
  assert.deepEqual(monitor.stats(), { sent: 2, workers: 2, exited: 2 });
});
