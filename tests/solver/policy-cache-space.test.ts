import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { PolicyValueCache } from "../../runtime/engines/policy-value-cache.ts";

const evaluators = { values: "a".repeat(64), equity: "b".repeat(64) };

function workspace(t: TestContext) {
  const dir = fs.mkdtempSync(join(tmpdir(), "value-cache-space-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "policy-values", "pairs.sqlite");
  const fresh = (bytes?: number, fileLimit?: number) =>
    new PolicyValueCache(dir, "host", evaluators, bytes, fileLimit);
  const rows = () => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db
        .prepare("SELECT id FROM pairs ORDER BY id")
        .all()
        .map((r) => r.id);
    } finally {
      db.close();
    }
  };
  return { dir, file, fresh, rows };
}

test("authenticated hits and writes retain recent pairs across reopening without writes on read", (t) => {
  const { file, fresh, rows } = workspace(t);
  const pair = { ranges: [1, 2] };
  const bytes = deflateRawSync(JSON.stringify(pair), { level: 1 }).length;
  const cache = fresh(3 * bytes);
  for (const k of ["hot", "older", "cold"]) cache.write(k, pair);
  const before = fs.readFileSync(file);
  const first = cache.readVerified("hot")!;
  assert.deepEqual(cache.read("older"), pair);
  assert(cache.readVerified("hot", first.tag)?.unchanged);
  assert.deepEqual(fs.readFileSync(file), before);
  cache.write("new", pair);
  assert.deepEqual(rows(), ["hot", "new", "older"]);
  const reopened = fresh(3 * bytes);
  reopened.write("next", pair);
  assert.deepEqual(rows(), ["hot", "new", "next"]);
  assert.deepEqual(reopened.read("hot"), pair);
});

test("a failed MAC check cannot buy retention and a busy writer does not lose pending hits", (t) => {
  const { file, fresh, rows } = workspace(t);
  const value = "value",
    budget = 2 * deflateRawSync(JSON.stringify(value), { level: 1 }).length;
  const cache = fresh(budget);
  cache.write("hot", value);
  cache.write("other", value);
  const db = new DatabaseSync(file);
  try {
    db.prepare("UPDATE pairs SET mac=zeroblob(32) WHERE id='other'").run();
    assert.equal(cache.read("hot"), value);
    assert.equal(cache.read("other"), undefined);
    db.exec("BEGIN IMMEDIATE");
    cache.write("skip", value);
    db.exec("ROLLBACK");
  } finally {
    db.close();
  }
  cache.write("new", value);
  assert.deepEqual(rows(), ["hot", "new"]);
});

test("byte eviction keeps a contiguous recent prefix across replacement and legacy rows", (t) => {
  const { file, fresh, rows } = workspace(t);
  const text = (n: number) => "0123456789abcdef".repeat(n);
  const bytes = (s: string) =>
    deflateRawSync(JSON.stringify(s), { level: 1 }).length;
  const large = text(3000);
  const retained = bytes("changed") + bytes("hot") + bytes("last");
  const seed = fresh();
  seed.write("old-small", "");
  seed.write("hot", "hot");
  seed.write("replace", large);
  seed.write("big", large);
  const db = new DatabaseSync(file);
  try {
    // Simulate a database partially populated before the recency table.
    db.exec("DELETE FROM pair_recency WHERE id <> 'big'");
  } finally {
    db.close();
  }
  const cache = fresh(retained + bytes(large));
  assert.equal(cache.read("hot"), "hot");
  cache.write("replace", "changed");
  assert.deepEqual(rows(), ["big", "hot", "old-small", "replace"]);
  // The oldest small record would fit if the larger one were skipped.
  fresh(retained + bytes("")).write("last", "last");
  assert.deepEqual(rows(), ["hot", "last", "replace"]);
  fresh(retained).write("last", "last");
  assert.deepEqual(rows(), ["hot", "last", "replace"]);
  assert.equal(fresh().read("replace"), "changed");
  // The next older record exceeds the remaining budget by just one byte.
  fresh(retained - 1).write("last", "last");
  assert.deepEqual(rows(), ["last", "replace"]);
});

