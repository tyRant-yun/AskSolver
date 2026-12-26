import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyMetadata } from "../../scripts/check-published-site.mjs";

test("publication rejects an older site, mismatched executable and stale checksum list", () => {
  const hash = (body) => createHash("sha256").update(body).digest("hex");
  const expected = { tag: "v1.2.3", file: "example.exe", bytes: 3, sha256: hash("abc") };
  const sums = Buffer.from(expected.sha256 + "  example.exe\n");
  const latest = {
    tag_name: expected.tag,
    assets: [[expected.file, "abc"], ["SHA256.txt", sums]].map(([name, body]) => ({
      name, size: body.length, digest: "sha256:" + hash(body),
      browser_download_url: "https://github.com/tyRant-yun/AskSolver/releases/download/v1.2.3/" + name,
    })),
  };
  verifyMetadata(latest, expected, sums);
  assert.throws(() => verifyMetadata(latest, {...expected, tag:"v1.2.2"}, sums), /latest stable/);
  assert.throws(() => verifyMetadata(latest, {...expected, sha256:hash("xyz")}, sums), /example.exe/);
  assert.throws(() => verifyMetadata(latest, expected, Buffer.from("stale")));
});
