import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { ComputeJob } from "../contracts/compute-jobs.ts";
import {
  noticeCommand,
  officialNoticeUrl,
  noticeEnvelope,
  noticeFeed,
  maxNoticeValidityDays,
  localNotice,
  noticeResponse,
  releaseVersion,
  type LocalNotice,
  type NoticeFeed,
  type NoticeResponse,
} from "../contracts/notices.ts";

import {
  productionPolicy,
  spkiDigest,
  publicationShape,
  assertPublicationAnchor,
  validatePublicationTransition,
} from "./notice-publication.ts";
export const feedUrl = officialNoticeUrl;
const MAX_WIRE = 208 * 1024;
const MAX_LOCAL_STATE = 1024 * 1024;
const DAY = 86400_000,
  HOUR = 3600_000;
const skew = 10 * 60_000;
export const productionNoticeKeys = Object.freeze(productionPolicy.keys);
export const productionNoticePublicationEnabled =
  productionPolicy.stage === "active";
export function productionNoticeRuntimeKeys() {
  return productionNoticePublicationEnabled ? productionNoticeKeys : {};
}
export function productionNoticeGenesisDigest() {
  return productionPolicy.stage === "active"
    ? productionPolicy.genesisDigest
    : undefined;
}
export function assertNoticeKeySeparation(
  keys: Readonly<Record<string, string>>,
  updatePublicKey?: string,
) {
  if (!updatePublicKey) return;
  const update = spkiDigest(updatePublicKey);
  for (const pem of Object.values(keys))
    if (spkiDigest(pem) === update)
      throw Error("Notice signing key must not reuse release update SPKI");
}
const stateSchema = z.strictObject({
  schema: z.literal("asksolver.notices.local/1"),
  enabled: z.boolean(),
  wire: z.string().max(MAX_WIRE).nullable(),
  acceptedAt: z.number().int().nonnegative(),
  etag: z.string().max(160).nullable(),
  read: z.record(z.string().max(90), z.number().int().min(1).max(999_999_999)),
  localRead: z.array(z.string().max(160)).max(80),
});
const preferencesSchema = z
  .strictObject({
    schema: z.literal("asksolver.notices.preferences/2"),
    enabled: z.boolean(),
    remoteEstablished: z.boolean(),
    read: stateSchema.shape.read,
    localRead: stateSchema.shape.localRead,
  })
  .refine((s) => Object.keys(s.read).length <= 80);
