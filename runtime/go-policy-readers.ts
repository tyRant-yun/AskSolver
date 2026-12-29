import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import type { ManagedReaders } from "./engines/offline-study-reader.ts";

import {
  type DesktopPlatform,
  schedulingProtocol,
} from "./desktop-platform.ts";
import { StrategyChannel } from "./go-strategy-channel.ts";

const protocol = "asksolver-reader/1";
const reusable = "asksolver-reader/2";
const handoff = "asksolver-reader/3";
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
    ((req.url === "/_host/reader" &&
      (headers.upgrade?.[0] === protocol ||
        headers.upgrade?.[0] === reusable ||
        headers.upgrade?.[0] === handoff)) ||
      (req.url === "/_host/scheduler" &&
        headers.upgrade?.[0] === schedulingProtocol)) &&
    Object.keys(headers).every(
      (name) => allowed.has(name) && headers[name]?.length === 1,
    ) &&
    headers.host?.[0] === host &&
    headers.connection?.[0] === "Upgrade" &&
    value !== undefined &&
    Buffer.byteLength(value) === 64 &&
    timingSafeEqual(Buffer.from(value), Buffer.from(key))
  );
}

/** One product runtime, one locked data directory. A bound stream can
 * never return to the unbound reserve or change mode. */
export class DesktopReaders implements ManagedReaders {
  private readonly library: string;
  private readonly streams = new Set<Duplex>();
  private readonly idle = new Map<Duplex, NodeJS.Timeout | undefined>();
  private readonly reusable = new WeakSet<Duplex>();
  private readonly switchable = new WeakSet<Duplex>();
  private released?: { stream: Duplex };
  private strategies?: StrategyChannel;
  private readonly reclaim = new Set<() => void>();
  private deferPreparation = 0;
  private closed = false;

  constructor(directory: string) {
    this.library = join(directory, "research", "library");
  }

  attach(
    server: Server,
    host: string,
    key: string,
    platform?: DesktopPlatform,
  ) {
    server.on("upgrade", (req, stream, head) => {
      if (
        this.closed ||
        (req.url === "/_host/reader" && this.streams.size >= 2) ||
        head.length ||
        !authenticated(req, host, key)
      ) {
        stream.destroy();
        return;
      }
      const version = req.headersDistinct.upgrade![0];
      if (version === schedulingProtocol) {
        if (!platform?.attach(stream)) {
          stream.destroy();
          return;
        }
        stream.write(
          "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: " +
            schedulingProtocol +
            "\r\n\r\n",
        );
        return;
      }
      if (version === reusable || version === handoff)
        this.reusable.add(stream);
      if (version === handoff) this.switchable.add(stream);
      this.streams.add(stream);
      this.idle.set(stream, undefined);
      stream.on("error", () => stream.destroy());
      stream.once("end", () => stream.destroy());
      stream.once("close", () => {
        if (this.released?.stream === stream) this.released = undefined;
        clearTimeout(this.idle.get(stream));
        this.idle.delete(stream);
        this.streams.delete(stream);
      });
      stream.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: " +
          version +
          "\r\n\r\n",
      );
      stream.resume();
    });
  }

  canReuseStrategy() {
    return !!this.strategies && !this.strategies.closed;
  }

  onPressure(discardIdle: () => void) {
    this.reclaim.add(discardIdle);
    return () => this.reclaim.delete(discardIdle);
  }

  // The archive owner knows about live and paused roots. It alone may
  // release a bound interpreter. Never interrupt a subscriber or publication.
  discardPrepared() {
    this.deferPreparation = performance.now() + lifetimeMs;
    this.released?.stream.destroy();
    this.released = undefined;
    for (const [stream, timer] of this.idle) if (timer) stream.destroy();
    for (const discardIdle of this.reclaim) discardIdle();
  }

  // Only the serialized metric owner can offer a quiet stream. Transfer it
  // for this switch only. If opening the successor is cancelled or fails
  // its file checks, discard the interpreter on the next event-loop turn.
  releaseHybrid(stream: Duplex) {
    if (
      this.closed ||
      this.released ||
      !this.switchable.has(stream) ||
      this.idle.has(stream) ||
      !this.streams.has(stream) ||
      !stream.readable ||
      !stream.writable ||
      stream.destroyed ||
      stream.readableLength ||
      stream.writableLength
    )
      return false;
    stream.pause();
    const lease = { stream };
    this.released = lease;
    setImmediate(() => {
      if (this.released !== lease) return;
      this.released = undefined;
      stream.destroy();
    }).unref();
    return true;
  }

  // Opening the shelf may import the pinned modules, never a user's file.
  // Repeated requests do not extend the speculative process lifetime.
  prepare() {
    if (performance.now() < this.deferPreparation) return;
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
    if (mode === "strategy" && this.strategies && !this.strategies.closed)
      return this.strategies.open(digest);
    if (mode === "hybrid" && this.released) {
      const { stream } = this.released;
      this.released = undefined;
      if (!stream.destroyed && stream.readable && stream.writable) {
        // Go joins the old scheduler before binding this digest. StudyReader
        // waits for Core's new greeting before sending a single subscription.
        stream.write("hybrid " + digest + "\n");
        return stream;
      }
      stream.destroy();
    }
    for (const [stream, timer] of this.idle) {
      if (stream.destroyed || !stream.writable || !stream.readable) continue;
      clearTimeout(timer);
      this.idle.delete(stream);
      stream.pause();
      if (!timer) stream.write("prepare\n");

      // A deep link or newly imported policy can bypass the shelf. Overlap
      // the spare interpreter import with strategy, without selecting a file.
      if (mode === "strategy" && !timer) this.prepare();
      if (mode === "strategy" && this.reusable.has(stream)) {
        this.switchable.delete(stream);
        this.strategies = new StrategyChannel(stream);
        return this.strategies.open(digest);
      }
      stream.write(mode + " " + digest + "\n");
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
    this.released = undefined;
    for (const timer of this.idle.values()) clearTimeout(timer);
    this.idle.clear();
    this.reclaim.clear();
    for (const stream of this.streams) stream.destroy();
  }
}
