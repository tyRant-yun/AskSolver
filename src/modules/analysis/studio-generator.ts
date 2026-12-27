import { z } from "zod";
import type { RangeWeights } from "../study/domain.ts";
import { orderedHandClasses } from "./range-builder-model.ts";
import {
  handMorphology,
  type HandCurve,
  type RangeModelContext,
} from "./range-studio-calibration.ts";
import {
  foldedBlinds,
  preflopSeatRoles,
  type PreflopTableContext,
} from "./preflop-table-context.ts";
import { blindCbb } from "./studio-scenario.ts";
import {
  priceResponse,
  responseTerms,
  type ResponsePrice,
} from "./studio-response-price.ts";
import type { DecisionTargets } from "./studio-decision-locks.ts";
import type { StudioProfilePreferences } from "./studio-profile-settings.ts";
import type { ProfileContext } from "./range-studio-profile.ts";

import {curveLog} from "./studio-curve-math.ts";
export const generatorVersion = "studio-generator/1";
export const curveRanks = [0, 3, 8, 15, 25, 40, 65, 100];
const pct = z.number().min(0).max(100);
export const generatorSchema = z.strictObject({
  version: z.literal(1),
  style: z.enum(["linear", "polar", "merged", "curve"]),
  opponent: z.enum(["neutral", "caller", "overfold"]),
  mix: pct,
  polarization: pct,
  blockers: pct,
  speculative: pct,
  position: pct,
  risk: pct,
  knots: z.array(pct).length(curveRanks.length),
});
export type Generator = z.infer<typeof generatorSchema>;
export const nodeStyleSchema = z.strictObject({
  shape: z.enum(["linear", "polar"]),
  slowplay: pct,
  generator: generatorSchema.optional(),
});
export type NodeStyle = z.infer<typeof nodeStyleSchema>;
export const lineStylesSchema = z.strictObject({
  call: nodeStyleSchema.optional(),
  defend: nodeStyleSchema.optional(),
  last: nodeStyleSchema.optional(),
});
export function defaultGenerator(style: Generator["style"]): Generator {
  return {
    version: 1,
    style,
    mix: style === "polar" ? 65 : style === "merged" ? 55 : 38,
    polarization: 45,
    blockers: 60,
    speculative: 55,
    position: 50,
    risk: 50,
    opponent: "neutral",
    knots: [95, 80, 25, 15, 45, 50, 10, 5],
  };
}

// Percentile is a physical-combo coordinate in the full deck. Never renumber
// the hands after a lock, a fractional parent or a board filter.
let consumed = 0;
export const strengthBands = orderedHandClasses.map((hand) => {
  const percentile = (100 * (consumed + hand.combos.length / 2)) / 1326;
  consumed += hand.combos.length;
  const { label } = hand;
  const m = handMorphology(label);
  const removed = (r: string) =>
    r === "K" || r === "A" ? 7 : r === "Q" ? 3 : 0;
  const both = Number(["AA", "KK", "QQ", "AKo", "AKs"].includes(label));
  const blocked = (removed(label[0]) + removed(label[1]) - both) / 13;
  return { hand, percentile, m, blocked };
});

export function priceForNode(
  c: RangeModelContext,
  ctx: ProfileContext,
): ResponsePrice {
  const seats: PreflopTableContext = {
    version: 1,
    line: "manual",
    table: c.table,
    seats: ctx.pair ?? ["BTN/SB", "BB"],
  };
  const facingOpen = c.stage === "facing-open";
  const actor = seats.seats[facingOpen ? 1 : 0];
  const cbb = (x: number) => Math.round(x * 100);
  const invested = facingOpen ? blindCbb(actor) : cbb(c.openToBb);
  const callTo = cbb(facingOpen ? c.openToBb : c.threeBetToBb!);
  return {
    invested,
    callTo,
    minimum: 2 * callTo - (facingOpen ? 100 : invested),
    raiseTo:
      c.offeredRaiseToBb === undefined ? undefined : cbb(c.offeredRaiseToBb),
    dead:
      100 * foldedBlinds(seats) +
      (ctx.coldCaller ? cbb(c.openToBb) - blindCbb(ctx.coldCaller) : 0),
    stack: cbb(c.stackBb),
    oop: preflopSeatRoles(seats).oop === actor,
  };
}

