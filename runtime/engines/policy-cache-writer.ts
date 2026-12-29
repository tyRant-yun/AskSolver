import { Worker } from "node:worker_threads";
import type { PolicyValueCache } from "./policy-value-cache.ts";

// The Go host build embeds the writer in its server bundle. Other
// hosts keep the in-process path and never resolve a worker from disk.
declare const __GO_POLICY_WRITER__: string;
type WriterConfig = ConstructorParameters<typeof PolicyValueCache>;

export type CacheWrite = {
  key: string;
  raw: Uint8Array<ArrayBuffer>;
  level: number;
  hits: string[];
  decision: Int32Array<SharedArrayBuffer>;
};

/** One writer per authenticated store. The owner serializes requests and
 * closes this thread only after the current transaction has settled. */
export class PolicyCacheWriter {
  private thread?: Worker;
  private idle?: NodeJS.Timeout;
  private retiring?: Promise<number>;
  publishing?: Promise<void>;

  static create() {
    if (typeof __GO_POLICY_WRITER__ === "string")
      return new PolicyCacheWriter();
  }

  async write(
    config: WriterConfig,
    record: Omit<CacheWrite, "decision">,
    current: () => boolean,
  ) {
    clearTimeout(this.idle);
    await this.retiring;
    if (!current()) return false;
    const thread = (this.thread ??= this.start(config));
    thread.ref();
    const decision = new Int32Array(new SharedArrayBuffer(8));
    try {
      return await new Promise<boolean>((resolve) => {
        let release: (() => void) | undefined;
        const finish = (saved: boolean) => {
          thread.off("message", reply);
          thread.off("exit", failed);
          this.publishing = undefined;
          release?.();
          resolve(saved);
        };
        const failed = () => finish(false);
        const reply = (message: unknown) => {
          if (message === "begin") {
            // The owner runs lookups synchronously. Once it acknowledges
            // this message, all earlier lookups have closed their handles.
            this.publishing = new Promise<void>((done) => (release = done));
            Atomics.store(decision, 1, 1);
            Atomics.notify(decision, 1);
            return;
          }
          if (message !== "commit") return finish(message === true);
          // The worker is the only side allowed to wait. A cancelled or
          // replaced flight rolls back, including its tentative evictions.
          let allow = false;
          try {
            allow = current();
          } catch {
            // The reader will report the original failure after rollback.
          }
          Atomics.store(decision, 0, allow ? 1 : -1);
          Atomics.notify(decision, 0);
        };
        thread.on("message", reply);
        thread.once("exit", failed);
        try {
          thread.postMessage({ ...record, decision } satisfies CacheWrite, [
            record.raw.buffer,
          ]);
        } catch {
          failed();
        }
      });
    } finally {
      if (this.thread === thread) {
        thread.unref();
        this.idle = setTimeout(() => void this.close(), 10_000);
        this.idle.unref();
      }
    }
  }

  private start(config: WriterConfig) {
    const thread = new Worker(new URL(__GO_POLICY_WRITER__), {
      workerData: config,
      execArgv: [],
      name: "policy-cache",
    });
    // A failed worker exits and settles its pending write as a cache miss.
    thread.on("error", () => {});
    thread.once("exit", () => {
      if (this.thread === thread) this.thread = undefined;
    });
    return thread;
  }

  async close() {
    clearTimeout(this.idle);
    const thread = this.thread;
    this.thread = undefined;
    if (thread) this.retiring = thread.terminate();
    await this.retiring;
  }
}
