import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { hash } from "../store.ts";
import {
  knowledgeEntry,
  knowledgeReference,
  knowledgeMatches,
  knowledgeSearch,
  type KnowledgeEntry,
  type TheoryTopic,
} from "../../contracts/research-knowledge.ts";
import {
  historicalKnowledge,
  knowledgeCatalogVersion,
  knowledgeSeed,
} from "./knowledge-seed.ts";

type Catalog = {
  version: string;
  contentHash: string;
  entries: KnowledgeEntry[];
  expected: Map<string, string>;
};
const ordered = (rows: KnowledgeEntry[]) =>
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
function catalog(version: string, raw: unknown, pinned?: string): Catalog {
  const entries = ordered(knowledgeEntry.array().parse(raw));
  const expected = new Map(entries.map((entry) => [entry.id, hash(entry)]));
  const contentHash = hash(entries);
  if (
    expected.size !== entries.length ||
    entries.some((e) => e.related.some((id) => !expected.has(id))) ||
    (pinned && contentHash !== pinned)
  )
    throw Error("Invalid bundled knowledge catalogue");
  return { version, contentHash, entries, expected };
}
const current = catalog(knowledgeCatalogVersion, knowledgeSeed);
const previous = historicalKnowledge.map((c) =>
  catalog(c.version, c.entries, c.contentHash),
);
const known = new Map([...previous, current].map((c) => [c.version, c]));
if (known.size !== previous.length + 1)
  throw Error("Duplicate knowledge catalogue version");
const fail = () =>
  Object.assign(Error("本地教学知识库不可用；未使用备用或推测内容。"), {
    code: "KNOWLEDGE_UNAVAILABLE",
  });
const columns =
  "id, topic, title, concept, applicability, check_text, limitations, source_url, source_version, keywords, related, further_reading";
