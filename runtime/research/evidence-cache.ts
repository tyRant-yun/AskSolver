import { createHash } from "node:crypto";
import { z } from "zod";
import {
  canonicalNodeTarget,
  evidenceProjectionKey,
  harnessNodeIdentity,
  sha,
  type HarnessNodeIdentity,
} from "../../contracts/research-harness.ts";

export type EvidenceProjectionKey = z.infer<typeof evidenceProjectionKey>;
const requestSchema = canonicalNodeTarget.extend({
  authorizationScopeSha256: sha,
  classificationVersion: evidenceProjectionKey.shape.classificationVersion,
  qualityRevisionSha256: sha,
  includeValues: z.boolean(),
});
export type RangeSnapshotRequest = z.infer<typeof requestSchema>;
export type RangeSnapshotLoad<T> = {
  value: T;
  identity: HarnessNodeIdentity;
  // Trusted reader verifies complete physical legal coverage. This is not a
  // model-supplied "ok", nor does deferred strategy imply missing legal rows.
  complete: boolean;
};
export type SnapshotResult<T> = {
  value: T;
  reused: boolean;
  key: EvidenceProjectionKey | null;
};
type Hooks<T> = {
  // Must check current permissions/attempt, not merely a token/hash equality.
  authorize: () => void | boolean | Promise<void | boolean>;
  // Recheck the currently authenticated manifest/physical identity, capability
  // and request quality revision. False = unable to prove an immutable reuse;
  // throw for revoked/stale/invalid sources. Must not materialize values.
  revalidate: (key: EvidenceProjectionKey) => boolean | Promise<boolean>;
  load: () => Promise<RangeSnapshotLoad<T>>;
  signal?: AbortSignal;
};
const defaultLimits = {
  maxEntries: 16,
  maxBytes: 8 * 1024 * 1024,
  maxEntryBytes: 2 * 1024 * 1024,
};
type Limits = typeof defaultLimits;
const digest = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

export function rangeSnapshotQuerySha256(
  q: Pick<RangeSnapshotRequest, "studyId" | "path" | "seat" | "includeValues">,
) {
  const target = canonicalNodeTarget.parse({
    studyId: q.studyId,
    path: q.path,
    seat: q.seat,
  });
  return digest(
    JSON.stringify({
      operation: "range.snapshot",
      ...target,
      includeValues: q.includeValues,
    }),
  );
}
function problem(code: string) {
  return Object.assign(Error(code), { code });
}
function sameTarget(i: HarnessNodeIdentity, q: RangeSnapshotRequest) {
  return (
    i.studyId === q.studyId &&
    i.seat === q.seat &&
    JSON.stringify(i.path) === JSON.stringify(q.path)
  );
}
function cacheable(i: HarnessNodeIdentity, request: RangeSnapshotRequest) {
  if (i.valueAvailability === "error") return false;
  return (
    !request.includeValues ||
    i.valueAvailability === "archived-ready" ||
    i.valueAvailability === "fixed-policy-ready"
  );
}
// Cache only plain finite, acyclic data. Reject oversize before copying, and
// keep insertion failure independent of a successful trusted read.
function boundedCopy<T>(
  value: T,
  limit: number,
): { value: T; bytes: number } | undefined {
  try {
    let inspected = 0;
    const seen = new WeakSet<object>();
    function validate(x: unknown, depth = 0): void {
      if (++inspected > 300_000 || depth > 40) throw Error("bounded data");
      if (
        x === null ||
        x === undefined ||
        typeof x === "boolean" ||
        typeof x === "string"
      )
        return;
      if (typeof x === "number" && Number.isFinite(x)) return;
      if (typeof x !== "object" || seen.has(x)) throw Error("non-json data");
      if (
        !Array.isArray(x) &&
        Object.getPrototypeOf(x) !== Object.prototype &&
        Object.getPrototypeOf(x) !== null
      )
        throw Error("non-json object");
      seen.add(x);
      for (const child of Object.values(x)) validate(child, depth + 1);
      seen.delete(x);
    }
    validate(value);
    const json = JSON.stringify(value);
    if (typeof json !== "string") return;
    const bytes = Buffer.byteLength(json, "utf8");
    if (bytes > limit) return;
    const copy = structuredClone(value);
    function freeze(x: unknown) {
      if (!x || typeof x !== "object" || Object.isFrozen(x)) return;
      for (const v of Object.values(x)) freeze(v);
      Object.freeze(x);
    }
    freeze(copy);
    return { value: copy, bytes };
  } catch {
    return;
  }
}
type Entry<T> = {
  value: T;
  key: EvidenceProjectionKey;
  bytes: number;
  studyId: string;
};
/** In-memory, bounded, read-through cache for one authorized attempt.
 * No user-visible data is retained after clear; no global/session disk cache.
 * A raw snapshot is keyed by its complete target, not the later group filter.
 */
