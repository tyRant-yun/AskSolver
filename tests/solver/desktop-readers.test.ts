import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { setImmediate as tick } from "node:timers/promises";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createServer, IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { join, resolve } from "node:path";
import { Duplex } from "node:stream";
import { z } from "zod";
import { DesktopReaders } from "../../runtime/go-policy-readers.ts";
import { StudyReader } from "../../runtime/engines/offline-study-reader.ts";

const host = "127.0.0.1:53719",
  key = "a".repeat(64);
const data = resolve("test-data");
const digest = "b".repeat(64);
const archive = join(data, "research", "library", digest + ".rls");

function setup(version = "asksolver-reader/1", directory = data) {
  const pool = new DesktopReaders(directory);
  const server = createServer();
  pool.attach(server, host, key);
  function reserve(extra: string[] = [], head = Buffer.alloc(0)) {
    const sent: string[] = [];
    const stream = new Duplex({
      read() {},
      write(data, _, cb) {
        sent.push(data.toString());
        cb();
      },
    });
    const req = new IncomingMessage(new Socket());
    req.url = "/_host/reader";
    req.method = "GET";
    const pairs = [
      "Host",
      host,
      "Connection",
      "Upgrade",
      "Upgrade",
      version,
      "X-Host-Internal",
      key,
      ...extra,
    ];
    const headers: Record<string, string[]> = {};
    for (let i = 0; i < pairs.length; i += 2)
      (headers[pairs[i].toLowerCase()] ??= []).push(pairs[i + 1]);
    Object.defineProperty(req, "headersDistinct", { value: headers });
    server.emit("upgrade", req, stream, head);
    return { stream, sent };
  }
  return { pool, reserve };
}

test("only authenticated private empty upgrades occupy the two single-use slots", (t) => {
  const { pool, reserve } = setup();
  t.after(() => pool.close());
  for (const extra of [
    ["Origin", "http://" + host],
    ["X-Host-Internal", key],
    ["content-length", "4"],
    ["authorization", "x"],
  ])
    assert.ok(reserve(extra).stream.destroyed);
  assert.ok(reserve([], Buffer.from("early")).stream.destroyed);
  const a = reserve(),
    b = reserve();
  assert.match(a.sent[0], /^HTTP\/1\.1 101 /);
  assert.ok(reserve().stream.destroyed);
  pool.prepare();
  pool.prepare();
  assert.deepEqual(a.sent.slice(1), ["prepare\n"]);
  assert.deepEqual(b.sent.slice(1), ["prepare\n"]);
  assert.throws(() =>
    pool.take(join(data, "..", digest + ".rls"), digest, "strategy"),
  );
  assert.throws(() => pool.take(archive, "C".repeat(64), "hybrid"));
  assert.equal(pool.take(archive, digest, "strategy"), a.stream);
  assert.equal(pool.take(archive, digest, "hybrid"), b.stream);
  assert.deepEqual(a.sent.slice(1), ["prepare\n", "strategy " + digest + "\n"]);
  assert.deepEqual(b.sent.slice(1), ["prepare\n", "hybrid " + digest + "\n"]);
  assert.equal(pool.take(archive, digest, "strategy"), undefined);
  pool.close();
  pool.close();
  assert.ok(a.stream.destroyed && b.stream.destroyed);
  assert.throws(() => pool.take(archive, digest, "strategy"));
  assert.ok(reserve().stream.destroyed);
});

test("a direct open may prepare the spare reader but cannot bind it to a file", (t) => {
  const { pool, reserve } = setup();
  t.after(() => pool.close());
  const a = reserve(),
    b = reserve();
  assert.equal(pool.take(archive, digest, "strategy"), a.stream);
  assert.deepEqual(a.sent.slice(1), ["prepare\n", "strategy " + digest + "\n"]);
  assert.deepEqual(b.sent.slice(1), ["prepare\n"]);
});

