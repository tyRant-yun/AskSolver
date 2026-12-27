import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { contracts, evidencePlan, noticeImpact } from "./product-contracts.mjs";

const sha = value => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const tests = {
  "docs": ["node/python", "Product: python scripts/docs-check.py; Core: repository/research-index verifiers; Bot: validate changed docs"],
  "site": ["node", "node --test tests/site/*.test.mjs tests/solver/published-site.test.mjs; node scripts/site/build.mjs --check"],
  "product-contracts": ["node/python", "node scripts/product-contracts.mjs run <selected-groups>"],
  "changed-tests": ["reviewed local runner", "Run changed test files or their named reviewed replacements"],
  "browser": ["browser", "npm run e2e -- <selected user journeys>"],
  "compute-browser": ["windows-cpu", "VITE_COMPACT_TRIAL=1 npm run build; node --import tsx scripts/check-compute-continuity.mjs <pinned-cpu-payload> <fresh-evidence-dir>"],
  "agent-trace-browser": ["browser", "npm run build; node --import tsx scripts/check-agent-dev-trace-ui.mjs <fresh-evidence-dir>"],
  "notice-browser": ["browser", "npm run build && node --import tsx tests/solver/notice-center-browser.mts <fresh-evidence-dir>"],
  "native": ["windows-desktop", "Packaged UI: real clicks/system handoff when affected"],
  "cpu-correctness": ["rust/python", "Core trusted numerical oracle and frozen fixtures"],
  "gpu-correctness": ["python", "Core worker schema, pure host layout and reader contracts"],
  "cpu-artifact": ["windows-cpu", "Pinned CPU worker exports; installed reader opens and queries independent witnesses"],
  "gpu-artifact": ["windows-cuda", "Pinned GPU worker exports; installed reader opens and queries independent witnesses"],
  "archive": ["artifact-fixtures", "Frozen producer archive + released consumer + corrupt/wrong-version negatives"],
  "cpu-performance": ["matched-windows-cpu", "Same input/tree/precision/check target; train/save/verify/read wall time and peak memory"],
  "gpu-performance": ["matched-windows-cuda", "Same input/tree/precision/check target; VRAM and end-to-end time"],
  "provider": ["live-provider", "One controlled current-node multi-turn with actual selected provider, no fake evidence"],
  "bot": ["python", "Bot pinned behavior/ledger/legality; affected practice journey"],
  "pack": ["windows-packaging", "Build/pin clean candidate, validate actual package, no production publication"],
  "update": ["windows-updater", "Signed adjacent old-to-new update, verify default selection, rollback and resulting version"],
  "review": ["human-review", "Review unknown or shared dependency impact; identify any missing consumer gate and record chosen witnesses"],
};
const doc = /\.(?:md|mdx|rst)$/i;
const productSite = /^(?:site\/|scripts\/site\/|llms\.txt$|tests\/site\/)/;
const upgrade = /(?:desktop\/(?:.*[Uu]pdate|.*[Rr]elease|pack-compact|stage-compact|prepare-trial|IndependentCpuBootstrap)|^package(?:-lock)?\.json$)/;
const archive = /(?:archive|storage|bundle|reader|publication|recovery|save|delivery|export|stream|store|compact-entry)/i;
const perf = /(?:train|discount|kernel|memory|capacity|layout|e6m9|binary16|precision|performance|profil|fast|budget|schedule|export|save|archive|reader|stream)/i;
const cpu = /(?:^src\/cpu\/|cpu-adapter|runtime\/engines\/(?:cpu-|independent-)|desktop\/(?:build-cpu|build-independent|compact-entry)|native-distribution)/i;
const gpu = /(?:^cuda\/|resident-|cuda-|gpu-admission|gpu-adapter|desktop\/(?:pin-resident|stage-resident))/i;

