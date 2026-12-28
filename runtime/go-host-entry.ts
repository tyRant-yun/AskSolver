// The Go parent owns the workspace and is the only client of this private pipe.
import { createInterface } from "node:readline";
import { isAbsolute, resolve, join } from "node:path";
import { once } from "node:events";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { installDesktopProxy } from "./desktop-proxy.ts";
import { startRuntime } from "./server.ts";
import { configureGoResearch } from "./go-research.ts";
import { DesktopPlatform, schedulingProtocol } from "./desktop-platform.ts";
import { DesktopReaders } from "./go-policy-readers.ts";
import { goSolverOptions } from "./go-solver.ts";

declare const __GO_HOST_PRODUCT__: boolean;
declare const __GO_HOST_COMPACT__: {pin:string;adapter:string}|null;

const hex = z.string().regex(/^[a-f0-9]{64}$/);
const lines = createInterface({input: process.stdin, crlfDelay: Infinity});

function workspace(product: boolean, path?: string) {
  if (!product) {
    if (path !== undefined) throw Error("Unexpected workspace override");
    return resolve("dev-workspace");
  }
  // The host has locked this directory and isolated the child's environment.
  if (!path || !isAbsolute(path) || !process.env.LOCALAPPDATA ||
      resolve(path).toLowerCase() !== resolve(process.env.LOCALAPPDATA).toLowerCase() ||
      !resolve(path).toLowerCase().endsWith("\\asksolver\\desktopv1\\data")) {
    throw Error("Invalid desktop workspace");
  }
  return resolve(path);
}

async function run() {
  const input = lines[Symbol.asyncIterator]();
  const init = await input.next();
  if (init.done) throw Error("Missing host");
  const {pipe, key, host, dataDirectory, scheduler, httpProxy, httpsProxy, noProxy} = z.strictObject({
    pipe: hex, key: hex, host: z.string().regex(/^127\.0\.0\.1:\d{1,5}$/),
    dataDirectory: z.string().min(1).optional(),
    scheduler: z.literal(schedulingProtocol).optional(),
    httpProxy: z.string().optional(), httpsProxy: z.string().optional(), noProxy: z.string().optional(),
  }).parse(JSON.parse(init.value));
  installDesktopProxy({ httpProxy, httpsProxy, noProxy });
  const product = __GO_HOST_PRODUCT__;
  const directory = workspace(product, dataDirectory);
  const attachResearch = configureGoResearch({ directory, product });
  const solver = product ? goSolverOptions(import.meta.dirname) : {
    compact: __GO_HOST_COMPACT__ ? {root:import.meta.dirname,...__GO_HOST_COMPACT__} : undefined,
  };
  if (!product && solver.compact) {
    process.env.ASKSOLVER_PYTHON = join(solver.compact.root, "compact", "python", "python.exe");
  }
  const readers = product ? new DesktopReaders(directory) : undefined;
  const platform = product && scheduler ? new DesktopPlatform(()=>readers?.discardPrepared()) : undefined;
  const runtime = startRuntime({
    ...(platform ? { platform } : {}),
    ...solver,
    ...(readers && solver.compact ? { compact: { ...solver.compact, readers } } : {}),
    ...(product ? {desktopUiCulture: Intl.DateTimeFormat().resolvedOptions().locale} : {}),
    workspaceId: product ? "AskSolver.DesktopV1" : "go-host-v1",
    directory, serve:true, deferListen:true,
    frontendDirectory:resolve("dist"),
  });
  const {server} = runtime;
  // Only the private pipe uses this server. The Go gateway enforces header
  // and body timeouts, including an idle deadline for raw study uploads.
  // Node's default absolute request timeout also kills progressing uploads.
  server.requestTimeout = 0;
  let closeResearch: (() => Promise<void>) | undefined;
  try {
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
      if (!solver.compact && (req.url?.split("?",1)[0]==="/api/compact/import" || req.url==="/api/compact")) {
        res.writeHead(503, {"Content-Type":"application/json","Connection":"close"});
        res.end(JSON.stringify({ok:false,code:"COMPACT_UNAVAILABLE",message:"当前开发包未包含 Compact 引擎，无法导入研究档。"}));
        return;
      }
      if (!product && req.url?.split("?",1)[0]==="/api/research/access") {
        res.writeHead(403, {"Content-Type":"application/json"});
        res.end(JSON.stringify({ok:false,message:"开发宿主仅开放应用内研究，未启用外部 MCP。"}));
        return;
      }
      handle.call(server,req,res);
    });
    readers?.attach(server, host, key, platform);
    closeResearch = await attachResearch(runtime.research);
    server.listen("\\\\.\\pipe\\asksolver-go-"+pipe);
    await once(server, "listening");
    process.stdout.write("ready\n");
    await input.next();
  } finally {
    try {
      await closeResearch?.();
    } finally {
      platform?.close();
      readers?.close();
      await runtime.close();
    }
  }
}
run().then(() => process.exit(0)).catch(() => {
  process.stderr.write("业务服务未能启动或安全退出。\n");
  process.exit(1);
});
