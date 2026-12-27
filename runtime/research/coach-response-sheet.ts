import { z } from "zod";
import {
  checkResponse,
  samePicks,
  type ResponseRequest,
  type ResponseSide,
} from "../../contracts/research-response-sheet.ts";
import type {
  PairedNode,
  PairedResult,
} from "../../contracts/research-paired-report.ts";
import { hash } from "../store.ts";
import { readPairedReceipt } from "./paired-evidence.ts";

function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw Error("无法对照这两份研究，请核对原档、路线、假设和回执。");
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
type Query = ResponseRequest["runs"][number];

// Reconstruct the effect of the chosen bet-to -> check on *every* locked
// combo. Neither a stored note nor a job label proves the size of the change.
function scenario(r: PairedResult, { evidence, note }: Query) {
  const obs = r.plan.paired?.observe;
  requireMatch(
    r.referenceStudyId === note.focus.studyId &&
      (!evidence || evidence === r.evidenceSha256) &&
      r.mode === "response" &&
      r.constraints.length === 2 &&
      r.actor === note.options.opponent &&
      !note.contrast &&
      same(r.constraints[0].path, r.referencePath) &&
      (note.fromStudyRoot
        ? !r.referenceRoot.length &&
          r.rootBoard.length === 4 &&
          r.referencePath.length === 1 &&
          typeof r.referencePath[0] === "number"
        : same(r.referenceRoot, r.referencePath)) &&
      obs?.length === 2,
  );
  const inputs = r.constraints.map((c, i) => {
    const street = i ? "river" : "turn";
    const act = note.options[i ? "riverAction" : "turnAction"];
    const boardCard = note.options[street];
    const check = c.actions.indexOf("check"),
      bet = obs[i].at(-1);
    requireMatch(
      c.board.length === 4 + i &&
        (!boardCard || c.board.at(-1) === boardCard) &&
        same(obs[i].slice(0, -1), c.path) &&
        typeof bet === "number" &&
        check >= 0 &&
        c.actions[bet]?.startsWith("bet-to:") &&
        (!act || act === c.actions[bet]) &&
        samePicks(
          note.choice[street],
          c.rows.map((row) => row.combo),
        ),
    );
    const picked = c.rows
      .map((row) => {
        const { reference, combo, referenceJointMass } = row;
        requireMatch(reference[bet] > 0);
        const target = reference.slice();
        target[bet] = reference[bet] * (1 - note.reduction / 100);
        target[check] += reference[bet] - target[bet];
        requireMatch(
          row.fixed.every((v, i) => Math.abs(v - target[i]) < 1e-12),
        );
        return { combo, reference, referenceJointMass };
      })
      .sort((a, b) => a.combo.localeCompare(b.combo));
    return {
      path: c.path,
      board: c.board,
      actions: c.actions,
      picked,
      bet,
      cost: c.paidCbb,
      pot: c.potCbb,
    };
  });
  return hash({
    study: r.referenceStudyId,
    policy: r.referencePolicySha256,
    source: r.sourceKind,
    game: r.gameId,
    context: r.contextId,
    engine: r.engineCommit,
    algorithm: r.algorithm,
    baseline: r.baseline.policySha256,
    root: r.referenceRoot,
    actor: r.actor,
    inputs,
    obs,
  });
}
function side(
  value: PairedNode["source"],
  actor: 0 | 1,
  idx: number,
): ResponseSide {
  // Off-path solvers can still emit a strategy vector. It does not establish
  // that a combo reaches the node or has an EV in the experiment.
  if (!value.reach) {
    requireMatch(
      value.frequencies === null &&
        !value.rows[actor].some((r) => r.jointMass > 0),
    );
    return { reach: 0, frequency: null, rows: [] };
  }
  const frequency = value.frequencies?.[idx];
  requireMatch(frequency != null);
  const rows = value.rows[actor].flatMap((r) => {
    if (r.status !== "live") {
      requireMatch(!r.jointMass);
      return [];
    }
    requireMatch(!r.blocked && r.jointMass > 0 && r.strategy?.[idx] != null);
    return [
      {
        combo: r.combo,
        mass: r.jointMass,
        frequency: r.strategy[idx],
        evBb: r.actionEvBb?.[idx] ?? null,
      },
    ];
  });
  return { reach: value.reach, frequency, rows };
}
function project(q: ResponseRequest, request: Query, raw: unknown) {
  const job = z
    .object({
      jobId: z.literal(request.jobId),
      status: z.literal("succeeded"),
      result: z.unknown(),
    })
    .parse(raw);
  const r = readPairedReceipt(request.jobId, job.result);
  const key = scenario(r, request);
  const path = r.plan.paired!.observe[q.street === "turn" ? 0 : 1];
  const n = r.nodes.find((v) => same(v.path, path));
  const actor = r.responder;
  requireMatch(
    n &&
      n.actor === actor &&
      n.kind === "decision" &&
      n.actions.includes("call") &&
      same(n.board, r.constraints[q.street === "turn" ? 0 : 1].board) &&
      r.responseComparison,
  );
  const i = n.actions.indexOf(q.move);
  requireMatch(i >= 0);
  const common = {
    version: "coach-response/1",
    studyId: r.referenceStudyId,
    root: r.referenceRoot,
    policy: r.referencePolicySha256,
    engineCommit: r.engineCommit,
    board: n.board,
    path: n.path,
    seat: actor,
    move: q.move,
    menu: n.actions,
    potCbb: n.potCbb,
    callCbb: n.callCbb,
    baseBb: r.baseline.evBb[actor],
    source: side(n.source, actor, i),
    baseline: side(n.baseline, actor, i),
  };
  const run = {
    jobId: r.jobId,
    evidence: r.evidenceSha256,
    reduction: request.note.reduction,
    evBb: r.locked.evBb[actor],
    deltaBb: r.deltaBb,
    fixedBb: r.fixed.evBb[actor],
    adaptationBb: r.responseComparison.adaptationBb,
    locked: side(n.locked, actor, i),
  };
  return { key, common, run };
}

export async function readResponseSheet(
  q: ResponseRequest,
  read: (jobId: string) => Promise<unknown>,
) {
  // Only one large job is resident in the reader at a time. No solve, new
  // authorization, model request or unbounded full report in the UI.
  const first = project(q, q.runs[0], await read(q.runs[0].jobId));
  const runs = [first.run];
  if (q.runs.length === 2) {
    const second = project(q, q.runs[1], await read(q.runs[1].jobId));
    requireMatch(first.key === second.key && same(first.common, second.common));
    runs.push(second.run);
  }
  return checkResponse(q, { ...first.common, runs });
}
