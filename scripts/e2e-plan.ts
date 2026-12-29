import { readdirSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";

export const currentJourneys = [
  "ui-layout",
  "english-preview",
  "english-agent-practice",
  "study-blank-draft",
  "agent-latency",
  "af",
  "bot-review",
  "m1",
  "practice-table",
  "real-solver",
  "solver-study",
  "research-navigation",
  "round2",
  "sixmax-bot",
  "whole-hand",
  "wide-flow",
  "sng",
  "reference-repair",
  "hu-reference",
  "solver-policy",
  "both-actions",
  "research-ux",
  "range-studio-production",
  "archive-readiness",
  "cpu-input",
  "policy-value-ui",
  "policy-value-actual-route",
  "policy-window-ux",
  "solver-experience",
  "optimistic-practice",
] as const;
export const compatibilityJourneys = [
  "d01",
  "editor",
  "hero",
  "learning-agent",
  "product-complete",
  "research",
  "review-transfer",
  "solver",
  "teaching-storage",
  "teaching",
] as const;
export const allJourneys = [...currentJourneys, ...compatibilityJourneys];
export type JourneySuite = "current" | "compatibility" | "all";
export function assertJourneyInventory(directory = "tests/journeys") {
  const disk = readdirSync(directory)
    .filter((f) => f.endsWith(".spec.ts"))
    .map((f) => f.slice(0, -8))
    .sort();
  const registered = [...allJourneys].sort();
  if (
    new Set(registered).size !== registered.length ||
    disk.join() !== registered.join()
  )
    throw Error(
      "Browser test inventory drift: classify every .spec.ts in scripts/e2e-plan.ts",
    );
}
export function isolatedDataDirectory(value: string) {
  const full = resolve(value);
  const allowed = [resolve(".artifacts"), resolve(".data/validation")];
  if (
    !allowed.some((root) => {
      const delta = relative(root, full);
      return (
        delta !== "" &&
        !isAbsolute(delta) &&
        delta !== ".." &&
        !delta.startsWith("../") &&
        !delta.startsWith("..\\")
      );
    })
  )
    throw Error(
      "Browser tests require a child of .artifacts or .data/validation; user workspaces are forbidden",
    );
  return full;
}
export function journeyPlan(args: string[], allEnvironment = false) {
  let suite: JourneySuite = allEnvironment ? "all" : "current";
  const files: string[] = [],
    forwarded: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--suite" || arg.startsWith("--suite=")) {
      const name = arg === "--suite" ? args[++i] : arg.slice(8);
      if (!["current", "compatibility", "all"].includes(name))
        throw Error("Unknown browser suite");
      suite = name as JourneySuite;
    } else if (arg.endsWith(".spec.ts")) {
      const name = arg
        .replaceAll("\\", "/")
        .replace(/^tests\/journeys\//, "")
        .replace(/\.spec\.ts$/, "");
      if (!allJourneys.includes(name as (typeof allJourneys)[number]))
        throw Error(`Unregistered journey: ${arg}`);
      files.push(name);
    } else if (
      ["--config", "-c", "--reporter", "--output", "--workers"].some(
        (name) => arg === name || arg.startsWith(name + "="),
      )
    )
      throw Error(`Unsafe runner override: ${arg}`);
    else forwarded.push(arg);
  }
  return {
    suite,
    files: files.length
      ? [...new Set(files)]
      : suite === "all"
        ? [...allJourneys]
        : suite === "compatibility"
          ? [...compatibilityJourneys]
          : [...currentJourneys],
    forwarded,
  };
}

/** Skips and retry-only successes are evidence gaps, never successful executed gates. */
export type JourneyTest = {
  id: string;
  title: string;
  titlePath: string[];
  expectedStatus: string;
  outcome: string;
  results: { status: string }[];
};

const gpuAuditTitle = "研究计算 GPU 全存档字节校验的中英文布局与预检选项";
const cpuAuditTitle = "研究计算 CPU 全存档字节校验的中英文布局与预检选项";

