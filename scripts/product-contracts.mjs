import { run } from "node:test";
import { readFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { docsOnly } from "./product-delivery.mjs";

// Anchors are independently named contracts, not merely a nonzero pass count.
// The rest of each selected file must also execute without skip/todo/failure.
export const contracts = {
  solver: {
    "tests/solver/resident-worker-contract.test.ts":
      "Resident worker modes bind isolated Python dependencies",
    "tests/solver/policy-transfer-fs.test.ts":
      "legacy import never replaces dangling target, unknown bytes, or nonregular leaf",
    "tests/solver/storage-stage-capability.test.mjs":
      "GPU policy profile requires explicit producer, independently hashed encoder and reader pins",
    "tests/solver/storage-target.test.ts":
      "recovered CPU receipt only acknowledges the exact strategy, frozen hash and game",
    "tests/solver/policy-publication-lifecycle.test.ts":
      "fresh commit returns after visible catalog and exact archive, then removes only its own pending source",
    "tests/solver/desktop-compute-jobs.test.ts":
      "server-owned jobs survive UI reattachment; only a new runtime invalidates in-flight ownership",
    "tests/solver/resident-replay-source.test.ts":
      "freeze rebinding permits formatting and order, not a changed value or dropped source field",
    "tests/solver/capability-ledger.test.mjs":
      "declared capability claims match the product contracts, worker pins and research ledger",
    "tests/solver/resident-jam-contract.test.ts":
      "selected GPU menu is per-seat/street/direction, round-trips, never affects CPU",
    "tests/solver/resident-cancel-contract.test.ts":
      "active GPU cancellation is job-scoped and fails closed at the save fence",
    "tests/solver/cpu-custom-menus.test.ts":
      "research per-seat CPU raises survive every street; shared, missing and mixed forms are not interchangeable",
    "tests/solver/study-input-validation.test.ts":
      "new drafts require physical inputs; both adapters fail closed",
    "tests/solver/balanced-tree-preset.test.ts":
      "balanced preset encodes identical ordinary raise caps and matched-pot sizes for CPU and GPU",
    "tests/solver/resident-archive.test.ts":
      "after freeze: publish only the selected encoding, keep RLP, distinguish open failure from encode failure",
    "tests/solver/cpu-timing-contract.test.mjs":
      "CPU bridge distinguishes native freeze from save and preserves measured timing fields",
    "tests/solver/paired-lock-contract.test.ts":
      "paired contract binds one opponent, physical paths, menus and partial frequencies",
    "tests/solver/source-license.test.mjs":
      "standard AGPL text is verbatim and every release notice binds the actual source pins",
    "tests/solver/contract.test.ts":
      "versioned JSON schemas match TS and the golden Rust command",
    "tests/solver/game-spec.test.ts":
      "the new NLHE draft 3bb/20% compiles one explicit minimum bet (cbb)",
    "tests/solver/resident-full.test.ts":
      "Full preflight keeps every resource and identifies a byte over any limit",
    "tests/solver/resident-publication.test.ts":
      "raw-policy portability respects exact previous released producer identities without changing them",
    "tests/solver/storage-lifecycle.test.ts":
      "unresolved journal blocks GPU Direct Full admission before worker verification or training",
    "tests/solver/gpu-admission.test.ts":
      "route the requested exact tree without reducing memory demand implicitly",
    "tests/solver/native-distribution.test.ts":
      "desktop release only reads the selected compatible engine pair, never falls back to the development engine",
    "tests/solver/study-completed-result.test.ts":
      "standalone study selects latest exact finished job, independent of state key order",
    "tests/solver/study-bundle-contract.test.ts":
      "bind the requested page to the producer's authenticated game tree and index",
  },
  agent: {
    "tests/solver/agent-value-veto.test.mjs": "coach respects Chinese value restrictions before model execution",
    "tests/solver/coach-source-history.test.ts":
      "a mismatched source, decision, receipt or unexpected action cannot be attached or restored",
    "tests/solver/agent-numeric-display-scope.test.ts":
      "display scope distinguishes path, seat and an explicit physical hand while allowing a matrix for the same parent",
    "tests/solver/range-lineage.test.ts":
      "explicitly zero own decision, zero compatible opponent, and unknown omitted row stay distinct",
    "tests/solver/agent-dev-trace.test.ts":
      "real authenticated embedded-Agent endpoint writes traces only with the explicit runtime environment flag",
    "tests/solver/research-jobs.test.ts":
      "lost replies and aliases replay one durable job before new admission checks",
    "tests/solver/agent-runtime-budget-controls.test.ts":
      "oversized real continuation is not sent; fresh final keeps verified facts but removes opaque provider state",
    "tests/solver/turn-budget.test.ts":
      "embedded multi-turn service scopes identical reads to this turn and rejects stale study receipts",
    "tests/solver/agent-local-fact.test.ts":
      "explicit Auto exact current-node facts save one provider call and retain the same bound numeric evidence",
    "tests/solver/agent-comparison-prefetch.test.ts":
      "same controlled provider comparison drops from four to one remote call with identical numeric evidence and answer",
    "tests/solver/agent-latency.test.ts":
      "latency separates two provider calls from actual tool work and first public draft without logging content",
    "tests/solver/agent-engine.test.ts":
      "OpenAI receives current evidence, refuses invented writes, and forwards validated proposal requests only",
    "tests/solver/provider-stream.test.ts":
      "DeepSeek SSE reconstructs UTF-8 text, private reasoning, split tools and actual usage without exposing reasoning",
    "tests/solver/agent-suggestions.test.ts":
      "prompt suggestions use only the current verified board and action evidence, never stale or unavailable combinations",
    "tests/solver/agent-evidence.test.ts":
      "failed explicit query never inserts the previous current-workspace card as fallback",
    "tests/solver/agent-presentation.test.ts":
      "unknown, stale, invalid or arbitrary payload declarations atomically fall back to the existing safe answer/card",
  },
  ui: {
    "tests/solver/policy-ui-state.test.ts":
      "root status is exact archive-bound, root-only, monotone-counted; cancelled/evicted not automatically restarted",
    "tests/game/range-studio-production.test.ts":
      "production split on exact generated continuing range preserves per-combo mass and atomic downstream legality",
    "tests/game/range-studio-calibration.test.ts":
      "continuous activation maintains exact weighted physical mass, monotonic endpoints and hand control",
    "tests/solver/notice-publication.test.ts": "ordinary Pages exact committed snapshot cannot be omitted, advanced or overwritten; explicit publication is CAS-only",
    "tests/solver/notice-http.test.ts": "actual desktop HTTP route persists signed notice reads across service restart and removes withdrawn revision",
    "tests/solver/notices.test.ts":
      "a rejected legacy remote cache cannot lock local receipts or opt-out",
    "tests/solver/desktop-locale.test.ts":
      "stable preferences override stale origin migrations after restarts and culture changes",
    "tests/solver/study-setup-language.test.ts":
      "editing translated river actions preserves exact amounts, percent units and wire actions",
    "tests/solver/study-reader-locale.test.ts":
      "presentation language does not change report card, chance mass, mixed action weights, or native EV/EQ",
    "tests/solver/test-impact-plan.test.mjs":
      "impact selection requires the affected witness and does not launch unrelated heavy work",
    "tests/game/practice-evidence.test.ts":
      "mixed, tiny, tied and unreliable action values do not become mistakes",
    "tests/solver/field-acceptance.test.mjs":
      "field contracts reject stale, missing, altered and observationally false evidence",
    "tests/solver/desktop-update-notes.test.ts":
      "release change notes are textual, capped and backward compatible",
    "tests/solver/workbench-node-availability.test.ts":
      "open only from a registered receipt, never route with the RLP id/manifest or an unrelated cached study",
    "tests/solver/product-locale.test.ts":
      "all migrated messages have nonempty translations; malformed preferences preserve Chinese",
    "tests/solver/strategy-range-height.test.ts":
      "fresh and invalid preferences default to normalized; explicit modes win",
    "tests/solver/action-line-reach.test.ts":
      "empty path is certain; zero and unknown paths are different",
    "tests/solver/remaining-stacks.test.ts":
      "derive uncommitted centibb independently from the authoritative per-seat investments",
    "tests/game/test-infrastructure.test.ts":
      "a run with only skips, no matches, missing reports or flaky retries cannot be reported as a passing gate",
  },
};
// Separate from the application groups so a release test never runs twice.
const special = {
  release: {
    "desktop/test-release-lifecycle-gate.mjs":
      "signed after-use gate requires full candidate identity, rendered Practice, old study and two immutable cold restarts",
    "desktop/test-release-delta-gate.mjs":
      "release gate: signed adjacent assets, omitted/single/altered and no-gain cases",
  },
  site: {
    "tests/site/study-guides.test.mjs":
      "published bilingual study guides render the documented routes, case facts and evidence links",
  },
};
const ciPath = p => /^\.github\/workflows\/product-evidence\.yml$|^scripts\/product-contracts\.mjs$/.test(p);
const deliveryPath = p => /^(?:scripts\/product-delivery\.mjs|tests\/solver\/product-(?:contracts|delivery)\.test\.mjs)$/.test(p);
const sitePath = p => /^(?:site\/|scripts\/site\/|tests\/site\/|INSTALL-AGENT\.md$|scripts\/check-(?:published|release)-site\.mjs$)/.test(p);
export function workflowChecks(paths) {
  return {
    tooling: paths.some(p => ciPath(p) || deliveryPath(p) || /^scripts\/(?:field-|component)/.test(p)),
    site: paths.some(p => ciPath(p) || sitePath(p) || p === "tests/solver/published-site.test.mjs" || p === "public/asksolver.svg" || p === ".github/workflows/published-site.yml"),
    release: paths.some(p => ciPath(p) || deliveryPath(p) ||
      /^(?:desktop\/|runtime\/go-|scripts\/field-|tests\/solver\/(?:product-release|install-guide)|components\.lock\.json$|INSTALL-AGENT\.md$|package(?:-lock)?\.json$|src\/app\/DesktopUpdates)/.test(p)),
  };
}
// Kept out of the default Linux groups. These use actual Windows links,
// named pipes and the same classifier and no-skip proof as product contracts.
const windowsContracts = {
  "tests/solver/policy-publication-lifecycle.test.ts":
    "Windows publication pins the linked journal on EPERM and never overwrites a changed record",
  "tests/solver/desktop-compute-jobs.test.ts":
    "only the matching retained GPU policy job can acknowledge a recovered Study after restart",
  "runtime/go-research.test.ts":
    "DesktopV1 grants terminate old reads, including read -> read",
  "tests/solver/desktop-bridge.test.mjs":
    "the installed bridge scopes the window credential to same-origin API and exact update POST",
};

export function desktopImpact(paths) {
  return paths.some((path) =>
    !path.endsWith(".md") &&
    (Object.hasOwn(windowsContracts, path) ||
      path.startsWith("desktop/go/") ||
      path.startsWith("runtime/go-") ||
      [
        ".github/workflows/product-evidence.yml",
        "scripts/product-contracts.mjs",
        "desktop/desktop-release.mjs",
        "runtime/analysis/managed-studies.ts",
        "runtime/desktop-compute-jobs.ts",
        "runtime/engines/resident-flop.ts",
        "src/app/DesktopUpdates.tsx",
      ].includes(path)),
  );
}

// The setting lives in the rendered setup flow. The Linux solver group
// checks the worker boundary separately, without a browser or a CUDA device.
export function computeOptionsImpact(paths) {
  return paths.some((p) =>
    /^src\/modules\/analysis\/(?:ResidentFlopPanel|CompactTrial|StudyEditor|StudyCompute|StudySetup|RealAnalysisPage|storage-selection|gpu-adapter|cpu-adapter|study-input|study-theme|study-experience|hu-workspace|hu-skins|hu-semantic-themes|hu-controls|hu-data|research-studio)\./.test(p) ||
    /^src\/(?:styles\/.*\.css|i18n\/study-setup\.ts|app\/(?:ProductShell|appearance-state|appearance-menu|product-appearance)\.[^/]+)$/.test(p) ||
    /^tests\/helpers\/(?:study-compute-options|study-layout|ui-layout)\.ts$/.test(p) ||
    [
      "contracts/solver/storage-target.ts",
      "tests/journeys/ui-layout.spec.ts",
      "scripts/e2e-plan.ts",
      "scripts/e2e-reporter.ts",
      "scripts/test-first-round.mjs",
      "scripts/product-contracts.mjs",
      "playwright.config.ts",
      "playwright.shared.ts",
      "vite.config.ts",
      ".github/workflows/product-evidence.yml",
    ].includes(p),
  );
}

export function noticeImpact(path) {
  return path === "scripts/check-release-site.mjs" ||
    path.startsWith("site/notices/") ||
    /^(?:contracts\/notices\.ts|runtime\/(?:notices\.ts|notice-publication\.ts|notice-production\.json)|src\/app\/(?:NoticeCenter\.tsx|notice-center\.css)|scripts\/(?:(?:sign|verify)-notices|verify-notice-pins|prepare-notice|notice-operator|notice-pages)\.ts|tests\/solver\/(?:notices\.test\.ts|notice-publication\.test\.ts|notice-http\.test\.ts|notice-center-browser\.mts))$/.test(path);
}

export function evidencePlan(paths, pinnedPaths = []) {
  if (docsOnly(paths)) return { docsOnly: true, source: false, groups: [] };
  const groups = new Set();
  const pinned = new Set(pinnedPaths);
  const source = paths.some(
    (p) =>
      p === "components.lock.json" ||
      pinned.has(p) ||
      ["scripts/components-check.mjs", "scripts/component-source.mjs"].includes(
        p,
      ),
  );
  for (const p of paths) {
    if (noticeImpact(p)) { groups.add("ui"); continue; }
    if (p === "desktop/IndependentCpuDesktop.cs" || p.includes("OfficialSite") || p.includes("official-site")) groups.add("ui");
    if (
      docsOnly([p]) ||
      sitePath(p) || deliveryPath(p) || p === "tests/solver/published-site.test.mjs" || p === ".github/workflows/published-site.yml"
    )
      continue;
    const owners = Object.keys(contracts).filter(group => Object.hasOwn(contracts[group], p));
    if (owners.length) { owners.forEach(group => groups.add(group)); continue; }
    if (/^src\/modules\/analysis\/(?:Agent|Assistant).*\.tsx$/.test(p)) {
      groups.add("agent");
      groups.add("ui");
    } else if (
      p.startsWith("runtime/research/") ||
      p.startsWith("contracts/research-") ||
      ["contracts/agent-profiles.ts","contracts/provider-reasoning.ts"].includes(p) ||
      /^tests\/solver\/(agent-|research-|provider-|knowledge-|final-answer|turn-budget)/.test(
        p,
      )
    )
      groups.add("agent");
    else if (
      p.startsWith("runtime/engines/") ||
      p.startsWith("engines/") ||
      p.startsWith("contracts/solver/") ||
      p.startsWith("desktop/") ||
      p === "components.lock.json"
    )
      groups.add("solver");
    else if (
      /^src\/(?:.*\.css$|i18n\/|modules\/analysis\/RangeStudio.*\.tsx$)/.test(p) ||
      p.startsWith("scripts/e2e-") ||
      p === "scripts/test-first-round.mjs" ||
      p.startsWith("tests/journeys/") ||
      p === "tests/game/test-infrastructure.test.ts"
    )
      groups.add("ui");
    else for (const group of Object.keys(contracts)) groups.add(group); // Unknown/shared dependencies fail safe.
  }
  return { docsOnly: false, source, groups: [...groups].sort() };
}
export function verifyContractEvents(required, events) {
  const passed = new Set();
  const failures = [];
  let completed = false;
  for (const event of events) {
    const { type, data } = event;
    if (type === "test:summary" && !data.file) {
      completed =
        data.success === true &&
        data.counts.tests > 0 &&
        !data.counts.skipped &&
        !data.counts.todo &&
        !data.counts.cancelled;
    }
    if (type !== "test:pass" && type !== "test:fail") continue;
    if (!data.file || data.details?.type !== "test") continue;
    const file = relative(resolve("."), data.file).replaceAll("\\", "/");
    const id = `${file}::${data.name}`;
    if (
      type !== "test:pass" ||
      data.skip !== undefined ||
      data.todo !== undefined
    )
      failures.push(id);
    else passed.add(id);
  }
  const missing = Object.entries(required)
    .map(([file, name]) => `${file}::${name}`)
    .filter((id) => !passed.has(id));
  if (!completed || failures.length || missing.length)
    throw Error(
      `Contract evidence incomplete; failed/skipped/todo: ${failures.join(", ") || "none"}; required IDs missing: ${missing.join(", ") || "none"}; completed=${completed}`,
    );
  return { passed: passed.size, required: Object.keys(required).length };
}
async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "plan") {
    const [base, head] = args;
    if (![base, head].every((v) => /^[0-9a-f]{40}$/.test(v ?? "")))
      throw Error("Expected exact base/head SHA");
    const paths = execFileSync(
      "git",
      ["diff", "--no-renames", "--name-only", "-z", base, head, "--"],
      { encoding: "utf8" },
    )
      .split("\0")
      .filter(Boolean);
    if (!paths.length)
      throw Error("No changed files; cannot classify evidence plan");
    const lock = JSON.parse(readFileSync("components.lock.json", "utf8"));
    const pinned = Object.values(lock.components).flatMap((c) =>
      c.files.map((f) => f.productPath),
    );
    const plan = evidencePlan(paths, pinned);
    const desktop = desktopImpact(paths);
    const computeUI = computeOptionsImpact(paths);
    const checks = workflowChecks(paths);
    console.log(JSON.stringify({ paths, ...plan, desktop, computeUI, ...checks }));
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `tooling=${checks.tooling}\nsite=${checks.site}\nrelease=${checks.release}\ndesktop=${desktop}\ncompute_ui=${computeUI}\ndocs=${plan.docsOnly}\nsource=${plan.source}\ngroups=${plan.groups.join(",")}\n`,
      );
  } else if (mode === "run") {
    const groups = (args[0] ?? "").split(",").filter(Boolean);
    const desktop = groups.length === 1 && groups[0] === "desktop-windows";
    if (desktop && process.platform !== "win32")
      throw Error("Desktop contracts require a Windows runner");
    const suites = { ...contracts, ...special };
    if (!desktop && (!groups.length || groups.some((g) => !Object.hasOwn(suites, g))))
      throw Error("Expected selected deterministic contract groups");
    const required = desktop
      ? windowsContracts
      : Object.assign({}, ...groups.map((g) => suites[g]));
    const events = [];
    const stream = run({
      files: Object.keys(required),
      concurrency: 1,
      execArgv: desktop || groups.some(g => Object.hasOwn(contracts, g)) ? ["--import", "tsx"] : [],
    });
    for await (const event of stream) {
      events.push(event);
      if (event.type === "test:fail")
        console.error(
          event.data.name,
          event.data.details?.error?.cause ?? event.data.details?.error,
        );
      if (event.type === "test:stderr") console.error(event.data.message);
    }
    const proof = verifyContractEvents(required, events);
    for (const [file, name] of Object.entries(required))
      console.log(`PASS ${file}::${name}`);
    console.log("Deterministic contract proof", proof);
  } else throw Error("Use plan <base> <head> or run <comma-separated groups>");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await main();
