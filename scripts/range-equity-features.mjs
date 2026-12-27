// Independent synthetic features, no third-party chart. Run with
// node --import tsx scripts/range-equity-features.mjs output.json
import { writeFileSync } from "node:fs";
import { handClasses } from "../src/modules/study/domain.ts";
import { generateRange } from "../src/modules/analysis/range-builder-model.ts";
import { samplePreflop } from "../src/modules/analysis/studio-preflop-analysis.ts";
import assert from "node:assert/strict";
const output = process.argv[2];
assert(output);
const pools = [100, 35, 10].map((upper) => generateRange("linear", upper, {}));
const ratings = {};
for (const { label, combos } of handClasses) {
  const oop = Object.fromEntries(combos.map((c) => [c, 10000]));
  ratings[label] = pools.map((ip) => {
    const r = samplePreflop({ oop, ip });
    assert(r.standardError < 0.0023);
    return Number(r.oop.equity.toFixed(5));
  });
}
writeFileSync(output, JSON.stringify(ratings));
for (const label of ["AA", "AKs", "KQs", "A5s", "76s", "22", "72o"])
  console.log(label, ratings[label]);
