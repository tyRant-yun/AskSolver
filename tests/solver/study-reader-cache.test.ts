import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test, type TestContext } from "node:test";
import { z } from "zod";
import { StudyReader } from "../../runtime/engines/offline-study-reader.ts";

// Keep the reader's real JSONL queue, validation, and archive stamp checks.
async function fixture(t: TestContext, watchRead?: (wake?: () => void) => void, compact?: true) {
  const directory = mkdtempSync(join(tmpdir(), "study-reader-cache-"));
  const archive = join(directory, "sample.rls");
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(archive, "sample");
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const events = new EventEmitter();
  const child = Object.assign(events, {
    stdin,
    stdout,
    stderr,
    kill() {
      stdin.end();
      stdout.end();
      stderr.end();
      events.emit("close");
    },
  });
  let reads = 0;
  stdin.on("data", () => {
    if (!watchRead) stdout.write(JSON.stringify({ reads: ++reads, rows: [1] }) + "\n");
  });
  let reader: StudyReader;
  let blasThreads: string | undefined;
  try {
    t.mock.method(childProcess, "spawn", (_file: string, _args: string[], options: childProcess.SpawnOptions) => {
      blasThreads = options.env?.OPENBLAS_NUM_THREADS;
      return child;
    });
    syncBuiltinESMExports();
    reader = new StudyReader(
      { python: process.execPath, evaluationRoot: directory, transfer: {watchRead}, compact },
      { label: "test", archive, manifestSha256: "a".repeat(64) },
    );
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  t.after(() => reader.close());
  stdout.write('{"ready":true}\n');
  await reader.start();
  return { reader, archive, stdout, blasThreads };
}

test("Compact also bounds BLAS in independent stored-study readers", async (t) => {
  assert.equal((await fixture(t, undefined, true)).blasThreads, "1");
  assert.equal((await fixture(t)).blasThreads, undefined);
});

test("only active verification reads extend the deadline and never acknowledge a stalled reader", async (t) => {
  let pulse: (() => void) | undefined;
  const { reader, stdout } = await fixture(t, (wake) => { pulse = wake; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const response = reader.request(z.object({ verified: z.literal(true) }), { op: "verify" });
  await Promise.resolve();
  const reset = pulse;
  assert(reset);
  t.mock.timers.tick(29_000);
  reset();
  t.mock.timers.tick(29_000);
  stdout.write('{"verified":true}\n');
  assert.equal((await response).verified, true);
  assert.equal(pulse, undefined);
  const stuck = reader.request(z.object({}), { op: "node", path: [] });
  await Promise.resolve();
  assert.equal(pulse, undefined);
  t.mock.timers.tick(30_000);
  await assert.rejects(stuck, /deadline/);
  assert.equal(reader.available(), false);
});

const summary = z.object({ reads: z.number() });
const report = summary.extend({ rows: z.array(z.number()) });

test("concurrent reads return separate copies per schema", async (t) => {
  const { reader } = await fixture(t);
  const path = [0, 0, "2c", 0, 0];
  const [one, two] = await Promise.all([
    reader.request(report, { op: "chance", path }),
    reader.request(report, { path, op: "chance" }),
  ]);
  one.rows[0] = 99;
  assert.deepEqual(two, { reads: 1, rows: [1] });
  two.rows.pop();
  assert.deepEqual(await reader.request(summary, { op: "chance", path }), {
    reads: 2,
  });
  assert.deepEqual(await reader.request(report, { op: "chance", path }), {
    reads: 1,
    rows: [1],
  });
  const node = () => reader.request(summary, { op: "node", path });
  assert.equal((await node()).reads, 3);
  assert.equal((await node()).reads, 3);
  await reader.close();
  await assert.rejects(node(), /closed/);
});

test("ranges use a bounded seat and physical path cache", async (t) => {
  const { reader, archive } = await fixture(t);
  const range = (seat: 0 | 1, river: string) =>
    reader.request(report, {
      op: "range",
      path: [0, 0, "2c", 0, 0, river],
      seat,
    });
  assert.equal((await range(0, "6s")).reads, 1);
  assert.equal((await range(1, "6s")).reads, 2);
  assert.equal((await range(0, "6s")).reads, 1);
  assert.equal((await range(0, "6h")).reads, 3);
  assert.equal((await range(1, "6s")).reads, 4);
  const parts = () =>
    reader.request(summary, {
      op: "contributions",
      path: [],
      seat: 1,
      combo: "AsKd",
    });
  assert.equal((await parts()).reads, 5);
  assert.equal((await parts()).reads, 6);
  writeFileSync(archive, "archive changed");
  await assert.rejects(range(1, "6s"), /changed/);
});

test("a schema error closes the stream before queued hits", async (t) => {
  const { reader } = await fixture(t);
  const node = () => reader.request(summary, { op: "node", path: [] });
  await node();
  const bad = reader.request(z.object({ missing: z.string() }), {
    op: "node",
    path: [],
  });
  await Promise.all([
    assert.rejects(bad, z.ZodError),
    assert.rejects(node(), /closed/),
  ]);
  assert.equal(reader.available(), false);
});
