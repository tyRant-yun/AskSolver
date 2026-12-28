import { createContext, useContext, useState } from "react";

export function rememberLazyMetrics<T>(cache: Map<string, T>, key: string, value: T, limit = 12) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value!);
}

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

type Lane = "values" | "equity";
type Job = {
  lane: Lane;
  key: string;
  controller: AbortController;
  urgent: boolean;
  users: number;
  run: () => Promise<void>;
  result: Promise<unknown>;
};

// Serialize EV and attribution. The independent EQ reader must stay usable
// during a long EV request. Callers share the producer, never their signal.
// A cancelled job can't publish even when a transport ignores AbortSignal.
export class ArchiveWork {
  private jobs = new Map<string, Job>();
  private running = new Set<Lane>();
  private entries = new Map<string, unknown>();
  private listeners = new Set<() => void>();
  private revision = 0;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  snapshot = () => this.revision;
  private changed() {
    ++this.revision;
    this.listeners.forEach((fn) => fn());
  }
  peek<T>(key: string) {
    return this.entries.get(key) as T | undefined;
  }
  forget(key: string, value: unknown) {
    if (this.entries.get(key) !== value || !this.entries.delete(key)) return;
    this.changed();
  }
  clear() {
    this.entries.clear();
    this.jobs.forEach((job) => job.controller.abort());
    this.jobs.clear();
    this.changed();
  }
  private pump(lane: Lane) {
    if (this.running.has(lane)) return;
    const waiting = [...this.jobs.values()].filter((job) => job.lane === lane);
    const job = waiting.find((item) => item.urgent) ?? waiting[0];
    if (!job) return;
    this.running.add(lane);
    void job.run().finally(() => {
      if (this.jobs.get(job.key) === job) this.jobs.delete(job.key);
      this.running.delete(lane);
      this.pump(lane);
    });
  }
  async read<T>(
    key: string,
    signal: AbortSignal,
    load: (signal: AbortSignal) => Promise<T>,
    urgent = true,
    cache = true,
    lane: Lane = "values",
  ): Promise<T> {
    signal.throwIfAborted();
    const hit = this.peek<T>(key);
    if (hit !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit;
    }
    let job = this.jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      const { promise, resolve, reject } = deferred<T>();
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
      const run = async () => {
        try {
          controller.signal.throwIfAborted();
          const value = await load(controller.signal);
          controller.signal.throwIfAborted();
          if (cache) {
            rememberLazyMetrics(this.entries, key, value, 24);
            this.changed();
          }
          resolve(value);
        } catch (error) {
          reject(error);
        }
      };
      job = { key, lane, controller, result: promise, users: 0, urgent, run };
      this.jobs.set(key, job);
    }
    job.users++;
    job.urgent ||= urgent;
    const cancelled = deferred<never>();
    const abort = () => cancelled.reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    queueMicrotask(() => this.pump(lane));
    try {
      return await Promise.race([job.result as Promise<T>, cancelled.promise]);
    } finally {
      signal.removeEventListener("abort", abort);
      if (!--job.users && this.jobs.get(key) === job) {
        this.jobs.delete(key);
        if (signal.aborted) job.controller.abort();
      }
    }
  }
}

export const ArchiveWorkContext = createContext<ArchiveWork | null>(null);
export function useArchiveWork() {
  const shared = useContext(ArchiveWorkContext);
  const [local] = useState(() => new ArchiveWork());
  return shared ?? local;
}
