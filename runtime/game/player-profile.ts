import { parseRangeSnapshot } from "../../src/modules/analysis/studio-snapshot.ts";
import {
  profileAction,
  playerProfileSchema,
  type Topic,
  type ProfileSummary,
  type ProfileAction,
} from "../../src/modules/play/player-profile.ts";
import type { PracticeReview } from "../../src/modules/play/practice-evidence.ts";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";
import { hash } from "../store.ts";

export type ProfileDetail = {
  handId: string;
  decision: number;
  dealt: string;
  deal: string;
  spot: string;
  topics: Topic[];
  actual: ProfileAction;
  reference: Partial<Record<ProfileAction, number>>;
  verdict: PracticeReview["verdict"];
  gapBb: number | null;
  lossBb: number | null;
};

export function boardTopics(cards: readonly string[]): Topic[] {
  const board = cards.slice(0, 3);
  const ranks = new Set(board.map((c) => c[0])),
    suits = board.map((c) => c[1]);
  const suited = Math.max(
    ...suits.map((s) => suits.filter((x) => x === s).length),
  );
  const straight = "A23456789TJQKA";
  const connected = Array.from(
    { length: 10 },
    (_, i) => [...straight.slice(i, i + 5)].filter((r) => ranks.has(r)).length,
  ).some((n) => n >= 3);
  const result: Topic[] = [];
  if (ranks.size < board.length) result.push("paired");
  if (suited >= 3) result.push("monotone");
  if (connected || suited === 2) result.push("dynamic");
  if (!result.length) result.push("dry");
  return result;
}

export function topicsFor(
  r: PracticeReview,
  root: PracticeRoot,
  extra: Topic[] = [],
): Topic[] {
  const { hero, actual: a, prefix } = r;
  const keys = new Set<Topic>([
    hero === 0 ? "oop" : "ip",
    ...boardTopics(r.board),
    ...extra,
  ]);
  keys.add(a.street === 1 ? "flop" : a.street === 2 ? "turn" : "river");
  const stack = Math.min(...root.stacksCbb) / 100;
  keys.add(stack <= 40 ? "shallow" : stack >= 120 ? "deep" : "middle");
  const checked = !a.callCbb,
    first = !prefix.some((x) => x.street === a.street);
  const previous = prefix.at(-1);
  const street = (n: number) => prefix.filter((x) => x.street === n);
  const aggressor = (n: number) =>
    street(n)
      .reverse()
      .find((x) => x.kind === "raise")?.actor;
  const initiated = (n: number) =>
    street(n).find((x) => x.kind === "raise")?.actor === hero &&
    aggressor(n) === hero;
  keys.add(checked ? "unopened" : r.betsCbb[hero] ? "vs-raise" : "vs-bet");
  if (!checked) {
    if (
      prefix.some(
        (x) => x.actor === hero && x.kind === "check" && x.street === a.street,
      ) &&
      !r.betsCbb[hero] &&
      r.stacksCbb[hero] > a.callCbb &&
      r.stacksCbb[1 - hero] > 0
    )
      keys.add("check-raise");
    if (
      previous?.kind === "raise" &&
      previous.callCbb === 0 &&
      previous.addedCbb - previous.uncallableCbb > previous.contestablePotCbb
    )
      keys.add("vs-overbet");
  } else {
    if (
      (a.kind === "raise" &&
        a.addedCbb - a.uncallableCbb > a.contestablePotCbb) ||
      r.actions.some(
        (x) =>
          x.label.startsWith("bet-to:") &&
          Number(x.label.slice(7)) > a.contestablePotCbb,
      )
    )
      keys.add("overbet");
    if (a.street === 2 && initiated(1)) keys.add("double-barrel");
    if (a.street === 3 && initiated(1) && initiated(2))
      keys.add("triple-barrel");
    if (first && hero === 0 && a.street > 1 && aggressor(a.street - 1) === 1)
      keys.add("donk");
  }
  let preflopAggressor: number | undefined;
  if (root.rangeSnapshot && root.board.length === 3) {
    const snap = parseRangeSnapshot(root.rangeSnapshot);
    const last = [...snap.history].reverse().find((x) => x.action === "raise");
    if (last) preflopAggressor = last.seat === snap.seats.oop ? 0 : 1;
    if (snap.line === "srp" || snap.line === "iso") keys.add("srp");
    else if (snap.line === "3bp" || snap.line === "4bp") keys.add(snap.line);
    else if (snap.line === "limp") keys.add("limped");
    if (a.street === 1 && checked && preflopAggressor === hero)
      keys.add("cbet");
    if (a.street === 1 && first && hero === 0 && preflopAggressor === 1)
      keys.add("donk");
  }
  const priorAggressor = a.street === 2 ? preflopAggressor : aggressor(1);
  if (
    first &&
    hero === 0 &&
    a.street >= 2 &&
    priorAggressor === 1 &&
    previous?.kind === "check" &&
    previous.actor === 1
  )
    keys.add("probe");
  return [...keys];
}

