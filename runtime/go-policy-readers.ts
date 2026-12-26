import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import type { ManagedReaders } from "./engines/offline-study-reader.ts";

const protocol = "asksolver-reader/1";
const allowed = new Set([
  "host",
  "upgrade",
  "connection",
  "x-host-internal",
  "user-agent",
]);
const lifetimeMs = 8_000;

// HTTP upgrades bypass the normal request handler. Only the PID-checked Go
// transport can supply the internal key. There is no browser-facing route.
function authenticated(req: IncomingMessage, host: string, key: string) {
  const headers = req.headersDistinct;
  const value = headers["x-host-internal"]?.[0];
  return (
    req.method === "GET" &&
    req.url === "/_host/reader" &&
    Object.keys(headers).every(
      (name) => allowed.has(name) && headers[name]?.length === 1,
    ) &&
    headers.host?.[0] === host &&
    headers.connection?.[0] === "Upgrade" &&
    headers.upgrade?.[0] === protocol &&
    value !== undefined &&
    Buffer.byteLength(value) === 64 &&
    timingSafeEqual(Buffer.from(value), Buffer.from(key))
  );
}

/** One product runtime, one locked data directory. A borrowed duplex stream
 * is never returned to the reserve. StudyReader owns it until close or EOF. */
export class DesktopReaders implements ManagedReaders {
  private readonly library: string;
  private readonly streams = new Set<Duplex>();
  private readonly idle = new Map<Duplex, NodeJS.Timeout | undefined>();
  private closed = false;

  constructor(directory: string) {
    this.library = join(directory, "research", "library");
  }

  attach(server: Server, host: string, key: string) {
    server.on("upgrade", (req, stream, head) => {
      if (
        this.closed ||
        this.streams.size >= 2 ||
        head.length ||
        !authenticated(req, host, key)
      ) {
        stream.destroy();
        return;
      }
      this.streams.add(stream);
      this.idle.set(stream, undefined);
      stream.on("error", () => stream.destroy());
      stream.once("end", () => stream.destroy());
      stream.once("close", () => {
        clearTimeout(this.idle.get(stream));
        this.idle.delete(stream);
        this.streams.delete(stream);
      });
      stream.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: " +
          protocol +
          "\r\n\r\n",
      );
      stream.resume();
    });
  }

  // Opening the shelf may import the pinned modules, never a user's file.
  // Repeated requests do not extend the speculative process lifetime.
  prepare() {
    for (const [stream, timer] of this.idle) {
      if (timer || stream.destroyed) continue;
      stream.write("prepare\n");
      this.idle.set(
        stream,
        setTimeout(() => stream.destroy(), lifetimeMs).unref(),
      );
    }
  }

  take(archive: string, digest: string, mode: "strategy" | "hybrid") {
    if (this.closed) throw Error("Desktop readers closed");
    if (
      !/^[a-f0-9]{64}$/.test(digest) ||
      archive !== join(this.library, digest + ".rls")
    )
      throw Error("Invalid managed archive binding");
    for (const [stream, timer] of this.idle) {
      if (stream.destroyed || !stream.writable || !stream.readable) continue;
      clearTimeout(timer);
      this.idle.delete(stream);
      stream.pause();
      if (!timer) stream.write("prepare\n");
      stream.write(mode + " " + digest + "\n");
      // A deep link or newly imported policy can bypass the shelf. Overlap
      // the spare interpreter import with strategy, without selecting a file.
      if (mode === "strategy" && !timer) this.prepare();
      return stream;
    }
    // A busy reserve cannot evict an existing study. Use the same pinned
    // direct reader only before dispatch, never retry a failed bound stream.
    return undefined;
  }

  // Upgraded connections aren't idle HTTP connections. Close all of them
  // before asking the owning HTTP server to join its pending requests.
  close() {
    this.closed = true;
    for (const timer of this.idle.values()) clearTimeout(timer);
    this.idle.clear();
    for (const stream of this.streams) stream.destroy();
  }
}
