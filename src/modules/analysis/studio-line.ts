import {
  makePreflopContext,
  preflopSeatRoles,
  foldedBlinds,
  type PreflopTableContext,
} from "./preflop-table-context.ts";
import { allCombos, handByCombo, type RangeWeights } from "../study/domain.ts";
import { generateRange, weightedCombos } from "./range-builder-model.ts";
import { centibb } from "./river-tree-draft.ts";

export type Slot = "open" | "call" | "three" | "defend" | "four" | "last";
export type Ranges = Record<Slot, RangeWeights>;
export type Sizing = {
  stack: number;
  open: number;
  three: number;
  four: number;
};

const full = 10000;
const sibling: Partial<Record<Slot, Slot>> = {
  call: "three",
  three: "call",
  defend: "four",
  four: "defend",
};

// Each slot is cumulative reach for one seat. Only that seat's prior
// action constrains the available mass of the same physical hand.
function budget(r: Ranges, slot: Slot, combo: string) {
  if (slot === "defend" || slot === "four") return r.open[combo] ?? 0;
  if (slot === "last") return r.three[combo] ?? 0;
  return full;
}

function remainder(total: number, used: number) {
  const rest = total - used;
  // A subtraction rounded up by an ulp can make the two shares exceed total.
  return used + rest > total ? rest * (1 - Number.EPSILON) : rest;
}

export function capacity(
  r: Ranges,
  slot: Slot,
  redistribute = false,
): RangeWeights {
  const other = sibling[slot];
  const result: RangeWeights = {};
  for (const c of allCombos) {
    const reserved = other && !redistribute ? (r[other][c] ?? 0) : 0;
    const available = remainder(budget(r, slot, c), reserved);
    if (available > 0) result[c] = available;
  }
  return result;
}

function put(weights: RangeWeights, combo: string, value: number) {
  if (value > 0) weights[combo] = value;
  else delete weights[combo];
}

export function editSlot(
  r: Ranges,
  slot: Slot,
  desired: RangeWeights,
  redistribute = false,
): Ranges {
  const other = sibling[slot];
  const limit = capacity(r, slot, redistribute);
  const next = { ...r, [slot]: {} };
  if (redistribute && other) next[other] = { ...r[other] };
  for (const [c, weight] of Object.entries(desired)) {
    if (!Object.hasOwn(handByCombo, c) || !Number.isFinite(weight))
      throw Error("组合或权重无效");
    const value = Math.min(weight, limit[c] ?? 0);
    put(next[slot], c, value);
    if (redistribute && other) {
      const total = budget(r, slot, c);
      if ((r[other][c] ?? 0) + value > total)
        put(next[other], c, remainder(total, value));
    }
  }

  // Preserve absolute reaches when there is still room. At a binding BTN
  // budget, preserve the split, computing the smaller share directly.
  if (slot === "open") {
    next.defend = { ...r.defend };
    next.four = { ...r.four };
    for (const c of allCombos) {
      const call = r.defend[c] ?? 0,
        raise = r.four[c] ?? 0;
      const available = next.open[c] ?? 0;
      if (call + raise <= available) continue;
      const small = available * (Math.min(call, raise) / (call + raise));
      const large = remainder(available, small);
      put(next.defend, c, call < raise ? small : large);
      put(next.four, c, call < raise ? large : small);
    }
  }
  if (slot === "three" || (slot === "call" && redistribute)) {
    next.last = { ...r.last };
    for (const [c, value] of Object.entries(r.last)) {
      const available = next.three[c] ?? 0;
      if (value > available) put(next.last, c, available);
    }
  }
  return next;
}

