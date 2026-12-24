import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const expectedRepo = "tyRant-yun/AskSolver";
export function isProductOrigin(origin) {
  if (typeof origin !== "string") return false;
  const https = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/.exec(origin);
  const ssh = /^git@([^:]+):([^/]+)\/([^/]+?)\.git$/.exec(origin);
  const match = https || ssh;
  return !!match && match[0] === origin && match[1].toLowerCase() === "github.com" &&
    (match[2] + "/" + match[3]).toLowerCase() === expectedRepo.toLowerCase();
}
const commit = /^[0-9a-f]{40}$/;

export function checkProductReleaseBaseline({expected, local, remote, dirty, ignored, srcTree}) {
  if (![expected, local, remote, srcTree].every(value => typeof value === "string" && commit.test(value))) {
    throw Error("A full product commit and the official main ref are required.");
  }
  if (expected !== local || local !== remote) {
    throw Error("Release blocked: reviewed commit, local HEAD and GitHub product main differ.");
  }
  if (dirty || ignored) {
    throw Error("Release blocked: use a clean checkout without ignored files in product input directories.");
  }
  return {productCommit: local, productSrcTree: srcTree};
}

export function readProductReleaseBaseline(root, expected) {
  const git = (...args) => execFileSync("git", args, {cwd:root,encoding:"utf8"}).trim();
  const origin = git("remote","get-url","origin");
  if (!isProductOrigin(origin)) {
    throw Error("Release blocked: origin is not the canonical product repository.");
  }
  const remote = execFileSync("gh",["api", "repos/"+expectedRepo+"/git/ref/heads/main","--jq",".object.sha"],
    {cwd:root,encoding:"utf8"}).trim();
  return checkProductReleaseBaseline({
    expected, local:git("rev-parse","HEAD"), remote, srcTree:git("rev-parse","HEAD:src"),
    dirty:git("status","--porcelain","--untracked-files=all"),
    ignored:git("ls-files","--others","--ignored","--exclude-standard","--","src","public","runtime","contracts"),
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(readProductReleaseBaseline(process.cwd(), process.argv[2]))); }
  catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode=1; }
}
