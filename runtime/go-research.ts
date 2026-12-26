import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import { isAbsolute, join } from "node:path";
import type { Duplex } from "node:stream";
import type { TLSSocket } from "node:tls";
import { operations, readOperations, type ResearchOperation } from "../contracts/research.ts";
import { pipeTLS, researchPipe } from "./go-research-pipe.ts";
import type { researchService } from "./research/service.ts";

type Research = Pick<ReturnType<typeof researchService>, "access" | "call" | "viewer" | "context">;

/**
 * One Node child owns one workspace. Configure before startRuntime captures
 * fetch. Only the verified product build may supply product=true. Await the
 * returned attachment before ready and its disposer before runtime.close().
 */
export function configureGoResearch(options: { directory: string; product: boolean }) {
  if (!isAbsolute(options.directory)) throw Error("Missing desktop workspace");
  process.env.ASKSOLVER_RESEARCH_FILE = join(options.directory, "research-v1.json");
  if (options.product !== true) {
    globalThis.fetch = async () => { throw Error("Offline development host"); };
    return async (_research?: Research) => async () => {};
  }
  return attachResearchPipe;
}

// Never forward a socket, header or route to the desktop HTTP handler. Only
// the existing research operations run here. Only the desktop can rotate
// the scope. A client cannot promote itself by editing its grant file.
async function attachResearchPipe(research?: Research) {
  if (!research || process.platform !== "win32") throw Error("Missing desktop research service");
  const { access, call, viewer, context } = research;
  const id = randomBytes(32).toString("hex");
  const connections = new Set<Duplex>();
  type Grant = { key: Buffer; scope: "read" | "compute"; intents: Set<string> };
  const authenticated = new WeakMap<Duplex, Grant>();
  const pending = new Set<Promise<void>>();
  let active: Grant | undefined;
  const server = createServer({
    ...pipeTLS,
    handshakeTimeout: 5000,
    requestTimeout: 10000,
    headersTimeout: 5000,
    pskCallback(socket: TLSSocket, identity: string) {
      if (!active || identity !== active.scope) return null;
      authenticated.set(socket, active);
      return active.key;
    },
  });
  server.maxConnections = 16;
  server.maxRequestsPerSocket = 1;
  server.on("secureConnection", (socket) => socket.disableRenegotiation());
  server.on("connection", (socket) => {
    if (!active) return socket.destroy();
    connections.add(socket);
    socket.once("close", () => connections.delete(socket));
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const grant = authenticated.get(req.socket);
    const current = () => !!grant && grant === active && !res.destroyed;
    res.setHeader("Connection", "close");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (!current() || req.method !== "POST" || req.url !== "/api/research" ||
        req.headers.origin !== undefined || req.headers.authorization !== undefined ||
        req.headers["x-riverline-session"] !== undefined ||
        req.headers["content-type"] !== "application/json") {
      res.writeHead(403).end();
      return;
    }
    const length = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length < 1 || length > 1024 * 1024) {
      res.writeHead(413).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const { tool, input } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!grant || !current() || typeof tool !== "string" || !Object.hasOwn(operations, tool) ||
        (grant.scope === "read" && !readOperations.has(tool as ResearchOperation))) {
      res.writeHead(403).end();
      return;
    }
    // Desktop previews and previews from a revoked grant confer no authority
    // to submit. The original service still validates plan, TTL, cost, source
    // and idempotency. Retrying a known intent in this grant reaches its job.
    if ((tool === "solve.submit" || tool === "experiment.submit") &&
        !grant.intents.has(input?.intentId)) {
      res.end(JSON.stringify({ ok: false, code: "STALE_PREVIEW",
        message: "请先检查作业，未提交的计划须在当前授权下重新预检。" }));
      return;
    }
    const reply = await call(tool, input, grant.scope === "compute");
    if (!current()) {
      res.destroy();
      return;
    }
    if ((tool === "solve.preview" || tool === "constraint.preview") && reply.ok &&
        reply.data && typeof reply.data === "object" && "intentId" in reply.data &&
        typeof reply.data.intentId === "string") {
      // At most the same 256 intents retained by lockService.issue.
      if (grant.intents.size >= 256) grant.intents.delete(grant.intents.values().next().value!);
      grant.intents.add(reply.data.intentId);
    }
    res.end(JSON.stringify(reply));
  }

  server.on("request", (req, res) => {
    // Disconnected clients can leave an accepted read settling in the reader.
    // Bound that work as well as the number of open sockets.
    if (pending.size >= server.maxConnections) {
      res.writeHead(503, { Connection: "close" }).end();
      return;
    }
    const task = handle(req, res);
    pending.add(task);
    void task.then(() => pending.delete(task), () => {
      pending.delete(task);
      res.destroy();
    });
  });

  // Include incomplete handshakes and slow bodies in revocation. An already
  // accepted job retains its own lifecycle. Never replay it on reconnect.
  const stop = access.bindResearchPipe(id, (next) => {
    active = next && { ...next, intents: new Set<string>() };
    for (const socket of connections) socket.destroy();
  });
  try {
    server.listen(researchPipe(id));
    await once(server, "listening");
  } catch (error) {
    stop();
    throw new Error("Cannot start desktop research pipe", { cause: error });
  }
  let closing: Promise<void> | undefined;
  async function shutdown() {
    stop();
    viewer.reset();
    context.reset();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await Promise.allSettled(pending);
  }
  const close = () => closing ??= shutdown();
  server.on("error", () => { void close(); });
  return close;
}
