import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { MessagePort } from "node:worker_threads";
import { deflateRaw, deflateRawSync, inflateRawSync } from "node:zlib";
import { volumeSpace } from "../volume-space.ts";
import { PolicyCacheWriter, type CacheWrite } from "./policy-cache-writer.ts";

export type ValueLane = "values" | "equity";
type Evaluators = Record<ValueLane, string>;

// Match the pinned Core's evaluator_identity() and PolicyEquity. Use only
// files authenticated by compactTrial, never an identity from a study.
export function packagedValueCache(
  data: string,
  dep: string,
  pin: string,
  files: { path: string; sha256: string }[],
) {
  try {
    const library = files.filter((f) =>
      /^solver\/target\/study\/stream-[a-f0-9]{64}\.dll$/.test(f.path),
    );
    if (library.length !== 1) return;
    const hash = createHash("sha256").update("fixed-subtree-native/1");
    for (const name of [
      "policy_archive",
      "stream_reader",
      "replay",
      "stream_eval",
      "reports",
      "analysis",
      "policy_views",
    ]) {
      const file = files.find((f) => f.path === "solver/study/" + name + ".py");
      if (!file) return;
      hash.update(Buffer.from(file.sha256, "hex"));
    }
    const values = hash
      .update(Buffer.from(library[0].sha256, "hex"))
      .digest("hex");
    const source = readFileSync(join(dep, "solver/study/policy_equity.py"));
    if (
      createHash("sha256").update(source).digest("hex") !==
      files.find((f) => f.path === "solver/study/policy_equity.py")?.sha256
    )
      return;
    const equity = createHash("sha256")
      .update("fixed-reached-equity-native/1" + values)
      .update(source)
      .digest("hex");
    return new PolicyValueCache(data, pin, { values, equity });
  } catch {
    return;
  }
}

// Max encoded pair published by policy_hybrid. Keep the database and
// decompression bounded independently of any claims in the stored record.
const maxPair = 8 * 1024 * 1024;
const maxRows = 4096;
const maxBytes = 128 * 1024 * 1024;
const format = "fixed-policy-pair/1:bb:physical:raw-average-fp32";
const compress = promisify(deflateRaw);
const utf8 = new TextEncoder();
function encode(pair: unknown) {
  const text = JSON.stringify(pair);
  if (!text || text.length > maxPair) return;
  // A dedicated ArrayBuffer can be handed off without copying a shared pool.
  const raw = utf8.encode(text);
  if (raw.length > maxPair) return;
  const level = raw.length >= 65536 && raw.length <= 512 * 1024 ? 5 : 1;
  return { raw, level };
}
function regular(file: string, optional = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat && optional) return;
  if (!stat?.isFile() || stat.nlink !== 1) throw Error("Invalid cache path");
  return stat;
}

/** Only a trusted host can provision this store. The local authentication
 * key lives outside the disposable database and the study import/export
 * tree. The trust boundary is the current OS user. Never hold a DB
 * transaction during native work. */
export class PolicyValueCache {
  // Authenticated hits only. Lookups never write or take a blocking lock.
  // Persist their order with the next successful write in this workspace.
  private readonly hits = new Set<string>();
  private readonly compressing = new Set<{ key: string; stale: boolean }>();
  private readonly writer = PolicyCacheWriter.create();
  private writing = Promise.resolve();
  private closed = false;
  constructor(
    private readonly data: string,
    private readonly pin: string,
    readonly evaluators: Evaluators,
    private readonly budget = maxBytes,
    private readonly fileLimit = maxBytes,
  ) {}

  private hit(key: string) {
    this.hits.delete(key);
    this.hits.add(key);
    if (this.hits.size > maxRows)
      this.hits.delete(this.hits.values().next().value!);
  }

  private fits(payloadBytes: number) {
    const dir = join(this.data, "policy-values");
    const found = lstatSync(dir, { throwIfNoEntry: false });
    if (found && !found.isDirectory()) return false;
    const bytes = regular(join(dir, "pairs.sqlite"), true)?.size ?? 0;
    // The database already occupies space. Allow a rollback journal of
    // that size plus the new record, page growth and the recency index.
    const extra = bytes + 2 * payloadBytes + 2 * 1024 * 1024;
    return extra <= volumeSpace(found ? dir : this.data).availableBytes;
  }

