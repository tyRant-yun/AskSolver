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
    const snapshot = historicalKnowledge.find((c) => c.version === version)!;
    const entries = [...snapshot.entries].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const details = entries.some((e) => !!e.details);
    db.exec(`CREATE TABLE catalog(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL);
      CREATE TABLE entries(id TEXT PRIMARY KEY, topic TEXT NOT NULL, title TEXT NOT NULL,
        concept TEXT NOT NULL, applicability TEXT NOT NULL, check_text TEXT NOT NULL,
        limitations TEXT NOT NULL, source_url TEXT NOT NULL, source_version TEXT NOT NULL,
        keywords TEXT NOT NULL, related TEXT NOT NULL, further_reading TEXT${details ? ", details TEXT NOT NULL" : ""});
      CREATE INDEX entries_topic_idx ON entries(topic,id);`);
    assert.equal(hash(entries), snapshot.contentHash);
    db.prepare("INSERT INTO catalog VALUES(?,?)").run(
      snapshot.version,
      snapshot.contentHash,
    );
    const insert = db.prepare(
      "INSERT INTO entries " +
        (details
          ? "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)"
          : "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)"),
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
        ...(details ? [JSON.stringify(e.details)] : []),
      );
    const prior = historicalKnowledge.slice(
      0,
      historicalKnowledge.indexOf(snapshot),
    );
    if (prior.length) {
      db.exec(
        "CREATE TABLE catalog_history(version TEXT PRIMARY KEY, content_hash TEXT NOT NULL); CREATE TABLE entry_history(version TEXT NOT NULL,id TEXT NOT NULL,entry_hash TEXT NOT NULL,entry_json TEXT NOT NULL,PRIMARY KEY(version,id));",
      );
      const meta = db.prepare("INSERT INTO catalog_history VALUES(?,?)");
      const old = db.prepare("INSERT INTO entry_history VALUES(?,?,?,?)");
      for (const catalog of prior) {
        meta.run(catalog.version, catalog.contentHash);
        for (const e of catalog.entries)
          old.run(catalog.version, e.id, hash(e), JSON.stringify(e));
      }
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
  assert.equal(
    db.prepare("SELECT count(*) n FROM entry_history").get()?.n,
    historicalKnowledge.reduce((n, c) => n + c.entries.length, 0),
  );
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

test("v2 migrates to current preserving all historic, distinct revisions and the 44-entry current catalogue", (t) => {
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
      assert.deepEqual(old.results[0].details, original.details);
    }
    const current = repo.lookup("mixing");
    assert.equal(current.catalogVersion, knowledgeCatalogVersion);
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
  assert.equal(
    db.prepare("SELECT count(*) n FROM entry_history").get()?.n,
    historicalKnowledge.reduce((n, c) => n + c.entries.length, 0),
  );
  db.close();
});

test("v3 published archive migrates to corrected teaching catalogue without changing its original citations", (t) => {
  const file = temporary(t);
  const v3 = historicalKnowledge[2];
  assert.equal(v3.version, "asksolver-theory/3");
  createLegacy(file, v3.version);
  const repo = theoryRepository(file);
  try {
    const original = v3.entries.find((e) => e.id === "mixing")!;
    assert.equal(
      original.limit,
      "有限轮数与量化会使动作价值不同；不把近似频率解释成硬规则。",
    );
    const exact = repo.search({
      reference: {
        id: original.id,
        catalogVersion: v3.version,
        entrySha256: hash(original),
      },
    });
    assert.equal(exact.status, "found");
    assert.equal(exact.results[0].limit, original.limit);
    const now = repo.lookup("mixing");
    assert.equal(now.catalogVersion, knowledgeCatalogVersion);
    assert.match(now.limit, /无法归因于任何单一因素/);
    assert.notEqual(now.entrySha256, exact.results[0].entrySha256);
    const nearby = repo.search({ query: "local-policy-change" });
    assert.match(nearby.results[0].concept, /未重新归一化贡献为w×p/);
    assert.match(nearby.results[0].limit, /不能断定必然/);
    const badRef = repo.search({
      reference: {
        id: "mixing",
        catalogVersion: v3.version,
        entrySha256: now.entrySha256,
      },
    });
    assert.equal(badRef.status, "not-found");
  } finally {
    repo.close();
  }
});