test("one strategy process can alternate archive identities while hybrid stays independent", async (t) => {
  const { pool, reserve } = setup("asksolver-reader/2");
  t.after(() => pool.close());
  const a = reserve(),
    b = reserve();
  const other = "c".repeat(64);
  const first = pool.take(archive, digest, "strategy")!;
  const second = pool.take(
    join(data, "research", "library", other + ".rls"),
    other,
    "strategy",
  )!;
  const hybrid = pool.take(archive, digest, "hybrid")!;
  assert.ok(first && second && hybrid);
  assert.notEqual(first, second);
  assert.ok(pool.canReuseStrategy());
  pool.discardPrepared();
  assert.ok(!b.stream.destroyed);
  assert.equal(hybrid, b.stream);
  const greeting =
    '{"ready":true,"profile":"fixed-policy-lazy/1","mode":"strategy"}\n';
  const next = async (s: Duplex) => {
    const [chunk] = await once(s, "data");
    return chunk.toString();
  };
  const firstReady = next(first);
  const secondReady = next(second);
  assert.deepEqual(a.sent.slice(1), ["prepare\n", "strategy " + digest + "\n"]);
  a.stream.push(greeting);
  assert.equal(await firstReady, greeting);
  assert.equal(a.sent.at(-1), "strategy " + other + "\n");
  a.stream.push(greeting);
  assert.equal(await secondReady, greeting);
  const req = '{"op":"meta"}\n';
  const one = next(first),
    two = next(second);
  first.write(req);
  second.write(req);
  assert.equal(a.sent.at(-1), "strategy " + digest + "\n");
  a.stream.push(greeting);
  await tick();
  assert.equal(a.sent.at(-1), req);
  a.stream.push('{"from":"first"}\n');
  assert.equal(await one, '{"from":"first"}\n');
  assert.equal(a.sent.at(-1), "strategy " + other + "\n");
  a.stream.push(greeting);
  await tick();
  assert.equal(a.sent.at(-1), req);
  a.stream.push('{"from":"second"}\n');
  assert.equal(await two, '{"from":"second"}\n');
  first.destroy();
  await tick();
  assert.equal(a.stream.destroyed, false);
  second.destroy();
  await tick();
  assert.ok(a.stream.destroyed && !b.stream.destroyed);
});

test("lost or malformed switch cannot leak one study into another or replay a request", async (t) => {
  const { pool, reserve } = setup("asksolver-reader/2");
  t.after(() => pool.close());
  const a = reserve(),
    b = reserve();
  const s1 = pool.take(archive, digest, "strategy")!;
  const s2 = pool.take(archive, digest, "strategy")!;
  const greeting =
    '{"ready":true,"profile":"fixed-policy-lazy/1","mode":"strategy"}\n';
  a.stream.push(greeting);
  await tick();
  a.stream.push(greeting);
  await tick();
  const closed = Promise.all([once(s1, "close"), once(s2, "close")]);
  s1.write('{"op":"node"}\n');
  s2.write('{"op":"meta"}\n');
  a.stream.push('{"from":"stale"}\n');
  await closed;
  assert.ok(a.stream.destroyed);
  assert.equal(a.sent.filter((line) => line.startsWith("{")).length, 0);
  assert.deepEqual(b.sent.slice(1), ["prepare\n"]);
});

const hello =
  '{"ready":true,"profile":"fixed-policy-lazy/1","mode":"hybrid","protocol":"fixed-policy-hybrid/1"}\n';