  key(identity: string, path: (string | number)[], lane: ValueLane) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          format,
          this.pin,
          this.evaluators[lane],
          identity,
          path,
          lane,
          [0, 1],
        ]),
      )
      .digest("hex");
  }
  private secret(create: boolean) {
    const file = join(this.data, "policy-values.key");
    if (create && !regular(file, true)) {
      try {
        writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
    }
    if (regular(file)?.size !== 32) throw Error("Invalid cache key");
    const key = readFileSync(file);
    if (key.length !== 32) throw Error("Invalid cache key");
    return key;
  }
  private access<T>(write: boolean, fn: (db: DatabaseSync) => T) {
    const dir = join(this.data, "policy-values");
    if (write) mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!lstatSync(dir).isDirectory()) return;
    const file = join(dir, "pairs.sqlite");
    if (!regular(file, true) && !write) return;
    for (const suffix of ["-wal", "-shm", "-journal"])
      regular(file + suffix, true);
    const db = new DatabaseSync(file, { readOnly: !write, timeout: 0 });
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;");
      return fn(db);
    } finally {
      db.close();
    }
  }
  read(key: string): unknown {
    return this.readVerified(key)?.value;
  }
  // Only dependent EV/EQ lookups yield during the local SQLite transaction.
  // Compression, navigation, other stores and foreign locks never enter it.
  readBarrier(signal?: AbortSignal) {
    const pending = this.writer?.publishing;
    if (!pending || !signal) return pending;
    signal.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      void pending.then(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      });
    });
  }
  // A previous tag saves decoding only. Re-open the row and check the
  // current secret and the full payload before considering it unchanged.
  readVerified(key: string, previous?: string) {
    try {
      return this.access(false, (db) => {
        const row = db
          .prepare(
            "SELECT payload, mac FROM pairs WHERE id=? AND length(payload) BETWEEN 1 AND ? AND length(mac)=32",
          )
          .get(key, maxPair);
        if (
          !(row?.payload instanceof Uint8Array) ||
          !(row.mac instanceof Uint8Array)
        )
          return;
        const mac = createHmac("sha256", this.secret(false))
          .update(key)
          .update(row.payload)
          .digest();
        if (!timingSafeEqual(mac, row.mac)) return;
        const tag = mac.toString("hex");
        if (tag === previous) {
          this.hit(key);
          return { tag, unchanged: true as const };
        }
        const bytes = inflateRawSync(row.payload, { maxOutputLength: maxPair });
        const value: unknown = JSON.parse(bytes.toString("utf8"));
        this.hit(key);
        return {
          tag,
          unchanged: false as const,
          size: bytes.length,
          value,
        };
      });
    } catch {
      return;
    }
  }
  private supersede(key: string) {
    for (const job of this.compressing) if (job.key === key) job.stale = true;
  }
  write(key: string, pair: unknown) {
    try {
      if (this.closed) return;
      const record = encode(pair);
      if (!record) return;
      this.supersede(key);
      this.publish(key, deflateRawSync(record.raw, { level: record.level }));
    } catch {
      // A failed optional cache write cannot invalidate the native answer.
    }
  }
  // Take a private snapshot before yielding. Never transfer a file handle
  // or a secret. At most two snapshots can be pending across this store.
  async writeAsync(key: string, pair: unknown, current: () => boolean) {
    const job = { key, stale: false };
    try {
      if (this.closed || this.compressing.size >= 2) return;
      const record = encode(pair);
      if (!record) return;
      this.supersede(key);
      this.compressing.add(job);
      const { raw, level } = record;
      const active = () => !this.closed && !job.stale && current();
      const writer = this.writer;
      if (!writer) {
        const payload =
          raw.length < 65536
            ? deflateRawSync(raw, { level })
            : await compress(raw, { level, chunkSize: 128 * 1024 });
        if (active()) this.publish(key, payload);
        return;
      }
      // Take hits only when the preceding write is complete. A hit arriving
      // during the transaction stays pending for the next write.
      this.writing = this.writing.then(async () => {
        if (this.closed || job.stale) return;
        const hits = [...this.hits];
        this.hits.clear();
        const saved = await writer
          .write(
            [this.data, this.pin, this.evaluators, this.budget, this.fileLimit],
            { key, raw, level, hits },
            active,
          )
          .catch(() => false);
        if (!saved) {
          const newer = [...this.hits];
          this.hits.clear();
          for (const id of hits) this.hit(id);
          for (const id of newer) this.hit(id);
        }
      });
      await this.writing;
    } catch {
      // The caller rechecks cancellation and archive identity independently.
    } finally {
      this.compressing.delete(job);
    }
  }
  async close() {
    this.closed = true;
    await this.writing;
    await this.writer?.close();
  }

  // Entry point of the bundled worker. Only the owner supplies the directory
  // and capacity limits. Do not accept either from a record or an archive.
  static serveWrites(
    port: MessagePort,
    config: ConstructorParameters<typeof PolicyValueCache>,
  ) {
    const store = new PolicyValueCache(...config);
    port.on("message", ({ key, raw, level, hits, decision }: CacheWrite) => {
      store.hits.clear();
      for (const id of hits) store.hit(id);
      const payload = deflateRawSync(raw, { level });
      port.postMessage("begin");
      if (Atomics.wait(decision, 1, 0, 500) === "timed-out") {
        port.postMessage(false);
        return;
      }
      const saved = store.publish(key, payload, () => {
        port.postMessage("commit");
        // A suspended owner cannot leave the disposable store locked.
        const response = Atomics.wait(decision, 0, 0, 500);
        return response !== "timed-out" && Atomics.load(decision, 0) === 1;
      });
      port.postMessage(saved === true);
    });
  }

  private publish(key: string, payload: Uint8Array, approve?: () => boolean) {
    try {
      if (
        payload.length > Math.min(maxPair, this.budget, this.fileLimit) ||
        !this.fits(payload.length)
      )
        return;
      return this.access(true, (db) => {
        // A foreign WAL or persistent journal is outside this write budget.
        // Do not change its mode, or invalidate existing authenticated reads.
        if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete")
          return;
        const mac = createHmac("sha256", this.secret(true))
          .update(key)
          .update(payload)
          .digest();
        // The old pairs table stays intact. Its insertion order breaks
        // ties for rows written before the recency index existed.
        db.exec(
          `PRAGMA auto_vacuum=FULL;
           BEGIN IMMEDIATE;
           CREATE TABLE IF NOT EXISTS pairs(id TEXT UNIQUE NOT NULL, payload BLOB NOT NULL, mac BLOB NOT NULL) STRICT;
           CREATE TABLE IF NOT EXISTS pair_recency(id TEXT PRIMARY KEY) STRICT;`,
        );
        const touch = db.prepare(
          "INSERT OR REPLACE INTO pair_recency SELECT id FROM pairs WHERE id=?",
        );
        for (const id of this.hits) if (id !== key) touch.run(id);
        db.prepare("INSERT OR REPLACE INTO pairs VALUES(?,?,?)").run(
          key,
          payload,
          mac,
        );
        touch.run(key);
        // Materialize only integer metadata before the window sort. Inlining
        // length(payload) in the window makes SQLite sort the full BLOBs on
        // every write, even when the entire cache fits and nothing expires.
        db.prepare(
          `WITH sizes AS MATERIALIZED (
             SELECT p.rowid AS entry, r.rowid AS touched, length(p.payload) AS size
             FROM pairs p LEFT JOIN pair_recency r ON p.id=r.id
           )
           DELETE FROM pairs WHERE rowid IN
           (SELECT entry FROM (
             SELECT entry, sum(size) OVER recent AS bytes,
               row_number() OVER recent AS ordinal
             FROM sizes
             WINDOW recent AS (ORDER BY touched DESC, entry DESC)
           ) WHERE bytes>? OR ordinal>?)`,
        ).run(this.budget, maxRows);
        db.exec(
          "DELETE FROM pair_recency WHERE id NOT IN (SELECT id FROM pairs)",
        );
        this.trimPages(db, key);
        if (approve && !approve()) {
          db.exec("ROLLBACK");
          return false;
        }
        db.exec("COMMIT");
        this.hits.clear();
        return true;
      });
    } catch {
      /* Optional: storage errors must not hide a verified native answer. */
    }
  }

  // Payload bytes alone omit indexes and partially filled SQLite pages.
  // FULL auto-vacuum releases freelist pages on commit. If even the newest
  // record cannot fit, closing the uncommitted transaction keeps the old DB.
  private trimPages(db: DatabaseSync, key: string) {
    const size = Number(db.prepare("PRAGMA page_size").get()!.page_size);
    const count = db.prepare("PRAGMA page_count");
    const limit = Math.floor(this.fileLimit / size);
    if (Number(count.get()!.page_count) <= limit) return;
    // SQLite cannot switch an existing NONE database to FULL without
    // rebuilding it. Skip this save instead of running VACUUM on user data.
    if (db.prepare("PRAGMA auto_vacuum").get()?.auto_vacuum !== 1)
      throw Error("Cache cannot shrink");
    const free = db.prepare("PRAGMA freelist_count");
    const full = () =>
      Number(count.get()!.page_count) - Number(free.get()!.freelist_count) >
      limit;
    if (!full()) return;
    const rows = db
      .prepare(
        `SELECT p.id FROM pairs p LEFT JOIN pair_recency r ON p.id=r.id
       WHERE p.id<>? ORDER BY r.rowid, p.rowid LIMIT ?`,
      )
      .all(key, maxRows);
    const discard = db.prepare("DELETE FROM pairs WHERE id=?");
    const forget = db.prepare("DELETE FROM pair_recency WHERE id=?");
    for (const { id } of rows) {
      if (typeof id !== "string") throw Error("Invalid cache record");
      discard.run(id);
      forget.run(id);
      if (!full()) return;
    }
    throw Error("Cache page limit");
  }
}
