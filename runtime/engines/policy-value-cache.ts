import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateRawSync, inflateRawSync } from "node:zlib";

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
const format = "fixed-policy-pair/1:bb:physical:raw-average-fp32";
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
  constructor(
    private readonly data: string,
    private readonly pin: string,
    readonly evaluators: Evaluators,
    private readonly budget = 128 * 1024 * 1024,
  ) {}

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
        if (tag === previous) return { tag, unchanged: true as const };
        const bytes = inflateRawSync(row.payload, { maxOutputLength: maxPair });
        return {
          tag, unchanged: false as const, size: bytes.length,
          value: JSON.parse(bytes.toString("utf8")) as unknown,
        };
      });
    } catch {
      return;
    }
  }
  write(key: string, pair: unknown) {
    try {
      const raw = Buffer.from(JSON.stringify(pair));
      if (raw.length > maxPair) return;
      const payload = deflateRawSync(raw, { level: 1 });
      if (payload.length > Math.min(maxPair, this.budget)) return;
      this.access(true, (db) => {
        const mac = createHmac("sha256", this.secret(true))
          .update(key)
          .update(payload)
          .digest();
        // Serialized, atomic replacement and FIFO eviction. Reads are
        // read-only even under pressure. A busy writer just skips this save.
        db.exec(
          "PRAGMA auto_vacuum=FULL; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS pairs(id TEXT UNIQUE NOT NULL, payload BLOB NOT NULL, mac BLOB NOT NULL) STRICT;",
        );
        db.prepare("INSERT OR REPLACE INTO pairs VALUES(?,?,?)").run(
          key,
          payload,
          mac,
        );
        db.prepare(
          `DELETE FROM pairs WHERE rowid IN
          (SELECT rowid FROM (
             SELECT rowid,sum(length(payload)) OVER (ORDER BY rowid DESC) AS bytes,
               row_number() OVER (ORDER BY rowid DESC) AS ordinal FROM pairs
           ) WHERE bytes>? OR ordinal>4096)`,
        ).run(this.budget);
        db.exec("COMMIT");
      });
    } catch {
      /* Optional: storage errors must not hide a verified native answer. */
    }
  }
}
