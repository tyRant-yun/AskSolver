import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { lessons, suite } from "./lessons.mts";
import { measure } from "./judge.mts";
import { openBench } from "./public-studies.mts";

const [file, split] = process.argv.slice(2);
assert(file && !existsSync(file), "Provide a new output file");
assert(
  ["daily", "development", "held-out", "all"].includes(split),
  "Choose an explicit split",
);
const sha = createHash("sha256").update(JSON.stringify(lessons)).digest("hex");
assert.equal(
  sha,
  "5620c499f9d22d45987ec7f810e0476dc195cbebad603c96aeb984b211a63f32",
  "Question set or reference criteria changed. Version explicitly.",
);
assert.equal(new Set(lessons.map((x) => x.question)).size, 120);
assert.equal(new Set(lessons.map((x) => x.id)).size, 120);
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
const source = {
  head: git("rev-parse", "HEAD"),
  dirty: !!git("status", "--porcelain"),
  node: process.version,
};
const selected = lessons.filter((x) => split === "all" || x.split === split);
const results: Awaited<ReturnType<typeof measure>>[] = [];
const start = performance.now();
const b = await openBench(["turn", "flop", "river"]);
try {
  for (const c of selected) {
    const result = await measure(b, c);
    results.push(result);
    if (!result.ok) console.error(c.id, result.error);
  }
} finally {
  await b.close();
}
const ops = results.flatMap((r) => r.ops);
const quantile = (p: number) =>
  results.map((r) => r.ops.reduce((s, o) => s + o.ms, 0)).sort((a, b) => a - b)[
    Math.ceil(p * results.length) - 1
  ];
const summary = {
  split,
  cases: results.length,
  passed: results.filter((r) => r.ok).length,
  calls: ops.length,
  rejected: ops.filter((o) => o.code).length,
  toolResponseBytes: ops.reduce((n, o) => n + o.bytes, 0),
  p50ToolPathMs: quantile(0.5),
  p95ToolPathMs: quantile(0.95),
  totalMs: Math.round(performance.now() - start),
  providerCalls: 0,
  paidRequests: 0,
  answerGrade: null,
  humanReview: null,
  tokenUsage: null,
  costEstimate: null,
};
writeFileSync(
  file,
  JSON.stringify(
    {
      suite,
      sha,
      source,
      layer: "direct-tool-and-source-replay",
      summary,
      results,
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify(summary));
if (summary.passed !== summary.cases) process.exitCode = 1;
