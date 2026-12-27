import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  workspaceCapacity,
  workspaceSpace,
} from "../../runtime/desktop-storage.ts";

const GiB = 2 ** 30,
  MiB = 2 ** 20;
test("a large library is charged only for new work, never deducted again from observed disk space", () => {
  const a = workspaceCapacity(81 * GiB, 54 * GiB);
  assert.equal(a.libraryBytes, a.usedBytes + a.availableBytes);
  assert.equal(a.availableBytes, 54 * GiB - 256 * MiB);
  assert(a.availableBytes > 50 * GiB);
  const b = workspaceCapacity(81 * GiB, 54 * GiB, 83 * GiB);
  assert.equal(b.availableBytes, 2 * GiB);
  assert.equal(
    workspaceCapacity(81 * GiB, 54 * GiB, 50 * GiB).availableBytes,
    0,
  );
  assert.equal(workspaceCapacity(1, 12 * MiB).availableBytes, 0);
  assert.throws(() => workspaceCapacity(1, -1));
  assert.throws(() => workspaceCapacity(1, NaN));
  assert.throws(() => workspaceCapacity(1, 123.4));
  assert.equal(
    workspaceCapacity(Number.MAX_SAFE_INTEGER - 8, 5 * GiB).availableBytes,
    8,
  );
});
test("workspace sampling accounts for frozen sources and keeps unrelated or invalid files intact", (t) => {
  const root = mkdtempSync(join(tmpdir(), "容量 合成-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = join(root, ".cpu-frozen-owned", "plan");
  mkdirSync(files, { recursive: true });
  writeFileSync(join(files, "source"), Buffer.alloc(1024));
  writeFileSync(join(root, "archive.rls"), Buffer.alloc(760));
  const a = workspaceSpace(root);
  assert.equal(a.usedBytes, 1784);
  assert(a.availableBytes < a.freeBytes);
  assert.equal(a.libraryBytes, a.usedBytes + a.availableBytes);
  mkdirSync(join(root, "not-a-source"));
  assert.throws(() => workspaceSpace(root), /STORAGE_SAMPLE_FAILED/);
});
