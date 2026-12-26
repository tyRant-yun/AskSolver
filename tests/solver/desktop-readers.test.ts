import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { join, resolve } from "node:path";
import { Duplex } from "node:stream";
import { DesktopReaders } from "../../runtime/go-policy-readers.ts";

const host = "127.0.0.1:53719",
  key = "a".repeat(64);
const data = resolve("test-data");
const digest = "b".repeat(64);
const archive = join(data, "research", "library", digest + ".rls");

function setup() {
  const pool = new DesktopReaders(data);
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
      "asksolver-reader/1",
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
