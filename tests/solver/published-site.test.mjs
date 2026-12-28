import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { verifyMetadata } from "../../scripts/check-published-site.mjs";
import { base, repo } from "../../scripts/site/content.mjs";
import { api, readbackFetch } from "../../scripts/site/readback-fetch.mjs";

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

test("only official REST readback gets credentials and it cannot follow redirects", async (t) => {
  const saved = process.env.PUBLISHED_SITE_API_TOKEN;
  t.after(() => {
    if (saved === undefined) delete process.env.PUBLISHED_SITE_API_TOKEN;
    else process.env.PUBLISHED_SITE_API_TOKEN = saved;
  });
  t.mock.method(globalThis, "fetch", async (_, init) => ({
    auth: new Headers(init.headers).get("Authorization"),
    accept: new Headers(init.headers).get("Accept"),
    redirect: init.redirect,
  }));
  const init = { redirect: "follow", headers: { Accept: "application/vnd.github+json" } };
  const anonymous = { auth: null, accept: init.headers.Accept, redirect: "follow" };
  delete process.env.PUBLISHED_SITE_API_TOKEN;
  assert.deepEqual(await readbackFetch(api + "releases/latest", init), anonymous);
  process.env.PUBLISHED_SITE_API_TOKEN = "fixture";
  for (const endpoint of ["releases/latest", "git/trees/main", "commits/gh-pages", "git/ref/heads/gh-pages"]) {
    assert.deepEqual(await readbackFetch(api + endpoint, init), {
      ...anonymous, auth: "Bearer fixture", redirect: "error",
    });
  }
  for (const url of [base, base + "notices/v1/feed.json", repo + "/releases/download/v1/SHA256.txt",
    "https://raw.githubusercontent.com/tyRant-yun/AskSolver/tip/notices/v1/feed.json",
    api + "../other/commits", api.replace(".com/", ".com.example/"), api.replace("https:", "http:")]) {
    assert.deepEqual(await readbackFetch(url, init), anonymous);
  }
});

test("release tolerates a late deployment, but stale Pages or failed notice verification still block", () => {
  const workflow = readFileSync(".github/workflows/published-site.yml", "utf8");
  assert.match(workflow, /permissions:\s+contents: read\nconcurrency:/);
  assert.match(workflow, /persist-credentials: false/);
  const [setup, readback] = workflow.split("      - name: Compare latest");
  assert.doesNotMatch(setup, /PUBLISHED_SITE_API_TOKEN/);
  assert(readback.includes("PUBLISHED_SITE_API_TOKEN: ${{ github.token }}"));
  const script = readback.split("run: |")[1];
  const bash = process.platform === "win32"
    ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../bin/bash.exe")
    : "bash";
  // Execute the workflow loop with a virtual clock and no network.
  function run(event, readyAfter, noticeStatus) {
    const result = spawnSync(bash, ["-ec", `
      elapsed=0
      sleep() { elapsed=$((elapsed+$1)); }
      node() {
        if [[ "$1" == scripts/check-published-site.mjs ]]; then
          echo "site $elapsed \${2:-full}"
          (( elapsed >= ${readyAfter} ))
        elif [[ "$*" == "--import tsx scripts/verify-notices.ts --readback" ]]; then
          echo "notice $elapsed"
          return ${noticeStatus}
        else
          exit 2
        fi
      }
      ${script}
    `], { encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: event } });
    assert.ifError(result.error);
    return { status: result.status, lines: result.stdout.trim().split(/\r?\n/) };
  }
  const late = run("release", 510, 0);
  assert.equal(late.status, 0);
  assert.deepEqual(late.lines.slice(-2), ["site 540 --entry-points", "notice 540"]);
  const stale = run("release", 901, 0);
  assert.equal(stale.status, 1);
  assert.equal(stale.lines.at(-1), "site 900 --entry-points");
  const notice = run("page_build", 0, 1);
  assert.equal(notice.status, 1);
  assert.deepEqual(notice.lines.slice(-2), ["site 120 full", "notice 120"]);
  assert.deepEqual(run("workflow_dispatch", 0, 0), { status: 0, lines: ["site 0 full", "notice 0"] });
});
