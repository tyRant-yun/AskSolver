import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { hash } from "../store.ts";
import {
  knowledgeEntry,
  knowledgeReference,
  knowledgeMatches,
  knowledgeSearch,
  type TheoryTopic,
} from "../../contracts/research-knowledge.ts";
import { knowledgeCatalogVersion, knowledgeSeed } from "./knowledge-seed.ts";

const seed = knowledgeEntry
  .array()
  .parse(knowledgeSeed)
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const expected = new Map(seed.map((entry) => [entry.id, hash(entry)]));
if (
  expected.size !== seed.length ||
  seed.some((e) => e.related.some((id) => !expected.has(id)))
)
  throw Error("Invalid bundled knowledge seed");
const contentHash = hash(seed);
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
function checked(raw: Record<string, unknown>) {
  const item = decode(raw);
  if (hash(item) !== expected.get(item.id)) throw fail();
  return knowledgeReference.parse({
    ...item,
    kind: "teaching-reference",
    catalogVersion: knowledgeCatalogVersion,
  });
}

// Lazy opening means a corrupt teaching DB cannot disable independent Solver
// work. Production uses a persistent per-workspace file; tests may use memory.
export function theoryRepository(file = ":memory:") {
  let db: DatabaseSync | undefined;
  let failed = false;
  function connect() {
    if (failed) throw fail();
    if (db) return db;
    try {
      const fresh = file === ":memory:" || !existsSync(file);
      db = new DatabaseSync(file);
      if (fresh) {
        db.exec("BEGIN IMMEDIATE");
        try {
          db.exec(`CREATE TABLE catalog(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL);
          CREATE TABLE entries(id TEXT PRIMARY KEY, topic TEXT NOT NULL, title TEXT NOT NULL,
            concept TEXT NOT NULL, applicability TEXT NOT NULL, check_text TEXT NOT NULL,
            limitations TEXT NOT NULL, source_url TEXT NOT NULL, source_version TEXT NOT NULL,
            keywords TEXT NOT NULL, related TEXT NOT NULL, further_reading TEXT);
          CREATE INDEX entries_topic_idx ON entries(topic,id);`);
          db.prepare("INSERT INTO catalog VALUES(?,?)").run(
            knowledgeCatalogVersion,
            contentHash,
          );
          const insert = db.prepare(
            "INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
          );
          for (const e of seed)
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
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      }
      const rows = db
        .prepare("SELECT version, content_hash FROM catalog")
        .all();
      if (
        rows.length !== 1 ||
        rows[0].version !== knowledgeCatalogVersion ||
        rows[0].content_hash !== contentHash
      )
        throw fail();
      const entries = db
        .prepare("SELECT " + columns + " FROM entries")
        .all()
        .map(decode)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      if (hash(entries) !== contentHash) throw fail();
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
      return checked(raw);
    } catch {
      throw fail();
    }
  }
  function search(raw: unknown) {
    const q = knowledgeSearch.parse(raw);
    try {
      const needle = q.query ?? "";
      const rows = connect()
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
      const results = rows.map(checked);
      return knowledgeMatches.parse({
        kind: "teaching-reference-search",
        catalogVersion: knowledgeCatalogVersion,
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
