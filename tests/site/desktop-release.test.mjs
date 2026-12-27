import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { packagedInstallGuide } from "../../desktop/install-guide-version.mjs";
import { desktopDocuments, advanceDocuments } from "../../scripts/site/desktop-documents.mjs";
import { repo, release, withdrawn, desktopWorkspace } from "../../scripts/site/content.mjs";
import { desktopRelease } from "../../scripts/site/prepare-desktop.mjs";

// In-memory contract examples only. No packaged binaries or published files.
const hash = (data) => createHash("sha256").update(data).digest("hex");
const now = Date.parse("2030-01-02T00:00:00Z");
function example(version="0.4.0",serial="1") {
  const tag = "v"+version, commit = "a".repeat(40);
  const root = repo + "/releases/download/" + tag + "/";
  const files = ["AskSolver-"+version+"-win-x64.exe", "AskSolver-desktop-win-x64.zip",
    "AskSolver-desktop-win-x64.ticket", "AskSolver-desktop-win-x64.installers.ticket",
    "asksolver-research-"+version+".zip"];
  const rows = files.map((name) => ({ name, size: name.length, digest: "sha256:" + hash(name) }));
  const sums = Buffer.from(rows.map((row) => row.digest.slice(7) + "  " + row.name + "\n").join(""));
  rows.push({ name: "SHA256.txt", size: sums.length, digest: "sha256:" + hash(sums) });
  const digest = hash("test notice");
  return {
    latest: { id: 1, draft: false, prerelease: false, tag_name: tag, published_at: "2030-01-01T12:00:00Z",
      html_url: repo + "/releases/tag/" + tag,
      assets: rows.map((row) => ({ ...row, state: "uploaded", browser_download_url: root + row.name })) },
    tagCommit: { sha: commit, html_url: repo + "/commit/" + commit },
    assembled: { offline: true, assets: structuredClone(rows).reverse() },
    downloaded: { offline: true, assets: rows },
    sums,
    verified: { channel: "asksolver/tyRant-yun/AskSolver/win-x64/desktop/1", serial,
      tag, commit, name: files[0], sha256: hash(files[0]), bytes: rows[0].size, zipBytes: rows[1].size, tree: hash("payload") },
    publisher: { status: "NotSigned", sha256: hash(files[0]) },
    tagGuide: packagedInstallGuide(readFileSync("INSTALL-AGENT.md", "utf8"), tag.slice(1)),
    localNotice: { action: "local-signature", generation: 2, digest, deployVerified: false },
    notice: { action: "preserve", generation: 2, digest, expired: false,
      branchHead: "b".repeat(40), validUntil: "2030-01-20T00:00:00Z" },
  };
}

test("DesktopV1 uses the verified public EXE, Skill and commit, not the update ticket as a publisher signature", () => {
  const input = example();
  const release = desktopRelease(input, now);
  assert.equal(release.tag, "v0.4.0");
  assert.equal(release.source, input.tagCommit.sha);
  assert.equal(release.date, "2030-01-01");
  assert.equal(release.file, input.verified.name);
  assert.equal(release.bytes, input.verified.bytes);
  assert.equal(release.sha256, input.verified.sha256);
  assert.equal(release.skillSha256, input.latest.assets[4].digest.slice(7));
  assert.equal(release.signed, false);
  assert.equal(release.manualInstall, true);
  assert(!("offline" in release));
});

for (const [name, mutate] of Object.entries({
  "offline receipt alone": (p) => { p.latest = p.assembled },
  "old channel": (p) => { p.latest.tag_name = "v0.3.9" },
  draft: (p) => { p.latest.draft = true },
  prerelease: (p) => { p.latest.prerelease = true },
  "no publication time": (p) => { p.latest.published_at = null },
  "future publication": (p) => { p.latest.published_at = "2031-01-01T12:00:00Z" },
  "missing ticket": (p) => { p.latest.assets.splice(2, 1) },
  "unpublished asset": (p) => { p.latest.assets[0].state = "new" },
  "unexpected delta": (p) => { p.latest.assets.push({name: "other.delta"}) },
  "stale public checksum": (p) => { p.sums[0] ^= 1 },
  "incomplete anonymous download": (p) => { p.downloaded.assets.pop() },
  "wrong assembled Skill": (p) => { p.assembled.assets[1].digest = "sha256:" + hash("other") },
  "mismatched public installer ticket": (p) => { p.downloaded.assets[3].digest = "sha256:" + hash("other") },
  "wrong verifier channel": (p) => { p.verified.channel = "policy" },
  "wrong serial": (p) => { p.verified.serial = "2" },
  "wrong ZIP size": (p) => { p.verified.zipBytes++ },
  "wrong tag commit": (p) => { p.verified.commit = "b".repeat(40) },
  "wrong installer": (p) => { p.verified.sha256 = hash("wrong") },
  "unknown Authenticode status": (p) => { p.publisher.status = "UnknownError" },
  "publisher contradicts guide": (p) => { p.publisher.status = "Valid" },
  "publisher inspected different bytes": (p) => { p.publisher.sha256 = hash("other") },
  "stale tagged guide": (p) => { p.tagGuide = p.tagGuide.replaceAll("0.4.0", "0.3.9") },
  "unsigned local notice": (p) => { p.localNotice.action = "local-disabled" },
  "replaced notice": (p) => { p.notice.action = "successor" },
  "stale notice generation": (p) => { p.notice.generation-- },
  "stale notice digest": (p) => { p.notice.digest = hash("other") },
  "expired notice": (p) => { p.notice.validUntil = "2030-01-01T23:59:59Z" },
})) {
  test("DesktopV1 rejects " + name, () => {
    const input = example();
    mutate(input);
    assert.throws(() => desktopRelease(input, now), assert.AssertionError);
  });
}

