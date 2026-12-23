import type { LineSeat } from "../../contracts/research-solve.ts";
import {
  generateRange,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model.ts";
import { parseRange, rangeText } from "../../src/modules/analysis/range-text.ts";
import { allCombos, type RangeWeights } from "../../src/modules/study/domain.ts";

function mass(weights: RangeWeights) {
  const count = weightedCombos(weights);
  return { weightedCombos: count, allPct: (count / allCombos.length) * 100 };
}

// Resolve class expansion and reversed card order before detecting overlaps.
// No ordering of groups can silently change the assigned percentages.
function byCombo<T extends { hands: string }>(groups: T[]) {
  const map = new Map<string, T>();
  for (const group of groups) {
    const keys = Object.keys(parseRange(group.hands));
    if (!keys.length) throw Error("分组需指定牌类或具体组合");
    for (const key of keys) {
      if (map.has(key)) throw Error(`同层分组的组合重复：${key}`);
      map.set(key, group);
    }
  }
  return map;
}

type Split = {
  input: number;
  taken: number;
  competing: number;
  remaining: number;
};

export function buildLine({
  base,
  overrides = [],
  steps = [],
  trace = [],
}: LineSeat) {
  const initial =
    typeof base === "string"
      ? parseRange(base)
      : generateRange("linear", base.topPct, {});
  if (typeof base === "string" && !Object.keys(initial).length)
    throw Error("显式起始范围需指定牌类或组合");
  let reach = { ...initial };
  for (const [combo, group] of byCombo(overrides))
    reach[combo] = group.pct * 100;
  const start = mass(reach);
  if (!start.weightedCombos) throw Error("覆盖后起始范围没有正权重");
  const tracked = Object.keys(parseRange(trace.join(" "))).map((combo) => ({
    combo,
    baseWeight: (initial[combo] ?? 0) / 10000,
    startWeight: (reach[combo] ?? 0) / 10000,
    steps: new Array<Split>(),
  }));

  const actions = steps.map((step) => {
    const { target, rival, groups = [] } = step;
    if (target.toLowerCase() === rival?.toLowerCase())
      throw Error("目标与竞争行动不能相同");
    for (const { pct, rivalPct = 0 } of [step, ...groups]) {
      if (rivalPct && !rival) throw Error(`${target} 需指定竞争行动名称`);
      if (pct + rivalPct > 100)
        throw Error(`${target} 与竞争行动的比例合计不能超过 100%`);
    }
    const assignments = byCombo(groups);
    const input = mass(reach);
    const taken: RangeWeights = {};
    const competing: RangeWeights = {};
    const remaining: RangeWeights = {};
    for (const [combo, weight] of Object.entries(reach)) {
      const { pct, rivalPct = 0 } = assignments.get(combo) ?? step;
      // All three branches condition on the same incoming mass.
      taken[combo] = weight * (pct / 100);
      competing[combo] = weight * (rivalPct / 100);
      remaining[combo] = weight * ((100 - (pct + rivalPct)) / 100);
    }
    for (const row of tracked) {
      const key = row.combo;
      row.steps.push({
        input: (reach[key] ?? 0) / 10000,
        taken: (taken[key] ?? 0) / 10000,
        competing: (competing[key] ?? 0) / 10000,
        remaining: (remaining[key] ?? 0) / 10000,
      });
    }
    function branch(weights: RangeWeights) {
      const result = mass(weights);
      return {
        ...result,
        inputPct: (result.weightedCombos / input.weightedCombos) * 100,
      };
    }
    const next = branch(taken);
    if (!next.weightedCombos) throw Error(`目标行动 ${target} 没有正到达权重`);
    reach = taken;
    return {
      target,
      rival: rival ?? null,
      input,
      taken: next,
      competing: branch(competing),
      remaining: branch(remaining),
    };
  });

  return {
    text: rangeText(reach),
    summary(board: string[], live: RangeWeights) {
      return {
        base: mass(initial),
        start,
        steps: actions,
        trace: tracked.map((row) => ({
          ...row,
          blocked:
            board.includes(row.combo.slice(0, 2)) ||
            board.includes(row.combo.slice(2)),
          effectiveWeight: (live[row.combo] ?? 0) / 10000,
        })),
      };
    },
  };
}