export function buildTestPlan({ changes, head, stage = "pr", fieldChecks = () => [], verifiedFieldIds = [], available, receiptFailed, performanceClaim = false }) {
  if (!sha(head) || !["pr", "release"].includes(stage)) throw Error("Use an explicit candidate SHA and pr or release stage");
  if (!Array.isArray(changes) || changes.some(x => !["product","core","bot"].includes(x.repo) || typeof x.path !== "string" || !x.path || x.path.includes("\\") || x.path.split("/").includes(".."))) throw Error("Invalid repository-relative changes");
  const reasons = new Map();
  const add = (id, reason) => {
    if (!reasons.has(id)) reasons.set(id, new Set());
    reasons.get(id).add(reason);
  };
  const paths = changes.filter(x => x.repo === "product").map(x => x.path);
  const deterministic = paths.length ? evidencePlan(paths) : {docsOnly:false, source:false, groups:[]};
  if (stage === "release" && !changes.length) deterministic.groups = Object.keys(contracts);
  if (deterministic.groups.length) add("product-contracts", "Existing positive product contracts: " + deterministic.groups.join(","));
  const fieldIds = fieldChecks(paths);
  for (const id of fieldIds) {
    const spec = id === "LOC-PERSIST" || id === "LOC-SITE" ? "windows-desktop" : "browser";
    add(spec === "browser" ? "browser" : "native", `Existing field acceptance ${id}`);
  }
  const numerical = (engine, why, benchmark) => {
    add(engine+"-correctness", why);
    add(engine+"-artifact", why+"; prove producer/consumer");
    add("archive", why+"; verify saved result");
    if (benchmark) add(engine+"-performance", why+"; performance-sensitive path");
  };
  for (const {repo, path} of changes) {
    const why = repo + ":" + path;
    if (repo === "product" && productSite.test(path)) { add("site",why); continue; }
    if(repo==="product" && /^(?:contracts\/compute-jobs\.ts|runtime\/(?:desktop-compute-jobs|server|engines\/(?:compact-trial|resident-flop|resident-full))\.ts|src\/app\/(?:ComputeJobs\.tsx|compute-jobs\.css|ProductShell\.tsx)|src\/modules\/analysis\/(?:CompactTrial|CpuArchiveProgress|ResidentFlopPanel)\.tsx|scripts\/check-compute-continuity\.mjs|tests\/solver\/desktop-compute-jobs\.test\.ts)$/.test(path))
      add("compute-browser",why+"; actual small CPU run, page change, same job identity, cancel, reopen");
    if(repo==="product" && /^(?:runtime\/research\/dev-trace\.ts|scripts\/(?:agent-dev-traces|check-agent-dev-trace-ui)\.mjs|src\/modules\/analysis\/(?:AgentProfiles\.tsx|agent-profiles\.css)|tests\/solver\/agent-dev-trace\.test\.ts)$/.test(path))
      add("agent-trace-browser",why+"; default-off and enabled bilingual rendering, no paid model or solver");
    if (repo === "product" && noticeImpact(path)) { add("notice-browser",why+"; signed fixture, revoked/cache state, actual desktop workbench renderer"); if(path.startsWith("tests/"))add("changed-tests",why); continue; }
    // These exact shared entry points also carry notice authority/mount/receipt identity.
    // Keep their ordinary gates; do not select notices for unrelated UI files.
    if (repo === "product" && ["runtime/server.ts","src/app/ProductShell.tsx","runtime/jobs/research.ts"].includes(path)) add("notice-browser",why+"; shared notice route, host mount or receipt source");
    if(repo==="product"&&path==="scripts/smoke-official-site-native.mjs"){add("native",why+"; actual desktop footer and fixed handoff");continue;}
    if (doc.test(path) || (repo === "core" && /^(research\/|benchmarks\/)/.test(path))) { add("docs",why); continue; }
    if (/^tests\/|(?:^|\/)test_[^/]+\.py$|(?:^|\/)[^/]+\.test\./.test(path)) {
      add("changed-tests",why);
      if (repo === "product" && path.startsWith("tests/journeys/")) add("browser",why);
      if (repo === "core") add("review",why+" changes an existing test oracle; prove equivalent fail detection");
      continue;
    }
    if (repo === "bot" || /^engines\/bot|^runtime\/bots\//.test(path)) {
      add("bot",why);
      add("browser",why+"; affected practice flow");
      continue;
    }
    if (repo === "core") {
      if (cpu.test(path)) numerical("cpu",why,perf.test(path));
      else if (gpu.test(path)) numerical("gpu",why,perf.test(path));
      else if (path.startsWith("study/")) {
        add("archive",why);
        numerical("cpu",why,perf.test(path));
        numerical("gpu",why,perf.test(path));
      } else {
        add("review",why+"; shared rules/gate or unclassified Core path");
        numerical("cpu",why,perf.test(path));
        numerical("gpu",why,perf.test(path));
      }
      continue;
    }
    if (/^(?:components\.lock\.json|contracts\/solver\/|engines\/postflop\/)/.test(path)) {
      add("review",why+"; pin/schema consumer set must be verified");
      numerical("cpu",why,false);
      numerical("gpu",why,false);
      add("pack",why);
      continue;
    }
    if (repo === "product" && path === "scripts/product-delivery.mjs") {
      add("changed-tests", why + "; exercise delivery and candidate identity predicates");
      continue;
    }
    if (upgrade.test(path)) {
      add("pack",why); add("update",why); add("native",why);
      if (/^package(?:-lock)?\.json$/.test(path)) add("review",why+"; inspect changed dependency consumers");
      if (!cpu.test(path) && !gpu.test(path)) continue;
    }
    if (/^desktop\//.test(path)) { add("native",why); add("pack",why); }
    if (cpu.test(path)) numerical("cpu",why,perf.test(path));
    if (gpu.test(path)) numerical("gpu",why,perf.test(path));
    if (archive.test(path) && /^(?:runtime\/(?:engines|analysis)\/|contracts\/solver\/|desktop\/)/.test(path)) {
      add("archive",why);
      if (!cpu.test(path) && !gpu.test(path)) {
        add("cpu-artifact",why+"; shared reader");
        add("gpu-artifact",why+"; shared reader");
      }
    }
    if (/^runtime\/research\/|^contracts\/research-|^contracts\/(?:agent-profiles|provider-reasoning)\.ts$/.test(path)) {
      add("browser",why+"; selected-node and structured answer");
      if (/(?:provider|agent-engine|model|protocol|reasoning|stream|budget|profiles|progress|final-answer|evidence-projection)/i.test(path)) add("provider",why+"; provider behavior changed");
    }
    if (/^src\/modules\/analysis\/(?:AgentProfiles|AgentBudgetSettings|ChatReasoning|agent-client)\.(?:tsx|ts)$/.test(path)) add("provider",why+"; actual selected settings need their wire witness");
    if (/^src\//.test(path) || /^runtime\/server\.ts$/.test(path)) {
      add("browser",why);
      if (/^runtime\/server\.ts$/.test(path)) add("review",why+"; shared entry point");
      continue;
    }
    if (!/^(?:desktop\/|runtime\/research\/|contracts\/research-)/.test(path) && !cpu.test(path) && !gpu.test(path)) add("review",why+"; unclassified impact");
  }
  if (performanceClaim) {
    add("review","Explicit performance claim: establish applicable engine(s) before acceptance");
    add("cpu-performance","Explicit performance claim (conservative until engine scope reviewed)");
    add("gpu-performance","Explicit performance claim (conservative until engine scope reviewed)");
  }
  if (stage === "release") {
    const stable = ["native","pack","update"];
    if (!changes.length) stable.push("product-contracts","browser","notice-browser","compute-browser","cpu-artifact","gpu-artifact","archive");
    for (const id of stable)
      add(id,"Release candidate must substantiate advertised installed behavior; reuse frozen artifacts where possible");
  }

  const journeys = new Set();
  const select = (...names) => names.forEach(name => journeys.add("tests/journeys/" + name + ".spec.ts"));
  for (const path of paths) {
    if (/^tests\/journeys\/.*\.spec\.ts$/.test(path)) journeys.add(path);
    if (/locale|i18n|ProductShell/i.test(path)) select("english-preview");
    if (/study-draft|study-input|StudyEditor|RangeStudio|StudySetup|StudyCompute|StudyTree|TreeEditor|SolverSetup/i.test(path)) select("study-blank-draft","solver-study");
    if (/Library|Strategy|Report|Detail|Workbench|ActionLine|resident-archive|resident-full|study-bundle/i.test(path)) select("solver-study","research-navigation");
    if (/Agent|Assistant|^runtime\/research\//i.test(path)) select("research-ux","agent-latency");
    if (/^src\/modules\/(?:play|teaching)\/|^runtime\/bots\//.test(path)) select("practice-table","optimistic-practice");
  }
  if (stage === "release" && !changes.length) select("study-blank-draft","solver-study","research-navigation","research-ux");
  if (reasons.has("browser") && !journeys.size) {
    select("ui-layout");
    add("review","Browser impact lacks a specific journey mapping; verify the relevant real user flow before acceptance");
  }
  const cap = available === undefined ? null : new Set(available);
  const rows = Object.entries(tests).map(([id,[runner, command]]) => ({
    id, runner, command: id === "browser" && journeys.size ? "npm run e2e -- " + [...journeys].join(" ") : command,
    status: !reasons.has(id) ? "not-required" : cap && !cap.has(runner) ? "blocked" : "run",
    reasons: [...(reasons.get(id) ?? ["No identified impact on this requirement"])],
    reuseRule: "Independent verifier must bind exact candidate SHA, relevant pinned inputs, runner and observation; package claims also bind actual installer digest. Unverified receipts never qualify.",
  }));
  const fields = fieldIds.map(id => {
    const runner = id === "LOC-SITE" || id === "LOC-PERSIST" ? "windows-desktop" : "browser";
    const status = receiptFailed ? "blocked" : verifiedFieldIds.includes(id) ? "reuse" : cap && !cap.has(runner) ? "blocked" : "run";
    return {id,runner,status,reason: receiptFailed ? "Existing field receipt rejected" : status === "reuse" ? "Existing field verifier passed for exact candidate" : status === "blocked" ? "Field runner unavailable" : "Existing field acceptance requires evidence"};
  });
  return {head,stage,rows,fields,browserJourneys:[...journeys],deterministic:{...deterministic,
    testFiles:[...new Set(deterministic.groups.flatMap(g=>Object.keys(contracts[g])))]},
    changedTests:changes.filter(x=>/^tests\/|(?:^|\/)test_[^/]+\.py$|(?:^|\/)[^/]+\.test\./.test(x.path)),
    note:"Selection is not acceptance. Field reuse never replaces general browser/native or package gates. Unknown impact demands review. No test is started by planning."};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [repo,base,head,stage="pr",...flags] = process.argv.slice(2);
  if (!["product","core","bot"].includes(repo) || !sha(base) || !sha(head) || !["pr","release"].includes(stage)) throw Error("node scripts/test-impact-plan.mjs product|core|bot BASE_SHA HEAD_SHA [pr|release] [--field-receipt=path] [--available=runner,...] [--performance-claim]");
  const paths = execFileSync("git",["diff","--name-only","--no-renames","-z",base,head,"--"],{encoding:"utf8"}).split("\0").filter(Boolean);
  const changes = paths.map(path=>({repo,path}));
  const {requiredFieldChecks,verifyFieldEvidence} = await import("./field-acceptance.mjs");
  const receipt = flags.find(x=>x.startsWith("--field-receipt="))?.slice("--field-receipt=".length);
  const available = flags.find(x=>x.startsWith("--available="))?.slice("--available=".length).split(",");
  let verifiedFieldIds=[], receiptFailed=false;
  if (receipt && repo === "product") {
    try { verifiedFieldIds=verifyFieldEvidence(paths,head,receipt); }
    catch (err) { receiptFailed=true; console.error(err.message); }
  }
  console.log(JSON.stringify(buildTestPlan({changes,head,stage,available,verifiedFieldIds,receiptFailed,fieldChecks:stage === "release" || receipt ? requiredFieldChecks : undefined,performanceClaim:flags.includes("--performance-claim")}),null,2));
}