// The drawn line is a propensity conditional on continuing. The common
// mass intercept and slowplay limits still apply, as shown by the live mix.
export function curveAt(knots: number[], p: number) {
  const hi = curveRanks.findIndex((x) => x >= p);
  if (hi < 0) return knots.at(-1)!;
  if (!hi) return knots[0];
  const lo = hi - 1,
    u = (p - curveRanks[lo]) / (curveRanks[hi] - curveRanks[lo]);
  return knots[lo] * (1 - u) + knots[hi] * u;
}

export function generatorCurves(price: ResponsePrice, settings: Generator) {
  const checked = generatorSchema.safeParse(settings);
  if (!checked.success) throw Error("range-generator-invalid");
  const g = checked.data;
  const { implied, odds, risk, oop } = responseTerms(price);
  const mix = g.mix / 100;
  const postflop = ((oop ? -1 : 1) * g.position) / 100;
  const room = (0.4 + 0.6 * implied) * (1 - odds) * (1 + 0.5 * postflop);
  const exposure = (0.45 + g.risk / 100) * (1 - 0.75 * risk);
  const caller = g.opponent === "caller",
    folds = g.opponent === "overfold";
  const polar = g.style === "polar" ? g.polarization / 100 : 0;
  const onward: Record<string, HandCurve> = {},
    response: Record<string, HandCurve> = {};
  for (const {
    hand: { label },
    percentile: p,
    m,
    blocked,
  } of strengthBands) {
    const width = 0.12 + 2.2 * mix;
    if (g.style === "linear") {
      onward[label] = response[label] = { score: -p, width };
      continue;
    }
    const playable =
      ((3 * m.suited + 6 * m.suitedConnection + 2 * m.pair) * g.speculative) /
      100;
    const blocker =
      ((8 * blocked + 10 * m.wheelAce + 4 * m.suitedLowKing) * g.blockers) /
      100;
    // Give blocker candidates a chance to reach the decision while pricing
    // the option of calling. The scale is heuristic percentile points, not EV.
    const light = exposure * (0.45 * playable + blocker);
    const value =
      m.midCall + 0.5 * m.suited * m.high * m.low + 0.3 * m.pairRank;
    const pressure =
      (polar + (g.style === "merged" ? 0.12 : 0)) *
        (caller ? 0.4 : folds ? 1.5 : 1) +
      (folds ? 0.9 : 0);
    const merge = g.style === "merged" ? 1 : 0;
    onward[label] = {
      score:
        -p +
        playable * room +
        (g.style === "curve" ? 0 : pressure * light * 0.45),
      width,
    };
    if (g.style === "curve") {
      const y = curveAt(g.knots, p) / 100;
      response[label] = {
        score: curveLog((y + 0.00001) / (1 - y + 0.00001)),
        width: 0.3 + mix * 1.85,
      };
    } else {
      const attack =
        pressure * (1.6 * light - 4 * value) + merge * (caller ? 6 : 3) * value;
      response[label] = {
        score:
          -p +
          attack +
          (caller ? 2 * value : 0) -
          polar * playable * room * 0.45 +
          6 * m.valuePeak,
        width,
      };
    }
  }
  return { onward, response };
}

export function generatorDecision(
  parent: RangeWeights,
  price: ResponsePrice,
  targets: DecisionTargets,
  preferences: StudioProfilePreferences,
) {
  if (
    [
      targets.call.overrides,
      targets.raise.overrides,
      preferences.reactionOverrides,
    ].some((o) => Object.keys(o ?? {}).length)
  )
    throw Error("range-generator-overrides");
  const curves = generatorCurves(price, preferences.generator!);
  const split = priceResponse(parent, price, targets, preferences, curves);
  return { ...split, method: generatorVersion as typeof generatorVersion };
}