export function createRangeSnapshotCache<T>(options: Partial<Limits> = {}) {
  const limits = { ...defaultLimits, ...options };
  for (const [name, n] of Object.entries(limits)) {
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > defaultLimits[name as keyof Limits]
    )
      throw Error("invalid bounded cache limits");
  }
  if (limits.maxEntryBytes > limits.maxBytes)
    limits.maxEntryBytes = limits.maxBytes;
  const cache = new Map<string, Entry<T>>();
  let bytes = 0,
    generation = 0,
    hits = 0,
    misses = 0,
    loads = 0,
    evictions = 0,
    rejected = 0,
    invalidations = 0;
  function remove(id: string, eviction = false) {
    const entry = cache.get(id);
    if (!entry) return;
    bytes -= entry.bytes;
    cache.delete(id);
    if (eviction) evictions++;
  }
  function clear() {
    generation++;
    invalidations += cache.size;
    cache.clear();
    bytes = 0;
  }
  function invalidateStudy(studyId: string) {
    // Also invalidate an in-flight admission, even if no value was stored yet.
    generation++;
    for (const [id, entry] of cache)
      if (entry.studyId === studyId) {
        invalidations++;
        remove(id);
      }
  }
  async function authorized(h: Hooks<T>) {
    h.signal?.throwIfAborted();
    if ((await h.authorize()) === false)
      throw problem("INFORMATION_RESTRICTED");
    h.signal?.throwIfAborted();
  }
  async function read(
    raw: RangeSnapshotRequest,
    h: Hooks<T>,
  ): Promise<SnapshotResult<T>> {
    await authorized(h);
    const q = requestSchema.parse(raw);
    const querySha256 = rangeSnapshotQuerySha256(q);
    const route = digest(
      JSON.stringify({
        scope: q.authorizationScopeSha256,
        querySha256,
        classification: q.classificationVersion,
        quality: q.qualityRevisionSha256,
      }),
    );
    const candidate = cache.get(route);
    if (candidate) {
      const seen = generation;
      try {
        const verified = await h.revalidate(candidate.key);
        await authorized(h);
        if (verified && seen === generation && cache.get(route) === candidate) {
          hits++;
          cache.delete(route);
          cache.set(route, candidate);
          // The copied value and key are frozen; caller projections cannot
          // mutate the original receipt or a future verified reuse.
          return { value: candidate.value, reused: true, key: candidate.key };
        }
      } catch (e) {
        remove(route);
        throw e;
      }
      remove(route);
      rejected++;
    }
    await authorized(h);
    misses++;
    loads++;
    const seen = generation;
    const loaded = await h.load();
    await authorized(h);
    const identity = harnessNodeIdentity.parse(loaded.identity);
    if (!sameTarget(identity, q)) throw problem("OFFLINE_ARCHIVE_INVALID");
    const fresh = { value: loaded.value, reused: false, key: null };
    if (
      loaded.complete !== true ||
      !cacheable(identity, q) ||
      seen !== generation
    ) {
      rejected++;
      return fresh;
    }
    const key = evidenceProjectionKey.parse({
      authorizationScopeSha256: q.authorizationScopeSha256,
      identity,
      querySha256,
      classificationVersion: q.classificationVersion,
      projection: "exact",
    });
    // Charge the actual immutable key as well as the data against both caps.
    const copied = boundedCopy(
      { key, value: loaded.value },
      limits.maxEntryBytes,
    );
    if (!copied) {
      rejected++;
      return fresh;
    }
    const verified = await h.revalidate(copied.value.key);
    await authorized(h);
    if (!verified || seen !== generation) {
      rejected++;
      return fresh;
    }
    const entry = {
      key: copied.value.key,
      value: copied.value.value,
      studyId: q.studyId,
      bytes: copied.bytes,
    };
    remove(route);
    while (
      cache.size >= limits.maxEntries ||
      bytes + entry.bytes > limits.maxBytes
    ) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      remove(oldest, true);
    }
    cache.set(route, entry);
    bytes += entry.bytes;
    return { value: entry.value, reused: false, key: entry.key };
  }
  return {
    read,
    clear,
    invalidateStudy,
    stats: () => ({
      hits,
      misses,
      loads,
      evictions,
      rejected,
      invalidations,
      entries: cache.size,
      bytes,
    }),
  };
}
