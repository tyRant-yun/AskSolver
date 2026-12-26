import { randomBytes } from "node:crypto";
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
  const r = practiceRoot.parse(raw);
  if (r.rangeSnapshot) {
    const expected = practiceRangeSource(r.rangeSnapshot, r.board);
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
  const oop = available(
    root.ranges[0],
    root.board,
    hero === 0 ? heroCombo : undefined,
  );
  const ip = available(
    root.ranges[1],
    root.board,
    hero === 1 ? heroCombo : undefined,
  );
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
  const used = new Set([...a.cards, ...b.cards, ...root.board]);
  const remaining = practicalCards.filter((c) => !used.has(c));
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(draw(seed, "runout", i) * (i + 1));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }
  const deck = [...a.cards, ...b.cards];
  // PokerKit burns once before the flop and before each subsequent card.
  for (const i of [0, 3, 4])
    if (i < root.board.length)
      deck.push(
        remaining.pop()!,
        ...root.board.slice(i, i + (i === 0 ? 3 : 1)),
      );
  return [...deck, ...remaining];
}

export function newPractice(
  start: PracticeStart,
  profileHash: string,
  studyRoot?: PracticeRoot,
) {
  const { source } = start;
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
  let root: PracticeRoot;
  if (source.kind === "study") {
    if (!studyRoot || studyRoot.study?.studyId !== source.studyId)
      throw Error("未找到匹配的研究，请检查原档");
    root = normalizedRoot(studyRoot);
  } else if (source.kind === "snapshot") {
    const validated = parseRangeSnapshot(source.snapshot);
    const { kind: _, ...spot } = practiceRangeSource(validated, source.board);
    root = normalizedRoot({
      ...spot,
      minBetCbb: minimumBetCbb,
      rangeSnapshot: canonical(validated),
      ...(source.betPotFractions
        ? { betPotFractions: source.betPotFractions }
        : {}),
    });
  } else {
    const { kind: _, ...spot } = source;
    root = normalizedRoot({ ...spot, minBetCbb: minimumBetCbb });
  }
  const practice: PracticeSession = {
    version: "practice-hand/1",
    root,
    rootHash: hash(root),
    hero,
    opponent,
    seed,
    profileHash,
    ...(start.heroCombo ? { heroCombo: normalized(start.heroCombo) } : {}),
  };
  const deck = practiceDeck(practice);
  return { practice, deck, hero };
}

export function practiceSetup(
  root: PracticeRoot,
): Pick<RuleInput, "stacks" | "spot"> {
  const { board, potCbb, minBetCbb, stacksCbb } = root;
  return { stacks: stacksCbb, spot: { board, potCbb, minBetCbb } };
}
export function practiceView(p: PracticeSession, live: boolean): PracticeView {
  const { root, hero, opponent } = p;
  return {
    origin: root.study ? "study" : root.rangeSnapshot ? "snapshot" : "ranges",
    hero,
    opponent: p.switchedAt === undefined ? opponent : "balanced",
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
    (p.opponent === "policy") !== !!p.root.study ||
    (!p.root.study && p.switchedAt !== undefined) ||
    hash(normalizedRoot(p.root)) !== p.rootHash ||
    hash(p.root) !== p.rootHash ||
    hash(practiceDeck(p)) !== hash(hand.deck)
  )
    throw Error("练习手牌的范围、发牌或来源身份不一致");
  return p;
}
