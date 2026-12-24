import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  historicalKnowledge,
  knowledgeCatalogVersion,
} from "../../runtime/research/knowledge-seed.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { hash } from "../../runtime/store.ts";
import {
  knowledgeReference,
  knowledgeSearch,
} from "../../contracts/research-knowledge.ts";
import {
  bindEvidence,
  evidenceTrace,
} from "../../runtime/research/evidence.ts";
import { researchTrace } from "../../contracts/research-agent.ts";
import { randomUUID } from "node:crypto";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";

const v1 = historicalKnowledge[0];
function temporary(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "asksolver-migrate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "research-knowledge.sqlite");
}
// The exact v1 schema and content fingerprint predate the new implementation.
function createLegacy(file: string, version: string = v1.version) {
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TABLE catalog(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL);
      CREATE TABLE entries(id TEXT PRIMARY KEY, topic TEXT NOT NULL, title TEXT NOT NULL,
        concept TEXT NOT NULL, applicability TEXT NOT NULL, check_text TEXT NOT NULL,
        limitations TEXT NOT NULL, source_url TEXT NOT NULL, source_version TEXT NOT NULL,
        keywords TEXT NOT NULL, related TEXT NOT NULL, further_reading TEXT);
      CREATE INDEX entries_topic_idx ON entries(topic,id);`);
    const snapshot = historicalKnowledge.find((c) => c.version === version)!;
    const entries = [...snapshot.entries].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    assert.equal(hash(entries), snapshot.contentHash);
    db.prepare("INSERT INTO catalog VALUES(?,?)").run(
      snapshot.version,
      snapshot.contentHash,
    );
    const insert = db.prepare(
      "INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    for (const e of entries)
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
    if (snapshot.version !== v1.version) {
      db.exec(
        "CREATE TABLE catalog_history(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL); CREATE TABLE entry_history(version TEXT NOT NULL,id TEXT NOT NULL,entry_hash TEXT NOT NULL,entry_json TEXT NOT NULL,PRIMARY KEY(version,id));",
      );
      db.prepare("INSERT INTO catalog_history VALUES(?,?)").run(
        v1.version,
        v1.contentHash,
      );
      const old = db.prepare("INSERT INTO entry_history VALUES(?,?,?,?)");
      for (const e of v1.entries)
        old.run(v1.version, e.id, hash(e), JSON.stringify(e));
    }
  } finally {
    db.close();
  }
}
function checkLegacy(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(
      db.prepare("SELECT version FROM catalog").get()?.version,
      v1.version,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM entries").get()?.n, 13);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) n FROM sqlite_schema WHERE name='entry_history'",
        )
        .get()?.n,
      0,
    );
  } finally {
    db.close();
  }
}
test("real v1 fingerprint migrates to a separately checked current snapshot, preserving original content and exact id/version/hash", (t) => {
  const file = temporary(t);
  createLegacy(file);
  checkLegacy(file);
  const repo = theoryRepository(file);
  try {
    const current = repo.lookup("mixing");
    const original = v1.entries.find((e) => e.id === "mixing")!;
    assert.equal(current.catalogVersion, knowledgeCatalogVersion);
    assert.notEqual(current.limit, original.limit);
    assert.notEqual(current.entrySha256, hash(original));
    const input = {
      reference: {
        id: "mixing",
        catalogVersion: v1.version,
        entrySha256: hash(original),
      },
    };
    const old = repo.search(input);
    assert.equal(old.status, "found");
    assert.equal(old.catalogVersion, v1.version);
    assert.equal(old.results[0].limit, original.limit);
    assert.equal(old.results[0].entrySha256, hash(original));
    assert.equal(
      repo.search({ reference: { id: "mixing", catalogVersion: v1.version } })
        .status,
      "found",
    );
    assert.equal(
      repo.search({
        reference: { ...input.reference, entrySha256: current.entrySha256 },
      }).status,
      "not-found",
    );
    assert.equal(
      repo.search({
        reference: { id: "mixing", catalogVersion: "asksolver-theory/999" },
      }).status,
      "not-found",
    );
    assert.equal(
      repo.search({ reference: { id: "missing", catalogVersion: v1.version } })
        .status,
      "not-found",
    );
    assert.equal(
      knowledgeSearch.safeParse({ ...input, topic: "mixing" }).success,
      false,
    );
    assert.throws(
      () =>
        bindEvidence("theory.search", input, { ...old, results: [current] }),
      { code: "EVIDENCE_MISMATCH" },
    );
    const trace = evidenceTrace(randomUUID());
    trace.record(
      "theory.search",
      Date.now(),
      { ok: true, data: old },
      bindEvidence("theory.search", input, old),
    );
    const snap = researchTrace.parse(trace.snapshot());
    assert.equal(snap.events[0].knowledgeRefs?.[0].entrySha256, hash(original));
    // A saved v1 trace didn't include the optional per-entry hash.
    const oldTrace = structuredClone(snap);
    delete oldTrace.events[0].knowledgeRefs![0].entrySha256;
    assert.ok(researchTrace.safeParse(oldTrace).success);
    const { entrySha256: _, ...oldReceipt } = old.results[0];
    assert.ok(knowledgeReference.safeParse(oldReceipt).success);
  } finally {
    repo.close();
  }
  const first = readFileSync(file);
  const again = theoryRepository(file);
  assert.equal(again.lookup("mixing").catalogVersion, knowledgeCatalogVersion);
  again.close();
  assert.deepEqual(
    readFileSync(file),
    first,
    "repeat startup changes no persisted contents",
  );
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare("SELECT count(*) n FROM entry_history").get()?.n, 26);
  db.close();
});
test("an abruptly terminated staging/swap transaction leaves v1 fully recoverable for retry", (t) => {
  const file = temporary(t);
  createLegacy(file);
  const childSource = `import {DatabaseSync} from "node:sqlite"; const db=new DatabaseSync(process.argv[1]); db.exec("BEGIN IMMEDIATE; CREATE TABLE next_entries(id TEXT); INSERT INTO next_entries VALUES ('staged'); DROP TABLE entries; UPDATE catalog SET version='incomplete';"); process.exit(17);`;
  const killed = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", childSource, file],
    { encoding: "utf8" },
  );
  assert.equal(killed.status, 17, killed.stderr);
  // Opening with SQLite performs any pending rollback journal recovery. The
  // actual migration then validates old state and commits a complete v2.
  const recovery = new DatabaseSync(file);
  assert.equal(
    recovery.prepare("SELECT version FROM catalog").get()?.version,
    v1.version,
  );
  assert.equal(recovery.prepare("SELECT count(*) n FROM entries").get()?.n, 13);
  assert.equal(
    recovery
      .prepare("SELECT count(*) n FROM sqlite_schema WHERE name='next_entries'")
      .get()?.n,
    0,
  );
  recovery.close();
  const repo = theoryRepository(file);
  assert.equal(repo.lookup("ev").catalogVersion, knowledgeCatalogVersion);
  repo.close();
});
test("tampered legacy row, unexpected SQL trigger, and altered history fail closed without overwriting", (t) => {
  for (const kind of ["legacy", "trigger", "history", "details"]) {
    const file = temporary(t);
    createLegacy(file);
    if (kind === "history" || kind === "details") {
      const repo = theoryRepository(file);
      repo.lookup("ev");
      repo.close();
    }
    let db = new DatabaseSync(file);
    if (kind === "legacy")
      db.prepare("UPDATE entries SET concept='tamper' WHERE id='mixing'").run();
    if (kind === "trigger")
      db.exec(
        "CREATE TRIGGER unexpected AFTER UPDATE ON catalog BEGIN DELETE FROM entries; END;",
      );
    if (kind === "history")
      db.prepare(
        "UPDATE entry_history SET entry_json='{}' WHERE id='mixing'",
      ).run();
    if (kind === "details")
      db.prepare("UPDATE entries SET details='{}' WHERE id='mixing'").run();
    db.close();
    const before = readFileSync(file);
    const repo = theoryRepository(file);
    assert.throws(() => repo.lookup("mixing"), {
      code: "KNOWLEDGE_UNAVAILABLE",
    });
    repo.close();
    assert.deepEqual(readFileSync(file), before, "unknown data is preserved");
  }
});
test("actual shared service retains independent read access if migrated knowledge is corrupted and resolves historical references when healthy", async (t) => {
  const file = temporary(t);
  createLegacy(file);
  const service = researchService(
    {} as OfflineStudies,
    () => true,
    undefined,
    undefined,
    file,
  );
  try {
    const found = await service.call(
      "theory.search",
      { reference: { id: "mixing", catalogVersion: v1.version } },
      false,
    );
    assert.ok(found.ok);
    assert.equal(
      (found.data as { catalogVersion: string }).catalogVersion,
      v1.version,
    );
    assert.ok((await service.call("capabilities.get", {}, false)).ok);
  } finally {
    await service.close();
  }
  const db = new DatabaseSync(file);
  db.prepare(
    "UPDATE entry_history SET entry_hash='tampered' WHERE id='mixing'",
  ).run();
  db.close();
  const corrupt = researchService(
    {} as OfflineStudies,
    () => true,
    undefined,
    undefined,
    file,
  );
  try {
    const failed = await corrupt.call(
      "theory.lookup",
      { topic: "mixing" },
      false,
    );
    assert.ok(!failed.ok && failed.code === "KNOWLEDGE_UNAVAILABLE");
    assert.ok((await corrupt.call("capabilities.get", {}, false)).ok);
  } finally {
    await corrupt.close();
  }
});

test("v2 migrates to v3 preserving BOTH historic, distinct revisions and the 44-entry current catalogue", (t) => {
  const file = temporary(t);
  const v2 = historicalKnowledge[1];
  createLegacy(file, v2.version);
  const repo = theoryRepository(file);
  try {
    for (const version of historicalKnowledge) {
      const original = version.entries.find((e) => e.id === "mixing")!;
      const old = repo.search({
        reference: {
          id: original.id,
          catalogVersion: version.version,
          entrySha256: hash(original),
        },
      });
      assert.equal(old.status, "found");
      assert.equal(old.results[0].entrySha256, hash(original));
      assert.equal(old.results[0].limit, original.limit);
      assert.equal(old.results[0].details, undefined);
    }
    const current = repo.lookup("mixing");
    assert.equal(current.catalogVersion, "asksolver-theory/3");
    assert.ok(current.details?.counterexample);
    assert.notEqual(
      current.entrySha256,
      hash(v2.entries.find((e) => e.id === "mixing")!),
    );
  } finally {
    repo.close();
  }
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(db.prepare("SELECT count(*) n FROM entries").get()?.n, 44);
  assert.equal(db.prepare("SELECT count(*) n FROM entry_history").get()?.n, 26);
  db.close();
});