test("DesktopV1 keeps the withdrawal history while synchronizing both installation paths", () => {
  const r = withdrawn ? desktopRelease(example(), now) : release;
  const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  const plans = withdrawn ? desktopDocuments(r, read) : null;
  const output = (path) => plans ? plans.get(path) : read(path);
  if (plans) assert.equal(plans.size, 6);
  for (const path of ["README.md", "README.en.md", "site/windows-installation.md"]) {
    const doc = output(path);
    for (const feature of [...(path.startsWith("README")?[]:["CEF", "WebView2", "v0.3.9"]), "DesktopV1", "PolicyV1", "SHA256.txt",
      r.tag + "/INSTALL-AGENT.md", r.tag + "/" + r.file, r.tag + "/" + r.skill]) {
      assert(doc.includes(feature), path + " missing " + feature);
    }
    assert.doesNotMatch(doc, /Windows downloads are paused|Windows 版暂停分发|releases\/latest|-offline\.exe|\/download\/v0\.3\.9/);
    if(path.startsWith("README")) assert(doc.includes((path==="README.en.md" ? "https://tyrant-yun.github.io/AskSolver/en/" : "https://tyrant-yun.github.io/AskSolver/")+"windows/"));
    else assert.match(doc, /不.*自动升级|do not upgrade to DesktopV1 automatically/);
    assert.match(doc, /(?:未附|没有|无) Windows 发布者签名|未签名的 Windows 发布者提示|no Windows publisher signature/);
  }
  const record = output("docs/site-release.md");
  for (const id of [r.sha256, r.skillSha256, r.source, "498331638", "v0.3.9 已撤回"]) {
    assert(record.includes(id), "Missing release or withdrawal evidence " + id);
  }
  assert(output("llms.txt").includes(r.tag + "/INSTALL-AGENT.md"));
  assert(!output("site/quick-start.md").includes("撤回说明"));
});

test("Rewriting the site preserves historical film provenance and a new README narrative",()=>{
  const next={...release,tag:"v9.0.0",file:"AskSolver-9.0.0-win-x64.exe",skill:"asksolver-research-9.0.0.zip",sha256:"a".repeat(64),skillSha256:"b".repeat(64),source:"c".repeat(40),bytes:310123456,date:"2027-01-01"};
  const custom="Historical film was recorded on v0.4.0. Do not rewrite.";
  const plan=advanceDocuments(release,next,path=>readFileSync(path,"utf8").replaceAll("\r\n","\n")+(path.startsWith("README")?"\n"+custom:""));
  for(const path of ["README.md","README.en.md"]){
    assert(plan.get(path).includes(custom)); assert(plan.get(path).includes(next.tag+"/"+next.file)); assert(!plan.get(path).includes(release.tag+"/"+release.file));
  }
});

test("A new public version must use its independent production serial, guide and source commit",()=>{
 const input=example("0.5.0","2");const r=desktopRelease(input,now,{version:"0.5.0",serial:"2"});
 assert.equal(r.file,"AskSolver-0.5.0-win-x64.exe");assert.equal(r.source,input.tagCommit.sha);
 assert.throws(()=>desktopRelease(input,now,{version:"0.5.0",serial:"1"}));
 assert.throws(()=>desktopRelease(input,now,{version:"0.4.0",serial:"2"}));
});


test("A verified v0.4.0 delta does not promise a legacy client's incremental support",()=>{
 const r={tag:"v0.5.0",delta:{baseTag:"v0.4.0"}};
 const zh=desktopWorkspace((a)=>a,r);
 const en=desktopWorkspace((a,b)=>b,r);
 assert.match(zh,/v0\.4\.0 DesktopV1 [^。]*请使用完整更新包/);
 assert.match(zh,/v0\.5\.0 更新器新增签名增量支持/);
 assert.match(en,/v0\.4\.0 clients must use the full update.*v0\.5\.0 updater adds signed delta support/);
 assert.match(en,/does not mean the old client can apply it automatically/);
 const later=desktopWorkspace((a,b)=>b,{tag:"v0.6.0",delta:{baseTag:"v0.5.0"}});
 assert.match(later,/installed updater's capabilities/);
 assert(!later.includes("v0.4.0"));
});
