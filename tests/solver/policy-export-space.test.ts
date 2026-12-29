import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { DesktopResourceError } from "../../runtime/desktop-platform.ts";
import { exportManagedPolicy } from "../../runtime/engines/policy-publication.ts";
import { desktopResourceMessage } from "../../src/i18n/desktop-resource.ts";

const key = "a".repeat(64);
const host = { python: "", evaluationRoot: "", compact: true as const };
const contents = Buffer.alloc(1024 * 1024 + 137, 83);

function library(t: TestContext) {
  const data = fs.mkdtempSync(join(tmpdir(), "export-space-"));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const book = managedStudies(data);
  const source = join(book.library, "upload.pending");
  fs.writeFileSync(source, contents);
  book.publish(
    source,
    {
      publicationOrigin: "policy-import/1",
      analysisProfile: "fixed-policy-lazy/1",
      manifestSha256: key,
      gameId: "b".repeat(64),
      nodes: 1,
      board: ["2c", "3d", "4h"],
      mode: "compact",
      sourceKind: "cpu-physical-average/2",
      strategyEncoding: "raw-average-fp32",
      archiveBytes: contents.length,
    },
    "public",
    key,
  );
  return {
    book,
    data,
    exports: join(book.home, "exports"),
    source: book.find(key)!.archive,
  };
}

// Builtin named imports in the runtime must see the same fault as the test.
function install(t: TestContext) {
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}

test("disk requests include the independent copy, receipt and headroom before any writes", async (t) => {
  const { book, exports, source } = library(t);
  const bytes = book.prepareExport(key).bytes;
  assert(bytes > contents.length);
  let scheduled = 0;
  await assert.rejects(
    exportManagedPolicy(book, key, host, {
      async run(plan) {
        assert.equal(plan.kind, "verify");
        assert.equal(plan.budget?.diskBytes, bytes);
        scheduled++;
        throw new DesktopResourceError("disk", bytes, 17);
      },
    }),
    { message: "RESOURCE_LIMIT disk " + bytes + " 17" },
  );
  assert.equal(scheduled, 1);
  assert.deepEqual(fs.readdirSync(exports), []);
  let sampled = "";
  t.mock.method(fs, "statfsSync", (p: string) => {
    sampled = p;
    return { bavail: 8192n, bsize: 4096n };
  });
  install(t);
  await assert.rejects(exportManagedPolicy(book, key, host), {
    message: "RESOURCE_LIMIT disk " + bytes + " 0",
  });
  assert.equal(sampled, exports);
  assert.deepEqual(fs.readdirSync(exports), []);
  assert.deepEqual(fs.readFileSync(source), contents);
});

test("loss of capacity while queued and failed sampling do not create a partial", async (t) => {
  const { book, exports } = library(t);
  const prepared = book.prepareExport(key);
  let damaged = false;
  t.mock.method(fs, "statfsSync", () => {
    if (damaged) throw Error("private path");
    return { bavail: 0n, bsize: 4096n };
  });
  install(t);
  await assert.rejects(
    prepared.run(() => assert.fail()),
    DesktopResourceError,
  );
  damaged = true;
  await assert.rejects(
    prepared.run(() => assert.fail()),
    { message: "STORAGE_SAMPLE_FAILED" },
  );
  assert.deepEqual(fs.readdirSync(exports), []);
});

test("a queued export refuses a changed catalog entry before creating a copy", async (t) => {
  const { book, exports } = library(t);
  const plan = book.prepareExport(key);
  book.manage({ action: "trash", key });
  await assert.rejects(
    plan.run(() => assert.fail()),
    /变化/,
  );
  assert.deepEqual(fs.readdirSync(exports), []);
});

test("shutdown during a copy yields before the next block and skips verification", async (t) => {
  const { book, exports, source } = library(t);
  const close = new AbortController();
  let verified = false;
  let partialBytes = -1;
  const tick = setImmediate(() => {
    const [dir] = fs.readdirSync(exports);
    if (dir) {
      const file = join(exports, dir, "study.rls.partial");
      partialBytes = fs.statSync(file, { throwIfNoEntry: false })?.size ?? -1;
    }
    close.abort();
  });
  t.after(() => clearImmediate(tick));
  await assert.rejects(
    book.prepareExport(key).run(async (p) => {
      verified = true;
      return p.identity;
    }, close.signal),
    { name: "AbortError" },
  );
  assert(partialBytes > 0 && partialBytes < contents.length);
  assert.equal(verified, false);
  assert.deepEqual(fs.readdirSync(exports), []);
  assert.deepEqual(fs.readFileSync(source), contents);
});

test("a replaced export root cannot receive a queued grant", async (t) => {
  const { book, exports } = library(t);
  const plan = book.prepareExport(key);
  fs.renameSync(exports, exports + ".old");
  fs.mkdirSync(exports);
  await assert.rejects(
    plan.run(async (p) => p.identity),
    /目录/,
  );
  assert.deepEqual(fs.readdirSync(exports), []);
});

