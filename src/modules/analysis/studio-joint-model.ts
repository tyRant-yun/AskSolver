/** Conditional composition, never recommended frequencies. See
 * docs/design/range-studio-joint-model.md for sources and held-out errors. */
import { orderedHandClasses } from "./range-builder-model.ts";
import {
  handMorphology,
  type HandCurve,
  type RangeModelContext,
} from "./range-studio-calibration.ts";
import type { HandActivation, ReactionShape } from "./range-studio-profile.ts";

import { curveLog } from "./studio-curve-math.ts";
export const jointModelVersion = "six-max-joint/1";

// Each row contains fitted coefficients, in feature order below. Separate
// intercepts are solved from the user's requested masses at application time.
const trained = {
  "facing-open": {
    continue: [
      2.29601, -3.79885, 5.13078, 3.37663, 3.87129, 7.69421, 2.65361, 1.75489,
      4.84313, -1.26294, 0.35739, 0.4773, 1.32896, -1.59231, -1.11818, 0.45638,
      0.18174, -0.97064, 0.39968,
    ],
    raise: [
      5.56522, -1.22315, -0.71081, 0.12868, 1.00426, 1.98129, 1.32615, 0.11056,
      1.1835, -0.12101, 1.83185, -0.06705, 2.2923, 0.11271, 2.30362, 4.71975,
      -2.23961, -1.23928, 0.75911,
    ],
  },
  "facing-three-bet": {
    continue: [
      10.31144, -2.46595, -0.44409, 1.27099, 5.34537, 3.96423, 1.05468, 1.39277,
      -0.97152, 1.0372, -0.87274, -0.06807, 1.21455, 1.70044, -2.27183, 0.12862,
      -0.88331, -0.32984, 0.09574,
    ],
    raise: [
      4.59761, 1.60193, 1.39013, 1.97408, -0.85868, 1.48592, 2.63137, 2.61342,
      -0.74518, -0.22432, -0.2057, -0.08123, 3.11807, -3.38316, 3.19385,
      7.74565, -1.88971, 1.74182, 3.20057,
    ],
  },
};

function features(label: string, rank: number, legacyCurves = false) {
  const m = handMorphology(label, legacyCurves),
    hi = Math.round(m.high * 12),
    lo = Math.round(m.low * 12);
  // Number of QQ+, AK combos removed from a 34-combo proxy for the
  // opponent's strongest responses. Count the same combo only once.
  const blockedBy = (card: string) =>
    "AK".includes(card) ? 7 : card === "Q" ? 3 : 0;
  const both = Number(["AA", "KK", "QQ", "AKs", "AKo"].includes(label));
  const blocker = (blockedBy(label[0]) + blockedBy(label[1]) - both) / 13;
  const connector = m.pair ? 0 : Math.max(0, 4 - (hi - lo)) / 3;
  const wheel = hi === 12 && lo <= 3 ? (lo + 1) / 4 : 0;
  const vector = [
    -(legacyCurves ? Math.log : curveLog)(0.035 + rank / 169),
    m.high,
    m.low,
    m.suited,
    m.pair,
    m.pairRank,
    m.pairRank ** 2,
    m.ace,
    blocker,
    wheel,
    m.suited * wheel,
    Number(!m.pair && lo >= 8),
    connector,
    m.suited * connector,
    m.midCall,
    m.valuePeak,
    m.ace * m.suited,
    Number(label[0] === "K") * m.suited,
    legacyCurves
      ? m.pairRank ** 4
      : m.pairRank * m.pairRank * (m.pairRank * m.pairRank),
  ];
  const polar =
    m.wheelAce * 0.9 +
    m.suitedLowKing * 0.4 +
    m.suitedConnection * 0.65 -
    m.midCall * 0.8;
  return { label, vector, polar };
}
const hands = orderedHandClasses.map((hand, i) => features(hand.label, i));
const legacyHands = orderedHandClasses.map((hand, i) =>
  features(hand.label, i, true),
);
const dot = (x: number[], coefs: number[]) =>
  x.reduce((sum, v, i) => sum + v * coefs[i], 0);

/** The open and response menus are distinct even on the same table.
 * No interpolation across unknown sizes, other depths, rake or ante. */
export function jointStage(c: RangeModelContext) {
  if (
    c.table !== "6max" ||
    c.stackBb !== 100 ||
    c.anteBb !== 0 ||
    c.rakeModel !== "none" ||
    !c.responder ||
    c.stage === "open"
  )
    return;
  const sb = c.opener === "SB",
    blind = c.responder === "BB" || c.responder === "SB";
  // Cross-model agreement improved for late-position opens versus the blinds.
  // Earlier opens and in-position cold responses retain the original profiles.
  if (!blind || !["CO", "BTN", "SB"].includes(c.opener)) return;
  if (c.openToBb !== (sb ? 3 : 2.5)) return;
  const three = c.stage === "facing-open" ? c.offeredRaiseToBb : c.threeBetToBb;
  const menus = sb
    ? [
        [9, 20.7],
        [9, 23.5],
      ]
    : [
        [10, 23],
        [11.5, 25.5],
      ];
  if (
    menus.some(
      ([r, f]) =>
        r === three && (c.stage === "facing-open" || f === c.offeredRaiseToBb),
    )
  )
    return c.stage;
}

export function jointCurves(
  stage: keyof typeof trained,
  shape: ReactionShape,
  linear: readonly (HandActivation & { hand: { label: string } })[],
  legacyCurves = false,
) {
  const model = trained[stage];
  const onward: Record<string, HandCurve> = {},
    response: Record<string, HandCurve> = {};
  (legacyCurves ? legacyHands : hands).forEach(
    ({ label, vector, polar }, i) => {
      const seed = linear[i];
      if (seed.hand.label !== label) throw Error("range-model-hand");
      const prior = -(seed.onset + seed.width * 0.5) / 1.65;
      onward[label] = {
        score: 0.75 * 1.8 * dot(vector, model.continue) + 0.25 * prior,
        width: 1,
      };
      response[label] = {
        score:
          1.6 * dot(vector, model.raise) +
          (shape === "polar" ? 2.2 * polar : 0),
        width: 1,
      };
    },
  );
  return { onward, response };
}
