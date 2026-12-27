import {
  type PublicObservation,
  publicPolicyFacts,
} from "../../engines/policy-core/live.ts";
import {
  practicalCombo,
  practicalEquity,
  practicalFrequencies,
  practicalMenu,
} from "../../engines/policy-core/practical.ts";
import type { GameAction } from "../../src/modules/play/domain.ts";
import type {
  PracticeMethod,
  PracticeSearch,
  PracticeOpponent,
  PracticeSession,
  PracticeTuning,
} from "../../src/modules/play/practice.ts";
import { hash } from "../store.ts";
import { publicBeliefs, type PublicSpot } from "./practice-belief.ts";
import {
  legalPracticeAction,
  practiceProfileHash,
  profile,
} from "./practice-opponent.ts";
import { riverPolicy, riverBudget } from "./practice-river.ts";
import { solveRiverJam, sweepBudget, sweepRounds } from "./practice-sweep.ts";

import { solveRiverMenu } from "./practice-menu.ts";
import {
  matchesRiverMenu,
  menuBudget,
  menuReceipt,
  riverGame,
} from "../../src/modules/play/river-menu.ts";
import { solveRiverRaises } from "./practice-raises.ts";
import {
  raiseBudget,
  riverTargets,
  raiseRounds,
} from "../../src/modules/play/river-targets.ts";

export const currentPracticeHash = (
  opponent: PracticeOpponent,
  tuning?: PracticeTuning,
  experiment?: PracticeSession["experiment"],
) =>
  hash({
    ...(opponent === "balanced" && tuning?.kind === "balanced" && tuning.search
      ? tuning.menu
        ? { version: "practice-policy/5", menuBudget }
        : tuning.raises
          ? { version: "practice-policy/4", sweepBudget, raiseBudget }
          : { version: "practice-policy/3", sweepBudget }
      : { version: "practice-policy/2" }),
    baseline: practiceProfileHash,
    opponent,
    riverBudget,
    tuning: tuning ?? null,
    ...(experiment ? { experiment } : {}),
  });

export function verifyOpponent(p: PracticeSession) {
  const legacy = p.profileHash === practiceProfileHash;
  if (
    legacy
      ? !!p.tuning ||
        !!p.experiment ||
        !["policy", "balanced", "tight", "aggressive"].includes(p.opponent)
      : p.profileHash !==
        currentPracticeHash(p.opponent, p.tuning, p.experiment)
  )
    throw Error("练习对手版本或设置不匹配，请核对原记录");
  return legacy;
}

function point(actions: GameAction[], kind: GameAction["kind"]) {
  if (!actions.some((a) => a.kind === kind)) throw Error("缺少练习动作");
  return actions.map((a) => Number(a.kind === kind));
}

function blend(base: number[], target: number[], mix: number) {
  return base.map((p, i) => p * (1 - mix) + target[i] * mix);
}

function riverStart(s: PublicObservation, spot: PublicSpot) {
  const stacks = s.stacks.map((v, i) => v + s.bets[i]);
  const pot = s.pot - s.bets[0] - s.bets[1];
  const start = publicPolicyFacts({
    ...s,
    actor: 0,
    pot,
    stacks,
    bets: [0, 0],
    history: s.history.filter((e) => e.street < 3),
    legal: [
      { kind: "check" },
      {
        kind: "raise",
        min: Math.min(spot.minBetCbb, stacks[0]),
        max: stacks[0],
      },
    ],
  });
  return start;
}

// Replay the street's public prefix in a single strategy. A different
// raise-to or a different available menu is always a new, local estimate.
function riverContinuation(
  s: PublicObservation,
  spot: PublicSpot,
  actions: GameAction[],
  fraction: number,
) {
  const prefix = s.history.filter((e) => e.street === 3);
  if (!prefix.length) return undefined;
  const start = riverStart(s, spot),
    { stacks, pot } = start;
  const opening: GameAction[] = [
    { actor: 0, kind: "check" },
    {
      actor: 0,
      kind: "raise",
      amount: Math.min(
        stacks[0],
        Math.max(
          spot.minBetCbb,
          Math.min(stacks[1], Math.round(pot * fraction)),
        ),
      ),
    },
  ];
  return riverPolicy(
    start,
    publicBeliefs(spot, start),
    opening,
    fraction,
    spot.minBetCbb,
    { prefix, menu: actions },
  );
}

