// Offline verification of a GitHub REST /releases/latest response saved separately.
// Run from the repo root: gh api repos/tyRant-yun/AskSolver/releases/latest > latest-release.json
// node scripts/check-public-release-site.mjs latest-release.json
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { release, repo, skillFile } from "./site/content.mjs";

assert(process.argv.length === 3, "Supply GitHub releases/latest JSON from the official API");
const latest = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.equal(latest.draft, false, "Release must be public");
assert.equal(latest.prerelease, false, "Release must be stable");
assert.equal(latest.html_url, repo + "/releases/tag/" + latest.tag_name, "Unexpected repository");
assert.equal(latest.tag_name, release.tag, "Website points to a stale release");
const prefix = repo + "/releases/download/" + release.tag + "/";
function asset(name) {
  const matches = latest.assets.filter((item) => item.name === name);
  assert.equal(matches.length, 1, `Missing or ambiguous asset: ${name}`);
  const item = matches[0];
  assert.equal(item.state, "uploaded", `Incomplete upload: ${name}`);
  assert.equal(item.browser_download_url, prefix + name, `Unexpected asset URL: ${name}`);
  assert(Number.isSafeInteger(item.size) && item.size > 0, `Invalid asset size: ${name}`);
  return item;
}
for (const expected of [release, release.offline]) {
  const item = asset(expected.file);
  assert.equal(item.size, expected.bytes, `Website size differs: ${item.name}`);
  assert.equal(item.digest, "sha256:" + expected.sha256, `Website hash differs or missing from GitHub: ${item.name}`);
}
asset(skillFile);
asset("SHA256.txt");
console.log(`Website metadata agrees with supplied public release manifest ${latest.tag_name}; assets not downloaded.`);
