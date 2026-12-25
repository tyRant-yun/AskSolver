import test from "node:test";
import assert from "node:assert/strict";
import {
  createRangeSnapshotCache,
  rangeSnapshotQuerySha256,
  type RangeSnapshotRequest,
} from "../../runtime/research/evidence-cache.ts";
import {
  harnessNodeIdentity,
  harnessVersion,
  evidenceProjectionKey,
  type HarnessNodeIdentity,
} from "../../contracts/research-harness.ts";

const a = "a".repeat(64),
  b = "b".repeat(64),
  c = "c".repeat(64),
  d = "d".repeat(64);
const identity = harnessNodeIdentity.parse({
  version: harnessVersion,
  studyId: a,
  path: [0, 0, "2h"],
  seat: 0,
  gameId: b,
  contextId: c,
  archiveKind: "policy-lossless-1",
  rootBoard: ["Ah", "Ks", "8s"],
  board: ["Ah", "Ks", "8s", "2h"],
  kind: "decision",
  actor: 0,
  actions: ["check", "bet-to:500"],
  scope: "complete-tree",
  encoding: "raw-average-fp32",
  valueAvailability: "deferred",
  evaluatorSha256: null,
});
const request: RangeSnapshotRequest = {
  authorizationScopeSha256: d,
  qualityRevisionSha256: a,
  studyId: a,
  path: identity.path,
  seat: 0,
  classificationVersion: "fixture/1",
  includeValues: false,
};
function setup() {
  let authorized = true,
    valid = true,
    complete = true,
    reads = 0,
    validations = 0,
    authorizationChecks = 0;
  let current: HarnessNodeIdentity = identity;
  const cache = createRangeSnapshotCache<{
    rows: { combo: string; ev: number | null }[];
  }>();
  const value = { rows: [{ combo: "QsJs", ev: null }] };
  const hooks = {
    authorize: () => {
      authorizationChecks++;
      return authorized;
    },
    revalidate: () => {
      validations++;
      return valid;
    },
    load: async () => {
      reads++;
      return { value, identity: current, complete };
    },
  };
  return {
    cache,
    hooks,
    value,
    setAuthorized: (v: boolean) => {
      authorized = v;
    },
    setValid: (v: boolean) => {
      valid = v;
    },
    setComplete: (v: boolean) => {
      complete = v;
    },
    setIdentity: (v: HarnessNodeIdentity) => {
      current = v;
    },
    stats: () => ({ reads, validations, authorizationChecks }),
  };
}
test("same raw snapshot is immutable and reused only after fresh permission + identity revalidation", async () => {
  const f = setup();
  const first = await f.cache.read(request, f.hooks);
  const second = await f.cache.read({ ...request }, f.hooks);
  assert.equal(first.reused, false);
  assert.equal(second.reused, true);
  assert.deepEqual(first.value, second.value);
  assert(evidenceProjectionKey.safeParse(second.key).success);
  assert.equal(second.key?.querySha256, rangeSnapshotQuerySha256(request));
  f.value.rows[0].combo = "AcKc"; // source is not aliased.
  assert.equal(second.value.rows[0].combo, "QsJs");
  assert.throws(() => {
    second.value.rows[0].ev = 0;
  }, TypeError);
  assert.equal(second.value.rows[0].ev, null);
  assert.equal(f.stats().reads, 1);
  assert.equal(f.stats().validations, 2);
  assert(f.stats().authorizationChecks >= 5);
  // Access is rechecked before even finding an existing hit.
  f.setAuthorized(false);
  await assert.rejects(
    f.cache.read(request, f.hooks),
    /INFORMATION_RESTRICTED/,
  );
  assert.equal(f.stats().reads, 1);
});
test("scope, evaluator/value intent, classification, and quality revision do not share stale entries", async () => {
  const f = setup();
  await f.cache.read(request, f.hooks);
  for (const q of [
    { ...request, authorizationScopeSha256: c },
    { ...request, classificationVersion: "fixture/2" },
    { ...request, qualityRevisionSha256: b },
  ]) {
    assert.equal((await f.cache.read(q, f.hooks)).reused, false);
  }
  const values = { ...request, includeValues: true };
  for (let i = 0; i < 2; i++) {
    const r = await f.cache.read(values, f.hooks);
    assert.equal(r.reused, false);
    assert.equal(r.key, null);
    assert.equal(r.value.rows[0].ev, null);
  }
  f.setIdentity({
    ...identity,
    valueAvailability: "fixed-policy-ready",
    evaluatorSha256: a,
  });
  assert.equal((await f.cache.read(values, f.hooks)).reused, false);
  assert.equal((await f.cache.read(values, f.hooks)).reused, true);
  f.setValid(false); // Neither a changed evaluator nor unavailable identity can reuse.
  f.setIdentity({
    ...identity,
    valueAvailability: "fixed-policy-ready",
    evaluatorSha256: b,
  });
  const changed = await f.cache.read(values, f.hooks);
  assert.equal(changed.reused, false);
  assert.equal(changed.key, null);
});
test("partial, failed, cancelled and wrong-target results are not cached", async () => {
  const f = setup();
  f.setComplete(false);
  assert.equal((await f.cache.read(request, f.hooks)).key, null);
  assert.equal((await f.cache.read(request, f.hooks)).reused, false);
  f.setComplete(true);
  const c = new AbortController();
  await assert.rejects(
    f.cache.read(request, {
      ...f.hooks,
      signal: c.signal,
      load: async () => {
        c.abort();
        return f.hooks.load();
      },
    }),
    /abort/i,
  );
  await assert.rejects(
    f.cache.read(request, {
      ...f.hooks,
      load: async () => {
        throw Error("read failure");
      },
    }),
    /read failure/,
  );
  f.setIdentity({ ...identity, seat: 1 });
  await assert.rejects(
    f.cache.read(request, f.hooks),
    /OFFLINE_ARCHIVE_INVALID/,
  );
  assert.equal(f.cache.stats().entries, 0);
});
test("bounded LRU and invalidation retain no cross-study or oversized value", async () => {
  const f = setup();
  const tiny = createRangeSnapshotCache<{
    rows: { combo: string; ev: number | null }[];
  }>({ maxEntries: 1 });
  await tiny.read(request, f.hooks);
  await tiny.read({ ...request, qualityRevisionSha256: b }, f.hooks);
  assert.equal(tiny.stats().entries, 1);
  assert.equal(tiny.stats().evictions, 1);
  tiny.invalidateStudy(a);
  assert.equal(tiny.stats().entries, 0);
  f.setComplete(true);
  const oversize = createRangeSnapshotCache<typeof f.value>({
    maxEntryBytes: 64,
    maxBytes: 64,
  });
  const r = await oversize.read(request, f.hooks);
  assert.equal(r.reused, false);
  assert.equal(r.key, null);
  assert.equal(oversize.stats().bytes, 0);
  f.cache.clear();
  assert.equal(f.cache.stats().bytes, 0);
});
test("a concurrent invalidate during hit verification cannot revive old cached data", async () => {
  const f = setup();
  await f.cache.read(request, f.hooks);
  let unlock: () => void = () => {},
    notify: () => void = () => {};
  const entered = new Promise<void>((r) => {
    notify = r;
  });
  const wait = new Promise<void>((r) => {
    unlock = r;
  });
  let first = true;
  const pending = f.cache.read(request, {
    ...f.hooks,
    revalidate: async () => {
      if (first) {
        first = false;
        notify();
        await wait;
      }
      return true;
    },
  });
  await entered;
  f.cache.invalidateStudy(a);
  unlock();
  const actual = await pending;
  assert.equal(actual.reused, false);
  assert.equal(f.cache.stats().loads, 2);
});
