import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { policyReadDiagnostics } from "../../runtime/analysis/policy-read-diagnostics.ts";
import { DesktopResourceError } from "../../runtime/desktop-platform.ts";
import {
  idleRoot, rootFailure, standaloneMetricError,
} from "../../runtime/engines/policy-hybrid-reader.ts";

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "policy-diagnostic-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "last-policy-failure.json");
  return { dir, file, record: policyReadDiagnostics(dir), read: () => readFileSync(file, "utf8") };
}

test("first failures survive retries, ignore cancellation and redact native input", (t) => {
  const { file, read, record } = setup(t);
  const sensitive = "private text, path, token, hand";
  for (const code of ["POLICY_VALUE_CANCELLED", "INVALID_PATH", sensitive])
    record("values", Object.assign(Error(sensitive), { code }));
  record("root", rootFailure({ ...idleRoot("f".repeat(64)), status: "cancelled" }));
  record("equity", Object.assign(Error(sensitive), { code: "BUSY", name: "AbortError" }));
  assert.equal(existsSync(file), false);

  const limit = { unit: "bytes", stage: "workspace", required: 21, limit: 5 };
  const error = standaloneMetricError({
    error: sensitive, reason: "VALUE_LIMIT_WORKSPACE", limitDetail: limit,
  }, false);
  record("values", error);
  const initial = read();
  record("values", new DesktopResourceError("ram", 7, 1));
  assert.equal(read(), initial);
  record("equity", new DesktopResourceError("commit", 9, 2));
  record("root", rootFailure({ ...idleRoot("f".repeat(64)), status: "error", error: sensitive }));
  const raw = read();
  assert.ok(!raw.includes(sensitive) && !raw.includes("f".repeat(64)));
  const { schema, first } = JSON.parse(raw);
  assert.equal(schema, "policy-read-failure/1");
  assert.equal(first.length, 3);
  assert.equal(first[0].reason, "VALUE_LIMIT_WORKSPACE");
  assert.deepEqual(first[0].limit, limit);
  assert.ok(first[0].physicalFreeBytesAtReport >= 0);
  assert.deepEqual(first[1].scheduler, { resource: "commit", required: 9, available: 2 });
  assert.equal(first[2].reason, "VALUE_READ_FAILED");
});

test("a later process starts a new snapshot only on failure and ignores untrusted detail", (t) => {
  const { read, record, dir } = setup(t);
  record("equity", new DesktopResourceError("ram", 7, 6));
  const previous = read();
  const next = policyReadDiagnostics(dir);
  next("root", rootFailure(idleRoot("e".repeat(64))));
  assert.equal(read(), previous);
  next("values", Object.assign(Error(), {
    code: "POLICY_VALUE_IDENTITY", reason: "secret", limitDetail: { stage: "secret" },
  }));
  const { first } = JSON.parse(read());
  assert.equal(first.length, 1);
  assert.equal(first[0].code, "POLICY_VALUE_IDENTITY");
  assert.ok(!read().includes("secret"));
});

test("a blocked diagnostics path cannot change evaluation control flow", (t) => {
  const { file, record } = setup(t);
  mkdirSync(file);
  assert.doesNotThrow(() => record("root", new DesktopResourceError("ram", 7, 6)));
});
