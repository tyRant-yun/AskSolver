// Development host only. No TCP listener and no production CLI fallback.
import { createInterface } from "node:readline";
import { resolve, join } from "node:path";
import { startRuntime } from "./server.ts";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

declare const __GO_HOST_COMPACT__: {pin:string;adapter:string}|null;

const hex = z.string().regex(/^[a-f0-9]{64}$/);
const lines = createInterface({input: process.stdin, crlfDelay: Infinity});
async function run() {
  const input = lines[Symbol.asyncIterator]();
  const init = await input.next();
  if (init.done) throw Error("Missing host");
  const {pipe, key, host} = z.strictObject({
    pipe: hex, key: hex, host: z.string().regex(/^127\.0\.0\.1:\d{1,5}$/),
  }).parse(JSON.parse(init.value));
  const directory = resolve("dev-workspace");
  process.env.ASKSOLVER_RESEARCH_FILE = join(directory,"local-grant.json");
  // No model or notice traffic from this offline slice.
  globalThis.fetch = async () => { throw Error("Offline development host"); };
  // Only the build can supply the binding. The product validates every file and
  // executable handshake before opening the pipe, including the packaged Study reader.
  const compact = __GO_HOST_COMPACT__ ? {root:import.meta.dirname,...__GO_HOST_COMPACT__} : undefined;
  if(compact) process.env.ASKSOLVER_PYTHON=join(compact.root,"compact","python","python.exe");
  const runtime = startRuntime({
    compact,
    workspaceId:"go-host-v1", directory, serve:true, deferListen:true,
    frontendDirectory:resolve("dist"),
  });
  const {server} = runtime;
  const handlers = server.listeners("request") as import("node:http").RequestListener[];
  if (handlers.length !== 1) throw Error("Unexpected runtime wiring");
  const [handle] = handlers;
  server.off("request", handle);
  server.on("request", (req,res) => {
    const auth = req.headers["x-host-internal"];
    delete req.headers["x-host-internal"];
    if (typeof auth !== "string" || Buffer.byteLength(auth)!==64 ||
        !timingSafeEqual(Buffer.from(auth), Buffer.from(key)) ||
        req.headers.host!==host || (req.headers.origin!==undefined && req.headers.origin!=="http://"+host) ||
        (req.method==="POST" && !req.headers.origin)) {
      res.writeHead(403, {"Connection":"close"}).end();
      return;
    }
    if (!compact && (req.url?.split("?",1)[0]==="/api/compact/import" || req.url==="/api/compact")) {
      res.writeHead(503, {"Content-Type":"application/json","Connection":"close"});
      res.end(JSON.stringify({ok:false,code:"COMPACT_UNAVAILABLE",message:"当前开发包未包含 Compact 引擎，无法导入研究档。"}));
      return;
    }
    // A named pipe has no localPort. This build never issues TCP MCP grants.
    if (req.url==="/api/research/access") {
      res.writeHead(403, {"Content-Type":"application/json"});
      res.end(JSON.stringify({ok:false,message:"开发宿主仅开放应用内研究，未启用外部 MCP。"}));
      return;
    }
    handle.call(server,req,res);
  });
  server.listen("\\\\.\\pipe\\asksolver-go-"+pipe, () => {
    process.stdout.write("ready\n");
  });
  await input.next(); // explicit shutdown or parent's EOF
  await runtime.close(); // includes pending writes, interrupted job recovery and agent disposal
  process.exit(0);
}
run().catch(() => {
  process.stderr.write("业务服务未能启动或安全退出。\n");
  process.exit(1);
});
