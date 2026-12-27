import type { LockPlan } from "../../contracts/research.ts";
import { pairedResult, type PairedHeader, type PairedReport } from "../../contracts/research-paired-report.ts";
import { hash } from "../store.ts";
import { problem } from "./observe.ts";

function verified(ok: unknown): asserts ok {
  if (!ok) throw problem("WORKER_ERROR", "无法核对配对实验的原档、约束或收益回执");
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9;
const close = (a: number[] | null, b: number[]) =>
  a !== null && a.length === b.length && a.every((x, i) => near(x, b[i]));

export function pairedBinding(r: Pick<PairedHeader, "gameId" | "referencePolicySha256" | "reportSha256">) {
  return { gameId: r.gameId, policySha256: r.referencePolicySha256, reportSha256: r.reportSha256 };
}

export function verifyPaired(plan: LockPlan, r: PairedHeader, report?: PairedReport) {
  const p = plan.paired;
  verified(p && plan.rule.kind === "manual" && r.referenceStudyId === plan.studyId &&
    r.referencePolicySha256 === p.policySha256 && same(r.referenceRoot, plan.root) &&
    same(r.referencePath, plan.path) && r.actor === p.actor && same(r.actions, p.actions) &&
    r.mode === plan.mode && r.rounds === plan.rounds && r.cost.rounds === r.rounds &&
    r.targetPctPot === p.targetPctPot && r.constraints.length === 1 + p.extra.length &&
    same(r.board, r.constraints[0].board));
  const points = [{ path: plan.path, actions: p.actions, rows: plan.rule.rows }, ...p.extra];
  for (const [i, q] of points.entries()) {
    const ref = r.constraints[i];
    const node = report?.nodes.find(n => same(n.path, q.path));
    verified(ref.actor === p.actor && same(ref.path, q.path) && same(ref.actions, q.actions) &&
      ref.rows.length === Object.keys(q.rows).length && ref.callCbb === Math.max(...ref.paidCbb) - ref.paidCbb[p.actor]);
    if (report) verified(node && node.actor === ref.actor && same(node.actions, ref.actions) &&
      same(node.board, ref.board) && same(node.paidCbb, ref.paidCbb) && node.potCbb === ref.potCbb &&
      near(node.source.reach * r.referenceReach, ref.referenceReach));
    for (const [combo, weights] of Object.entries(q.rows)) {
      const row = ref.rows.find(x => x.combo === combo);
      verified(row && row.fixed.length === q.actions.length && row.reference.length === q.actions.length);
      const actual = node?.locked.rows[p.actor].find(x => x.combo === combo);
      if (node) verified(actual && !actual.blocked && actual.strategy &&
        close(node.source.rows[p.actor].find(x => x.combo === combo)?.strategy ?? null, row.reference) &&
        close(node.fixed.rows[p.actor].find(x => x.combo === combo)?.strategy ?? null, row.fixed) &&
        (r.mode !== "response" || close(actual.strategy, row.fixed)));
      for (const [label, probability] of Object.entries(weights)) {
        const index = q.actions.indexOf(label);
        verified(index >= 0 && row.fixed[index] === probability && (!node || actual?.strategy?.[index] === probability));
      }
    }
  }
  if (!report) return;
  const { nodes, responder, baseline, locked, deltaBb, deltaBoundsBb, responseComparison } = report;
  const paths = new Set([plan.root, ...points.map(q => q.path), ...p.observe].map(k => JSON.stringify(k)));
  verified(nodes.length === paths.size && nodes.every(n => paths.delete(JSON.stringify(n.path))) &&
    same(nodes[0].path, plan.root) && same(nodes[0].board, r.rootBoard) && responder !== r.actor &&
    near(deltaBb, locked.evBb[responder] - baseline.evBb[responder]));
  if (r.cost.traversal) {
    const widths = r.cost.traversal.widths;
    for (const node of nodes) {
      for (const side of [node.source, node.fixed, node.baseline, node.locked])
        verified(side.rows.every((rows, seat) => rows.length === widths[seat]));
    }
  }
  for (const key of ["source", "fixed", "baseline", "locked"] as const) {
    const root = nodes[0][key];
    const ev = report[key].evBb;
    verified(near(root.reach, 1) && near(ev[0], -ev[1]) &&
      root.evBb.every((x, s) => x !== null && near(x, ev[s])));
  }
  for (const side of [baseline, locked]) {
    verified(side.rounds <= plan.rounds && close(side.evBb, side.restricted.evBb) && close(side.evBb, side.unlocked.evBb));
    if (r.mode === "equilibrium") {
      const met = side.restricted.halfNashConvPctPot <= p.targetPctPot;
      verified(side.targetMet === met && side.stop === (met ? "target" : "round-limit") &&
        (met || side.rounds === plan.rounds) && side.checkpoints?.at(-1)?.rounds === side.rounds);
    } else verified(side.targetMet === null && side.stop === "exact-response" && side.rounds === 1);
  }
  if (r.mode === "equilibrium") {
    const b = baseline.restricted.brBb, t = locked.restricted.brBb;
    verified(report.algorithm === "alternating-linear-cfr-plus/1" && !responseComparison && deltaBoundsBb &&
      report.bothMet === (baseline.targetMet && locked.targetMet) &&
      close(deltaBoundsBb, [-t[r.actor] - b[responder], t[responder] + b[r.actor]]));
  } else {
    verified(report.algorithm === "exact-best-response/1" && report.bothMet === null && !deltaBoundsBb &&
      responseComparison && responseComparison.seat === responder && near(responseComparison.deltaBb, deltaBb) &&
      near(responseComparison.beforeBb, report.source.brBb[responder]) &&
      near(responseComparison.afterBb, locked.evBb[responder]) &&
      near(responseComparison.adaptationBb, locked.evBb[responder] - report.fixed.evBb[responder]));
  }
}

// A finished experiment is self-contained. Reading it does not require an
// installed trainer, the source file or a second publication in the library.
export function readPairedReceipt(jobId: string, value: unknown) {
  const result = pairedResult.parse(value);
  const { evidenceSha256, ...body } = result;
  verified(result.jobId === jobId && hash(body) === evidenceSha256);
  verifyPaired(result.plan, result, result);
  return result;
}