const trustSchema = z.strictObject({
  schema: z.literal("asksolver.notices.trust/2"),
  payload: z.string().max(MAX_WIRE),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  acceptedAt: z.number().int().nonnegative(),
  seenIds: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/)).max(4000),
  recordSha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const cacheSchema = z.strictObject({
  schema: z.literal("asksolver.notices.cache/2"),
  wire: z.string().max(MAX_WIRE),
  etag: stateSchema.shape.etag,
});
type Preferences = z.infer<typeof preferencesSchema>;
type Trusted = z.infer<typeof trustSchema> & { feed: NoticeFeed };
type Cache = z.infer<typeof cacheSchema>;
type FetchResult = { status: 200 | 304; wire?: string; etag?: string };
export type NoticeTransport = (
  etag: string | null,
  signal: AbortSignal,
) => Promise<FetchResult>;
export type NoticeOptions = {
  version: string;
  channel: "stable" | "preview";
  platform: "win32" | "linux" | "darwin";
  keys: Readonly<Record<string, string>>;
  genesisDigest?: string;
  transport?: NoticeTransport;
  clock?: () => number;
  jitter?: () => number;
};
function exactJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  // Publisher writes compact JS JSON; exact round-trip rejects duplicate keys,
  // malformed escaping and ambiguous encodings. Do not canonicalize untrusted input.
  if (JSON.stringify(value) !== text) throw Error("noncanonical notice data");
  return value;
}
function decode64(value: string) {
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) throw Error("invalid base64");
  return decoded;
}
export function compareVersions(a: string, b: string): number {
  const x = releaseVersion.parse(a).split(".").map(Number),
    y = releaseVersion.parse(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
export function verifyNoticeWire(wire: string, keys: NoticeOptions["keys"]) {
  if (Buffer.byteLength(wire) > MAX_WIRE) throw Error("notice too large");
  const env = noticeEnvelope.parse(exactJson(wire.trim()));
  if (!Object.hasOwn(keys, env.keyId)) throw Error("unknown notice signer");
  const key = createPublicKey(keys[env.keyId]);
  if (
    key.asymmetricKeyType !== "rsa" ||
    (key.asymmetricKeyDetails?.modulusLength ?? 0) < 3072
  )
    throw Error("invalid notice key");
  const bytes = decode64(env.payload);
  // Sign the exact UTF-8 bytes, bound to a purpose and key ID.
  const signed = Buffer.concat([
    Buffer.from("asksolver.notice/1\n" + env.keyId + "\n"),
    bytes,
  ]);
  if (!verify("RSA-SHA256", signed, key, decode64(env.signature)))
    throw Error("invalid notice signature");
  const payload = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const feed = parseNoticePayload(payload);
  return {
    feed,
    payload,
    digest: createHash("sha256").update(bytes).digest("hex"),
  };
}
function parseNoticePayload(payload: string) {
  const feed = noticeFeed.parse(exactJson(payload));
  const issued = Date.parse(feed.issuedAt),
    expiry = Date.parse(feed.validUntil);
  if (expiry <= issued || expiry - issued > maxNoticeValidityDays * DAY)
    throw Error("invalid feed lifetime");
  const seen = new Set<string>();
  for (const n of feed.notices) {
    if (
      seen.has(n.id) ||
      Date.parse(n.expiresAt) <= Date.parse(n.publishedAt) ||
      Date.parse(n.publishedAt) > issued ||
      (n.minVersion &&
        n.maxVersion &&
        compareVersions(n.minVersion, n.maxVersion) > 0)
    )
      throw Error("invalid notice identity");
    seen.add(n.id);
  }
  publicationShape(feed);
  return feed;
}
export function validateNoticeTransition(
  previous: NoticeFeed,
  next: NoticeFeed,
  exact = false,
  seenIds: ReadonlySet<string> = new Set(previous.notices.map((n) => n.id)),
) {
  if (
    next.generation <= previous.generation ||
    (exact && next.generation !== previous.generation + 1) ||
    Date.parse(next.issuedAt) < Date.parse(previous.issuedAt)
  )
    throw Error("notice generation replay");
  for (const item of next.notices)
    if (seenIds.has(item.id) && !previous.notices.some((n) => n.id === item.id))
      throw Error("Notice IDs cannot be reused after retirement");
  for (const old of previous.notices) {
    const current = next.notices.find((n) => n.id === old.id);
    if (!current) {
      if (Date.parse(old.expiresAt) > Date.parse(next.issuedAt))
        throw Error("missing active notice or tombstone");
      continue;
    }
    if (
      current.revision < old.revision ||
      (current.revision === old.revision &&
        JSON.stringify(current) !== JSON.stringify(old)) ||
      (old.status === "withdrawn" && current.status === "active") ||
      (current.status === "withdrawn" &&
        Date.parse(current.expiresAt) < Date.parse(old.expiresAt))
    )
      throw Error("notice revision replay");
  }
}
function applicable(n: NoticeFeed["notices"][number], options: NoticeOptions) {
  return (
    n.platforms.includes(options.platform) &&
    n.channels.includes(options.channel) &&
    (!n.minVersion || compareVersions(options.version, n.minVersion) >= 0) &&
    (!n.maxVersion || compareVersions(options.version, n.maxVersion) <= 0)
  );
}
export const pullNoticeFeed: NoticeTransport = async (etag, signal) => {
  const response = await fetch(feedUrl, {
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    signal,
    headers: {
      Accept: "application/json",
      ...(etag ? { "If-None-Match": etag } : {}),
    },
  });
  if (response.status === 304) return { status: 304 };
  if (
    response.status !== 200 ||
    !response.body ||
    Number(response.headers.get("content-length") ?? 0) > MAX_WIRE
  )
    throw Error("notice fetch failed");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_WIRE) throw Error("notice feed too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return {
    status: 200,
    wire: new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(chunks),
    ),
    etag: response.headers.get("etag") ?? undefined,
  };
};
// Preferences and read markers are never used as a remote trust proof.  The
// ledger contains the exact previously verified payload and its digest; those
// bytes only establish an anti-replay floor, never an active display.
function readState<T>(file: string, parse: (raw: unknown) => T) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_LOCAL_STATE)
      throw Error("bad notice state");
    return {
      kind: "ok" as const,
      value: parse(exactJson(readFileSync(file, "utf8"))),
    };
  } catch (e) {
    return {
      kind:
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? ("missing" as const)
          : ("invalid" as const),
    };
  }
}
function writeState(file: string, value: unknown) {
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json) > MAX_LOCAL_STATE)
      throw Error("notice local state too large");
    writeFileSync(tmp, json, {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}
function trustedState(raw: unknown): Trusted {
  const trust = trustSchema.parse(raw);
  const { recordSha256, ...body } = trust;
  if (
    createHash("sha256").update(trust.payload).digest("hex") !== trust.digest ||
    createHash("sha256").update(JSON.stringify(body)).digest("hex") !==
      recordSha256
  )
    throw Error("bad notice high water");
  const feed = parseNoticePayload(trust.payload);
  if (
    new Set(trust.seenIds).size !== trust.seenIds.length ||
    (feed.publication?.lifetimeIds ?? feed.notices.map((n) => n.id)).some(
      (id) => !trust.seenIds.includes(id),
    )
  )
    throw Error("invalid notice history");
  return { ...trust, feed };
}
function cacheEtag(value: string | undefined | null): string | null {
  return typeof value === "string" &&
    value.length <= 160 &&
    !/[\x00-\x1f\x7f]/.test(value)
    ? value
    : null;
}
// Research journal list() is already newest-first. Filter before taking the
// newest twenty terminal receipts so old jobs cannot displace recent tasks.
export function projectLocalNotifications(
  solver: readonly {
    ref: { id: string };
    status: string;
    events: readonly { at: string }[];
  }[],
  research: unknown,
  desktop: readonly ComputeJob[] = [],
): Omit<LocalNotice, "read">[] {
  const terminal = localNotice.omit({ read: true });
  const solverRows = [...solver]
    .sort((a, b) =>
      (b.events.at(-1)?.at ?? "").localeCompare(a.events.at(-1)?.at ?? ""),
    )
    .flatMap((j) => {
      const parsed = terminal.safeParse({
        source: "solver",
        id: j.ref.id,
        status: j.status,
      });
      return parsed.success ? [parsed.data] : [];
    });
  const researchRows = Array.isArray(research)
    ? research.flatMap((j) => {
        const parsed = terminal.safeParse({
          source: "research",
          id: j?.jobId,
          status: j?.status,
        });
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  // Project only the authoritative terminal receipt, never a worker stage,
  // private board, storage digest, job reason, source path or user name.
  const computed = desktop
    .filter((j) => j.status !== "running")
    .slice(0, 12)
    .flatMap((j) => {
      const parsed = terminal.safeParse({
        source: j.engine,
        id: j.id,
        status: j.status,
      });
      return parsed.success ? [parsed.data] : [];
    });

  // Keep space for both domains and use all spare slots when one is quiet.
  const room = 40 - computed.length;
  const allocation = Math.min(
    20,
    Math.max(room - Math.min(researchRows.length, 20), Math.floor(room / 2)),
  );
  return [
    ...computed,
    ...solverRows.slice(0, allocation),
    ...researchRows.slice(
      0,
      Math.min(20, room - Math.min(solverRows.length, allocation)),
    ),
  ];
}
export function noticeCenter(directory: string, options: NoticeOptions) {
  const legacyFile = join(directory, "notices.v1.json");
  const prefsFile = join(directory, "notices.local.v2.json");
  const trustFile = join(directory, "notices.trust.v2.json");
  const cacheFile = join(directory, "notices.cache.v2.json");
  // Separate, optional reminder receipt preserves old-version preference schema
  // and is never a read marker or a remote trust proof.
  const promptFile = join(directory, "notices.prompt.v1.json");
  const promptSchema = stateSchema.shape.read.refine((s) => Object.keys(s).length <= 80);
  const savedPrompt = readState(promptFile, (raw) => promptSchema.parse(raw));
  let prompted = savedPrompt.kind === "ok" ? savedPrompt.value : {};
  const promptBlocked = savedPrompt.kind === "invalid";
  const clock = options.clock ?? Date.now,
    jitter = options.jitter ?? Math.random;
  const configured =
    Object.keys(options.keys).length > 0 &&
    releaseVersion.safeParse(options.version).success;
  const defaults: Preferences = {
    schema: "asksolver.notices.preferences/2",
    enabled: true,
    remoteEstablished: false,
    read: {},
    localRead: [],
  };
  const savedPrefs = readState(prefsFile, (x) => preferencesSchema.parse(x));
  const savedTrust = readState(trustFile, trustedState);
  const savedCache = readState(cacheFile, (x) => cacheSchema.parse(x));
  const legacy =
    savedPrefs.kind === "missing"
      ? readState(legacyFile, (x) => stateSchema.parse(x))
      : undefined;
  let state: Preferences =
    savedPrefs.kind === "ok" ? savedPrefs.value : defaults;
  let ledger: Trusted | undefined =
    savedTrust.kind === "ok" ? savedTrust.value : undefined;
  let cache: Cache | undefined =
    savedCache.kind === "ok"
      ? { ...savedCache.value, etag: cacheEtag(savedCache.value.etag) }
      : undefined;
  let accepted: ReturnType<typeof verifyNoticeWire> | undefined;
  let remoteBlocked = savedTrust.kind === "invalid";
  let cacheRejected = savedCache.kind === "invalid";
  const verifyForClient = (wire: string) => {
    const result = verifyNoticeWire(wire, options.keys);
    if (options.genesisDigest)
      assertPublicationAnchor(result, options.genesisDigest);
    return result;
  };
  if (ledger && options.genesisDigest) {
    try {
      assertPublicationAnchor(ledger, options.genesisDigest);
    } catch {
      remoteBlocked = true;
    }
  }
  function persist(next: Preferences) {
    writeState(prefsFile, preferencesSchema.parse(next));
    state = next;
  }
  function persistLedger(
    next: ReturnType<typeof verifyNoticeWire>,
    at: number,
  ) {
    const body = {
      schema: "asksolver.notices.trust/2",
      payload: next.payload,
      digest: next.digest,
      acceptedAt: at,
      seenIds: [
        ...new Set([
          ...(ledger?.seenIds ?? []),
          ...next.feed.notices.map((n) => n.id),
          ...(next.feed.publication?.lifetimeIds ?? []),
        ]),
      ],
    };
    const value = trustSchema.parse({
      ...body,
      recordSha256: createHash("sha256")
        .update(JSON.stringify(body))
        .digest("hex"),
    });
    writeState(trustFile, value);
    ledger = { ...value, feed: next.feed };
  }
  function persistCache(next: Cache) {
    writeState(cacheFile, cacheSchema.parse(next));
    cache = next;
  }
  // Legacy files have never been in a release with this branch's protocol.
  // Migrate only once, never use a leftover v1 file to replace a missing v2
  // floor after a newer generation was accepted.  Legacy data is retained.
  if (savedPrefs.kind === "invalid") {
    state = { ...defaults, enabled: false, remoteEstablished: true };
  } else if (savedPrefs.kind === "missing" && legacy?.kind === "ok") {
    const old = legacy.value;
    state = {
      ...defaults,
      enabled: old.enabled,
      remoteEstablished: !!old.wire || old.acceptedAt > 0,
      read: Object.keys(old.read).length <= 80 ? old.read : {},
      localRead: old.localRead,
    };
    if (
      !ledger &&
      !remoteBlocked &&
      savedCache.kind === "missing" &&
      old.wire
    ) {
      try {
        const verified = verifyForClient(old.wire);
        persistLedger(verified, old.acceptedAt);
        persistCache({
          schema: "asksolver.notices.cache/2",
          wire: old.wire,
          etag: cacheEtag(old.etag),
        });
      } catch {
        cacheRejected = true;
      }
    }
  } else if (savedPrefs.kind === "missing" && legacy?.kind === "invalid") {
    state = { ...defaults, enabled: false, remoteEstablished: true };
  }
  // Missing anti-replay history is not a new installation if another local
  // marker or old cache indicates previous trust. A malformed trust ledger may
  // not be replaced by a freshly fetched (possibly replayed) signed message.
  if (!ledger && (state.remoteEstablished || savedCache.kind !== "missing"))
    remoteBlocked = true;
  if (
    (ledger ||
      savedTrust.kind !== "missing" ||
      savedCache.kind !== "missing") &&
    !state.remoteEstablished
  )
    state = { ...state, remoteEstablished: true };
  if (
    savedPrefs.kind !== "ok" ||
    (state.remoteEstablished && !savedPrefs.value.remoteEstablished)
  ) {
    try {
      persist(state);
    } catch {
      /* startup and local reads remain usable */
    }
  }
  if (!remoteBlocked && ledger && cache) {
    try {
      const verified = verifyForClient(cache.wire);
      if (
        verified.digest !== ledger.digest ||
        verified.feed.generation !== ledger.feed.generation
      )
        throw Error("cache differs from trust floor");
      accepted = verified;
    } catch {
      cacheRejected = true;
      cache = undefined;
    }
  }
  if (ledger && !accepted) cacheRejected = true;
  if (remoteBlocked) {
    accepted = undefined;
    cache = undefined;
  }
  let active: AbortController | undefined,
    due = 0,
    checkedAt: number | null = null,
    failures = 0,
    closed = false;
  let status: NoticeResponse["status"] =
    remoteBlocked || cacheRejected
      ? "rejected"
      : accepted
        ? "fresh"
        : !configured
          ? "unconfigured"
          : state.enabled
            ? "empty"
            : "disabled";
  function fresh(at: number) {
    return (
      accepted &&
      ledger &&
      at + skew >= ledger.acceptedAt &&
      at + skew >= Date.parse(accepted.feed.issuedAt) &&
      at < Date.parse(accepted.feed.validUntil)
    );
  }
  function snapshot(jobs: Omit<LocalNotice, "read">[]): NoticeResponse {
    const now = clock(),
      isFresh = fresh(now);
    const relevant = (accepted?.feed.notices ?? []).filter(
      (n) => applicable(n, options) && n.status === "active",
    );
    const toDisplay = (n: NoticeFeed["notices"][number]) => ({
      ...n,
      read: (state.read[n.id] ?? 0) >= n.revision,
      startupSeen: promptBlocked || (prompted[n.id] ?? 0) >= n.revision,
    });
    const remote =
      state.enabled && configured && isFresh
        ? relevant
            .filter(
              (n) =>
                Date.parse(n.publishedAt) <= now &&
                Date.parse(n.expiresAt) > now,
            )
            .map(toDisplay)
        : [];
    const history =
      state.enabled && configured
        ? relevant
            .filter((n) => !remote.some((x) => x.id === n.id))
            .map(toDisplay)
        : [];
    const currentStatus = !state.enabled
      ? "disabled"
      : !configured
        ? "unconfigured"
        : remoteBlocked
          ? "trust-blocked"
          : active
            ? "busy"
            : accepted && !isFresh
              ? "stale"
              : status === "empty" && accepted
                ? "fresh"
                : status;
    return noticeResponse.parse({
      enabled: state.enabled,
      configured,
      status: currentStatus,
      checkedAt,
      remote,
      history,
      local: jobs
        .slice(0, 40)
        .map((j) => ({ ...j, read: state.localRead.includes(localKey(j)) })),
    });
  }
  function localKey(j: Omit<LocalNotice, "read">) {
    return JSON.stringify([j.source, j.id, j.status]);
  }
  function schedule(force = false) {
    if (
      closed ||
      remoteBlocked ||
      !configured ||
      !state.enabled ||
      active ||
      (!force && clock() < due)
    )
      return;
    if (force && checkedAt !== null && clock() - checkedAt < 3000) return;
    const a = (active = new AbortController());
    const timer = setTimeout(() => a.abort(), 10000);
    void (async () => {
      let received = false;
      try {
        const etag = accepted ? (cache?.etag ?? null) : null;
        const result = await (options.transport ?? pullNoticeFeed)(
          etag,
          a.signal,
        );
        received = true;
        a.signal.throwIfAborted();
        if (!state.enabled || closed) return;
        const now = clock();
        if (result.status === 304) {
          if (!etag || !accepted || !fresh(now))
            throw Error("expired conditional reply");
        } else {
          if (!result.wire) throw Error("missing notice");
          const next = verifyForClient(result.wire),
            { feed } = next;
          if (
            Date.parse(feed.issuedAt) > now + skew ||
            Date.parse(feed.validUntil) <= now ||
            now + skew < (ledger?.acceptedAt ?? 0)
          )
            throw Error("notice clock");
          if (
            ledger &&
            (feed.generation < ledger.feed.generation ||
              (feed.generation === ledger.feed.generation &&
                next.digest !== ledger.digest))
          )
            throw Error("notice replay");
          if (ledger && feed.generation > ledger.feed.generation) {
            if (options.genesisDigest)
              validatePublicationTransition(ledger, next, false);
            validateNoticeTransition(
              ledger.feed,
              feed,
              false,
              new Set(ledger.seenIds),
            );
          }
          // Write the marker before the first trusted ledger and commit the
          // floor before its display cache. A crash can suppress display, not
          // roll the accepted generation backwards.
          if (!state.remoteEstablished)
            persist({ ...state, remoteEstablished: true });
          persistLedger(next, Math.max(now, ledger?.acceptedAt ?? 0));
          accepted = undefined;
          cache = undefined;
          persistCache({
            schema: "asksolver.notices.cache/2",
            wire: result.wire,
            etag: cacheEtag(result.etag),
          });
          accepted = next;
        }
        status = "fresh";
        failures = 0;
        due = now + (5.5 + jitter()) * HOUR;
      } catch {
        if (!state.enabled || closed) return;
        if (accepted && !fresh(clock()) && cache?.etag) {
          const pending = { ...cache, etag: null };
          cache = pending;
          try {
            persistCache(pending);
          } catch {
            /* memory still retries unconditionally */
          }
        }
        status = a.signal.aborted || !received ? "offline" : "rejected";
        due =
          clock() +
          Math.min(6 * HOUR, 5 * 60_000 * 2 ** Math.min(failures++, 6));
      } finally {
        clearTimeout(timer);
        if (active === a) active = undefined;
        checkedAt = clock();
      }
    })();
  }
  return {
    command(raw: unknown, jobs: Omit<LocalNotice, "read">[]) {
      const command = noticeCommand.parse(raw);
      if (command.op === "setEnabled") {
        if (state.enabled !== command.enabled) {
          persist({ ...state, enabled: command.enabled });
          if (!command.enabled) {
            active?.abort();
            status = "disabled";
          } else {
            due = 0;
            status =
              remoteBlocked || (!accepted && !!ledger) ? "rejected" : "empty";
          }
        }
      } else if (command.op === "markRead") {
        const n = accepted?.feed.notices.find(
          (n) =>
            n.id === command.id &&
            n.revision === command.revision &&
            n.status === "active" &&
            applicable(n, options),
        );
        if (n) {
          const read = { ...state.read, [n.id]: n.revision };
          while (Object.keys(read).length > 80)
            delete read[Object.keys(read)[0]];
          persist({ ...state, read });
        }
      } else if (command.op === "markPrompted" && !promptBlocked && state.enabled && configured && fresh(clock())) {
        const next = {...prompted};
        // Bind the record to authenticated, currently applicable active revisions.
        for (const requested of command.notices) {
          const n = accepted?.feed.notices.find(n => n.id === requested.id &&
            n.revision === requested.revision && n.status === "active" && applicable(n, options) &&
            Date.parse(n.publishedAt) <= clock() && Date.parse(n.expiresAt) > clock());
          if (n) next[n.id] = n.revision;
        }
        while (Object.keys(next).length > 80) delete next[Object.keys(next)[0]];
        writeState(promptFile, promptSchema.parse(next));
        prompted = next;
      } else if (command.op === "markLocalRead") {
        if (
          jobs.some(
            (j) =>
              j.source === command.source &&
              j.id === command.id &&
              j.status === command.status,
          )
        ) {
          const key = localKey(command);
          persist({
            ...state,
            localRead: [...state.localRead.filter((x) => x !== key), key].slice(
              -80,
            ),
          });
        }
      }
      if (
        command.op === "get" ||
        command.op === "refresh" ||
        (command.op === "setEnabled" && command.enabled)
      )
        schedule(command.op === "refresh");
      return snapshot(jobs);
    },
    close() {
      closed = true;
      active?.abort();
    },
  };
}
