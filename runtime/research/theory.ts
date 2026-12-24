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
    entries.some((e) => e.details?.requires.some((id) => !expected.has(id))) ||
    entries.some((e) =>
      e.details?.caseRefs.some(
        (ref) =>
          !e.details?.citations.some(
            (c) => c.id === ref.sourceId && c.kind === "historical-case",
          ),
      ),
    ) ||
    (pinned && contentHash !== pinned)
  )
    throw Error("Invalid bundled knowledge catalogue");
  const graph = new Map(entries.map((e) => [e.id, e.details?.requires ?? []]));
  const stack = new Set<string>(),
    done = new Set<string>();
  const visit = (id: string) => {
    if (stack.has(id)) throw Error("Cyclic knowledge prerequisites");
    if (done.has(id)) return;
    stack.add(id);
    for (const dep of graph.get(id) ?? []) visit(dep);
    stack.delete(id);
    done.add(id);
  };
  for (const e of entries) visit(e.id);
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
const columnsFor = (version: Catalog) =>
  version.entries.some((e) => !!e.details) ? columns + ", details" : columns;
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
    ...(raw.details === undefined || raw.details === null
      ? {}
      : { details: JSON.parse(String(raw.details)) }),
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
      .prepare("SELECT " + columnsFor(version) + " FROM " + table)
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
  db.exec(
    `CREATE TABLE ${table}(id TEXT PRIMARY KEY, topic TEXT NOT NULL, title TEXT NOT NULL,
    concept TEXT NOT NULL, applicability TEXT NOT NULL, check_text TEXT NOT NULL,
    limitations TEXT NOT NULL, source_url TEXT NOT NULL, source_version TEXT NOT NULL,
    keywords TEXT NOT NULL, related TEXT NOT NULL, further_reading TEXT` +
      (columnsFor(version) === columns ? "" : ", details TEXT NOT NULL") +
      ");",
  );
  const insert = db.prepare(
    "INSERT INTO " +
      table +
      (columnsFor(version) === columns
        ? " VALUES(?,?,?,?,?,?,?,?,?,?,?,?)"
        : " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)"),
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
      ...(columnsFor(version) === columns ? [] : [JSON.stringify(e.details)]),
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
// Exact query matches indexed topic candidates and full field/alias phrases;
// intent mode can score aliases inside the natural-language question.
// BB seat vs bb chip unit is intentionally case-sensitive. Other English
// aliases use word-boundary matching, Chinese phrases use substring matching.
function hasPhrase(hay: string, needle: string) {
  if (needle === "BB" || needle === "bb")
    return new RegExp("(^|[^A-Za-z])" + needle + "($|[^A-Za-z])").test(hay);
  const a = hay.toLowerCase(),
    b = needle.toLowerCase();
  if (/^[a-z0-9 -]+$/i.test(needle)) {
    const escaped = b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(^|[^a-z0-9])" + escaped + "($|[^a-z0-9])").test(a);
  }
  return a.includes(b);
}
export function rankKnowledge(
  e: KnowledgeEntry,
  needle: string,
  intent: boolean,
) {
  if (!needle)
    return e.id === e.topic
      ? 2
      : [
            "mixed-support",
            "global-error",
            "off-tree-sizing",
            "controlled-lock",
          ].includes(e.id)
        ? 1
        : 0;
  if ((needle === "BB" || needle === "bb") && !e.keywords.includes(needle))
    return 0;
  const labels = [
    e.id,
    e.title,
    e.details?.titleEn ?? "",
    ...e.keywords,
  ].filter(Boolean);
  let score = 0;
  for (const label of labels) {
    if (
      label === "BB" || label === "bb"
        ? label === needle
        : label.toLowerCase() === needle.toLowerCase()
    )
      score = Math.max(score, label === e.id ? 100 : 80);
    else if (hasPhrase(label, needle))
      score = Math.max(score, 40 + Math.min(needle.length, 20));
    else if (intent && label.length >= 2 && hasPhrase(needle, label))
      score = Math.max(score, 20 + Math.min(label.length, 30));
  }
  if (!score && !intent && hasPhrase(e.concept, needle)) score = 5;
  // For general mixing/EV explanations keep the key safety anchors if
  // the user gives no narrower alias. They are not evidence of a live solve.
  if (
    intent &&
    e.id === "mixed-support" &&
    /混合|纯策略|频率|大注|小注|100%|mixing|frequency/.test(needle)
  )
    score += 10;
  if (
    intent &&
    e.id === "global-error" &&
    /误差|收敛|亏|可剥削|NashConv|EV/i.test(needle)
  )
    score += 10;
  return score;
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
        .prepare(
          "SELECT " +
            columnsFor(current) +
            " FROM entries WHERE id=? AND topic=?",
        )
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
                .prepare(
                  "SELECT " + columnsFor(current) + " FROM entries WHERE id=?",
                )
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
      const rows = database
        .prepare(
          "SELECT " +
            columnsFor(current) +
            " FROM entries WHERE (?='' OR topic=?)",
        )
        .all(q.topic ?? "", q.topic ?? "")
        .map((raw) => decode(raw))
        .filter((e) => !q.chapter || e.details?.chapter === q.chapter);
      const needle = q.query ?? q.intent ?? "";
      const scored = rows.map((e) => ({
        e,
        score: rankKnowledge(e, needle, !!q.intent),
      }));
      const hasHit = scored.some((r) => r.score > 0);
      const ranked = scored
        .filter(
          (r) =>
            !needle ||
            r.score > 0 ||
            (!!q.intent &&
              !!q.topic &&
              ((r.e.id === q.topic &&
                (!hasHit || q.topic === "mixing" || q.topic === "ev")) ||
                (q.topic === "mixing" && r.e.id === "mixed-support") ||
                (q.topic === "ev" && r.e.id === "global-error"))),
        )
        .sort(
          (a, b) =>
            b.score - a.score ||
            Number(b.e.id === q.topic) - Number(a.e.id === q.topic) ||
            (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0),
        );
      const results = ranked
        .slice(0, q.limit ?? 6)
        .map((r) => checked(r.e, current));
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
