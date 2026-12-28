import { distributionSegments, segmentAtQuantile } from "../../src/modules/analysis/range-distribution.ts";
import type { OfflineStudies } from "../analysis/offline-study.ts";
import type {
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import {
  equityRangeWire,
  equityResult,
  equityQuery,
  type EquityResult,
  type EquityQuery,
  type EquityRangeWire,
} from "../../contracts/research-numeric.ts";
import {
  harnessNodeIdentity,
  harnessVersion,
} from "../../contracts/research-harness.ts";
import {
  comboKey,
  comboHand,
} from "../../src/modules/analysis/workbench-data.ts";
import { problem } from "./observe.ts";
import type { observations } from "./observe.ts";

// Future Product adapter installs this method only after the separate Core
// equity capability, evaluator pin and isolated reader lane are verified.
// No optional implementation is inferred from availability of metric-range.
export type FixedEquityProvider = {
  hasFixedPolicyEquity(studyId?: string): Promise<boolean>;
  researchEquity(
    studyId: string,
    path: StudyNode["path"],
    seat: 0 | 1,
    signal?: AbortSignal,
  ): Promise<unknown>;
};
export type Observed = {
  observation: StudyNode & { harnessIdentity?: unknown };
  report?: {
    node: StudyNode;
    seat: 0 | 1;
    jointMass: number;
    rows: StudyRow[];
  };
};
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const fail = () =>
  problem(
    "EVIDENCE_MISMATCH",
    "Reached-equity receipt did not bind to the same authenticated strategy rows.",
  );
const sourceRow = (r: StudyRow) => [
  comboKey(r.combo),
  r.blocked,
  r.reach,
  r.opponentMass,
  r.jointMass,
  r.strategy,
];
export async function fixedEquityCapability(
  studies: OfflineStudies,
  studyId?: string,
) {
  const host = studies as Partial<FixedEquityProvider>;
  return (
    typeof host.researchEquity === "function" &&
    typeof host.hasFixedPolicyEquity === "function" &&
    (await host.hasFixedPolicyEquity(studyId)) === true
  );
}
export function verifyReachedEquity(
  base: Observed,
  raw: unknown,
  studyId: string,
  path: StudyNode["path"],
  seat: 0 | 1,
): EquityRangeWire {
  const p = equityRangeWire.safeParse(raw),
    i = harnessNodeIdentity.safeParse(base.observation.harnessIdentity),
    r = base.report;
  if (
    !p.success ||
    !i.success ||
    !r ||
    i.data.archiveKind !== "policy-lossless-1" ||
    i.data.valueAvailability !== "deferred" ||
    i.data.studyId !== studyId ||
    i.data.seat !== seat ||
    !same(i.data.path, path)
  )
    throw fail();
  const e = p.data,
    n = e.node,
    b = base.observation;
  const comparable = (
    n: Pick<
      StudyNode,
      | "gameId"
      | "path"
      | "board"
      | "kind"
      | "actor"
      | "actions"
      | "potBb"
      | "absoluteReach"
      | "frequencies"
    >,
  ) => [
    n.gameId,
    n.path,
    n.board,
    n.kind,
    n.actor,
    n.actions,
    n.potBb,
    n.absoluteReach,
    n.frequencies,
  ];
  if (
    e.evaluation.archiveSha256 !== studyId ||
    e.seat !== seat ||
    r.seat !== seat ||
    !same(comparable(n), comparable(b)) ||
    !same(comparable(r.node), comparable(b)) ||
    e.jointMass !== r.jointMass ||
    e.rows.length !== r.rows.length
  )
    throw fail();
  const rows = new Map(e.rows.map((row) => [comboKey(row.combo), row]));
  if (
    rows.size !== r.rows.length ||
    r.rows.some((row) => {
      const e = rows.get(comboKey(row.combo));
      return (
        !e ||
        !same(sourceRow(row), sourceRow(e)) ||
        (e.eq !== null && (!Number.isFinite(e.eq) || e.eq < 0 || e.eq > 1)) ||
        (row.blocked && e.eq !== null)
      );
    })
  )
    throw fail();
  const live = e.rows.filter((x) => !x.blocked && x.jointMass > 0),
    mass = live.reduce((sum, x) => sum + x.jointMass, 0);
  if (Math.abs(mass - e.jointMass) > Math.max(1e-15, mass * 1e-7)) throw fail();
  if (
    mass > 0 &&
    live.every((x) => x.eq !== null) &&
    (n.eq[seat] === null ||
      Math.abs(
        live.reduce((sum, x) => sum + x.jointMass * x.eq!, 0) / mass -
          n.eq[seat]!,
      ) > 1e-6)
  )
    throw fail();
  return e;
}
export async function readReachedEquity(
  studies: OfflineStudies,
  base: Observed,
  target: Pick<EquityQuery, "studyId" | "path" | "seat">,
  signal?: AbortSignal,
  guard = () => {},
): Promise<EquityRangeWire> {
  guard();
  signal?.throwIfAborted();
  const reader = (studies as Partial<FixedEquityProvider>).researchEquity;
  if (!reader || !(await fixedEquityCapability(studies, target.studyId)))
    throw problem(
      "POLICY_EQUITY_UNAVAILABLE",
      "Dedicated reached-equity evaluator is not available; no EV subtree calculation was started.",
    );
  guard();
  signal?.throwIfAborted();
  const raw = await reader.call(
    studies,
    target.studyId,
    target.path,
    target.seat,
    signal,
  );
  guard();
  signal?.throwIfAborted();
  return verifyReachedEquity(
    base,
    raw,
    target.studyId,
    target.path,
    target.seat,
  );
}
export function equityDistribution(
  rows: readonly {combo:string;blocked:boolean;jointMass:number;eq:number|null}[],
  include: (combo: string) => boolean,
) {
  const live = rows.filter(row => !row.blocked && row.jointMass > 0);
  const mass = live.reduce((sum,row)=>sum+row.jointMass,0);
  if (!mass || live.some(row => row.eq === null)) return;
  const curve = distributionSegments(live.map(row=>({
    combo:row.combo, equity:row.eq, evBb:null, conditionalProbability:row.jointMass / mass,
  })),"equity");
  if (!curve) return;
  const at = (q:number) => segmentAtQuantile(curve,q)!.value;
  const bins = Array<number>(10).fill(0);
  for (const row of live) bins[Math.min(9, Math.floor(row.eq! * 10))] += row.jointMass;
  const share = (n:number) => Math.min(1, n / mass);
  return {
    decileShares: bins.map(share),
    equityAtRangePercentile: {p10:at(.1), p25:at(.25), p50:at(.5), p75:at(.75), p90:at(.9)},
    hands: live.filter(row => include(row.combo)).map(row => {
      let higher=0, tied=0;
      for (const other of live) {
        if (other.eq! > row.eq!) higher += other.jointMass;
        else if (other.eq === row.eq) tied += other.jointMass;
      }
      return {combo:row.combo, equity:row.eq!, higherShare:share(higher), tiedShare:share(tied)};
    }),
  };
}

export async function equityEvidence(
  query: EquityQuery,
  studies: OfflineStudies,
  inspect: ReturnType<typeof observations>["inspect"],
  guard = () => {},
  signal?: AbortSignal,
): Promise<EquityResult> {
  const q = equityQuery.parse(query);
  guard();
  signal?.throwIfAborted();
  // A managed archive may be authorized but not mounted yet. Resolve its
  // exact strategy node first; this never requests values. The independent
  // evaluator capability is then checked against the actual mounted reader.
  const base = await inspect(q.studyId, q.path, q.seat, false, false, signal);
  const r = await readReachedEquity(studies, base, q, signal, guard);
  const matches = (combo: string) =>
    q.target.kind === "range" ||
    (q.target.kind === "combo" &&
      comboKey(combo) === comboKey(q.target.combo)) ||
    (q.target.kind === "hand" && comboHand(combo) === q.target.hand);
  const deck = [..."23456789TJQKA"]
    .flatMap((rank) => [..."cdhs"].map((suit) => rank + suit))
    .filter((card) => !r.node.board.includes(card));
  const legalRows = deck
    .flatMap((a, i) => deck.slice(i + 1).map((b) => a + b))
    .filter(matches).length;
  const rows = r.rows.filter((x) => !x.blocked && matches(x.combo));
  const live = rows.filter((x) => x.jointMass > 0),
    jointMass = live.reduce((s, x) => s + x.jointMass, 0),
    known = live.filter((x) => x.eq !== null),
    knownJointMass = known.reduce((s, x) => s + x.jointMass, 0);
  guard();
  return equityResult.parse({
    version: harnessVersion,
    kind: "reached-equity-only",
    query: q,
    identity: base.observation.harnessIdentity,
    evaluation: r.evaluation,
    coverage: {
      targetLegalRows: legalRows,
      targetAbsentLegalRows: legalRows - rows.length,
      targetArchivedRows: rows.length,
      positiveRows: live.length,
      jointMass,
      observedRangeJointMass: r.jointMass,
      knownJointMass,
    },
    equity:
      jointMass > 0 && known.length === live.length
        ? {
            state: "ready",
            value: Math.max(
              0,
              Math.min(
                1,
                known.reduce((s, x) => s + x.eq! * x.jointMass, 0) / jointMass,
              ),
            ),
          }
        : { state: "absent", value: null },
    ...(q.includeDistribution ? {
      distribution: equityDistribution(r.rows, combo => q.target.kind !== "range" && matches(combo)),
    } : {}),
    note: q.includeDistribution
      ? "Same seat's full observed range weighted by compatible joint reach. EQ bins [0,.1), ... [.9,1]. equityAtRangePercentile.p50 is the EQ at the center of this ascending weighted range curve, not the share with 50% EQ. Per-target higher and tied shares are relative to that full range. No distribution if any positive mass lacks EQ. Not EV."
      : "Compatible joint-reach weighted observed archive equity; this is not EV, action EV, convergence, or a new solve. Missing and zero support are not the same.",
  });
}