test("a new hard link while copying stops further writes and prevents cleanup", async (t) => {
  const { book, exports, data, source } = library(t);
  const extra = join(data, "other.rls");
  const tick = setImmediate(() => {
    const [dir] = fs.readdirSync(exports);
    fs.linkSync(join(exports, dir, "study.rls.partial"), extra);
  });
  t.after(() => clearImmediate(tick));
  await assert.rejects(
    book
      .prepareExport(key)
      .run(async () => assert.fail(), new AbortController().signal),
    /变化/,
  );
  const [dir] = fs.readdirSync(exports);
  assert.deepEqual(fs.readdirSync(join(exports, dir)), ["study.rls.partial"]);
  const written = fs.readFileSync(extra);
  assert(written.length > 0 && written.length < contents.length);
  assert.deepEqual(written, contents.subarray(0, written.length));
  assert.deepEqual(fs.readFileSync(source), contents);
});

test("a vanished source preserves the only remaining copy without publishing it", async (t) => {
  const { book, source } = library(t);
  let copy = "";
  await assert.rejects(
    book.exportAuthenticated(key, async (p) => {
      copy = p.archive;
      fs.unlinkSync(source);
      return p.identity;
    }),
  );
  assert.deepEqual(fs.readFileSync(copy), contents);
  assert(!fs.existsSync(join(dirname(copy), "receipt.json")));
});

test("short write then ENOSPC rolls back the owned partial and leaves the registered copy", async (t) => {
  const { book, exports, source } = library(t);
  const write = fs.writeSync;
  let writes = 0;
  t.mock.method(
    fs,
    "writeSync",
    (fd: number, buf: Buffer, off: number, _n: number, pos: number) => {
      if (++writes === 1) return write(fd, buf, off, 257, pos);
      throw Object.assign(Error("full"), { code: "ENOSPC" });
    },
  );
  install(t);
  const message = "导出未完成，请检查可用空间后重试";
  await assert.rejects(exportManagedPolicy(book, key, host), { message });
  assert.match(desktopResourceMessage(message, true)!, /Export/);
  assert.equal(writes, 2);
  assert.deepEqual(fs.readdirSync(exports), []);
  assert.deepEqual(fs.readFileSync(source), contents);
});

test("failed verification or receipt releases only this export, and retry can complete", async (t) => {
  const { book, exports, source } = library(t);
  await assert.rejects(
    book.exportAuthenticated(key, async () => {
      throw Error("interrupted");
    }),
    /interrupted/,
  );
  assert.deepEqual(fs.readdirSync(exports), []);
  const write = fs.writeFileSync;
  t.mock.method(
    fs,
    "writeFileSync",
    () => {
      throw Error("receipt failed");
    },
    { times: 1 },
  );
  install(t);
  await assert.rejects(
    book.exportAuthenticated(key, async (p) => p.identity),
    /receipt failed/,
  );
  assert.deepEqual(fs.readdirSync(exports), []);
  assert.equal(fs.writeFileSync, write);
  syncBuiltinESMExports();
  const { path } = await book.exportAuthenticated(key, async (p) => p.identity);
  assert(fs.existsSync(join(path, "receipt.json")));
  assert.deepEqual(fs.readFileSync(join(path, "study.rls")), contents);
  assert.deepEqual(fs.readFileSync(source), contents);
});

test("foreign replacements, new links, moved parents and colliding receipts survive failure", async (t) => {
  const { book, data, source } = library(t);
  for (const kind of ["replacement", "link", "parent", "receipt"]) {
    let keep = "";
    await assert.rejects(
      book.exportAuthenticated(key, async (p) => {
        const dir = dirname(p.archive);
        keep = p.archive;
        if (kind === "replacement") {
          fs.renameSync(p.archive, p.archive + ".moved");
          fs.writeFileSync(p.archive, "other");
        } else if (kind === "link") {
          fs.linkSync(p.archive, join(data, "other.rls"));
          return p.identity;
        } else if (kind === "parent") {
          fs.renameSync(dir, dir + ".moved");
          fs.mkdirSync(dir);
          fs.renameSync(join(dir + ".moved", "study.rls.partial"), p.archive);
        } else {
          keep = join(dir, "receipt.json");
          fs.writeFileSync(keep, "other");
          return p.identity;
        }
        throw Error("interrupted");
      }),
    );
    assert.deepEqual(
      fs.readFileSync(keep),
      kind === "link" || kind === "parent" ? contents : Buffer.from("other"),
    );
    assert(!fs.existsSync(join(dirname(keep), "study.rls")));
  }
  assert.deepEqual(fs.readFileSync(source), contents);
});