function hybridFixture(t: TestContext, version = "asksolver-reader/3") {
  const directory = mkdtempSync(join(tmpdir(), "desktop-handoff-"));
  const library = join(directory, "research", "library");
  mkdirSync(library, { recursive: true });
  const { pool, reserve } = setup(version, directory);
  t.after(() => {
    pool.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const wire = reserve();
  const other = "c".repeat(64);
  const file = (id: string) => join(library, id + ".rls");
  for (const id of [digest, other]) writeFileSync(file(id), id);
  const open = (id = digest) =>
    new StudyReader(
      {
        python: "unused",
        evaluationRoot: directory,
        compact: true,
        readers: pool,
      },
      { archive: file(id), manifestSha256: id, label: "synthetic" },
      2000,
      "lazy-hybrid",
    );
  return { pool, wire, reserve, open, other, file };
}

test("v3 hands only the idle hybrid transport to a fresh reader with a new greeting", async (t) => {
  const { pool, wire, open, other, file, reserve } = hybridFixture(t);
  const { stream, sent } = wire;
  assert.equal(pool.releaseHybrid(stream), false);
  const second = reserve();
  const closeListeners = stream.listenerCount("close");
  for (let i = 0; i < 32; i++) {
    const id = i % 2 === 0 ? digest : other;
    const owner = open(id);
    assert.equal(sent.at(-1), "hybrid " + id + "\n");
    const ready = owner.start();
    stream.push(hello);
    await ready;
    const answer = owner.request(z.object({ reply: z.literal(id) }), {
      op: "state",
    });
    await tick();
    assert.equal(sent.at(-1), '{"op":"state"}\n');
    stream.push(JSON.stringify({ reply: id }) + "\n");
    await answer;
    await owner.closeForSwitch(pool);
    assert.equal(owner.available(), false);
    assert.equal(stream.listenerCount("close"), closeListeners);
    assert.equal(stream.listenerCount("data"), 0);
    assert.equal(stream.destroyed, false);
    await assert.rejects(owner.request(z.any(), { op: "result" }), /closed/);
  }
  assert.equal(sent.filter((s) => s === "prepare\n").length, 1);
  assert.throws(() => pool.take(file(other), digest, "hybrid"));
  const strategy = pool.take(file(other), other, "strategy")!;
  assert.ok(strategy);
  assert.equal(pool.releaseHybrid(second.stream), false);
  const successor = open();
  const start = successor.start();
  stream.push('{"from":"previous study"}\n');
  await assert.rejects(start);
  await successor.closeForSwitch(pool);
  assert.ok(stream.destroyed);
  assert.ok(!second.stream.destroyed);
  assert.equal(sent.filter((s) => s.startsWith("{")).length, 32);
});

test("in-flight, changed, foreign and v2 transports are never handed off", async (t) => {
  for (const reason of ["in-flight", "changed", "foreign", "v2"]) {
    const { pool, wire, open, file } = hybridFixture(
      t,
      reason === "v2" ? "asksolver-reader/2" : "asksolver-reader/3",
    );
    const reader = open();
    wire.stream.push(hello);
    await reader.start();
    if (reason === "changed") writeFileSync(file(digest), "replaced");
    const pending =
      reason === "in-flight"
        ? assert.rejects(reader.request(z.any(), { op: "state" }))
        : undefined;
    if (pending) await tick();
    await reader.closeForSwitch(reason === "foreign" ? setup().pool : pool);
    await pending;
    assert.ok(wire.stream.destroyed, reason);
    assert.equal(pool.take(file(digest), digest, "hybrid"), undefined);
  }
});

test("abandoned hybrid handoffs expire on pressure, shutdown or the next turn", async (t) => {
  for (const reason of ["pressure", "shutdown", "aborted switch"]) {
    const { pool, wire, open } = hybridFixture(t);
    const reader = open();
    wire.stream.push(hello);
    await reader.start();
    await reader.closeForSwitch(pool);
    assert.ok(!wire.stream.destroyed);
    if (reason === "pressure") pool.discardPrepared();
    else if (reason === "shutdown") pool.close();
    else await tick();
    assert.ok(wire.stream.destroyed, reason);
  }
});

test("losing a ready evaluator is distinct from changing the archive or rejecting a frame", async (t) => {
  for (const reason of ["between polls", "waiting", "changed", "rejected"]) {
    const { wire, open, file } = hybridFixture(t);
    const reader = open();
    wire.stream.push(hello);
    await reader.start();
    if (reason === "between polls") {
      const closed = once(wire.stream, "close");
      wire.stream.destroy();
      await closed;
    }
    const unavailable = reason === "between polls" || reason === "waiting";
    const result = assert.rejects(
      reader.request(z.any(), { op: "state" }),
      (error: Error & { code?: string }) => {
        if (unavailable) assert.equal(error.code, "POLICY_VALUE_UNAVAILABLE");
        else assert.match(error.message, /changed|refused/);
        return true;
      },
    );
    await tick();
    if (reason === "changed") writeFileSync(file(digest), "changed");
    if (reason === "rejected") wire.stream.push('{"error":"invalid selection"}\n');
    else wire.stream.destroy();
    await result;
    assert.equal(reader.available(), false);
    assert.equal(wire.sent.filter((s) => s.startsWith("{")).length, reason === "between polls" ? 0 : 1);
  }
});
