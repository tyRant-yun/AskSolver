import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import { isAbsolute, join } from "node:path";
import type { Duplex } from "node:stream";
import type { TLSSocket } from "node:tls";
import { readOperations, type ResearchOperation } from "../contracts/research.ts";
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
  return attachReadPipe;
}

// Never forward a socket, header or route to the desktop HTTP handler. Only
// the existing research operations run here, always with compute=false.
async function attachReadPipe(research?: Research) {
  if (!research || process.platform !== "win32") throw Error("Missing desktop research service");
  const { access, call, viewer, context } = research;
  const id = randomBytes(32).toString("hex");
  const connections = new Set<Duplex>();
  const authenticated = new WeakMap<Duplex, Buffer>();
  const pending = new Set<Promise<void>>();
  let secret: Buffer | undefined;
  const server = createServer({
    ...pipeTLS,
    handshakeTimeout: 5000,
    requestTimeout: 10000,
    headersTimeout: 5000,
    pskCallback(socket: TLSSocket, identity: string) {
      if (!secret || identity !== "read") return null;
      authenticated.set(socket, secret);
      return secret;
    },
  });
  server.maxConnections = 16;
  server.maxRequestsPerSocket = 1;
  server.on("secureConnection", (socket) => socket.disableRenegotiation());
  server.on("connection", (socket) => {
    if (!secret) return socket.destroy();
    connections.add(socket);
    socket.once("close", () => connections.delete(socket));
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const grant = authenticated.get(req.socket);
    const current = () => !!grant && grant === secret && !res.destroyed;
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
    if (!current() || typeof tool !== "string" || !readOperations.has(tool as ResearchOperation)) {
      res.writeHead(403).end();
      return;
    }
    const reply = await call(tool, input, false);
    if (current()) res.end(JSON.stringify(reply));
    else res.destroy();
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
  // accepted read may settle, but its reply cannot cross a grant boundary.
  const stop = access.bindReadPipe(id, (next) => {
    secret = next;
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
