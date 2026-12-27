// Local transition only. Receipts are supplied by the release owner after publication.
// This command has no network, signing, publishing or deployment mode.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { deltaManifest,deltaNames,loadDelta } from "./delta-proof.mjs";
import { identity } from "../../desktop/go/launcher/identity.mjs";
import { existsSync,readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyMetadata } from "../check-published-site.mjs";
import { packagedInstallGuide } from "../../desktop/install-guide-version.mjs";
import { installPrompt, repo, release as current, withdrawn } from "./content.mjs";


const text = (path) => readFileSync(path, "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
const node = (...args) => execFileSync(process.execPath, args, { encoding: "utf8" });
const byName = (a, b) => a.name.localeCompare(b.name);

export function desktopRelease(input, now = Date.now(), expectedIdentity = {version:"0.4.0", serial:"1"}) {
  const {version, serial} = expectedIdentity;
  assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
  assert.match(serial, /^[1-9]\d*$/);
  const tag = "v"+version, file = "AskSolver-"+version+"-win-x64.exe", skill = "asksolver-research-"+version+".zip";
  const { latest, tagCommit, verified, assembled, downloaded, sums, publisher, tagGuide, localNotice, notice } = input;
  assert(Number.isSafeInteger(latest.id) && latest.id > 0, "Expected public GitHub release metadata");
  assert.match(latest.published_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  const published = Date.parse(latest.published_at);
  assert(published <= now, "Release has not been published yet");
  assert.equal(new Date(published).toISOString().replace(".000Z", "Z"), latest.published_at);
  assert.match(tagCommit.sha, /^[a-f0-9]{40}$/);
  assert.equal(tagCommit.html_url, repo + "/commit/" + tagCommit.sha);

  // The signed updater identity and Windows Authenticode are separate checks.
  assert.equal(verified.channel, "asksolver/tyRant-yun/AskSolver/win-x64/desktop/1");
  assert.equal(verified.serial, serial);
  identity(serial,tag,tagCommit.sha);
  assert.equal(verified.tag, tag);
  assert.equal(verified.commit, tagCommit.sha);
  assert.match(verified.tree, /^[a-f0-9]{64}$/);
  assert.equal(verified.name, file);
  assert.equal(publisher.sha256, verified.sha256);
  assert.equal(publisher.status, "NotSigned", "Review changed publisher status and the tagged guide together");
  const expected = { tag, file, skill, bytes: verified.bytes, sha256: verified.sha256, ...(input.delta ? {delta:input.delta}: {}) };
  verifyMetadata(latest, expected, sums,input.deltaSums);
  const assets = latest.assets.map(({ name, size, digest }) => ({ name, size, digest })).sort(byName);
  for (const receipt of [assembled, downloaded]) {
    assert.equal(receipt.offline, true, "Expected check-set output");
    const assembledOriginalSix=receipt===assembled && input.delta && receipt.assets.length===6;
    const toMatch=assembledOriginalSix ? assets.filter(a=>!deltaNames(input.delta).includes(a.name)) : assets;
    assert.deepEqual([...receipt.assets].sort(byName), toMatch, "Public files must match the verified assembly and independent anonymous download");
  }
  assert.equal(verified.zipBytes, assets.find((a) => a.name === "AskSolver-desktop-win-x64.zip").size);
  const guide = repo + "/blob/" + tag + "/INSTALL-AGENT.md";
  assert.equal(tagGuide, packagedInstallGuide(text("INSTALL-AGENT.md"), tag.slice(1)), "Tagged guide differs");
  for (const en of [false, true]) {
    assert(tagGuide.includes("> " + installPrompt((zh, us) => en ? us : zh, guide)), "Tagged install prompt differs");
  }
  assert(tagGuide.includes("EXE 未附 Windows 发布者签名") && tagGuide.includes("DesktopV1"));

  assert.equal(localNotice.action, "local-signature");
  assert.equal(notice.action, "preserve", "Notice publication needs a separate review");
  assert.match(notice.branchHead, /^[a-f0-9]{40}$/);
  assert.match(notice.digest, /^[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(notice.generation) && notice.generation > 0);
  assert.equal(notice.digest, localNotice.digest);
  assert.equal(notice.generation, localNotice.generation);
  assert.equal(notice.expired, false);
  assert(Date.parse(notice.validUntil) > now, "Refresh the notice readback");
  return {
    ...expected, label: tag, source: verified.commit, date: latest.published_at.slice(0, 10),
    platform: "Windows 11 x64", signed: false, manualInstall: true,
    skillSha256: assets.find((a) => a.name === skill).digest.slice(7),
  };
}

async function prepare() {
  const [folder, serialArg, mode, extra] = process.argv.slice(2);
  const version = JSON.parse(text("package.json")).version;
  const serial = /^--serial=([1-9]\d*)$/.exec(serialArg ?? "")?.[1];
  assert(serial, "Specify the independently assigned production --serial=N (not a rehearsal sequence)");
  assert(folder && !extra && (!mode || mode === "--write"), "Usage: node scripts/site/prepare-desktop.mjs RECEIPTS --serial=N [--write]");
  assert.equal(resolve("."), dirname(fileURLToPath(new URL("../../package.json", import.meta.url))), "Run from repository root");
  const prior = current.tag.slice(1).split(".").map(Number), next = version.split(".").map(Number);
  const changed = next.findIndex((v,i)=>v!==prior[i]);
  assert(changed>=0 && next[changed]>prior[changed], "Refuse to downgrade or republish the current version");
  if (!withdrawn) {
    const previousSerial=current.serial ?? (current.tag==="v0.4.0" ? "1" : null);
    assert(previousSerial && BigInt(serial)>BigInt(previousSerial), "Production sequence must advance from a known release serial");
  }
  const read = (name) => JSON.parse(text(join(folder, name + ".json")));
  const publishedDir=join(folder,"public");
  const delta=existsSync(join(publishedDir,deltaManifest))?loadDelta(folder,publishedDir,current.tag,repo):undefined;
  const facts = {
    delta,deltaSums:delta?readFileSync(join(publishedDir,deltaManifest)):undefined,
    latest: read("latest"), tagCommit: read("tag-commit"), verified: read("verified"),
    assembled: read("attachments"), publisher: read("publisher"), notice: read("notice"),
    tagGuide: text(join(folder, "INSTALL-AGENT.md")),
    sums: readFileSync(join(folder, "public", "SHA256.txt")),
    downloaded: JSON.parse(node("desktop/go/candidate/check-set.mjs", join(folder, "public"),...(delta?[folder]:[]))),
    localNotice: JSON.parse(node("--import", "tsx", "scripts/verify-notices.ts", "--local")),
  };
  const release = {...desktopRelease(facts, Date.now(), {version,serial}), serial};
  const { desktopDocuments } = await import("./desktop-documents.mjs");
  const documents = desktopDocuments(release, text);
  documents.set("scripts/site/distribution.json", JSON.stringify({ withdrawn: false, release }, null, 2) + "\n");
  if (mode === "--write") {
    assert.equal(execFileSync("git", ["status", "--porcelain"], {encoding: "utf8"}), "", "Use a clean site worktree");
    for (const [path, content] of documents) writeFileSync(path, content);
    node("scripts/site/build.mjs");
    node("scripts/check-release-site.mjs");
  }
  console.log(JSON.stringify({ mode: mode ? "local-build" : "dry-run", release, assets: facts.latest.assets.length,
    releaseId: facts.latest.id, notice: facts.notice, files: [...documents.keys()] }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepare();
