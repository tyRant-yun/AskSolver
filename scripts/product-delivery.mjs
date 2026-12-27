import { execFileSync } from "node:child_process";
import { verifyFieldEvidence } from "./field-acceptance.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isProductOrigin } from "../desktop/require-main-baseline.mjs";

const repo = "tyRant-yun/AskSolver";
const sameRepo = (value) => typeof value === "string" && value.toLowerCase() === repo.toLowerCase();
const samePr = (value, number) => {
  if (typeof value !== "string") return false;
  const match = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/([0-9]+)$/.exec(value);
  return !!match && match[0] === value && match[1].toLowerCase() === "github.com" &&
    sameRepo(match[2] + "/" + match[3]) && match[4] === String(number);
};
const branch = "main";
const sha = (v) => typeof v === "string" && /^[0-9a-f]{40}$/.test(v);
const gate = (ok, why) => { if (!ok) throw new Error(why); };
const shell = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: "utf8", timeout: 40_000 }).trim();
const git = (...args) => shell("git", ...args);
const gh = (...args) => shell("gh", ...args);
const api = (path) => JSON.parse(gh("api", `repos/${repo}/${path}`));
const mainCommit = () => api(`git/ref/heads/${branch}`).object.sha;
const commitTree = (commit) => api(`git/commits/${commit}`).tree.sha;

export function checkBuild(build, head, uiTree) {
  gate(sha(head) && sha(uiTree) && build?.productCommit === head &&
    build.uiTree === uiTree && build.dirty === false,
    "Browser is not serving the clean candidate commit and UI tree.");
}

const workflow = ".github/workflows/product-evidence.yml";
const checkName = "product-snapshot-and-delivery";
const canonicalJobUrl = /^https:\/\/github\.com\/tyrant-yun\/asksolver\/actions\/runs\/(\d+)\/job\/(\d+)$/i;
const changedPaths = (base, head) => execFileSync("git",
  ["diff", "--no-renames", "--name-only", "-z", base, head, "--"], {encoding:"utf8"})
  .split("\0").filter(Boolean);
// Keep this narrow: docs/ also contains executable prototypes, JSON inputs and media.
export const docsOnly = paths => Array.isArray(paths) && paths.length > 0 && paths.every(p =>
  ["AGENTS.md", ".github/pull_request_template.md", "README.md", "README.en.md"].includes(p) || (p.startsWith("docs/") && p.endsWith(".md")));

export function checkProductEvidence(checks, head, read = api) {
  const item = checks.filter(c => c.__typename === "CheckRun" && c.name === checkName &&
    c.workflowName === "Product evidence" && c.status === "COMPLETED" && c.conclusion === "SUCCESS" &&
    canonicalJobUrl.test(c.detailsUrl));
  gate(item.length === 1, "Missing or ambiguous successful product-snapshot-and-delivery check for this product change.");
  const [,runId,jobId] = canonicalJobUrl.exec(item[0].detailsUrl);
  const run = read(`actions/runs/${runId}`), job = read(`actions/jobs/${jobId}`);
  gate(run.path === workflow && run.event === "pull_request" && run.head_sha === head &&
    run.status === "completed" && run.conclusion === "success" &&
    String(job.run_id) === runId && job.run_attempt === run.run_attempt &&
    job.head_sha === head && job.name === checkName && job.status === "completed" && job.conclusion === "success",
    "Named check does not match the successful canonical workflow/job on the candidate commit.");
}

export function checkCandidate(receipt, pr, currentMain, remoteTree, pathsFor = changedPaths, read = api) {
  const automatic = receipt.version === 2 && receipt.mode === "ci" && receipt.route === undefined && receipt.scenarios === undefined;
  const browser = receipt.version === 1 && Array.isArray(receipt.scenarios) && receipt.scenarios.length > 0 &&
    receipt.scenarios.every(s => typeof s === "string" && s.trim().length >= 8);
  gate((automatic || browser) && sameRepo(receipt.repo) && receipt.target === branch &&
    sha(receipt.base) && sha(receipt.head) && sha(receipt.tree),
    "No valid candidate receipt.");
  gate(samePr(pr.url, receipt.pr) &&
    pr.state === "OPEN" && pr.baseRefName === branch,
    "PR is not open against the product main.");
  gate(pr.headRefOid === receipt.head && remoteTree === receipt.tree,
    "PR head or tree changed after acceptance. Rebuild and re-accept.");
  gate(currentMain === receipt.base,
    "Product main advanced after acceptance. Update and re-accept the candidate.");
  gate(pr.mergeStateStatus === "CLEAN" && Array.isArray(pr.statusCheckRollup) &&
    pr.statusCheckRollup.every(c => c.status
      ? c.status === "COMPLETED" && ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(c.conclusion)
      : c.state === "SUCCESS") &&
    !["CHANGES_REQUESTED", "REVIEW_REQUIRED"].includes(pr.reviewDecision),
    "PR is not merge-ready; failing/pending checks and review requirements cannot be bypassed.");
  // Never trust a saved receipt or caller flag to declare that CI was unnecessary.
  const paths = pathsFor(receipt.base, receipt.head);
  if (!docsOnly(paths)) checkProductEvidence(pr.statusCheckRollup, receipt.head, read);
  if (receipt.fieldEvidencePath) verifyFieldEvidence(paths, receipt.head, receipt.fieldEvidencePath);
}

