import { randomBytes } from "node:crypto";
import {
  matchesRiverMenu,
  menuBudget,
  riverGame,
} from "../../src/modules/play/river-menu.ts";
import {
  practicalCards,
  practicalCombo,
} from "../../engines/policy-core/practical.ts";
import { minimumBetCbb } from "../../contracts/solver/game-spec.ts";
import { canonical, hash } from "../store.ts";
import {
  parseRangeSnapshot,
  practiceRangeSource,
} from "../../src/modules/analysis/studio-snapshot.ts";
import {
  practiceRoot,
  matchesOpponent,
  matchesMethod,
  practiceSession,
  type PracticeRoot,
  type PracticeSession,
  type PracticeStart,
  type PracticeView,
} from "../../src/modules/play/practice.ts";
import type {
  GameAction,
  BotDecisionRecord,
  RuleView,
} from "../../src/modules/play/domain.ts";
import type { RuleInput } from "./rules.ts";

export const splitCombo = (c: string) => [c.slice(0, 2), c.slice(2)];
const normalized = (c: string) => practicalCombo(splitCombo(c));
export function canonicalRange(input: Record<string, number>) {
  const entries = new Map<string, number>();
  for (const [raw, w] of Object.entries(input)) {
    const c = normalized(raw);
    if (entries.has(c)) throw Error("同一物理组合重复出现");
    entries.set(c, w);
  }
  return Object.fromEntries(
    [...entries]
      .filter(([, w]) => w > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}
export function normalizedRoot(raw: PracticeRoot): PracticeRoot {
  return normalizeParsedRoot(practiceRoot.parse(raw));
}

function normalizeParsedRoot(r: PracticeRoot): PracticeRoot {
  if (r.randomFlop && (r.study || r.board.length !== 3))
    throw Error("随机翻牌不适用于指定研究或转河牌局");
  if (r.rangeSnapshot) {
    const expected = snapshotSpot(
      r.rangeSnapshot,
      r.randomFlop ? "random" : r.board,
    );
    if (
      r.study ||
      r.potCbb !== expected.potCbb ||
      hash(r.stacksCbb) !== hash(expected.stacksCbb) ||
      r.ranges.some(
        (w, i) =>
          hash(canonicalRange(w)) !== hash(canonicalRange(expected.ranges[i])),
      )
    )
      throw Error("双席快照与开局的范围或筹码不一致");
  }
  if (!r.study && r.minBetCbb !== minimumBetCbb)
    throw Error("自定义局面最小下注与规则不符");
  return {
    ...r,
    ranges: [canonicalRange(r.ranges[0]), canonicalRange(r.ranges[1])],
  };
}

/** Distinct random streams for cards, position and decisions. Never hand a deal seed to a bot. */
export function draw(seed: string, domain: string, index: number) {
  return (
    Number.parseInt(
      hash(["practice-random/1", seed, domain, index]).slice(0, 13),
      16,
    ) /
    2 ** 52
  );
}
export function weightedIndex(weights: readonly number[], random: number) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (
    !(sum > 0) ||
    !Number.isFinite(sum) ||
    weights.some((w) => w < 0) ||
    !(random >= 0 && random < 1)
  )
    throw Error("没有相容的正权重组合或行动");
  let target = sum * random,
    last = -1;
  for (let i = 0; i < weights.length; i++)
    if (weights[i] > 0) {
      last = i;
      if (target < weights[i]) return i;
      target -= weights[i];
    }
  return last;
}
function available(
  range: Record<string, number>,
  board: string[],
  fixed?: string,
) {
  return Object.entries(range).flatMap(([combo, weight]) => {
    const cards = splitCombo(combo);
    return (fixed && fixed !== combo) ||
      weight <= 0 ||
      cards.some((c) => board.includes(c))
      ? []
      : [
          {
            combo,
            weight,
            cards,
            a: practicalCards.indexOf(cards[0]),
            b: practicalCards.indexOf(cards[1]),
          },
        ];
  });
}
type Choice = ReturnType<typeof available>[number];
const compatible = (x: Choice, y: Choice) =>
  x.a !== y.a && x.a !== y.b && x.b !== y.a && x.b !== y.b;

/** P(a,b) ∝ w0(a) w1(b) for disjoint hole cards. Sampling a seat independently first is biased. */
export function practiceDeck({
  root,
  seed,
  hero,
  heroCombo,
}: Pick<PracticeSession, "root" | "seed" | "hero" | "heroCombo">) {
  return deal(
    root.ranges,
    root.randomFlop ? [] : root.board,
    seed,
    hero,
    heroCombo,
  );
}

function deal(
  ranges: PracticeRoot["ranges"],
  board: string[],
  seed: string,
  hero: PracticeSession["hero"],
  heroCombo?: string,
) {
  const oop = available(ranges[0], board, hero === 0 ? heroCombo : undefined);
  const ip = available(ranges[1], board, hero === 1 ? heroCombo : undefined);
  const mass = oop.map((a) => {
    let partners = 0;
    for (const b of ip) if (compatible(a, b)) partners += b.weight;
    return partners * a.weight;
  });
  const a = oop[weightedIndex(mass, draw(seed, "oop", 0))];
  const b =
    ip[
      weightedIndex(
        ip.map((b) => (compatible(a, b) ? b.weight : 0)),
        draw(seed, "ip", 0),
      )
    ];
  const used = new Set([...a.cards, ...b.cards, ...board]);
  const remaining = practicalCards.filter((c) => !used.has(c));
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(draw(seed, "runout", i) * (i + 1));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }
  const deck = [...a.cards, ...b.cards];
  // PokerKit burns once before the flop and before each subsequent card.
  for (const i of [0, 3, 4])
    if (i < board.length)
      deck.push(remaining.pop()!, ...board.slice(i, i + (i === 0 ? 3 : 1)));
  return [...deck, ...remaining];
}

