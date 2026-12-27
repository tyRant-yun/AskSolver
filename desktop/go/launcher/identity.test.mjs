import test from "node:test";
import assert from "node:assert/strict";
import { identity, productVersion } from "./identity.mjs";

test("the clean product builder and release parser agree on desktop versions", () => {
  const head = "a".repeat(40);
  for (const v of [
    "0.4.0",
    "0.4.1-preview.1",
    "0.4.1",
    "1.0.0-preview.26",
    "1.0.0",
  ]) {
    assert.equal(productVersion(v), v);
    identity(v === "0.4.0" ? "1" : "2", "v" + v, head);
  }
  for (const v of [
    "0.3.9",
    "0.4.0-preview.1",
    "0.4.1-preview.0",
    "0.4.1-preview.01",
    "0.4.1-preview.1/",
    "0.4.1-rc.1",
    "0.04.1",
    "0.4.1\n",
    "0.4.1+foo",
    null,
    42,
  ]) {
    assert.throws(() => productVersion(v));
    assert.throws(() => identity("2", "v" + v, head));
  }
  for (const [n, v] of [
    ["1", "v0.5.0"],
    ["2", "v0.4.0"],
    ["0", "v0.4.1"],
    ["3", "0.4.1"],
    ["02", "v0.4.1"],
  ]) {
    assert.throws(() => identity(n, v, head));
  }
  assert.throws(() => identity("2", "v0.5.0", "bad"));
});
