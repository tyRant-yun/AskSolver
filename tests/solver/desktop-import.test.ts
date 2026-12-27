import { desktopResourceMessage } from "../../src/i18n/desktop-resource.ts";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { receiveStudyUpload } from "../../runtime/analysis/managed-studies.ts";
import {
  uploadLength,
  desktopUpload,
  importBudget,
  importChunks,
  assertFits,
  resourceMessage,
} from "../../runtime/desktop-import.ts";
import { DesktopResourceError } from "../../runtime/desktop-platform.ts";

test("capacity failures distinguish unknown hardware, threads and free bytes", () => {
  assert.match(
    desktopResourceMessage("Error: RESOURCE_LIMIT disk 123456 321", false) ??
      "",
    /123,456 B.+321 B/,
  );
  assert.match(
    desktopResourceMessage("RESOURCE_LIMIT cpu 6 3", true) ?? "",
    /6, with 3 available/,
  );
  assert.doesNotMatch(
    desktopResourceMessage("RESOURCE_LIMIT sample 30 0", true) ?? "",
    /0 B/,
  );
  assert.equal(desktopResourceMessage("worker", true), undefined);
});
test("incoming bytes stay separate from a bounded streaming verifier", () => {
  const n = 53 * 2 ** 30;
  assert.equal(uploadLength(String(n)), n);
  const token = "d".repeat(64);
  assert.deepEqual(desktopUpload(token + " " + n, "0"), { token, size: n });
  assert.deepEqual(desktopUpload(undefined, String(n)), { size: n });
  assert.throws(() => desktopUpload(token + " " + n, String(n)));
  assert.throws(() =>
    desktopUpload(token + " " + Number.MAX_SAFE_INTEGER + "0", "0"),
  );
  assert.throws(() => desktopUpload("../invalid 50", "0"));
  assert.deepEqual(importBudget(n), {
    minBytes: 80 * 2 ** 20,
    maxBytes: 80 * 2 ** 20,
    diskBytes: n,
  });
  for (const s of [undefined, "23", " 45 ", "5e2", "-1", String(2 ** 53)])
    assert.throws(() => uploadLength(s));
  assert.doesNotThrow(() => assertFits(n, n));
  assert.throws(
    () => assertFits(n, n - 1),
    (e) =>
      e instanceof DesktopResourceError &&
      e.resource === "disk" &&
      e.available === n - 1 &&
      e.required === n,
  );
  assert.notEqual(
    resourceMessage(new DesktopResourceError("disk", n, n - 1)),
    resourceMessage(new DesktopResourceError("sample", n, 0)),
  );
});
test("interrupted stream cleans up only its own candidate, valid stream survives", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "接收-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "candidate.rls");
  const stop = new AbortController();
  async function* chunks() {
    yield Buffer.alloc(24, 1);
    stop.abort();
    yield Buffer.alloc(24, 2);
  }
  await assert.rejects(
    receiveStudyUpload(path, importChunks(chunks(), 48, stop.signal), 48),
    { name: "AbortError" },
  );
  assert.equal(existsSync(path), false);
  const bytes = Buffer.alloc(48, 3);
  async function* all() {
    yield bytes;
  }
  await assert.rejects(receiveStudyUpload(path, importChunks(all(), 47), 47));
  assert.equal(existsSync(path), false);
  await receiveStudyUpload(path, importChunks(all(), 48), 48);
  await assert.rejects(
    receiveStudyUpload(path, importChunks(chunks(), 48), 48),
    { code: "EEXIST" },
  );
  assert.deepEqual(readFileSync(path), bytes);
});
