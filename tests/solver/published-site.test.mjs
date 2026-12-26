import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyMetadata } from "../../scripts/check-published-site.mjs";
import { repo } from "../../scripts/site/content.mjs";

const hash = body => createHash("sha256").update(body).digest("hex");
function fixture(legacy = false) {
  const version = legacy ? "0.3.9" : "0.4.0";
  const tag = "v" + version;
  const file = "AskSolver-" + version + "-win-x64.exe";
  const skill = "asksolver-research-" + version + ".zip";
  const expected = {tag, file, skill, bytes: 3, sha256: hash("abc")};
  const asset = (name, body) => ({
    name, size: body.length, state: "uploaded", digest: "sha256:" + hash(body),
    browser_download_url: repo + "/releases/download/" + tag + "/" + name,
  });
  const assets = [asset(file, "abc"), asset(skill, "zip")];
  if (legacy) {
    const offline = file.replace(".exe", "-offline.exe");
    expected.offline = {file: offline, bytes: 4, sha256: hash("abcd")};
    assets.push(asset(offline, "abcd"));
  } else {
    for (const suffix of ["zip", "ticket", "installers.ticket"])
      assets.push(asset("AskSolver-desktop-win-x64." + suffix, suffix));
  }
  function check(extra = "") {
    const sums = Buffer.from(assets.map(a => a.digest.slice(7) + "  " + a.name + "\n").join("") + extra);
    verifyMetadata({tag_name: tag, html_url: repo + "/releases/tag/" + tag, draft: false, prerelease: false,
      assets: [...assets, asset("SHA256.txt", sums)]}, expected, sums);
  }
  return {assets, check, expected, asset};
}

test("published checks bind release metadata and exact checksums on both channels", () => {
  for (const legacy of [true, false]) {
    const {check, expected} = fixture(legacy);
    check();
    assert.throws(() => check(expected.sha256 + "  " + expected.file + "\n"), /checksum/);
    assert.throws(() => check(hash("x") + "  stale\n"), /checksum/);
    expected.sha256 = hash("xyz");
    assert.throws(() => check(), /exe/);
    expected.tag = "v0.3.8";
    assert.throws(() => check(), /latest stable/);
  }
});

test("DesktopV1 needs exactly one installer, Skill, update archive and both tickets", () => {
  for (let i = 0; i < 5; i++) {
    const {assets, check} = fixture();
    assets.splice(i, 1);
    assert.throws(() => check(), /Missing/);
  }
  const {assets, check, asset} = fixture();
  assets.push(assets[0]);
  assert.throws(() => check(), /Duplicate/);
  assets.pop();
  assets.push(asset("old-offline.exe", "old"));
  assert.throws(() => check(), /Unexpected/);
  assets.pop();
  assets[1].browser_download_url += "?other";
  assert.throws(() => check(), /research/);
});