function snapshotSpot(input: unknown, board: string[] | "random") {
  if (board !== "random") return practiceRangeSource(input, board);
  const s = parseRangeSnapshot(input);
  const side = (w: typeof s.oop) =>
    Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / 10000]));
  const ranges: PracticeRoot["ranges"] = [side(s.oop), side(s.ip)];
  const stacksCbb: PracticeRoot["stacksCbb"] = [s.stackCbb, s.stackCbb];
  return {
    kind: "ranges" as const,
    board,
    potCbb: s.potCbb,
    stacksCbb,
    ranges,
  };
}

export function newPractice(
  start: PracticeStart,
  profileHash: string,
  studyRoot?: PracticeRoot,
  experiment?: PracticeSession["experiment"],
) {
  const { source } = start;
  const selected = source.kind === "study" ? source.experiment : undefined;
  if (
    selected?.jobId !== experiment?.ref.jobId ||
    selected?.evidenceSha256 !== experiment?.ref.evidenceSha256
  )
    throw Error("缺少匹配的偏差实验回执");
  if (
    experiment &&
    (start.hero === "random" || start.hero === experiment.ref.actor)
  )
    throw Error("偏差对手席位固定，请选择实验的另一席");
  const seed = start.seed ?? randomBytes(24).toString("hex");
  if (start.hero === "random" && start.heroCombo)
    throw Error("固定底牌需要指定位置");
  const hero =
    start.hero === "random"
      ? draw(seed, "seat", 0) < 0.5
        ? 0
        : 1
      : start.hero;
  const opponent =
    start.opponent ?? (source.kind === "study" ? "policy" : "balanced");
  if ((source.kind === "study") !== (opponent === "policy"))
    throw Error("同档对手须选择已有研究，自定义范围使用近似或风格对手");
  if (!matchesOpponent(opponent, start.tuning))
    throw Error("对手与自定义设置不一致");
  if (
    start.tuning?.kind === "teacher" &&
    source.kind !== "study" &&
    source.board !== "random" &&
    start.tuning.street < source.board.length - 2
  )
    throw Error("教学目标街道早于起始局面");
  const heroCombo = start.heroCombo ? normalized(start.heroCombo) : undefined;
  let root: PracticeRoot, deck: string[] | undefined;
  if (source.kind === "study") {
    if (!studyRoot || studyRoot.study?.studyId !== source.studyId)
      throw Error("未找到匹配的研究，请检查原档");
    root = normalizedRoot(studyRoot);
  } else {
    const snapshot =
      source.kind === "snapshot"
        ? parseRangeSnapshot(source.snapshot)
        : undefined;
    const spot =
      source.kind === "ranges" ? source : snapshotSpot(snapshot, source.board);
    const ranges: PracticeRoot["ranges"] = [
      canonicalRange(spot.ranges[0]),
      canonicalRange(spot.ranges[1]),
    ];
    // An unknown flop is drawn *after* the joint private deal. Freezing that flop
    // as an input for the next deal would change both the deck and the prior.
    const random = source.board === "random";
    if (random) deck = deal(ranges, [], seed, hero, heroCombo);
    root = normalizedRoot({
      board: source.board === "random" ? deck!.slice(5, 8) : source.board,
      ...(random ? { randomFlop: true } : {}),
      potCbb: spot.potCbb,
      stacksCbb: spot.stacksCbb,
      ranges,
      minBetCbb: minimumBetCbb,
      ...(snapshot ? { rangeSnapshot: canonical(snapshot) } : {}),
      ...(source.betPotFractions
        ? { betPotFractions: source.betPotFractions }
        : {}),
    });
  }
  const practice: PracticeSession = {
    version: "practice-hand/1",
    root,
    rootHash: hash(root),
    hero,
    opponent,
    seed,
    profileHash,
    ...(start.tuning ? { tuning: start.tuning } : {}),
    ...(experiment ? { experiment } : {}),
    ...(heroCombo ? { heroCombo } : {}),
  };
  deck ??= practiceDeck(practice);
  return { practice, deck, hero };
}

