// Run after the public assets and Pages deployment are live, never on a candidate PR.
import { baseZip, deltaNames, deltaManifest, prefix } from "./site/delta-proof.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { base, release, repo } from "./site/content.mjs";
import { api, readbackFetch } from "./site/readback-fetch.mjs";

const git = (...args) => execFileSync("git", args, { maxBuffer: 64 << 20 });
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function get(url, redirect = "error") {
  const response = await readbackFetch(url, {
    redirect, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, url + " returned " + response.status);
  return Buffer.from(await response.arrayBuffer());
}

export function verifyAssets(latest, expected) {
  assert.equal(latest.tag_name, expected.tag, "Website must name the latest stable release");
  assert.equal(latest.draft, false);
  assert.equal(latest.prerelease, false);
  assert.equal(latest.html_url, repo + "/releases/tag/" + expected.tag);
  assert.match(expected.tag, /^v\d+\.\d+\.\d+$/);
  const version = expected.tag.slice(1);
  const legacy = /^v0\.[0-3]\./.test(expected.tag);
  assert.equal(expected.file, "AskSolver-" + version + "-win-x64.exe");
  assert.equal(expected.skill, "asksolver-research-" + version + ".zip");
  assert.equal(Boolean(expected.offline), legacy, "Unexpected installer channel");
  const required = [expected.file, expected.skill, "SHA256.txt"];
  if (legacy) {
    required.push(expected.offline.file);
  } else {
    const prefix = "AskSolver-desktop-win-x64";
    required.push(prefix + ".zip", prefix + ".ticket", prefix + ".installers.ticket");
  }
  const assets = new Map(latest.assets.map((a) => [a.name, a]));
  assert.equal(assets.size, latest.assets.length, "Duplicate attachment");
  if(expected.delta) {
    assert(!legacy); const d=expected.delta, names=deltaNames(d); required.push(...names);
    assert.equal(expected.tag,d.targetTag,"Delta target version mismatch");
    assert.equal(assets.get(prefix+".ticket")?.digest,"sha256:"+d.targetTicketHash,"Delta target ticket mismatch");
    assert.equal(assets.get(prefix+".zip")?.digest,"sha256:"+d.targetZipHash,"Delta target ZIP digest mismatch");
    assert.equal(assets.get(prefix+".zip")?.size,d.targetZipBytes,"Delta target ZIP size mismatch");
    assert.equal(assets.get(names[0])?.digest,"sha256:"+d.hash,"Delta patch mismatch");
    assert.equal(assets.get(names[0])?.size,d.bytes);
    assert.equal(assets.get(names[1])?.digest,"sha256:"+d.ticketHash,"Delta ticket mismatch");
  }
  for (const name of required) assert(assets.has(name), "Missing " + name);
  if (!legacy) assert.equal(assets.size, required.length, "Unexpected DesktopV1 attachment");
  const root = repo + "/releases/download/" + expected.tag + "/";
  for (const a of assets.values()) {
    assert.equal(a.state, "uploaded", a.name);
    assert(Number.isSafeInteger(a.size) && a.size > 0, a.name);
    assert.equal(a.browser_download_url, root + a.name, a.name);
    assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
  }
  for (const { file, bytes, sha256 } of [expected, expected.offline].filter(Boolean)) {
    const asset = assets.get(file);
    assert.equal(asset.size, bytes, file);
    assert.equal(asset.digest, "sha256:" + sha256, file);
  }
  return assets;
}

export function verifyMetadata(latest, expected, checksums, deltaChecksums) {
  const assets = verifyAssets(latest, expected);
  assert.equal(assets.get("SHA256.txt").digest, "sha256:" + sha256(checksums));
  assert.equal(assets.get("SHA256.txt").size, checksums.length);
  assets.delete("SHA256.txt");
  if(expected.delta){
    const [patch,ticket,list]=deltaNames(expected.delta);
    assert(Buffer.isBuffer(deltaChecksums),"Missing separate delta checksum list");
    assert.equal(assets.get(list).digest,"sha256:"+sha256(deltaChecksums));assert.equal(assets.get(list).size,deltaChecksums.length);
    const refs=[patch,ticket].map(n=>assets.get(n).digest.slice(7)+"  "+n+"\n").join("");
    assert(deltaChecksums.equals(Buffer.from(refs)),"Delta manifest must bind the patch and its matching ticket only");
    for(const name of [patch,ticket,list]) assets.delete(name);
  }else assert.equal(deltaChecksums,undefined,"Unexpected delta manifest");
  const lines = checksums.toString("utf8").replace(/\r?\n$/, "").split(/\r?\n/);
  assert.deepEqual(lines.sort(), [...assets.values()].map(a => a.digest.slice(7) + "  " + a.name).sort(),
    "Missing, duplicate or stale checksum");
}

async function check() {
  if (process.env.PUBLISHED_TAG) assert.equal(release.tag, process.env.PUBLISHED_TAG);
  const json = async (path) => JSON.parse(await get(api + path));
  const [latest, main, pages] = await Promise.all([
    json("releases/latest"), json("git/trees/main"), json("commits/gh-pages"),
  ]);
  assert.equal(latest.tag_name, release.tag, "Sync the website and bilingual README to the latest release");
  const sums = await get(repo + "/releases/download/" + release.tag + "/SHA256.txt", "follow");
  let deltaSums;
  if(release.delta){
    const prev=await json("releases/tags/"+release.delta.baseTag);
    assert.equal(baseZip(prev,release.delta.baseTag,repo),release.delta.base,"Different public source ZIP");
    deltaSums=await get(repo+"/releases/download/"+release.tag+"/"+deltaManifest,"follow");
  }
  verifyMetadata(latest, release, sums,deltaSums);
  for (const name of ["site", "README.md", "README.en.md", "INSTALL-AGENT.md"]) {
    const oid = git("rev-parse", "HEAD:" + name).toString().trim();
    assert.equal(main.tree.find((item) => item.path === name)?.sha, oid, name + " must match main");
    if (name !== "site") {
      const tag = name === "INSTALL-AGENT.md" ? "v" + JSON.parse(git("show", "HEAD:package.json")).version : release.tag;
      assert(git("show", "HEAD:" + name).includes(tag), name);
    }
  }
  // The published site links to the tagged guide, even when main targets a new candidate.
  const guide = await json("contents/INSTALL-AGENT.md?ref=" + release.tag);
  assert.equal(guide.encoding, "base64");
  const body = Buffer.from(guide.content, "base64").toString("utf8");
  for (const needle of [release.tag, release.file, release.skill]) assert(body.includes(needle), needle);
  // Signed notices have an independent publication lifecycle and readback command.
  const files = (entries) => entries.tree.filter((x) => x.type === "blob" && x.path !== "notices/v1/feed.json")
    .map((x) => x.sha + " " + x.path).sort();
  const [siteTree, deployedTree] = await Promise.all([
    json("git/trees/" + main.tree.find((x) => x.path === "site").sha + "?recursive=1"),
    json("git/trees/" + pages.commit.tree.sha + "?recursive=1"),
  ]);
  assert(!siteTree.truncated && !deployedTree.truncated);
  assert.deepEqual(files(deployedTree), files(siteTree), "gh-pages differs from main/site");
  // Release waits for the exact deployed tree and both public entry points.
  // Pages builds and manual replays additionally read back every served file.
  const allPaths = files(siteTree).map((line) => line.slice(41)).filter((name) => name !== ".nojekyll");
  const paths = process.argv.includes("--entry-points") ? ["index.html", "en/index.html"] : allPaths;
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
