import {
  sourceSummary,
  teachingComparison,
  type ReviewInfo,
} from "../../src/modules/analysis/coach-source-summary.ts";
import { z } from "zod";
import { hash } from "../store.ts";
import {
  parseRangeSnapshot,
  effectiveSnapshotRanges,
  rangeSnapshotId,
} from "../../src/modules/analysis/studio-snapshot.ts";
import { practiceTeachingSchema } from "../../src/modules/play/practice-evidence.ts";
import {
  sourcePreview,
  sameSource,
  type TeachingTarget,
  type SourceInput,
  type SourcePreview,
} from "../../src/modules/analysis/coach-source.ts";

export type ReadTeaching = (selection: TeachingTarget) => Promise<unknown>;
type Weights = Record<string, number>;
function stats(input: Weights, live: Weights) {
  const sum = (r: Weights) =>
    Object.values(r).reduce((s, x) => s + x / 10000, 0);
  return {
    inputCount: Object.values(input).filter((x) => x > 0).length,
    effectiveCount: Object.keys(live).length,
    inputWeight: sum(input),
    effectiveWeight: sum(live),
  };
}
function compatible(left: Weights, right: Weights) {
  const rows = (w: Weights) =>
    Object.entries(w).map(([combo, n]) => ({
      a: combo.slice(0, 2),
      b: combo.slice(2),
      p: n / 10000,
    }));
  const ip = rows(right);
  let compatiblePairs = 0,
    jointMass = 0;
  for (const x of rows(left))
    for (const y of ip) {
      if (x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b) continue;
      compatiblePairs++;
      jointMass += x.p * y.p;
    }
  return { compatiblePairs, jointMass };
}
async function packet(
  source: SourceInput,
  readTeaching?: ReadTeaching,
): Promise<SourcePreview["packet"]> {
  if (source.kind === "practice") {
    if (!readTeaching) throw Error("当前版本未连接练习教学。");
    const reply = z
      .object({ ok: z.literal(true), data: practiceTeachingSchema })
      .safeParse(
        await readTeaching({
          handId: source.handId,
          decision: source.decision,
        }),
      );
    if (!reply.success)
      throw Error("仅支持已结束练习中本人的决定，请从复盘重新选择。");
    return { kind: "practice", review: reply.data.data };
  }
  try {
    const s = parseRangeSnapshot(source.json);
    const live = effectiveSnapshotRanges(s, source.board);
    return {
      kind: "range",
      snapshotId: await rangeSnapshotId(s),
      board: source.board,
      table: s.table,
      line: s.line,
      seats: s.seats,
      history: s.history,
      source: s.source.kind,
      potCbb: s.potCbb,
      stackCbb: s.stackCbb,
      anteCbb: s.anteCbb,
      rake: s.rake,
      oop: stats(s.oop, live.oop),
      ip: stats(s.ip, live.ip),
      ...compatible(live.oop, live.ip),
    };
  } catch {
    throw Error(
      "请核对 Range Studio 快照版本、行动顺序、筹码和阻断后双方的有效组合。",
    );
  }
}

export async function readSource(
  source: SourceInput,
  readTeaching?: ReadTeaching,
) {
  const data = await packet(source, readTeaching);
  const preview = sourcePreview.parse({ packet: data, receipt: hash(data) });
  if (!sameSource(source, preview)) throw Error("所选决定与本机练习回执不符。");
  return preview;
}

// This is the exact provider projection. Project from the validated packet
// even for nested values. Future Practice fields are local until reviewed.
function practiceFacts(r: ReviewInfo) {
  const action = ({
    actor,
    street,
    kind,
    toCbb,
    addedCbb,
    callCbb,
    contestablePotCbb,
    uncallableCbb,
  }: Omit<ReviewInfo["actual"], "actor"> & { actor: number }) => ({
    actor,
    street,
    kind,
    toCbb,
    addedCbb,
    callCbb,
    contestablePotCbb,
    uncallableCbb,
  });
  const q = r.quality,
    proof = r.terminalProof,
    offline = r.offline;
  return {
    version: r.version,
    decision: r.decision,
    seat: r.seat,
    hero: r.hero,
    combo: r.combo,
    board: r.board,
    potCbb: r.potCbb,
    stacksCbb: r.stacksCbb,
    betsCbb: r.betsCbb,
    prefix: r.prefix.map(action),
    actual: action(r.actual),
    path: r.path,
    ...(offline && {
      offline: {
        kind: offline.kind,
        players: offline.players,
        oop: offline.oop,
        ip: offline.ip,
        sbCbb: offline.sbCbb,
        earlier: offline.earlier.map(action),
      },
    }),
    coverage: r.coverage,
    quality:
      q.state === "unknown"
        ? { state: q.state }
        : {
            state: q.state,
            actualPct: q.actualPct,
            targetPct: q.targetPct,
            basis: q.basis,
            stop: q.stop,
          },
    reach: r.reach,
    nodeReach: r.nodeReach,
    jointMass: r.jointMass,
    share: r.share,
    actions: r.actions.map(({ label, frequency, evBb }) => ({
      label,
      frequency,
      evBb,
    })),
    selectedIndex: r.selectedIndex,
    guided: r.guided,
    verdict: r.verdict,
    reason: r.reason,
    gapBb: r.gapBb,
    lossBb: r.lossBb,
    valueIssue: r.valueIssue,
    ...(proof && {
      terminalProof: {
        rule: proof.rule,
        outcome: proof.outcome,
        compatible: proof.compatible,
      },
    }),
    sourceKind: r.study?.sourceKind ?? null,
    ...teachingComparison(r),
  };
}

export function explainSource(
  { packet: p, receipt }: SourcePreview,
  en: boolean,
) {
  const summary = sourceSummary(p, en);
  if (p.kind === "range") {
    const { snapshotId, ...facts } = p;
    return {
      operation: "range.snapshot",
      anchor:
        "范围快照 " + JSON.stringify({ snapshotId, board: p.board, receipt }),
      evidence: { sourceReview: "range", ...facts },
      summary,
    };
  }
  const { handId } = p.review;
  return {
    operation: "practice.teaching",
    anchor:
      "本人练习 " +
      JSON.stringify({ handId, decision: p.review.decision, receipt }),
    summary,
    evidence: {
      sourceReview: "practice",
      ...practiceFacts(p.review),
    },
  };
}