export function checkMerged(receipt, actual) {
  gate(actual.state === "MERGED" && sha(actual.mergeCommit) &&
    actual.main === actual.mergeCommit && actual.tree === receipt.tree,
    "Merge is not verified on remote main with the exact accepted tree.");
}

const prInfo = (num) => JSON.parse(gh("pr", "view", num, "--repo", repo, "--json",
  "url,state,baseRefName,headRefOid,mergeStateStatus,statusCheckRollup,reviewDecision,mergeCommit"));
const verifyNumber = (num) => gate(/^\d+$/.test(num ?? "") && Number(num) > 0, "Provide a product PR number.");
const originOK = () => gate(isProductOrigin(git("remote", "get-url", "origin")), "Not the production product checkout.");

async function browserEvidence(url, scenarios, head, uiTree) {
  gate(scenarios.length > 0 && scenarios.every(s => s.length >= 8), "Provide concrete browser scenarios already exercised.");
  const here = new URL(url);
  gate(here.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(here.hostname) &&
    ["/solver/real", "/play"].includes(here.pathname) && !here.username && !here.password,
    "Acceptance must use the local normal product /solver/real or /play.");
  const buildResponse = await fetch(new URL("/build.json", here), { redirect: "error", signal: AbortSignal.timeout(5000) });
  gate(buildResponse.ok, "Cannot read the product build identity.");
  checkBuild(await buildResponse.json(), head, uiTree);
  const page = await fetch(here, { redirect: "error", signal: AbortSignal.timeout(5000) });
  gate(page.ok, "The actual product route is not available.");
  await page.body?.cancel();
  return { version: 1, route: here.pathname, scenarios, uiTree };
}

async function main() {
  const [mode, num, url, ...scenarios] = process.argv.slice(2);
  verifyNumber(num);
  gate(mode === "deliver" || mode === "seal" || (mode === "land" && url === undefined),
    "Use deliver|seal <PR> [<URL> <tested scenario>...] or land <PR>.");
  originOK();
  const file = resolve(".data/product-deliveries", `pr-${num}.json`);
  let receipt;
  if (mode === "land") {
    receipt = JSON.parse(readFileSync(file, "utf8"));
    gate(receipt.pr === Number(num) && sameRepo(receipt.repo) && receipt.target === branch && sha(receipt.tree),
      "Receipt belongs to a different PR or repository.");
  } else {
    gate(!git("status", "--porcelain"), "Commit candidate changes and clean the checkout first.");
    const head = git("rev-parse", "HEAD"), tree = git("rev-parse", "HEAD^{tree}");
    const evidence = url === undefined ? {version: 2, mode: "ci"}
      : await browserEvidence(url, scenarios, head, git("rev-parse", "HEAD:src"));
    receipt = { ...evidence, repo, target: branch, pr: Number(num), head, tree,
      fieldEvidencePath: process.env.ASKSOLVER_FIELD_EVIDENCE ? resolve(process.env.ASKSOLVER_FIELD_EVIDENCE) : undefined,
      acceptedAt: new Date().toISOString() };
  }
  let pr = prInfo(num);
  if (mode !== "land" || pr.state !== "MERGED") {
    const base = mainCommit();
    if (mode !== "land") receipt.base = base;
    git("merge-base", "--is-ancestor", base, receipt.head);
    checkCandidate(receipt, pr, base, commitTree(pr.headRefOid));
    if (mode !== "land") {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(receipt, null, 2) + "\n");
      console.log(`ACCEPTED_NOT_MERGED ${receipt.head} ${file}`);
      if (mode === "seal") return;
    }
    gh("pr", "merge", num, "--repo", repo, "--merge", "--match-head-commit", receipt.head);
    pr = prInfo(num);
  }
  const main = mainCommit();
  checkMerged(receipt, { state: pr.state, mergeCommit: pr.mergeCommit?.oid, main, tree: commitTree(main) });
  console.log(`DELIVERED_ON_MAIN ${main} ${pr.url}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exitCode = 1; });
}