function decisionMenu(s: PublicObservation, spot: PublicSpot) {
  const params = {
    ...profile,
    betPotFractions: spot.betPotFractions ?? profile.betPotFractions,
  };
  const menu = practicalMenu(s, params);
  const actions: GameAction[] = menu.map((a) => ({
    actor: s.actor,
    kind: a.kind,
    ...(a.kind === "raise" ? { amount: a.amount } : {}),
  }));
  if (actions.some((a) => !legalPracticeAction(s, a)))
    throw Error("对手动作不是当前合法金额");
  return { params, menu, actions };
}

type Decision = ReturnType<typeof decisionDistribution> & {
  search?: PracticeSearch;
};

// Match both the public prefix and the precise menu. In particular the full
// announced bet can exceed the amount actually contested on a short call.
function jamNode(
  s: PublicObservation,
  start: PublicObservation,
  spot: PublicSpot,
  fraction: number,
  actions: GameAction[],
) {
  const priceCbb = Math.min(...start.stacks);
  if (Math.max(spot.minBetCbb, Math.round(start.pot * fraction)) < priceCbb)
    return "deeper";
  const announced = (seat: number) =>
    Math.min(start.stacks[seat], Math.max(spot.minBetCbb, priceCbb));
  const prefix = s.history.filter((a) => a.street === 3);
  const checked = prefix[0]?.kind === "check";
  const bettor = checked ? 1 : 0;
  const facing = prefix.length > Number(checked);
  const wager = prefix.at(-1);
  if (
    s.dealerSeat !== 1 ||
    prefix.length > 1 + Number(checked) ||
    (checked && prefix[0].actor !== 0) ||
    s.actor !== (facing ? 1 - bettor : bettor) ||
    s.bets[1 - bettor] !== 0 ||
    s.bets[bettor] !== (facing ? wager?.amount : 0)
  )
    return "menu";
  if (
    facing &&
    (wager?.actor !== bettor ||
      wager.kind !== "raise" ||
      wager.amount !== announced(bettor))
  )
    return "price";
  if (
    actions.length !== 2 ||
    !actions.some((a) => a.kind === (facing ? "fold" : "check")) ||
    !actions.some((a) =>
      facing
        ? a.kind === "call"
        : a.kind === "raise" && a.amount === announced(bettor),
    )
  )
    return "menu";
  return { priceCbb, index: (facing ? 2 : 0) + Number(checked) };
}

function raiseNode(
  s: PublicObservation,
  start: PublicObservation,
  spot: PublicSpot,
  fraction: number,
  actions: GameAction[],
) {
  const [stack, other] = start.stacks;
  if (stack !== other) return "stacks";
  const targetsCbb = riverTargets(start.pot, stack, spot.minBetCbb, fraction);
  if (!targetsCbb) return "depth";
  const prefix = s.history.filter((a) => a.street === 3);
  let actor = 0,
    level = 0;
  const bets = [0, 0];
  for (const [i, event] of prefix.entries()) {
    if (event.actor !== actor) return "menu";
    if (event.kind === "raise") {
      if (event.amount !== targetsCbb[level]) return "price";
      bets[actor] = event.amount!;
      level++;
    } else if (i !== 0 || event.kind !== "check") return "menu";
    actor = 1 - actor;
  }
  const target = targetsCbb[level];
  const expected =
    level === 0
      ? ["check", "raise"]
      : target === undefined
        ? ["fold", "call"]
        : ["fold", "call", "raise"];
  const call = s.legal.find((a) => a.kind === "call");
  if (
    s.dealerSeat !== 1 ||
    actor !== s.actor ||
    bets.some((b, i) => s.bets[i] !== b) ||
    s.legal.length !== expected.length ||
    actions.length !== expected.length ||
    expected.some((kind) => !actions.some((a) => a.kind === kind)) ||
    actions.find((a) => a.kind === "raise")?.amount !== target ||
    (call?.amount !== undefined &&
      call.amount !== bets[1 - actor] - bets[actor])
  )
    return "menu";
  return { targetsCbb, level };
}