test("an existing raw DEFLATE database opens in place and new pairs keep the old wire", (t) => {
  const { dir, file, fresh } = workspace(t);
  fs.mkdirSync(join(dir, "policy-values"));
  const secret = randomBytes(32);
  fs.writeFileSync(join(dir, "policy-values.key"), secret);
  const old = new DatabaseSync(file);
  try {
    old.exec(
      "PRAGMA auto_vacuum=FULL; CREATE TABLE pairs(id TEXT UNIQUE NOT NULL, payload BLOB NOT NULL, mac BLOB NOT NULL) STRICT;",
    );
    const blob = deflateRawSync(JSON.stringify({ legacy: true }), { level: 1 });
    const tag = createHmac("sha256", secret)
      .update("old")
      .update(blob)
      .digest();
    old.prepare("INSERT INTO pairs VALUES('old',?,?)").run(blob, tag);
  } finally {
    old.close();
  }
  const current = fresh();
  assert.deepEqual(current.read("old"), { legacy: true });
  const value = { ranges: ["1".repeat(40_000), "2".repeat(40_000)] };
  current.write("new", value);
  assert.deepEqual(fresh().read("old"), { legacy: true });
  const legacy = new DatabaseSync(file, { readOnly: true });
  try {
    const row = legacy
      .prepare("SELECT payload,mac FROM pairs WHERE id='new'")
      .get()!;
    assert(row.payload instanceof Uint8Array && row.mac instanceof Uint8Array);
    const mac = createHmac("sha256", secret)
      .update("new")
      .update(row.payload)
      .digest();
    assert(mac.equals(row.mac));
    assert.deepEqual(JSON.parse(inflateRawSync(row.payload).toString()), value);
  } finally {
    legacy.close();
  }
});

test("SQLite pages, indexes and the recency list fit even if the payload quota is loose", (t) => {
  const { file, fresh, rows } = workspace(t);
  const cap = 96 * 1024;
  const cache = fresh(1024 * 1024, cap);
  const held = randomBytes(24 * 1024).toString("base64");
  cache.write("held", held);
  const answer = cache.read("held");
  for (let i = 0; i < 8; i++) {
    cache.write(String(i), randomBytes(24 * 1024).toString("base64"));
    assert(fs.statSync(file).size <= cap);
    assert(rows().includes(String(i)));
  }
  assert.equal(answer, held, "a previously returned answer remains usable");
  assert.equal(cache.read("held"), undefined);
  const snapshot = rows();
  // Its payload fits alone. Page allocation and indexes push it over.
  cache.write("oversize", randomBytes(80 * 1024).toString("base64"));
  assert.deepEqual(rows(), snapshot, "no partial eviction on rollback");
  assert(fs.statSync(file).size <= cap);
  assert(!fs.existsSync(file + "-journal"));
});