function decode(raw: Record<string, unknown>) {
  return knowledgeEntry.parse({
    id: raw.id,
    topic: raw.topic,
    title: raw.title,
    concept: raw.concept,
    applicability: raw.applicability,
    check: raw.check_text,
    limit: raw.limitations,
    source: { url: raw.source_url, version: raw.source_version },
    keywords: JSON.parse(String(raw.keywords)),
    related: JSON.parse(String(raw.related)),
    ...(raw.further_reading === null
      ? {}
      : { furtherReading: raw.further_reading }),
  });
}
function checked(item: KnowledgeEntry, version: Catalog) {
  const entrySha256 = hash(item);
  if (entrySha256 !== version.expected.get(item.id)) throw fail();
  return knowledgeReference.parse({
    ...item,
    kind: "teaching-reference",
    catalogVersion: version.version,
    entrySha256,
  });
}
function validateRows(
  db: DatabaseSync,
  table: "entries" | "next_entries",
  version: Catalog,
) {
  const entries = ordered(
    db
      .prepare("SELECT " + columns + " FROM " + table)
      .all()
      .map(decode),
  );
  if (hash(entries) !== version.contentHash) throw fail();
}
function tables(db: DatabaseSync, legacy: boolean) {
  // Only known generated schemas may be migrated. Reject unexpected views,
  // triggers or objects before doing any write; SQLite internal autoindexes
  // are excluded. Old data is never silently reconstructed on a failed check.
  const expected = legacy
    ? ["index:entries_topic_idx", "table:catalog", "table:entries"]
    : [
        "index:entries_topic_idx",
        "table:catalog",
        "table:catalog_history",
        "table:entries",
        "table:entry_history",
      ];
  const got = db
    .prepare(
      "SELECT type,name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
    )
    .all()
    .map((r) => r.type + ":" + r.name);
  if (JSON.stringify(got) !== JSON.stringify(expected)) throw fail();
}
function metadata(db: DatabaseSync) {
  const rows = db.prepare("SELECT version, content_hash FROM catalog").all();
  const version = rows.length === 1 && known.get(String(rows[0].version));
  if (!version || rows[0].content_hash !== version.contentHash) throw fail();
  validateRows(db, "entries", version);
  return version;
}
function makeEntries(
  db: DatabaseSync,
  table: "entries" | "next_entries",
  version: Catalog,
) {
  db.exec(`CREATE TABLE ${table}(id TEXT PRIMARY KEY, topic TEXT NOT NULL, title TEXT NOT NULL,
    concept TEXT NOT NULL, applicability TEXT NOT NULL, check_text TEXT NOT NULL,
    limitations TEXT NOT NULL, source_url TEXT NOT NULL, source_version TEXT NOT NULL,
    keywords TEXT NOT NULL, related TEXT NOT NULL, further_reading TEXT);`);
  const insert = db.prepare(
    "INSERT INTO " + table + " VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  for (const e of version.entries)
    insert.run(
      e.id,
      e.topic,
      e.title,
      e.concept,
      e.applicability,
      e.check,
      e.limit,
      e.source.url,
      e.source.version,
      JSON.stringify(e.keywords),
      JSON.stringify(e.related),
      e.furtherReading ?? null,
    );
  validateRows(db, table, version);
}
function makeHistory(db: DatabaseSync) {
  db.exec(`CREATE TABLE catalog_history(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL);
    CREATE TABLE entry_history(version TEXT NOT NULL,id TEXT NOT NULL,entry_hash TEXT NOT NULL,entry_json TEXT NOT NULL,
    PRIMARY KEY(version,id));`);
}
function archive(db: DatabaseSync, version: Catalog) {
  db.prepare("INSERT INTO catalog_history VALUES(?,?)").run(
    version.version,
    version.contentHash,
  );
  const insert = db.prepare("INSERT INTO entry_history VALUES(?,?,?,?)");
  for (const e of version.entries)
    insert.run(version.version, e.id, hash(e), JSON.stringify(e));
}
function validateHistory(db: DatabaseSync, snapshots: readonly Catalog[]) {
  const meta = db
    .prepare(
      "SELECT version,content_hash FROM catalog_history ORDER BY version",
    )
    .all();
  const rows = db
    .prepare(
      "SELECT version,id,entry_hash,entry_json FROM entry_history ORDER BY version,id",
    )
    .all();
  if (
    meta.length !== snapshots.length ||
    rows.length !== snapshots.reduce((n, c) => n + c.entries.length, 0)
  )
    throw fail();
  for (const c of snapshots) {
    if (
      !meta.some(
        (r) => r.version === c.version && r.content_hash === c.contentHash,
      )
    )
      throw fail();
    const entries = rows
      .filter((r) => r.version === c.version)
      .map((raw) => {
        const e = knowledgeEntry.parse(JSON.parse(String(raw.entry_json)));
        if (raw.id !== e.id || raw.entry_hash !== hash(e)) throw fail();
        return e;
      });
    if (hash(ordered(entries)) !== c.contentHash) throw fail();
  }
}
function predecessors(c: Catalog) {
  return [...known.values()].slice(0, [...known.values()].indexOf(c));
}
function initialize(db: DatabaseSync, fresh: boolean) {
  // Use the same SQLite transaction for a validated side-by-side staging table
  // and its swap. Windows need not replace an open database file. The previous
  // committed state survives rollback/process interruption before COMMIT.
  db.exec("BEGIN IMMEDIATE");
  try {
    const schemaEmpty =
      db
        .prepare(
          "SELECT count(*) n FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'",
        )
        .get()?.n === 0;
    if (fresh && schemaEmpty) {
      db.exec(
        "CREATE TABLE catalog(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL);",
      );
      makeEntries(db, "entries", current);
      db.exec("CREATE INDEX entries_topic_idx ON entries(topic,id)");
      db.prepare("INSERT INTO catalog VALUES(?,?)").run(
        current.version,
        current.contentHash,
      );
      makeHistory(db);
      for (const c of previous) archive(db, c);
    } else {
      const existing = metadata(db);
      const prior = predecessors(existing);
      const legacy = existing.version === "asksolver-theory/1";
      tables(db, legacy);
      if (!legacy) validateHistory(db, prior);
      if (existing !== current) {
        if (legacy) makeHistory(db);
        for (const c of previous.slice(prior.length)) archive(db, c);
        makeEntries(db, "next_entries", current);
        db.exec(
          "DROP TABLE entries; ALTER TABLE next_entries RENAME TO entries; CREATE INDEX entries_topic_idx ON entries(topic,id);",
        );
        db.prepare("UPDATE catalog SET version=?,content_hash=?").run(
          current.version,
          current.contentHash,
        );
      }
    }
    tables(db, false);
    if (metadata(db) !== current) throw fail();
    validateHistory(db, previous);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
// Lazy opening means a corrupt teaching DB cannot disable independent Solver.
export function theoryRepository(file = ":memory:") {
  let db: DatabaseSync | undefined;
  let failed = false;
  function connect() {
    if (failed) throw fail();
    if (db) return db;
    try {
      const fresh = file === ":memory:" || !existsSync(file);
      db = new DatabaseSync(file);
      initialize(db, fresh);
      db.exec("PRAGMA query_only=ON");
      return db;
    } catch {
      failed = true;
      db?.close();
      db = undefined;
      throw fail();
    }
  }
  function lookup(topic: TheoryTopic) {
    try {
      const raw = connect()
        .prepare("SELECT " + columns + " FROM entries WHERE id=? AND topic=?")
        .get(topic, topic);
      if (!raw) throw fail();
      return checked(decode(raw), current);
    } catch {
      throw fail();
    }
  }
  function search(raw: unknown) {
    const q = knowledgeSearch.parse(raw);
    try {
      const database = connect();
      if (q.reference) {
        const ref = q.reference;
        const version = known.get(ref.catalogVersion);
        const result =
          version === current
            ? database
                .prepare("SELECT " + columns + " FROM entries WHERE id=?")
                .get(ref.id)
            : version
              ? database
                  .prepare(
                    "SELECT entry_json,entry_hash FROM entry_history WHERE version=? AND id=?",
                  )
                  .get(ref.catalogVersion, ref.id)
              : undefined;
        const item =
          result && version
            ? checked(
                version === current
                  ? decode(result)
                  : knowledgeEntry.parse(JSON.parse(String(result.entry_json))),
                version,
              )
            : undefined;
        if (
          item &&
          version !== current &&
          result?.entry_hash !== item.entrySha256
        )
          throw fail();
        const results =
          item && (!ref.entrySha256 || ref.entrySha256 === item.entrySha256)
            ? [item]
            : [];
        return knowledgeMatches.parse({
          kind: "teaching-reference-search",
          catalogVersion: ref.catalogVersion,
          status: results.length ? "found" : "not-found",
          results,
        });
      }
      const needle = q.query ?? "";
      const rows = database
        .prepare(
          `SELECT ${columns} FROM entries
        WHERE (?='' OR topic=?) AND (?='' OR instr(lower(id || ' ' || topic || ' ' || title || ' ' || keywords || ' ' || concept),lower(?))>0)
        ORDER BY CASE WHEN id=? THEN 0 WHEN id=topic THEN 1 ELSE 2 END, id LIMIT ?`,
        )
        .all(
          q.topic ?? "",
          q.topic ?? "",
          needle,
          needle,
          needle,
          q.limit ?? 6,
        );
      const results = rows.map((raw) => checked(decode(raw), current));
      return knowledgeMatches.parse({
        kind: "teaching-reference-search",
        catalogVersion: current.version,
        status: results.length ? "found" : "not-found",
        results,
      });
    } catch {
      throw fail();
    }
  }
  return {
    lookup,
    search,
    close() {
      db?.close();
      db = undefined;
    },
  };
}
