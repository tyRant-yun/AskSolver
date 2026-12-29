/** Compare the six stored Range Studio slots with same-depth, same-prefix
 * observations. This is a benchmark of the unedited, symmetric example only.
 * Unknown alternatives (including jams) are retained as one residual bucket.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { profileExample } from "../src/modules/analysis/range-studio-profile.ts";
import type { Ranges, Slot } from "../src/modules/analysis/studio-line.ts";
import { labels, ordered } from "./hu-physical-equity.ts";
import { matchups, readSource, type Move } from "./hu-reference-source.ts";
import {
  readPhysical,
  replay,
  type Evaluation,
  type Replay,
} from "./hu-reference-replay.ts";
import { lines, solve, steps, type Line } from "./hu-single-size.ts";

export const publicLines: Line[] = [
  { stack: 100, open: 2, three: 6, four: 14 },
  { stack: 100, open: 2, three: 6, four: 26 },
  { stack: 100, open: 3, three: 9, four: 21 },
  { stack: 100, open: 3, three: 9, four: 39 },
  { stack: 20, open: 2, three: 6, four: 14 },
  { stack: 20, open: 3, three: 7, four: 15 },
];
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
const pathKeys = (s: Line) => {
  const b = "b" + 100 * s.open,
    r = b + "r" + 100 * s.three;
  return ["", b, r, r + "r" + 100 * s.four];
};
export function compareExample(s: Line, anchor: Replay, counts: number[]) {
  const sizes = {
    stack: String(s.stack),
    open: String(s.open),
    three: String(s.three),
    four: String(s.four),
  };
  const ranges = profileExample(undefined, sizes);
  // Only symmetric examples are benchmarked here. Edited suit weights need an
  // entity-level calculation, handled separately in the UI.
  function reach(slot?: keyof Ranges) {
    return ordered.map((h) => {
      if (!slot) return 1;
      const values = h.combos.map((c) => (ranges[slot][c] ?? 0) / 10000);
      assert(values.every((x) => Math.abs(x - values[0]) < 1e-12));
      return values[0];
    });
  }
  type Compare = { parent?: Slot; other?: Slot; menu: [Slot, Move][] };
  const comparisons: Compare[] = [
    { menu: [["open", s.open]] },
    {
      other: "open",
      menu: [
        ["call", "call"],
        ["three", s.three],
      ],
    },
    {
      parent: "open",
      other: "three",
      menu: [
        ["defend", "call"],
        ["four", s.four],
      ],
    },
    { parent: "three", other: "four", menu: [["last", "call"]] },
  ];
  return pathKeys(s).map((key, stage) => {
    const record = anchor.records.get(key);
    assert(record, "missing prefix " + key);
    const { node, shares, actionEv } = record;
    const { menu, parent, other } = comparisons[stage];
    const child = menu.map(([k]) => reach(k));
    const own = reach(parent),
      opp = reach(other);
    const draftMass = own.map(
      (p, i) => p * sum(opp.map((q, j) => q * counts[i * 169 + j])),
    );
    const denominator = sum(draftMass);
    assert(denominator > 0);
    const support = sum(shares.map((w, i) => (own[i] > 0 ? w : 0)));
    assert(support > 0);
    const selected = menu.map(([, a]) => node.actions.indexOf(a));
    assert(
      selected.every((k) => k >= 0),
      "off menu",
    );
    const draft = child.map((weights) =>
      weights.map((w, i) => (own[i] ? w / own[i] : 0)),
    );
    const draftRates = draft.map(
      (p) => sum(p.map((v, i) => v * draftMass[i])) / denominator,
    );
    const refRates = selected.map((k) => record.frequencies[k]);
    const fixedParentRates = draft.map(
      (p) => sum(p.map((v, i) => v * shares[i])) / support,
    );
    const commonRefRates = selected.map(
      (k) =>
        sum(shares.map((w, i) => (own[i] ? w * node.policy[i][k] : 0))) /
        support,
    );
    let tv = 0,
      chosenCost = 0,
      referenceCost = 0;
    let largest = { label: "", slot: "", p: 0, weight: 0, gap: 0 };
    const byHand = labels.map((label, i) => {
      const source = selected.map((k) => node.policy[i][k]);
      const best = Math.max(...actionEv[i]);
      const gaps = selected.map((k) => best - actionEv[i][k]);
      const choice = own[i] ? draft.map((d) => d[i]) : null;
      if (choice) {
        const w = shares[i] / support;
        tv +=
          (w *
            (sum(source.map((p, k) => Math.abs(p - choice[k]))) +
              Math.abs(sum(source) - sum(choice)))) /
          2;
        for (let k = 0; k < choice.length; k++) {
          chosenCost += w * choice[k] * gaps[k];
          referenceCost += w * source[k] * gaps[k];
          // Prevent microscopic incumbent reaches or solver dust from
          // generating a misleading maximum. Report the cutoffs verbatim.
          if (choice[k] >= 0.05 && shares[i] >= 0.001 && gaps[k] > largest.gap)
            largest = {
              label,
              slot: menu[k][0],
              p: choice[k],
              weight: shares[i],
              gap: gaps[k],
            };
        }
      }
      return {
        label,
        refShare: shares[i],
        draftShare: draftMass[i] / denominator,
        source,
        choice,
        gaps,
      };
    });
    return {
      key,
      menu,
      refReach: record.reach,
      draftReach: denominator / (1326 * 1225),
      refRates,
      draftRates,
      support,
      commonRefRates,
      fixedParentRates,
      tv,
      chosenCost,
      referenceCost,
      otherSourceMass: 1 - sum(refRates),
      worstWith5PctActionAndOnePerMilleShare: largest,
      byHand,
    };
  });
}
function sensitivity(a: Evaluation, b: Evaluation) {
  const diff = a.node.policy.map((row, i) =>
    Math.max(...row.map((p, k) => Math.abs(p - b.node.policy[i][k]))),
  );
  const dispersion = a.actionEv.map((row, i) =>
    Math.max(...row.map((v, k) => Math.abs(v - b.actionEv[i][k]))),
  );
  const visible = diff.map((p, i) =>
    Math.min(a.shares[i], b.shares[i]) >= 0.001 ? p : 0,
  );
  const peak = Math.max(...visible);
  return {
    maxDelta: peak,
    hand: peak > 0 ? labels[visible.indexOf(peak)] : null,
    maxAggregate: Math.max(
      ...a.frequencies.map((p, k) => Math.abs(p - b.frequencies[k])),
    ),
    meanMaxEvChange: sum(dispersion.map((v, i) => a.shares[i] * v)),
  };
}
function stats(main: Replay, alternate: Replay) {
  const { records, ...first } = main;
  const { records: other, ...second } = alternate;
  const nodes = [...records].map(([key, r]) => {
    const b = other.get(key)!;
    return {
      key,
      reach: r.reach,
      actor: r.node.actor,
      actions: r.node.actions,
      frequencies: r.frequencies,
      own: r.ownFrequencies,
      localGain: r.meanLocalGain,
      otherGain: b.meanLocalGain,
      sensitivity: sensitivity(r, b),
    };
  });
  return { first, second, nodes };
}

export function benchmark(base: string, physicalA: string, physicalB: string) {
  const { counts, equity, ...table } = matchups(base);
  const a = readPhysical(physicalA),
    b = readPhysical(physicalB);
  assert(a.seed !== b.seed && a.trials === b.trials);
  const merged = a.eq.map((v, i) => (v + b.eq[i]) / 2);
  const physicalDifference = equity.map((v, i) => Math.abs(v - merged[i]));
  const index = physicalDifference.indexOf(Math.max(...physicalDifference));
  const published = ([20, 100] as const).map((stack) => {
    const { tree, sha256 } = readSource(base, stack);
    const original = replay(tree, counts, equity),
      physical = replay(tree, counts, merged);
    const replicateA = replay(tree, counts, a.eq),
      replicateB = replay(tree, counts, b.eq);
    const comparison = publicLines
      .filter((s) => s.stack === stack)
      .map((s) => ({
        line: s,
        nodes: compareExample(s, original, counts),
      }));
    return {
      stack,
      sha256,
      ...stats(original, physical),
      independentNashConv: [replicateA.nashConv, replicateB.nashConv],
      comparison,
    };
  });
  const independent = lines.map((line) => {
    const primary = solve(line, counts, a.eq),
      second = solve(line, counts, b.eq);
    const holdout = replay(primary.records.get("")!.node, counts, b.eq);
    const report = {
      line,
      ...stats(primary, second),
      heldOutNashConv: holdout.nashConv,
      comparison: compareExample(line, primary, counts),
    };
    console.log(
      "controlled",
      JSON.stringify(line),
      report.first.nashConv,
      holdout.nashConv,
    );
    return report;
  });
  return {
    steps,
    table,
    physical: {
      seeds: [a.seed, b.seed],
      trials: a.trials,
      maxSE: Math.max(...a.se, ...b.se),
      worstCell: [labels[Math.floor(index / 169)], labels[index % 169]],
      source: equity[index],
      physical: merged[index],
      maxDifference: physicalDifference[index],
    },
    published,
    independent,
  };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [, , base, a, b, file] = process.argv;
  assert(
    file,
    "pass input directory, two independent equity files and new output path",
  );
  const start = performance.now(),
    result = benchmark(base, a, b);
  writeFileSync(file, JSON.stringify(result) + "\n", { flag: "wx" });
  console.log(
    result.table,
    result.physical,
    "seconds",
    (performance.now() - start) / 1000,
  );
}
