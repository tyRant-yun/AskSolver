import { allCombos, handClasses, type RangeWeights } from "../study/domain.ts";
import { capacity, prepareInterpolation } from "./studio-line.ts";
import { coverage, lineKeys, type StudioData } from "./studio-session.ts";

function checkTarget(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw Error("目标覆盖率须在 0–100% 之间");
}

// Build from the current physical weights and live capacity. Saved anchors
// can be stale after edits to an earlier action or its sibling.
export function prepareTuning(weights: RangeWeights, limit: RangeWeights) {
  const fixed: RangeWeights = {},
    center: RangeWeights = {},
    support: RangeWeights = {};
  for (const [combo, weight] of Object.entries(weights)) {
    const max = limit[combo] ?? 0;
    const value = Math.min(weight, max);
    if (value <= 0) continue;
    support[combo] = max;
    center[combo] = value;
    if (value === max) fixed[combo] = value;
  }
  // Preserve pure actions while mixed combinations can absorb the change.
  const curve = prepareInterpolation([{}, fixed, center, support, limit]);
  return (target: number) => {
    checkTarget(target);
    return curve(target);
  };
}

type Context = Pick<StudioData, "pair" | "reference" | "sizes" | "slot">;
type Observation = {
  used: RangeWeights;
  available: RangeWeights;
  scale: number;
};

// Only use unique, complete lines from the active import. Hold out every
// line sharing the opener, including matches with a different responder.
export function prepareCallFit(
  library: StudioData[] | undefined,
  context: Context,
) {
  const { pair, reference, sizes, slot } = context;
  if (
    !library ||
    !pair ||
    pair[1] !== "BB" ||
    !reference ||
    Number(sizes.stack) !== 100 ||
    !(slot === "call" || slot === "defend" || slot === "last")
  )
    return;
  const pool = library.filter(
    (d) => d.pair && d.reference === reference && Number(d.sizes.stack) === 100,
  );
  const matched = pool.filter(
    (d) => d.pair?.[0] === pair[0] && d.pair[1] === pair[1],
  );
  if (
    matched.length !== 1 ||
    (["open", "three", "four"] as const).some(
      (k) => Number(sizes[k]) !== Number(matched[0].sizes[k]),
    )
  )
    return;
  const seen = new Set<string>();
  const openers = new Set<string>();
  const samples: Observation[] = [];
  for (const d of pool) {
    if (!d.pair || d.pair[0] === pair[0]) continue;
    const key = d.pair.join("-");
    if (seen.has(key)) return;
    seen.add(key);
    const { open, three, four } = d.sizes;
    if (
      !(
        Number(open) >= 2 &&
        Number(three) >= 2 * Number(open) - 1 &&
        Number(four) >= 2 * Number(three) - Number(open) &&
        Number(four) < 100
      ) ||
      lineKeys.some((k) => !coverage(d.ranges[k]))
    )
      continue;
    if (d.pair[1] === "BB") openers.add(d.pair[0]);
    samples.push({
      used: d.ranges[slot],
      available: capacity(d.ranges, slot),
      scale: d.pair[1] === "BB" ? 1 : 0.25,
    });
  }
  if (openers.size < 3) return;
  return fitCalls(samples);
}

// A named BB response provides both shares at the first decision. It
// carries no information about responses to a later 3-bet or 4-bet.
export function prepareOpeningCalls(
  samples: Pick<StudioData["ranges"], "call" | "three">[],
) {
  if (samples.length < 3) return;
  return fitCalls(
    samples.map(({ call, three }) => ({
      used: call,
      available: capacity(
        { open: {}, call, three, defend: {}, four: {}, last: {} },
        "call",
      ),
      scale: 1,
    })),
  );
}
function fitCalls(samples: Observation[]) {
  const groups = handClasses.map(({ combos, row, col }) => {
    let usedMass = 0,
      availableMass = 0;
    for (const { used, available, scale } of samples)
      for (const combo of combos) {
        usedMass += scale * (used[combo] ?? 0);
        availableMass += scale * (available[combo] ?? 0);
      }
    const p = availableMass ? usedMass / availableMass : 0;
    const strength =
      (24 - row - col + (row === col ? 6 : row < col ? 2 : 0)) / 30;
    const score =
      p <= 0
        ? -10 + 3 * strength
        : p >= 1
          ? 7 + 3 * strength
          : Math.log((0.002 + 0.996 * p) / (0.998 - 0.996 * p));
    return { combos, score };
  });
  return {
    samples: samples.length,
    allocate(limit: RangeWeights, target: number) {
      checkTarget(target);
      if (!target) return {};
      if (target >= coverage(limit)) return { ...limit };
      const active = groups
        .map(({ combos, score }) => ({
          combos,
          score,
          mass: combos.reduce((sum, c) => sum + (limit[c] ?? 0), 0),
        }))
        .filter((g) => g.mass > 0);
      // A common log-odds offset preserves the ranking and fits the requested
      // full-deck mass. Use each suit's own remaining capacity when expanding.
      const goal = target * allCombos.length * 100;
      let lo = -20,
        hi = 20;
      for (let i = 0; i < 56; i++) {
        const mid = (lo + hi) / 2;
        const mass = active.reduce(
          (sum, g) => sum + g.mass * share(g.score + mid),
          0,
        );
        if (mass < goal) lo = mid;
        else hi = mid;
      }
      const out: RangeWeights = {};
      for (const { combos, score } of active) {
        const fraction = share(score + (lo + hi) / 2);
        if (fraction > 0)
          for (const c of combos) if (limit[c]) out[c] = fraction * limit[c];
      }
      return out;
    },
  };
}

function share(score: number) {
  return Math.max(0, Math.min(1, (1 / (1 + Math.exp(-score)) - 0.002) / 0.996));
}
