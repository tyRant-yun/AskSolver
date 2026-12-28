import { readFileSync } from "node:fs";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source.ts";
import type { ContributionSheet } from "../../contracts/research-contributions.ts";

const fixture = JSON.parse(
  readFileSync(new URL("./policy-ui/public-root-and-river.json", import.meta.url), "utf8"),
) as Record<string, ArchivedStudyView>;
export const study = "study-" + "f".repeat(64);
export const targetPath = "0.0.9";
export const hands = ["Ts8s", "7h5c", "6s4c"];

// Disjoint supports; exactly calculable conditional weights, including zero EV and EQ.
export function position(
  target = true,
  seat: 0 | 1 = 0,
  mode: "strategy" | "equity" | "values" = "strategy",
): ArchivedStudyView {
  const v = structuredClone(target ? fixture.childStrategy : fixture.rootStrategy);
  const path = target ? [0, 0, 9] : [];
  const ev = mode === "values",
    eq = mode !== "strategy";
  const evaluation = ev
    ? fixture.childValues.study.evaluation
    : eq
      ? fixture.childEquity.study.evaluation
      : undefined;
  const combos = seat === 0 ? hands : ["AsKh"];
  const weights = seat === 0 ? [0.25, 0.25, 0.5] : [1];
  return {
    ...v,
    key: study,
    identity: study.slice(6),
    player: seat,
    publicBoard: target ? ["Jh", "9d", "2d", "2c"] : ["Jh", "9d", "2d"],
    path,
    steps: v.steps.slice(0, path.length),
    reachCombos: combos.length,
    blockedRows: [],
    menu: [
      { index: 0, action: "Check", kind: "Check", sizeCbb: -1, card: null, frequency: 0.25 },
      { index: 1, action: "Bet(100)", kind: "Bet", sizeCbb: 100, card: null, frequency: 0.75 },
    ],
    study: {
      ...v.study,
      readerRevision: "test-generation",
      profile: "fixed-policy-lazy/1",
      policyEvaluationProtocol: "fixed-policy-hybrid/1",
      path: target ? [0, 0, "2c"] : [],
      actions: ["check", "bet-to:100"],
      reports: true,
      reportCapabilities: { evBreakdown: true, contributions: true, chance: true },
      valueStatus: ev ? "ready" : eq ? "equity-ready" : "deferred",
      evaluation: evaluation && { ...evaluation, archiveSha256: study.slice(6) },
      evBb: ev ? [0.75, 1.25] : [null, null],
      equity: eq ? [0.375, 0.625] : [null, null],
      eqr: [null, null],
    },
    rows: combos.map((combo, i) => ({
      combo,
      hand: seat ? "AKo" : ["T8s", "75o", "64o"][i],
      availability: seat ? "not-actor" : "available",
      ownReachWeight: weights[i],
      compatibleMass: weights[i],
      conditionalProbability: weights[i],
      allocation: seat ? null : i ? [0, 1] : [1, 0],
      equity: eq ? (seat ? 0.625 : i ? 0.5 : 0) : null,
      evBb: ev ? (seat ? 1.25 : i ? 1 : 0) : null,
      actionEvBb: ev && !seat ? [0, 1] : null,
    })),
  };
}
export function breakdown() {
  const v = position(true, 0, "values");
  return {
    key: study,
    path: targetPath,
    seat: 0,
    combo: null,
    nodeEv: 0.75,
    rows: v.rows!.map((row) => ({
      combo: row.combo,
      reach: row.conditionalProbability!,
      totalEv: row.evBb!,
      probabilities: [0, 0, 1, 0, 0, 0],
      contributions: [0, 0, row.evBb!, 0, 0, 0],
    })),
  };
}
export function contributions(): ContributionSheet {
  const v = position();
  return {
    version: "coach-contributions/1",
    key: study,
    path: targetPath,
    seat: 0,
    combo: hands[0],
    board: v.publicBoard,
    physicalPath: v.study.path,
    actions: v.study.actions,
    weights: [1, 0],
    fixed: true,
    nodeEv: 0,
    totalEv: 0,
    parts: [{ action: 0, outcome: "showdown", ev: 0, probability: 1 }],
  };
}
export function readPosition(q: URLSearchParams) {
  if (q.get("board") !== study || !["", targetPath].includes(q.get("path") ?? ""))
    throw Error("unexpected study or path");
  if (q.get("report") === "ev-breakdown") return breakdown();
  return position(
    !!q.get("path"),
    q.get("player") === "1" ? 1 : 0,
    q.has("values") ? "values" : q.has("equity") ? "equity" : "strategy",
  );
}