export function practiceSetup(
  root: PracticeRoot,
): Pick<RuleInput, "stacks" | "spot"> {
  const { board, potCbb, minBetCbb, stacksCbb } = root;
  return { stacks: stacksCbb, spot: { board, potCbb, minBetCbb } };
}
function publicPrices(
  p: PracticeSession,
  state: RuleView,
  defaultFraction: number,
) {
  if (
    p.root.study ||
    p.tuning?.kind !== "balanced" ||
    !p.tuning.menu ||
    state.street !== 3 ||
    state.actor !== p.hero ||
    !state.legal.some((a) => a.kind === "raise")
  )
    return;
  const prefix = state.events.filter((a) => a.street === 3);
  if (prefix.length >= menuBudget.maxPrefix) return;
  const game = riverGame(
    state.pot - state.bets[0] - state.bets[1],
    state.stacks.map((v, i) => v + state.bets[i]),
    p.root.minBetCbb,
    p.root.betPotFractions?.[2] ?? defaultFraction,
    p.tuning.menu,
    prefix,
  );
  if (
    typeof game === "string" ||
    !matchesRiverMenu(game, p.hero, state.bets, state.legal)
  )
    return;
  return game.nodes[game.current].targetsCbb;
}

export function practiceView(
  p: PracticeSession,
  live: boolean,
  prices?: { state: RuleView; defaultFraction: number },
): PracticeView {
  const { root, hero, opponent } = p;
  const riverChoicesCbb =
    live && prices
      ? publicPrices(p, prices.state, prices.defaultFraction)
      : undefined;
  return {
    ...(riverChoicesCbb ? { riverChoicesCbb } : {}),
    origin: root.study ? "study" : root.rangeSnapshot ? "snapshot" : "ranges",
    hero,
    opponent: p.switchedAt === undefined ? opponent : "balanced",
    ...(p.experiment ? { experiment: true } : {}),
    ...(root.randomFlop ? { randomFlop: root.randomFlop } : {}),
    rootStreet: root.board.length - 2,
    potCbb: root.potCbb,
    stacksCbb: [...root.stacksCbb],
    minBetCbb: root.minBetCbb,
    ...(live && p.pause ? { pause: p.pause } : {}),
    ...(live && p.sizesCbb ? { sizesCbb: [...p.sizesCbb] } : {}),
    ...(live && p.switchedAt !== undefined ? { switchedAt: p.switchedAt } : {}),
    ...(p.repeat ? { repeatFrom: p.repeat.from } : {}),
  };
}

export function verifyPractice(hand: {
  practice?: unknown;
  players: number;
  state: RuleView;
  actions: GameAction[];
  botDecisions?: BotDecisionRecord[];
  stopped?: boolean;
  legacyArchived?: boolean;
  botAudit?: unknown;
  hero: number;
  deck: string[];
  seating?: unknown;
  sng?: unknown;
  stackBb?: number;
}) {
  const p = practiceSession.parse(hand.practice);
  const decisions = hand.actions.flatMap((a, i) =>
    a.actor === p.hero ? [] : [i],
  );
  if (
    hand.botAudit ||
    hand.legacyArchived ||
    !hand.botDecisions ||
    hand.botDecisions.length !== decisions.length ||
    hand.botDecisions.some(
      (d, i) =>
        d.sequence !== decisions[i] ||
        d.actor !== 1 - p.hero ||
        !matchesMethod(p, d, hand.state.events[d.sequence]?.street) ||
        d.fallback !== undefined,
    ) ||
    hand.actions.some(
      (a) =>
        a.actor < 0 ||
        a.actor > 1 ||
        (a.kind === "raise") !== (a.amount !== undefined),
    ) ||
    (hand.stopped && hand.state.complete) ||
    (p.pause &&
      (!p.root.study || hand.state.complete || p.switchedAt !== undefined)) ||
    (p.sizesCbb &&
      (!p.root.study ||
        hand.state.complete ||
        p.pause ||
        hand.state.actor !== p.hero)) ||
    (p.switchedAt !== undefined && p.switchedAt > hand.actions.length) ||
    (p.repeat &&
      (p.repeat.from > hand.actions.length ||
        (p.repeat.from < hand.actions.length &&
          hand.actions[p.repeat.from].actor !== p.hero))) ||
    hand.players !== 2 ||
    hand.seating ||
    hand.sng ||
    hand.stackBb !== undefined ||
    hand.hero !== p.hero ||
    !matchesOpponent(p.opponent, p.tuning) ||
    (p.opponent === "policy") !== !!p.root.study ||
    (p.experiment && (!p.root.study || p.experiment.ref.actor === p.hero)) ||
    (!p.root.study && p.switchedAt !== undefined) ||
    // practiceSession already parsed every weight with practiceRoot.
    hash(normalizeParsedRoot(p.root)) !== p.rootHash ||
    hash(p.root) !== p.rootHash ||
    (p.root.randomFlop &&
      p.root.board.some((card, i) => card !== hand.deck[i + 5])) ||
    hash(practiceDeck(p)) !== hash(hand.deck)
  )
    throw Error("练习手牌的范围、发牌或来源身份不一致");
  return p;
}