// Synthetic, editable examples. Leave part of the strongest hands in the
// calling ranges, including the hands used for polar raises.
export function initialRanges(): Ranges {
  function example(shape: "linear" | "polar", coverage: number, share = 1) {
    const weights = generateRange(shape, coverage, {});
    for (const c in weights) weights[c] *= share;
    return weights;
  }
  let r: Ranges = {
    open: example("linear", 75),
    call: {},
    three: example("polar", 20, 0.8),
    defend: {},
    four: {},
    last: {},
  };
  r = editSlot(r, "call", example("linear", 68));
  r = editSlot(r, "four", example("polar", 9, 0.75));
  r = editSlot(r, "defend", example("linear", 37));
  return editSlot(r, "last", example("linear", 9, 0.6));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readWeights(value: unknown): RangeWeights {
  if (!isRecord(value)) throw Error("范围格式无效");
  const result: RangeWeights = {};
  for (const [c, weight] of Object.entries(value)) {
    if (
      !Object.hasOwn(handByCombo, c) ||
      typeof weight !== "number" ||
      !Number.isFinite(weight) ||
      weight < 0 ||
      weight > full
    )
      throw Error("组合或权重无效");
    result[c] = weight;
  }
  return result;
}

export function validateRanges(input: unknown): Ranges {
  if (!isRecord(input) || Object.keys(input).length !== 6)
    throw Error("行动范围格式无效");
  const r = {
    open: readWeights(input.open),
    call: readWeights(input.call),
    three: readWeights(input.three),
    defend: readWeights(input.defend),
    four: readWeights(input.four),
    last: readWeights(input.last),
  };
  for (const c of allCombos) {
    if (
      (r.call[c] ?? 0) + (r.three[c] ?? 0) > full ||
      (r.defend[c] ?? 0) + (r.four[c] ?? 0) > (r.open[c] ?? 0) ||
      (r.last[c] ?? 0) > (r.three[c] ?? 0)
    )
      throw Error(`行动到达量超限：${c}`);
  }
  return r;
}

export function interpolate(
  anchors: RangeWeights[],
  coverage: number,
): RangeWeights {
  return prepareInterpolation(anchors)(coverage);
}

// Validate and sort immutable anchors once per edit, not once per pointer sample.
export function prepareInterpolation(anchors: RangeWeights[]) {
  if (!anchors.length) throw Error("缺少锚点或覆盖率无效");
  // Two generated ranges at the same target can accumulate slightly
  // different floating-point sums. Give the first such anchor precedence.
  const near = (a: number, b: number) =>
    Math.abs(a - b) <= 64 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
  const points: [number, RangeWeights][] = [];
  for (const anchor of anchors) {
    const weights = readWeights(anchor);
    const x = (weightedCombos(weights) / allCombos.length) * 100;
    if (!points.some(([y]) => near(x, y))) points.push([x, weights]);
  }
  points.sort(([a], [b]) => a - b);
  return (coverage: number): RangeWeights => {
    if (!Number.isFinite(coverage)) throw Error("缺少锚点或覆盖率无效");
    const i = points.findIndex(([x]) => x >= coverage || near(x, coverage));
    if (i < 0) return points[points.length - 1][1];
    const [hi, right] = points[i];
    if (i === 0 || near(hi, coverage)) return right;
    const [lo, left] = points[i - 1];
    const t = (coverage - lo) / (hi - lo);
    const result: RangeWeights = {};
    for (const c of allCombos) {
      const value = (left[c] ?? 0) * (1 - t) + (right[c] ?? 0) * t;
      if (value > 0) result[c] = Math.min(full, value);
    }
    return result;
  };
}

export function handoff(
  r: Ranges,
  end: "call" | "defend" | "last",
  size: Sizing,
  context: PreflopTableContext = makePreflopContext("hu"),
): { oop: RangeWeights; ip: RangeWeights; pot: number; stack: number } {
  // All sizes are raise-to, including posted blinds. Check the chosen path
  // in integer centibb so the minimum legal raise survives decimal input.
  const stack = centibb(String(size.stack));
  const open = centibb(String(size.open));
  if (open < 200) throw Error("开池至少 2 bb");
  let paid = open;
  if (end !== "call") {
    const three = centibb(String(size.three));
    if (three < 2 * open - 100)
      throw Error(`3Bet 至少 ${(2 * open - 100) / 100} bb`);
    paid = three;
    if (end === "last") {
      const four = centibb(String(size.four));
      if (four < 2 * three - open)
        throw Error(`4Bet 至少 ${(2 * three - open) / 100} bb`);
      paid = four;
    }
  }
  if (paid >= stack) throw Error("跟注后须留有翻后有效后手");
  const pot = paid * 2 + foldedBlinds(context) * 100;
  if (pot > 1_000_000 || stack - paid > 1_000_000)
    throw Error("翻后底池或后手超过 10000 bb");

  const ranges = validateRanges(r);
  const responderRange = end === "defend" ? ranges.three : ranges[end];
  const openerRange =
    end === "call"
      ? ranges.open
      : end === "defend"
        ? ranges.defend
        : ranges.four;
  const { oop: first } = preflopSeatRoles(context);
  const [opener, responder] = context.seats;
  const opens = Object.keys(openerRange).filter((c) => openerRange[c] > 0);
  const replies = Object.keys(responderRange).filter(
    (c) => responderRange[c] > 0,
  );
  if (!opens.length || !replies.length)
    throw Error(`${!opens.length ? opener : responder} 到达范围为空`);
  if (
    !opens.some((a) =>
      replies.some(
        (b) => !b.includes(a.slice(0, 2)) && !b.includes(a.slice(2)),
      ),
    )
  )
    throw Error("双方没有相容手牌");
  return {
    oop: first === opener ? openerRange : responderRange,
    ip: first === opener ? responderRange : openerRange,
    pot: pot / 100,
    stack: (stack - paid) / 100,
  };
}