test("failed or low free-space samples suppress writes but preserve authenticated hits", (t) => {
  const { file, fresh } = workspace(t);
  const other = workspace(t);
  const cache = fresh();
  cache.write("old", 42);
  const before = fs.readFileSync(file);
  let state = 0;
  t.mock.method(fs, "statfsSync", () => {
    if (state === 2) throw Error("unavailable");
    // At 34 MiB the volume margin leaves exactly 2 MiB. The writer
    // must still cover the journal, payload and index growth.
    return { bsize: 4096n, bavail: state ? 8704n : 1n };
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  for (; state < 3; state++) {
    cache.write("new", 43);
    other.fresh().write("empty", 44);
    assert.equal(cache.read("old"), 42);
    assert.equal(cache.read("new"), undefined);
    assert.deepEqual(fs.readFileSync(file), before);
    assert.deepEqual(fs.readdirSync(other.dir), []);
  }
});

test("the row limit handles older rows without recency entries", (t) => {
  const { file, fresh, rows } = workspace(t);
  const cache = fresh();
  cache.write("hot", true);
  const db = new DatabaseSync(file);
  try {
    db.exec(`WITH RECURSIVE filler(k) AS (VALUES(1) UNION ALL SELECT k+1 FROM filler WHERE k<4095)
      INSERT INTO pairs SELECT 'legacy-' || k,zeroblob(1),zeroblob(32) FROM filler`);
  } finally {
    db.close();
  }
  assert.equal(cache.read("legacy-1"), undefined);
  assert.equal(cache.read("hot"), true);
  cache.write("new", true);
  const keys = rows();
  assert.equal(keys.length, 4096);
  assert(
    keys.includes("hot") && keys.includes("new") && !keys.includes("legacy-1"),
  );
});

test("a non-vacuuming database cannot count retained free pages as returned disk space", (t) => {
  const { dir, file, fresh } = workspace(t);
  fs.mkdirSync(join(dir, "policy-values"));
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "PRAGMA auto_vacuum=NONE; CREATE TABLE pairs(id TEXT UNIQUE NOT NULL, payload BLOB NOT NULL, mac BLOB NOT NULL) STRICT;",
    );
  } finally {
    db.close();
  }
  const cap = 96 * 1024;
  const cache = fresh(1024 * 1024, cap);
  for (let i = 0; i < 6; i++) {
    cache.write(String(i), randomBytes(24 * 1024).toString("base64"));
    assert(fs.statSync(file).size <= cap);
  }
  assert.equal(
    typeof cache.read("0"),
    "string",
    "keep an older verified answer",
  );
});

test("a foreign persistent WAL is left readable without adding cache records", (t) => {
  const { file, fresh } = workspace(t);
  const cache = fresh();
  cache.write("old", 1);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA journal_mode=WAL");
    cache.write("new", 2);
    assert.equal(cache.read("old"), 1);
    assert.equal(cache.read("new"), undefined);
    assert.equal(db.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
  } finally {
    db.close();
  }
});

test("large cache writes yield with a snapshot and recheck admission before publishing", async (t) => {
  const { fresh, file } = workspace(t);
  const cache = fresh();
  const pair = { text: "x".repeat(120_000), seat: 0 };
  let checked = false;
  const pending = cache.writeAsync("pair", pair, () => {
    checked = true;
    return true;
  });
  pair.seat = 1;
  assert.equal(checked, false);
  assert(!fs.existsSync(file));
  await pending;
  assert(checked);
  assert.deepEqual(fresh().read("pair"), { ...pair, seat: 0 });
  const before = fs.readFileSync(file);
  let active = true;
  const stale = cache.writeAsync("pair", pair, () => active);
  active = false;
  await stale;
  await cache.writeAsync("invalid", pair, () => {
    throw Error("Source changed");
  });
  await cache.writeAsync("large", "x".repeat(8 * 1024 * 1024), () => true);
  assert.deepEqual(fs.readFileSync(file), before);
});

test("a busy compressor cannot queue unlimited data or overwrite a newer record", async (t) => {
  const { fresh, rows } = workspace(t);
  const cache = fresh();
  const pair = { ranges: ["x".repeat(700_000)] };
  const first = cache.writeAsync("same", pair, () => true);
  const second = cache.writeAsync("other", pair, () => true);
  let serialized = false;
  await cache.writeAsync(
    "busy",
    { toJSON: () => (serialized = true) },
    () => true,
  );
  assert.equal(serialized, false);
  cache.write("same", "replacement");
  await Promise.all([first, second]);
  assert.deepEqual(rows(), ["other", "same"]);
  assert.equal(cache.read("same"), "replacement");
  assert.deepEqual(cache.read("other"), pair);
  const older = cache.writeAsync("same", pair, () => true);
  const newer = cache.writeAsync("same", { ...pair, next: 1 }, () => true);
  await Promise.all([older, newer]);
  assert.deepEqual(fresh().read("same"), { ...pair, next: 1 });
});
