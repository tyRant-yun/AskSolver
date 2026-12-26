import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { archivePublicationIdentity, managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { localHttp } from "../../runtime/local-http.ts";
import { notebooks } from "../../runtime/research/notebook.ts";
import { startRuntime } from "../../runtime/server.ts";

function gate() {
  let open!: () => void;
  const ready = new Promise<void>((resolve) => { open = resolve; });
  return { open, ready };
}

async function bounded<T>(task: Promise<T>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([task, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error("shutdown stalled")), 2000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-shutdown-"));
  const rt = startRuntime({ port: 0, directory, studyConfig: "", workspaceId: "shutdown" });
  t.after(async () => {
    await rt.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await once(rt.server, "listening");
  const port = (rt.server.address() as { port: number }).port;
  const origin = "http://127.0.0.1:" + port;
  const { token } = await (await fetch(origin + "/api/analysis/session")).json();
  const headers = { origin, "x-riverline-session": token, "content-type": "application/json" };
  return { rt, origin, port, headers, directory };
}

test("shutdown releases a preconnect but drains a slow notebook save exactly once", async (t) => {
  const { rt, port, directory, headers, origin } = await fixture(t);
  const dispose = t.mock.method(rt.service, "close");
  const idle = connect(port, "127.0.0.1");
  const agent = new Agent({ keepAlive: true });
  const scope = origin + "/chat/completions";
  const data = { revision: 0, useMemory: false, memory: "local fixture", chats: [] };
  const body = JSON.stringify({ scope, data });
  const accepted = once(rt.server, "request");
  const idleClosed = once(idle, "close");
  try {
    await once(idle, "connect");
    const save = request(origin + "/api/research/notebook", {
      agent, method: "POST", headers: { ...headers, "content-length": Buffer.byteLength(body) },
    });
    const response = once(save, "response");
    save.write(body.slice(0, -1));
    await accepted;
    const start = performance.now();
    const stopped = rt.close();
    assert.equal(rt.close(), stopped);
    assert.equal(rt.server.listening, false);
    assert.equal(dispose.mock.callCount(), 0);
    save.end(body.slice(-1));
    const [res] = await response;
    let raw = "";
    for await (const chunk of res) raw += chunk;
    assert.equal(JSON.parse(raw).ok, true);
    await bounded(Promise.all([stopped, idleClosed]));
    t.diagnostic("save + idle close ms " + (performance.now() - start).toFixed(1));
    assert.equal(dispose.mock.callCount(), 1);
    assert.deepEqual(notebooks(directory)({ scope }), { ok: true, data: { ...data, revision: 1 } });
  } finally {
    idle.destroy();
    agent.destroy();
  }
});

test("a disconnected caller cannot race shutdown past a pending catalog ACK", async (t) => {
  const { rt, origin, headers, directory } = await fixture(t);
  const entered = gate(), release = gate();
  const digest = "a".repeat(64);
  // Exercise the real publication transaction with an opaque four-byte storage fixture.
  const book = managedStudies(directory), id = randomUUID(), path = join(book.library, id + ".rls");
  writeFileSync(path, "good");
  const identity = archivePublicationIdentity(path);
  const order: string[] = [];
  t.mock.method(rt.service, "executeAsync", async () => {
    entered.open();
    await release.ready;
    book.publishGpu(id, {
      mode: "compact", manifestSha256: digest, gameId: "b".repeat(64), archiveBytes: 4,
      board: ["2c", "3d", "4h"], nodes: 1, analysisProfile: "fixed-policy-lazy/1",
    }, "fixture", identity);
    order.push("ack");
    return { ok: true };
  });
  const client = new AbortController();
  const reply = fetch(origin + "/api/analysis/call", {
    method: "POST", headers, body: "{}", signal: client.signal,
  });
  try {
    await bounded(entered.ready);
    client.abort();
    await assert.rejects(reply, { name: "AbortError" });
    const socketsClosed = once(rt.server, "close");
    const stopped = rt.close().then(() => order.push("closed"));
    await socketsClosed;
    await tick();
    assert.deepEqual(order, []);
    release.open();
    await stopped;
    assert.deepEqual(order, ["ack", "closed"]);
    assert.equal(managedStudies(directory).list().entries[0].receipt.manifestSha256, digest);
    assert.equal(readFileSync(join(book.library, digest + ".rls"), "utf8"), "good");
  } finally {
    release.open();
  }
});

test("aborting a streamed conversation releases the local provider and runtime", async (t) => {
  const { rt, origin, headers } = await fixture(t);
  const started = gate(), disconnected = gate();
  const provider = localHttp(async (req, res) => {
    res.once("close", disconnected.open);
    req.resume();
    started.open();
    await disconnected.ready;
  }, async () => {});
  provider.server.listen(0, "127.0.0.1");
  await once(provider.server, "listening");
  const port = (provider.server.address() as { port: number }).port;
  const client = new AbortController();
  try {
    const res = await fetch(origin + "/api/research/agent", {
      method: "POST", headers, signal: client.signal,
      body: JSON.stringify({
        turn: randomUUID(), focus: null, history: [], question: "Explain a check.",
        config: { provider: "compatible", key: "", model: "fixture",
          endpoint: "http://127.0.0.1:" + port + "/chat/completions" },
      }),
    });
    assert.match(res.headers.get("content-type") ?? "", /ndjson/);
    const reader = res.body!.getReader();
    assert.equal((await reader.read()).done, false);
    await bounded(started.ready);
    const start = performance.now();
    client.abort();
    await bounded(Promise.all([rt.close(), disconnected.ready]));
    t.diagnostic("stream cancel + provider disconnect + runtime close ms " + (performance.now() - start).toFixed(1));
  } finally {
    client.abort();
    await provider.close();
  }
});

test("closing during a slow response delivers the final chunk without a keep-alive wait", async (t) => {
  const release = gate();
  const http = localHttp(async (_, res) => {
    res.write("first");
    await release.ready;
    res.end("last");
  }, async () => {});
  http.server.listen(0, "127.0.0.1");
  await once(http.server, "listening");
  const port = (http.server.address() as { port: number }).port;
  try {
    const res = await fetch("http://127.0.0.1:" + port);
    const start = performance.now();
    const stopped = http.close();
    await tick();
    release.open();
    assert.equal(await res.text(), "firstlast");
    await bounded(stopped);
    t.diagnostic("last chunk + close ms " + (performance.now() - start).toFixed(1));
  } finally {
    release.open();
    await http.close();
  }
});