export function profileDetail(
  r: PracticeReview,
  root: PracticeRoot,
  deal: string,
  dealt: string,
  extra?: Topic[],
): ProfileDetail {
  const { handId, decision, actual: a, verdict } = r;
  const reference: ProfileDetail["reference"] = {};
  if (verdict !== "unrated") {
    for (const row of r.actions) {
      const action = profileAction.parse(row.label.split("-")[0]);
      reference[action] = Math.min(1, (reference[action] ?? 0) + row.frequency);
    }
  }
  return {
    handId,
    decision,
    deal,
    dealt,
    spot: hash([r.rootHash, r.prefix, r.hero, r.board, r.combo]),
    topics: topicsFor(r, root, extra),
    actual: a.kind === "raise" && !a.callCbb ? "bet" : a.kind,
    reference,
    verdict,
    gapBb: verdict === "unrated" ? null : r.gapBb,
    lossBb: verdict === "loss" ? r.lossBb : null,
  };
}

type Stats = {
  observed: number;
  rated: number;
  errors: number;
  mixed: number;
  close: number;
  deals: Set<string>;
  spots: Set<string>;
  gap: number;
  cost: number;
  focus: ProfileSummary["focus"];
  recent: Pick<ProfileDetail, "deal" | "spot" | "verdict">[];
  choices: Map<ProfileAction, { n: number; chosen: number; reference: number }>;
};
function fresh(): Stats {
  return {
    observed: 0,
    rated: 0,
    errors: 0,
    mixed: 0,
    close: 0,
    deals: new Set(),
    spots: new Set(),
    gap: 0,
    cost: 0,
    focus: null,
    recent: [],
    choices: new Map(),
  };
}
function add(s: Stats, row: ProfileDetail) {
  s.observed++;
  if (row.verdict === "unrated") return;
  s.rated++;
  if (row.verdict === "in-mix") s.mixed++;
  if (row.verdict === "close") s.close++;
  // Only retain distinct keys and the latest 40 observations for each topic.
  s.deals.add(row.deal);
  s.spots.add(row.spot);
  s.gap += row.gapBb ?? 0;
  if (row.lossBb !== null) {
    s.errors++;
    s.cost += row.lossBb;
    if (!s.focus || row.lossBb > s.focus.lossBb)
      s.focus = {
        handId: row.handId,
        decision: row.decision,
        lossBb: row.lossBb,
      };
  }
  if (s.recent.length < 40)
    s.recent.push({ deal: row.deal, spot: row.spot, verdict: row.verdict });
  for (const [key, f] of Object.entries(row.reference)) {
    const action = key as ProfileAction;
    const v = s.choices.get(action) ?? { n: 0, chosen: 0, reference: 0 };
    v.n++;
    if (row.actual === action) v.chosen++;
    v.reference += f;
    s.choices.set(action, v);
  }
}
function finish(s: Stats): ProfileSummary {
  const windows = [s.recent.slice(0, 20), s.recent.slice(20)];
  const covered = windows.every(
    (w) =>
      w.length === 20 &&
      new Set(w.map((r) => r.deal)).size >= 10 &&
      new Set(w.map((r) => r.spot)).size >= 5,
  );
  const rate = (i: number) =>
    windows[i].filter((r) => r.verdict === "loss").length / 20;
  const { observed, rated, errors, mixed, close, focus } = s;
  const deals = s.deals.size,
    spots = s.spots.size;
  const support = !rated
    ? "none"
    : rated < 20 || deals < 10 || spots < 5
      ? "few"
      : rated < 80 || deals < 30 || spots < 10
        ? "limited"
        : "broader";
  return {
    observed,
    rated,
    errors,
    mixed,
    close,
    deals,
    spots,
    support,
    focus,
    meanGapBb: rated ? s.gap / rated : null,
    meanLossBb: errors ? s.cost / errors : null,
    priority: s.cost / (rated + 8),
    frequencies: [...s.choices].map(([action, f]) => ({
      action,
      opportunities: f.n,
      actual: f.chosen / f.n,
      reference: f.reference / f.n,
    })),
    trend:
      covered && deals >= 20 && spots >= 5
        ? {
            size: 20,
            recent: rate(0),
            previous: rate(1),
          }
        : null,
  };
}
export function summarizeProfile(
  newestFirst: Iterable<ProfileDetail>,
  lifetimeRated: number,
) {
  const all = fresh(),
    groups = new Map<Topic, Stats>();
  for (const d of newestFirst) {
    add(all, d);
    for (const key of d.topics) {
      const stats = groups.get(key) ?? fresh();
      add(stats, d);
      groups.set(key, stats);
    }
  }
  return playerProfileSchema.parse({
    version: "player-profile/1",
    overall: finish(all),
    legacyRated: Math.max(0, lifetimeRated - all.rated),
    groups: [...groups]
      .map(([topic, v]) => ({ topic, ...finish(v) }))
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          b.rated - a.rated ||
          b.observed - a.observed,
      ),
  });
}
