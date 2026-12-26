// Run after the public assets and Pages deployment are live, never on a candidate PR.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { base, release, repo } from "./site/content.mjs";

const api = "https://api.github.com/repos/tyRant-yun/AskSolver/";
const git = (...args) => execFileSync("git", args, { maxBuffer: 16 << 20 });
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function get(url, redirect = "error") {
  const response = await fetch(url, {
    redirect, cache: "no-store", signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, url + " returned " + response.status);
  return Buffer.from(await response.arrayBuffer());
}

export function verifyMetadata(latest, expected, checksums) {
  assert.equal(latest.tag_name, expected.tag, "Website must name the latest stable release");
  assert(!latest.draft && !latest.prerelease);
  const assets = new Map(latest.assets.map((a) => [a.name, a]));
  const root = repo + "/releases/download/" + expected.tag + "/";
  for (const name of [expected.file, expected.offline?.file, expected.skill, "SHA256.txt"].filter(Boolean)) {
    assert.equal(assets.get(name)?.browser_download_url, root + name, name);
  }
  assert.equal(assets.get("SHA256.txt").digest, "sha256:" + sha256(checksums));
  const lines = checksums.toString("utf8").trimEnd().split(/\r?\n/);
  for (const a of assets.values()) {
    if (a.name === "SHA256.txt") continue;
    assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
    assert(lines.includes(a.digest.slice(7) + "  " + a.name), "Missing or stale checksum for " + a.name);
  }
  for (const { file, bytes, sha256 } of [expected, expected.offline].filter(Boolean)) {
    const asset = assets.get(file);
    assert.equal(asset.size, bytes, file);
    assert.equal(asset.digest, "sha256:" + sha256, file);
  }
}

async function check() {
  const json = async (path) => JSON.parse(await get(api + path));
  const [latest, main, pages] = await Promise.all([
    json("releases/latest"), json("git/trees/main"), json("commits/gh-pages"),
  ]);
  assert.equal(latest.tag_name, release.tag, "Sync the website and bilingual README to the latest release");
  const sums = await get(repo + "/releases/download/" + release.tag + "/SHA256.txt", "follow");
  verifyMetadata(latest, release, sums);
  for (const name of ["site", "README.md", "README.en.md", "INSTALL-AGENT.md"]) {
    const oid = git("rev-parse", "HEAD:" + name).toString().trim();
    assert.equal(main.tree.find((item) => item.path === name)?.sha, oid, name + " must match main");
    if (name !== "site") assert(git("show", "HEAD:" + name).includes(release.tag), name);
  }
  // Signed notices have an independent publication lifecycle and readback command.
  const files = (entries) => entries.tree.filter((x) => x.type === "blob" && x.path !== "notices/v1/feed.json")
    .map((x) => x.sha + " " + x.path).sort();
  const [siteTree, deployedTree] = await Promise.all([
    json("git/trees/" + main.tree.find((x) => x.path === "site").sha + "?recursive=1"),
    json("git/trees/" + pages.commit.tree.sha + "?recursive=1"),
  ]);
  assert(!siteTree.truncated && !deployedTree.truncated);
  assert.deepEqual(files(deployedTree), files(siteTree), "gh-pages differs from main/site");
  const paths = files(siteTree).map((line) => line.slice(41)).filter((name) => name !== ".nojekyll");
  const count = paths.length;
  await Promise.all(Array.from({length: 4}, async () => {
    while (paths.length) {
      const name = paths.shift();
      const url = base + name.replace(/(^|\/)index\.html$/, "$1");
      const body = await get(url);
      assert(body.equals(git("show", "HEAD:site/" + name)), "Stale public file at " + url);
    }
  }));
  console.log(release.tag, pages.sha, count, "public files and release metadata verified");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await check();
