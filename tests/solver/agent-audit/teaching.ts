import assert from "node:assert/strict";
import type { PublicAudit } from "./numeric.ts";
import {
  facing,
  joint,
  near,
  showdownRank,
  sum,
  type Game,
  type Decision,
} from "./river-math.ts";

function reached(d: Decision, combo: string) {
  const r = d.rows.find((r) => r.combo === combo);
  assert.ok(
    r &&
      r.jointMass > 0 &&
      r.strategy &&
      r.actionEv &&
      r.eq != null &&
      r.ev != null,
  );
  return {
    ...r,
    strategy: r.strategy,
    actionEv: r.actionEv,
    eq: r.eq,
    ev: r.ev,
  };
}

// Keep the initial IP denominator. The archived flop root chart itself
// describes OOP and cannot supply IP's prior probability for this hand.
export function sourceArrival(a: PublicAudit, source: Game, combo = "7d7h") {
  assert.deepEqual(source.board, a.A.root.board);
  const prior = joint(source, 1);
  const initial = prior.find((r) => r.combo === combo);
  assert.ok(initial?.jointMass);
  const current = reached(a.A.ip, combo);
  const initialTotal = sum(prior.map((r) => r.jointMass));
  near(initialTotal, a.A.root.total);
  const priorHand = initial.jointMass / initialTotal;
  const lineGivenHand = current.jointMass / initial.jointMass / (45 * 44);
  const handAndLine = priorHand * lineGivenHand;
  near(handAndLine / a.A.sourceLineReach, current.share, 1e-12);
  return {
    combo,
    priorHand,
    lineGivenHand,
    handAndLine,
    line: a.A.sourceLineReach,
    handGivenLine: current.share,
    foldGivenHandAndLine: current.strategy[0],
  };
}

// Conditioning on a bet changes the opponent population. The final two
// decisions here are IP check / half-pot, then OOP fold / call. Preserve
// card removal even inside the opponent's calling distribution.
export function riverBreakdown(
  a: PublicAudit,
  tag: "Q" | "M" | "G",
  combo = "TcQd",
) {
  const { ip, oop } = a[tag],
    hero = reached(ip, combo);
  assert.ok(hero.strategy[1] > 0);
  const score = showdownRank(ip.board, combo);
  const held = new Set(combo.match(/../g));
  let mass = 0,
    fold = 0,
    call = 0,
    foldScore = 0,
    callScore = 0;
  for (const opponent of oop.rows) {
    if (
      !opponent.reach ||
      opponent.blocked ||
      opponent.combo.match(/../g)!.some((card) => held.has(card))
    )
      continue;
    assert.ok(opponent.strategy && opponent.strategy.length === 2);
    const villain = showdownRank(oop.board, opponent.combo);
    const eq = score === villain ? 0.5 : score > villain ? 1 : 0;
    const folds = opponent.reach * opponent.strategy[0],
      calls = opponent.reach * opponent.strategy[1];
    fold += folds;
    call += calls;
    mass += opponent.reach;
    foldScore += folds * eq;
    callScore += calls * eq;
  }
  near(mass, hero.opponentMass);
  near(fold + call, mass);
  near((foldScore + callScore) / mass, hero.eq);
  const checkBb = 2 * hero.eq,
    fromFoldsBb = (2 * fold) / mass,
    fromCallsBb = (4 * callScore - call) / mass;
  const betBb = fromFoldsBb + fromCallsBb;
  near(checkBb, hero.actionEv[0]);
  near(betBb, hero.actionEv[1]);
  return {
    combo,
    compatibleMass: mass,
    equity: hero.eq,
    fold: fold / mass,
    call: call / mass,
    equityVsFolders: fold ? foldScore / fold : null,
    equityVsCallers: call ? callScore / call : null,
    fromFoldsBb,
    fromCallsBb,
    checkBb,
    betBb,
    betMinusCheckBb: betBb - checkBb,
  };
}

export function teachingFacts(a: PublicAudit) {
  const pair = reached(a.A.root, "7d7h"),
    suit = reached(a.A.root, "7h7s");
  const call = reached(a.B.ip, "7d7h"),
    price = facing(2250, 1688, 8900, 8900);
  const callBb = (call.eq * price.afterCall) / 100 - price.call / 100;
  near(callBb, call.actionEv[1]);
  const before = reached(a.Q.ip, "TcQd");
  const change = (tag: "M" | "G") => {
    const now = reached(a[tag].ip, before.combo);
    near(before.share, now.share);
    near(a[tag].ip.total, a.Q.ip.total);
    const handPp = 100 * (now.strategy[0] - before.strategy[0]);
    const allPp = 100 * (a[tag].ip.frequencies[0] - a.Q.ip.frequencies[0]);
    const handContributionPp = before.share * handPp;
    const othersPp = a[tag].ip.rows.reduce((acc, row, i) => {
      const prev = a.Q.ip.rows[i];
      assert.equal(row.combo, prev.combo);
      near(row.share, prev.share);
      if (!row.share || row.combo === before.combo) return acc;
      return acc + 100 * row.share * (row.strategy![0] - prev.strategy![0]);
    }, 0);
    near(handContributionPp + othersPp, allPp);
    return { share: before.share, handPp, handContributionPp, othersPp, allPp };
  };
  return {
    pair: {
      largeMinusSmallBb: pair.actionEv[2] - pair.actionEv[1],
      largeMinusMixBb: pair.actionEv[2] - pair.ev,
      largeMinusSmallPp: 100 * (pair.strategy[2] - pair.strategy[1]),
      suitCheckDeltaPp: 100 * (suit.strategy[0] - pair.strategy[0]),
    },
    call: {
      eq: call.eq,
      breakEvenEq: price.odds,
      callBb,
      callFrequency: call.strategy[1],
      raiseBb: call.actionEv[2],
    },
    river: riverBreakdown(a, "Q"),
    manual: change("M"),
    aggregate: change("G"),
    siblings: {
      referenceDeltaPp: 100 * (a.C.target.onReference - a.B.target.onReference),
      ownDeltaPp: 100 * (a.C.target.achieved - a.B.target.achieved),
    },
  };
}
