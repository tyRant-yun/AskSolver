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
import {
  noticeCommand,
  noticeEnvelope,
  noticeFeed,
  noticeResponse,
  releaseVersion,
  type LocalNotice,
  type NoticeFeed,
  type NoticeResponse,
} from "../contracts/notices.ts";

export const feedUrl =
  "https://tyrant-yun.github.io/AskSolver/notices/v1/feed.json";
const MAX_WIRE = 208 * 1024;
const DAY = 86400_000,
  HOUR = 3600_000;
const skew = 10 * 60_000;
// Separate announcement trust domain. The first actual release MUST install the
// independently provisioned announcement public pin here via reviewed source,
// never from the feed or environment. Empty means no remote network access.
const publicPins: Readonly<Record<string, string>> = Object.freeze({});
export const productionNoticeKeys = publicPins;
const stateSchema = z.strictObject({
  schema: z.literal("asksolver.notices.local/1"),
  enabled: z.boolean(),
  wire: z.string().max(MAX_WIRE).nullable(),
  acceptedAt: z.number().int().nonnegative(),
  etag: z.string().max(160).nullable(),
  read: z.record(z.string().max(90), z.number().int().min(1).max(999_999_999)),
  localRead: z.array(z.string().max(160)).max(80),
});
type State = z.infer<typeof stateSchema>;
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
  const feed = noticeFeed.parse(exactJson(payload));
  const issued = Date.parse(feed.issuedAt),
    expiry = Date.parse(feed.validUntil);
  if (expiry <= issued || expiry - issued > 14 * DAY)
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
  return { feed, digest: createHash("sha256").update(bytes).digest("hex") };
}
export function validateNoticeTransition(
  previous: NoticeFeed,
  next: NoticeFeed,
  exact = false,
) {
  if (
    next.generation <= previous.generation ||
    (exact && next.generation !== previous.generation + 1) ||
    Date.parse(next.issuedAt) < Date.parse(previous.issuedAt)
  )
    throw Error("notice generation replay");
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
    signal,
    headers: {
      Accept: "application/json",
      ...(etag ? { "If-None-Match": etag } : {}),
    },
  });
  if (response.status === 304) return { status: 304 };
  if (
    !response.ok ||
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
export function noticeCenter(directory: string, options: NoticeOptions) {
  const file = join(directory, "notices.v1.json");
  const clock = options.clock ?? Date.now,
    jitter = options.jitter ?? Math.random;
  const configured =
    Object.keys(options.keys).length > 0 &&
    releaseVersion.safeParse(options.version).success;
  const initial: State = {
    schema: "asksolver.notices.local/1",
    enabled: true,
    wire: null,
    acceptedAt: 0,
    etag: null,
    read: {},
    localRead: [],
  };
  let state = initial,
    accepted: ReturnType<typeof verifyNoticeWire> | undefined;
  let corrupt = false;
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_WIRE * 2)
      throw Error();
    state = stateSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    if (Object.keys(state.read).length > 80) throw Error();
    if (state.wire) accepted = verifyNoticeWire(state.wire, options.keys);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      corrupt = true;
      state = { ...initial, enabled: false };
    }
  }
  let active: AbortController | undefined,
    due = 0,
    checkedAt: number | null = null,
    failures = 0,
    closed = false;
  let status: NoticeResponse["status"] = corrupt
    ? "rejected"
    : !configured
      ? "unconfigured"
      : state.enabled
        ? "empty"
        : "disabled";
  function persist(next: State) {
    if (corrupt) throw Error("notice state unavailable");
    const tmp = file + "." + randomUUID() + ".tmp";
    try {
      writeFileSync(tmp, JSON.stringify(stateSchema.parse(next)), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      renameSync(tmp, file);
      state = next;
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  function fresh(at: number) {
    return (
      accepted &&
      at + skew >= state.acceptedAt &&
      at + skew >= Date.parse(accepted.feed.issuedAt) &&
      at < Date.parse(accepted.feed.validUntil)
    );
  }
  function snapshot(jobs: Omit<LocalNotice, "read">[]): NoticeResponse {
    const now = clock();
    const isFresh = fresh(now);
    const relevant = (accepted?.feed.notices ?? []).filter(
      (n) => applicable(n, options) && n.status === "active",
    );
    const toDisplay = (n: NoticeFeed["notices"][number]) => ({
      ...n,
      read: (state.read[n.id] ?? 0) >= n.revision,
    });
    const remote =
      state.enabled && isFresh
        ? relevant
            .filter(
              (n) =>
                Date.parse(n.publishedAt) <= now &&
                Date.parse(n.expiresAt) > now,
            )
            .map(toDisplay)
        : [];
    // Outdated or offline cached information is history, never an actionable alert.
    const history = state.enabled
      ? relevant
          .filter((n) => !remote.some((x) => x.id === n.id))
          .map(toDisplay)
      : [];
    const currentStatus = corrupt
      ? "rejected"
      : !configured
        ? "unconfigured"
        : !state.enabled
          ? "disabled"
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
      corrupt ||
      !configured ||
      !state.enabled ||
      active ||
      (!force && clock() < due)
    )
      return;
    // No tight manual retry loop: user refresh is still rate-limited.
    if (force && checkedAt !== null && clock() - checkedAt < 3000) return;
    const a = (active = new AbortController());
    const timer = setTimeout(() => a.abort(), 10000);
    void (async () => {
      let received = false;
      try {
        const etag = accepted ? state.etag : null;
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
          const next = verifyNoticeWire(result.wire, options.keys);
          const { feed } = next;
          if (
            Date.parse(feed.issuedAt) > now + skew ||
            Date.parse(feed.validUntil) <= now ||
            now + skew < state.acceptedAt
          )
            throw Error("notice clock");
          if (
            accepted &&
            (feed.generation < accepted.feed.generation ||
              (feed.generation === accepted.feed.generation &&
                next.digest !== accepted.digest))
          )
            throw Error("notice replay");
          if (accepted && feed.generation > accepted.feed.generation)
            validateNoticeTransition(accepted.feed, feed);
          const cleanEtag =
            typeof result.etag === "string" &&
            result.etag.length <= 160 &&
            !/[\x00-\x1f\x7f]/.test(result.etag)
              ? result.etag
              : null;
          persist({
            ...state,
            wire: result.wire,
            acceptedAt: Math.max(now, state.acceptedAt),
            etag: cleanEtag,
          });
          accepted = next;
        }
        status = "fresh";
        failures = 0;
        due = now + (5.5 + jitter()) * HOUR;
      } catch {
        if (!state.enabled || closed) return;
        // Only retry an expired 304 unconditionally; it cannot renew freshness.
        if (accepted && !fresh(clock()) && state.etag)
          try {
            persist({ ...state, etag: null });
          } catch {
            /* keep old state */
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
            status = "empty";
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