const compactAssistantTitles = [
  "compact assistant drags from the logo, saves position and still opens",
  "compact assistant opens floating by default and remembers an explicit pin",
  "compact assistant shows live model activity and stops cleanly",
  "compact assistant renders public SSE drafts but never treats them as final",
  "compact assistant copies only the presented answer and scoped evidence, including restored history",
  "compact assistant settings and notebook stay usable with semantic toolbar icons",
  "compact assistant toolbar uses directional and standard window controls",
  "compact assistant chat reasoning overrides the next provider request without changing its model default",
  "compact assistant prompt suggestions are local editable starters and contextual follow-ups",
];

// Known external prerequisites, never an arbitrary skip annotation. When the
// prerequisite exists (or is explicitly required), its test must really run.
export function optionalJourneyTest(
  name: string,
  title: string,
  env: NodeJS.ProcessEnv,
) {
  if (
    name === "agent-latency" &&
    title ===
      "compact assistant reports model and DOM latency from a controlled streamed reply"
  )
    return env.VITE_COMPACT_TRIAL !== "1";
  if (name === "ui-layout" && title === cpuAuditTitle)
    return env.VITE_COMPACT_TRIAL !== "1";
  if (name === "research-ux" && compactAssistantTitles.includes(title))
    return env.VITE_COMPACT_TRIAL !== "1";
  if (env.RIVERLINE_REQUIRE_REFERENCES === "1") return false;
  if (
    name === "af" &&
    title.startsWith("AF FJ04: actual full public Solver packs")
  )
    return !env.RIVERLINE_REFERENCE_DIRECTORY;
  if (
    (name === "wide-flow" &&
      title.startsWith("H05 actual full-range report")) ||
    (name === "research-navigation" &&
      /^R01.R05 historical report, branch, draft and isolated tabs at (1440|390)px$/.test(
        title,
      ))
  )
    return !env.RIVERLINE_H05_DIRECTORY;
  return false;
}

export function classifyJourneyTest(test: JourneyTest) {
  if (
    test.expectedStatus === "passed" &&
    test.outcome === "expected" &&
    test.results.length === 1 &&
    test.results[0].status === "passed"
  )
    return "passed";
  if (
    test.outcome === "skipped" &&
    test.results.every((r) => r.status === "skipped")
  )
    return "skipped";
  if (test.outcome === "flaky") return "flaky";
  return "failed";
}

const requiredJourneyTitles: Record<string, readonly string[]> = {
  "ui-layout": [gpuAuditTitle, cpuAuditTitle],
  "agent-latency": [
    "compact assistant reports model and DOM latency from a controlled streamed reply",
  ],
  "real-solver": [
    "Matrix opens exact combo frequencies and percentage trees include native overbets",
    "Range curves identify flop, turn and river from the queried node and render hole cards",
  ],
  "research-ux": compactAssistantTitles,
};

export function journeyEvidence(
  name: string,
  tests: JourneyTest[],
  env: NodeJS.ProcessEnv = process.env,
  fullFile = true,
) {
  const totals = {
    passed: 0,
    failed: 0,
    skipped: 0,
    flaky: 0,
    notApplicable: 0,
  };
  const seen = new Set<string>();
  if (!Array.isArray(tests) || tests.length === 0)
    throw Error(`No executed test IDs for ${name}`);
  for (const test of tests) {
    if (!test.id || seen.has(test.id))
      throw Error(`Missing or duplicate test ID in ${name}`);
    seen.add(test.id);
    const state = classifyJourneyTest(test);
    if (
      state === "skipped" &&
      optionalJourneyTest(name, test.titlePath.at(-1) ?? "", env)
    )
      totals.notApplicable++;
    else totals[state]++;
  }
  if (fullFile)
    for (const title of requiredJourneyTitles[name] ?? []) {
      if (optionalJourneyTest(name, title, env)) continue;
      if (
        !tests.some(
          (test) =>
            test.titlePath.at(-1) === title &&
            classifyJourneyTest(test) === "passed",
        )
      )
        throw Error(
          `Required browser test ID absent or not passed: ${name}::${title}`,
        );
    }
  return totals;
}

export function journeyExitCode(
  totals: { passed: number; failed: number; skipped: number; flaky: number },
  failedFiles: number,
  stopped: boolean,
) {
  return failedFiles ||
    stopped ||
    totals.failed ||
    totals.skipped ||
    totals.flaky ||
    totals.passed === 0
    ? 1
    : 0;
}