function riverPlan(
  raw: PublicObservation,
  spot: PublicSpot,
  tuning?: PracticeTuning,
) {
  const s = publicPolicyFacts(raw);
  const { params, actions } = decisionMenu(s, spot);
  const start = riverStart(s, spot);
  if (tuning?.kind === "balanced" && tuning.menu) {
    const fraction = params.betPotFractions[2];
    const game = riverGame(
      start.pot,
      start.stacks,
      spot.minBetCbb,
      fraction,
      tuning.menu,
      s.history.filter((e) => e.street === 3),
    );
    if (
      typeof game === "string" ||
      s.dealerSeat !== 1 ||
      !matchesRiverMenu(game, s.actor, s.bets, s.legal)
    ) {
      const reason = typeof game === "string" ? game : "menu";
      return { s, actions, search: { status: "v2", reason } as const };
    }
    const ranges = publicBeliefs(spot, start);
    const index = game.current;
    return {
      s,
      start,
      ranges,
      game,
      index,
      actions: game.nodes[index].actions,
      search: menuReceipt(
        game,
        fraction,
        Object.keys(ranges[0]).length + Object.keys(ranges[1]).length,
      ),
    };
  }
  const node = jamNode(s, start, spot, params.betPotFractions[2], actions);

  if (node === "deeper" && tuning?.kind === "balanced" && tuning.raises) {
    const fraction = params.betPotFractions[2];
    const match = raiseNode(s, start, spot, fraction, actions);
    if (typeof match === "string")
      return { s, actions, search: { status: "v2", reason: match } as const };
    const ranges = publicBeliefs(spot, start);
    const rounds = raiseRounds(
      Object.keys(ranges[0]).length + Object.keys(ranges[1]).length,
      match.targetsCbb.length,
    );
    return {
      s,
      start,
      actions,
      ranges,
      index: match.level,
      search: {
        status: "raises" as const,
        targetsCbb: match.targetsCbb,
        fraction,
        rounds,
      },
    };
  }
  if (typeof node === "string")
    return { s, actions, search: { status: "v2", reason: node } as const };
  const ranges = publicBeliefs(spot, start);
  const rounds = sweepRounds(
    Object.keys(ranges[0]).length + Object.keys(ranges[1]).length,
  );
  return {
    s,
    start,
    actions,
    ranges,
    index: node.index,
    search: { status: "used" as const, priceCbb: node.priceCbb, rounds },
  };
}

// Imported metadata is never authority for which strategy actually applies.
// Reconstruct the public plan at this decision, without rerunning the search.
export function verifySearchReceipt(
  raw: PublicObservation,
  spot: PublicSpot,
  action: GameAction,
  record: PracticeSearch,
  tuning?: PracticeTuning,
) {
  const { actions, search } = riverPlan(raw, spot, tuning);
  if (
    raw.street !== 3 ||
    hash(record) !== hash(search) ||
    !actions.some(
      (a) =>
        a.actor === action.actor &&
        a.kind === action.kind &&
        a.amount === action.amount,
    )
  )
    throw Error("河牌搜索记录与实际局面、行动或预算不匹配");
}

export async function practiceDecision(
  raw: PublicObservation,
  own: readonly string[],
  spot: PublicSpot,
  style: Exclude<PracticeOpponent, "policy">,
  tuning?: PracticeTuning,
  signal?: AbortSignal,
): Promise<Decision> {
  if (
    style !== "balanced" ||
    tuning?.kind !== "balanced" ||
    !tuning.search ||
    raw.street !== 3
  )
    return decisionDistribution(raw, own, spot, style, tuning);
  const deadline =
    performance.now() + (tuning.menu ? menuBudget : sweepBudget).deadlineMs;
  const plan = riverPlan(raw, spot, tuning);
  if (!plan.ranges) {
    return {
      ...decisionDistribution(plan.s, own, spot, style),
      search: plan.search,
    };
  }
  const { ranges, start, index, actions, search } = plan;
  if (search.status === "menu") {
    if (!plan.game) throw Error("缺少公开河牌菜单");
    const { table } = await solveRiverMenu(
      start.board,
      ranges,
      plan.game,
      signal,
      deadline,
    );
    const frequencies = table(index).get(practicalCombo(own));
    if (!frequencies) throw Error("本席组合超出相容公开范围");
    return { actions, frequencies, method: "sweep", search };
  }
  if (search.status === "raises") {
    const { tables } = await solveRiverRaises(
      start.board,
      ranges,
      start.pot,
      search.targetsCbb,
      signal,
      deadline,
    );
    const row = tables[plan.s.actor][index].get(practicalCombo(own));
    if (!row) throw Error("本席组合超出相容公开范围");
    const frequencies = actions.map(
      (a) =>
        row[a.kind === "raise" ? row.length - 1 : a.kind === "call" ? 1 : 0],
    );
    return { actions, frequencies, method: "sweep", search };
  }
  const { tables } = await solveRiverJam(
    start.board,
    ranges,
    start.pot,
    search.priceCbb,
    signal,
    deadline,
  );
  const p = tables[index].get(practicalCombo(own));
  if (p === undefined) throw Error("本席组合超出相容公开范围");
  return {
    actions,
    frequencies: actions.map((a) =>
      a.kind === "call" || a.kind === "raise" ? p : 1 - p,
    ),
    method: "sweep",
    search,
  };
}

