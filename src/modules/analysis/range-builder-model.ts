import {
  allCombos,
  handClasses,
  type HandClass,
  type RangeWeights,
} from "../study/domain.ts";
import { effectiveRange } from "./range-text.ts";

export type RangeShape = "linear" | "polar" | "band";

// Synthetic ordering from the Range Studio example. No equities or solver data.
const preferred =
  `AA KK QQ JJ AKs TT AQs AKo AJs KQs 99 AQo ATs KJs 88 KTs QJs AJo A9s KQo
77 QTs JTs A8s ATo K9s A7s 66 T9s KJo A5s A6s Q9s A4s J9s A3s K8s 98s A2s 55
QJo KTo T8s 87s K7s A9o Q8s K6s J8s 44 97s 76s A8o T7s K5s QTo A7o JTo 33
65s Q7s K4s 86s Q6s A5o 22 K3s A6o 75s 54s J7s K2s`.split(/\s+/);
function priority(hand: HandClass) {
  const index = preferred.indexOf(hand.label);
  if (index !== -1) return 200 - index;
  const hi = 14 - Math.min(hand.row, hand.col);
  const lo = 14 - Math.max(hand.row, hand.col);
  return (
    hi * 1.4 + lo + (hand.row < hand.col ? 2 : 0) + (hi - lo <= 2 ? 1.5 : 0)
  );
}
export const orderedHandClasses = [...handClasses].sort((a, b) => priority(b) - priority(a));
const ordered = orderedHandClasses;
const speculative =
  "A5s A4s A3s A2s K5s 76s 65s 54s K4s 87s 98s K3s K2s 75s 64s 53s 86s 97s T8s".split(
    " ",
  );
const tail = ordered
  .filter((h) => speculative.includes(h.label))
  .sort((a, b) => speculative.indexOf(a.label) - speculative.indexOf(b.label));
const core = ordered.filter((h) => !speculative.includes(h.label));
const full = Object.fromEntries(allCombos.map((c) => [c, 10000]));

// Sum errors scale with the physical input. A fixed epsilon in combos
// could consume the entire support of a rare parent. In particular zero
// and a positive reach must never compare equal, even at a pure endpoint.
export function sameMass(a: number, b: number, basis = Math.max(Math.abs(a), Math.abs(b))) {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a - b) <= 512 * Number.EPSILON * basis;
}

export function weightedCombos(weights: RangeWeights) {
  return Object.values(weights).reduce((sum, value) => sum + value, 0) / 10000;
}
export function describeRange(weights: RangeWeights, board: readonly string[]) {
  const valid = effectiveRange(weights, board);
  const raw = weightedCombos(weights);
  return {
    ...valid,
    raw,
    coverage: (raw / allCombos.length) * 100,
    live: weightedCombos(valid.weights),
  };
}

// Interval endpoints count weighted combinations before board removal.
// At each cut, scale the whole class proportionally so its suit ratios survive.
function sliceByMass(
  output: RangeWeights,
  source: RangeWeights,
  order: HandClass[],
  start: number,
  end: number,
) {
  let cursor = 0;
  for (const { combos } of order) {
    if (cursor >= end) break;
    const mass = combos.reduce((n, c) => n + (source[c] ?? 0), 0) / 10000;
    if (!mass) continue;
    const next = cursor + mass;
    if (next > start) {
      const share =
        cursor >= start && next <= end
          ? 1
          : Math.min(1, (Math.min(next, end) - Math.max(cursor, start)) / mass);
      for (const c of combos) if (source[c] > 0) output[c] = source[c] * share;
    }
    cursor = next;
  }
}

export function generateRange(
  shape: RangeShape,
  upper: number,
  source: RangeWeights,
  lower = 0,
): RangeWeights {
  if (
    !Number.isFinite(upper) ||
    upper < 0 ||
    upper > 100 ||
    !Number.isFinite(lower) ||
    lower < 0 ||
    lower > upper
  )
    throw Error("范围比例须在 0–100% 内，下限不能大于上限");
  const result: RangeWeights = {};
  if (shape === "band") {
    if (lower === upper) return result;
    const mass = weightedCombos(source);
    if (!mass) throw Error("当前席位没有可裁剪的组合");
    sliceByMass(
      result,
      source,
      ordered,
      mass * (lower / 100),
      upper === 100 ? Infinity : mass * (upper / 100),
    );
  } else {
    const target = allCombos.length * (upper / 100);
    if (shape === "linear") sliceByMass(result, full, ordered, 0, target);
    else {
      // Reserve one quarter for suited blockers/connectors until the pool fills.
      const tailMass = Math.min(target / 4, tail.length * 4);
      sliceByMass(result, full, core, 0, target - tailMass);
      sliceByMass(result, full, tail, 0, tailMass);
    }
  }
  return result;
}

// Pointer events may skip cells when the brush crosses the matrix quickly.
export function strokeSegment(from: number, to: number) {
  const start = handClasses[from],
    end = handClasses[to];
  const rows = end.row - start.row,
    cols = end.col - start.col;
  const steps = Math.max(1, Math.abs(rows), Math.abs(cols));
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    return handClasses[
      Math.round(start.row + t * rows) * 13 + Math.round(start.col + t * cols)
    ];
  });
}
