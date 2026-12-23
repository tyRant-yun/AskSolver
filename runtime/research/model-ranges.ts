import type { Spot } from "../../contracts/research-solve.ts";
import {
  generateRange,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model.ts";
import { rangeText } from "../../src/modules/analysis/range-text.ts";
import {
  capacity,
  validateRanges,
  type Ranges,
} from "../../src/modules/analysis/studio-line.ts";
import { allCombos } from "../../src/modules/study/domain.ts";
import { buildLine } from "./line.ts";

const total = allCombos.length;

function linear(top: number, mix: number) {
  const weights = generateRange("linear", top, {});
  for (const combo of Object.keys(weights)) weights[combo] *= mix / 100;
  return weights;
}

function threeBet(
  r: Extract<Spot["ranges"], { kind: "threeBet" | "threeBetBands" }>,
) {
  if (r.fourBetTopPct > r.openPct)
    throw Error("4bet 的候选范围不能超过开池范围");
  const line: Ranges = {
    open: linear(r.openPct, 100),
    three: linear(r.threeBetTopPct, r.threeBetMixPct),
    four: linear(r.fourBetTopPct, r.fourBetMixPct),
    call: {},
    defend: {},
    last: {},
  };
  // Studio's "defend" is the opener's call of a 3bet. Its per-combo
  // capacity includes the original open reach and excludes the 4bet share.
  const open = weightedCombos(line.open);
  const available = capacity(line, "defend");
  const remaining = weightedCombos(available);
  if (r.kind === "threeBetBands") {
    if (r.fourBetTopPct > r.continueTopPct || r.continueTopPct > r.openPct)
      throw Error("需要 4bet 候选带 ≤ 总继续带 ≤ 开池带");
    // Absolute percentiles share the same ranking. Subtract by combo even
    // when both boundaries cut across the same mixed hand class.
    line.defend = capacity(
      { ...line, open: linear(r.continueTopPct, 100) },
      "defend",
    );
    if (!weightedCombos(line.defend) || !weightedCombos(line.three))
      throw Error("跟注和 3bet 都需要正权重");
  } else {
    const target = (r.callBasis === "open" ? open : total) * (r.callPct / 100);
    if (!open || !target || !remaining || !weightedCombos(line.three))
      throw Error("开池、3bet 和扣除 4bet 后的跟注范围都必须有正权重");
    // Summing mixed weights can differ by a few ULPs at exact exhaustion.
    const fraction = target / remaining;
    if (fraction > 1 + 1e-12)
      throw Error(
        "跟注量超过开池扣除 4bet 后的可用组合量，请检查跟注比例和分母",
      );
    line.defend = generateRange(
      "band",
      fraction >= 1 ? 100 : fraction * 100,
      available,
    );
  }
  const { three, defend, four } = validateRanges(line);
  // Sum the actual residual per hand to avoid a negative fold count when
  // the two range dictionaries accumulate their totals in different orders.
  const fold =
    Object.entries(available).reduce(
      (sum, [combo, weight]) => sum + (weight - (defend[combo] ?? 0)),
      0,
    ) / 10000;
  const action = (mass: number, fromOpen = false) => ({
    weightedCombos: mass,
    allPct: (mass / total) * 100,
    openPct: fromOpen ? (mass / open) * 100 : null,
  });
  return {
    oop: rangeText(three),
    ip: rangeText(defend),
    actions: {
      open: action(open),
      threeBet: action(weightedCombos(three)),
      fourBet: action(weightedCombos(four), true),
      call: action(weightedCombos(defend), true),
      fold: action(fold, true),
    },
  };
}

export function modelRanges(ranges: Spot["ranges"]) {
  if (ranges.kind === "threeBet" || ranges.kind === "threeBetBands")
    return { ...threeBet(ranges), line: null };
  if (ranges.kind === "explicit")
    return { oop: ranges.oop, ip: ranges.ip, actions: null, line: null };
  const oop = buildLine(ranges.oop);
  const ip = buildLine(ranges.ip);
  return { oop: oop.text, ip: ip.text, actions: null, line: { oop, ip } };
}
