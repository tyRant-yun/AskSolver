import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { installDesktopProxy } from "../../runtime/desktop-proxy.ts";
import { profiles } from "../../runtime/research/profiles.ts";
import { feedUrl, pullNoticeFeed } from "../../runtime/notices.ts";

async function loopback(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  return "http://127.0.0.1:" + address.port;
}

test("desktop provider probes and notices tunnel; local models never reach the proxy", async t => {
  const targets: string[] = [];
  const proxy = createServer((_, res) => { res.writeHead(502).end(); });
  proxy.on("connect", (req, socket) => {
    targets.push(req.url!);
    assert.equal(req.headers.authorization, undefined);
    socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
  });
  const local = createServer((_,res) => {
    res.writeHead(200, {"Content-Type":"text/event-stream"});
    res.write("data: first\n\n");
    res.end("data: [DONE]\n\n");
  });
  t.after(() => {
    for (const s of [proxy, local]) { s.closeAllConnections(); s.close(); }
  });
  const address = await loopback(proxy);
  const endpoint = await loopback(local);
  const restore = installDesktopProxy({httpProxy: address, httpsProxy: address, noProxy: "example.invalid"});
  assert(restore);
  t.after(restore);
  assert.equal(await (await fetch(endpoint)).text(), "data: first\n\ndata: [DONE]\n\n");
  assert.deepEqual(targets, []);
  const control = profiles("unused").control;
  for (const action of ["test", "test-tools"]) {
    await assert.rejects(control({ action, config: {
      provider: "openai", key: "fixture", model: "gpt-6.3-astra", reasoning:"low",
    }}), /连接测试失败/);
  }
  await assert.rejects(pullNoticeFeed(null, AbortSignal.timeout(3000)));
  assert.deepEqual(targets,[
    "api.openai.com:443", "api.openai.com:443", new URL(feedUrl).hostname + ":443",
  ]);
});

test("malformed desktop proxy leaves offline work available and does not fall back to direct egress", async t => {
  const restore = installDesktopProxy({httpsProxy:"invalid"});
  assert(restore);
  t.after(restore);
  await assert.rejects(fetch("https://unreachable.invalid/"), /Invalid desktop proxy configuration/);
  const local = createServer((_,res)=>res.end("ok"));
  t.after(()=>{local.closeAllConnections();local.close();});
  assert.equal(await (await fetch(await loopback(local))).text(), "ok");
});