export function decisionDistribution(
  raw: PublicObservation,
  own: readonly string[],
  spot: PublicSpot,
  style: Exclude<PracticeOpponent, "policy">,
  tuning?: PracticeTuning,
) {
  const s = publicPolicyFacts(raw),
    combo = practicalCombo(own);
  const { params, menu, actions } = decisionMenu(s, spot);
  const canRaise = actions.some((a) => a.kind === "raise"),
    facing = actions.some((a) => a.kind === "call");
  const passive = facing ? "call" : "check";
  const result = (method: PracticeMethod, frequencies: number[]) => ({
    actions,
    frequencies,
    method,
  });
  if (style === "custom") {
    if (tuning?.kind !== "custom") throw Error("请设置自定义频率");
    const raise = canRaise
      ? (facing ? tuning.raisePct : tuning.betPct) / 100
      : 0;
    const fold = facing ? tuning.foldPct / 100 : 0;
    return result(
      "fixed",
      actions.map((a) =>
        a.kind === "fold"
          ? fold
          : a.kind === "raise"
            ? raise
            : Math.max(0, 1 - fold - raise),
      ),
    );
  }
  const ranges = publicBeliefs(spot, s);
  if (!(ranges[s.actor][combo] > 0)) throw Error("本席组合超出公开范围");
  const continuation = s.history.at(-1)?.street === 3;
  if (
    style === "balanced" &&
    s.street === 3 &&
    continuation &&
    Object.keys(ranges[0]).length * Object.keys(ranges[1]).length <=
      riverBudget.maxPairs
  ) {
    const full = riverContinuation(s, spot, actions, params.betPotFractions[2]);
    if (full) return result("river", full[combo]);
  }
  if (style === "balanced" && s.street === 3 && canRaise) {
    const policy = riverPolicy(
      s,
      ranges,
      actions,
      params.betPotFractions[2],
      spot.minBetCbb,
    );
    if (policy) return result(continuation ? "local" : "river", policy[combo]);
  }
  const estimate = practicalEquity(
    own,
    s.board,
    ranges[1 - s.actor],
    128,
    hash(["practice-equity/2", s, combo, ranges]),
  );
  const q = estimate.equity;
  const base = practicalFrequencies(s, params, menu, estimate);
  const bet = canRaise ? point(actions, "raise") : point(actions, passive);
  const wait = point(actions, passive);
  if (style === "balanced") {
    if (s.street === 3 && facing && !canRaise) {
      const call = Math.min(
        s.stacks[s.actor],
        s.bets[1 - s.actor] - s.bets[s.actor],
      );
      const excess = Math.max(0, s.bets[1 - s.actor] - s.bets[s.actor] - call);
      const advantage = q * (s.pot - excess + call) - call;
      const fold = point(actions, "fold");
      return result(
        "showdown",
        Math.abs(advantage) < 1e-8
          ? blend(fold, wait, 0.5)
          : advantage > 0
            ? wait
            : fold,
      );
    }
    return result("equity", base);
  }
  if (style === "tight") {
    const cautious = blend(base, wait, canRaise ? 0.38 : 0);
    return result(
      "style",
      facing
        ? blend(
            cautious,
            point(actions, "fold"),
            0.53 * Math.max(0, 1 - q / 0.86),
          )
        : cautious,
    );
  }
  if (style === "loose")
    return result("style", blend(base, wait, facing ? 0.66 : 0.38));
  if (style === "aggressive")
    return result(
      "style",
      blend(base, bet, canRaise ? (facing ? 0.27 : 0.43) : 0.12),
    );
  if (style === "pool") {
    // Training hypothesis, not a solved opponent model. Only transfer mass
    // away from weak bets to a legal passive action, preserving value betting.
    const cut = tuning?.kind === "pool" ? tuning.reductionPct / 100 : 0.6;
    const scale = s.street >= 2 && q < 0.35 ? cut : 0;
    const removed = base.reduce(
      (n, p, i) => n + (actions[i].kind === "raise" ? p * scale : 0),
      0,
    );
    return result(
      "style",
      base.map((p, i) =>
        actions[i].kind === "raise"
          ? p * (1 - scale)
          : p + (actions[i].kind === passive ? removed : 0),
      ),
    );
  }
  const focus =
    tuning?.kind === "teacher" ? tuning : { target: "pressure", street: 3 };
  if (s.street < focus.street) return result("drill", blend(base, wait, 0.72));
  if (
    s.street === focus.street &&
    canRaise &&
    (focus.target === "pressure" ? !facing : facing)
  )
    return result("drill", blend(base, bet, 0.6));
  return result("drill", base);
}
