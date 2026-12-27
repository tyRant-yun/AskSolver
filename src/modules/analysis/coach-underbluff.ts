import { z } from "zod";
import {
  researchFocus,
  lockPlan,
  type LockPlan,
} from "../../../contracts/research.ts";
import {
  fraction,
  mass,
  physicalCard,
  physicalPath,
  sha,
  evidenceProof,
} from "../../../contracts/research-harness.ts";
import {
  bet,
  options,
  lineAdjustment,
  validWindow,
} from "../../../contracts/research-study-note.ts";
import { hand } from "../../../contracts/research-paired.ts";
import { approvalScope } from "./coach-authorization.ts";

const scope = approvalScope.refine(
  (s) => !!s.conversation && !!s.attempt && !!s.focus,
);
export const readLine = z.strictObject({
  action: z.literal("underbluff-read"),
  scope,
  options,
});
export type LineOptions = z.infer<typeof options>;
export const previewLine = readLine
  .extend({
    ...lineAdjustment.shape,
    action: z.literal("underbluff-preview"),
  })
  .refine(validWindow);
export type LineRequest = z.infer<typeof readLine>;
export type LinePreview = z.infer<typeof previewLine>;
const cards = z
  .strictObject({ card: physicalCard, probability: fraction })
  .array()
  .max(49);
const row = z.strictObject({
  combo: hand,
  jointMass: mass.positive(),
  strategy: fraction.array().min(2).max(256),
});
const point = z
  .strictObject({
    proof: evidenceProof,
    path: physicalPath,
    action: bet,
    potBb: mass.positive(),
    reach: mass.positive(),
    rangeFrequency: fraction,
    positive: z.number().int().min(0).max(1326),
    candidateMass: mass,
    rangeMass: mass.positive(),
    rows: row.array().max(12),
  })
  .refine((p) => {
    const i = p.proof.identity,
      idx = i.actions.indexOf(p.action);
    return (
      i.kind === "decision" &&
      i.actor === i.seat &&
      i.actions.includes("check") &&
      idx >= 0 &&
      same(i.path, p.path) &&
      p.rows.length <= p.positive &&
      new Set(p.rows.map((r) => r.combo)).size === p.rows.length &&
      p.rows.every(
        (r) =>
          r.strategy.length === i.actions.length &&
          r.strategy[idx] > 0 &&
          Math.abs(r.strategy.reduce((a, b) => a + b, 0) - 1) < 1e-6 &&
          r.combo.slice(0, 2) !== r.combo.slice(2) &&
          !i.board.includes(r.combo.slice(0, 2)) &&
          !i.board.includes(r.combo.slice(2)),
      )
    );
  });
export type StudyPoint = z.infer<typeof point>;
function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
export const lineStudy = z
  .strictObject({
    version: z.literal("coach-underbluff/1"),
    receipt: sha,
    focus: researchFocus,
    options,
    turn: point,
    river: point,
    deals: z.strictObject({ turn: cards, river: cards }),
    paired: z.boolean(),
    opponentProtocol: z.literal("asksolver.experiment-plan/1").optional(),
    policySha256: sha.nullable(),
  })
  .refine((l) => {
    const t = l.turn.proof.identity,
      r = l.river.proof.identity;
    const fits = (p: StudyPoint, h?: string) =>
      p.proof.identity.actor === l.options.opponent && (!h || h === p.action);
    const calls = [...t.path, t.actions.indexOf(l.turn.action)];
    return (
      t.studyId === l.focus.studyId &&
      t.studyId === r.studyId &&
      t.gameId === r.gameId &&
      t.contextId === r.contextId &&
      t.board.length === 4 &&
      r.board.length === 5 &&
      same(t.board, r.board.slice(0, 4)) &&
      (!l.options.turn || t.board[3] === l.options.turn) &&
      (!l.options.river || r.board[4] === l.options.river) &&
      fits(l.turn, l.options.turnAction) &&
      fits(l.river, l.options.riverAction) &&
      same(r.path.slice(0, calls.length), calls) &&
      r.path[calls.length + 1] === r.board[4] &&
      l.deals.river.some((d) => d.card === r.board[4] && d.probability > 0) &&
      (!l.paired ||
        (!!l.policySha256 &&
          t.archiveKind === "policy-lossless-1" &&
          r.archiveKind === t.archiveKind))
    );
  });
export type LineStudy = z.infer<typeof lineStudy>;
export const defaultSelection = (l: LineStudy) => ({
  turn: l.turn.rows.map((r) => r.combo),
  river: l.river.rows.map((r) => r.combo),
});
export function menu(p: StudyPoint) {
  return p.proof.identity.actions;
}
export function pressureChange(
  point: StudyPoint,
  choice: string[],
  reduction: number,
) {
  const bi = menu(point).indexOf(point.action);
  const weight = point.rows
    .filter((row) => choice.includes(row.combo))
    .reduce((sum, row) => sum + row.jointMass * row.strategy[bi], 0);
  return ((weight / point.rangeMass) * reduction) / 100;
}
// The only optional expansion is the first check in a turn study. A
// preceding deal or flop action changes the game and the cost substantially.
export function canStartAtRoot(line: LineStudy) {
  const path = line.turn.path;
  return line.paired && path.length === 1 && typeof path[0] === "number";
}
// A local view over node-lock/2. The user chooses physical hands. A reduction
// is relative to this one bet size, never to a whole range or to all bluffs.
export function pairedLinePlan(
  line: LineStudy,
  request: LinePreview,
): LockPlan {
  const q = previewLine.parse(request);
  if (
    !line.paired ||
    (q.fromStudyRoot && !canStartAtRoot(line)) ||
    !line.policySha256 ||
    line.receipt !== q.receipt ||
    !same(q.scope.focus, line.focus) ||
    !same(q.options, line.options)
  )
    throw Error("研究或能力已变化，请重新读取两街。");
  function change(p: StudyPoint, picks: string[]) {
    const actions = menu(p),
      idx = actions.indexOf(p.action),
      back = actions.indexOf("check");
    const rows: Record<string, Record<string, number>> = {};
    for (const combo of picks) {
      const row = p.rows.find((r) => r.combo === combo);
      if (!row) throw Error("所选组合不在本次有权重的候选中。");
      const mix = row.strategy.slice();
      mix[idx] = row.strategy[idx] * (1 - q.reduction / 100);
      mix[back] += row.strategy[idx] - mix[idx];
      rows[combo] = Object.fromEntries(actions.map((a, i) => [a, mix[i]]));
    }
    return { path: p.path, actor: line.options.opponent, actions, rows };
  }
  const a = change(line.turn, q.choice.turn),
    b = change(line.river, q.choice.river);
  return lockPlan.parse({
    studyId: line.focus.studyId,
    root: q.fromStudyRoot ? [] : a.path,
    path: a.path,
    mode: "response",
    rounds: 1,
    rule: { kind: "manual", rows: a.rows },
    paired: {
      version: "node-lock/2",
      policySha256: line.policySha256,
      actor: a.actor,
      actions: a.actions,
      extra: [b],
      observe: [line.turn, line.river].map((p) => [
        ...p.path,
        menu(p).indexOf(p.action),
      ]),
      targetPctPot: 1,
    },
  });
}

// This adapter creates only a single, bounded subset of B's experiment plan.
// The solver's own schema, authenticated reader and admission remain authoritative.
export function twoStreetPlan(line: LineStudy, q: LinePreview) {
  const manual = pairedLinePlan(line, q);
  const other = q.contrast;
  if (
    !line.opponentProtocol ||
    !other ||
    !manual.paired ||
    other.peer === q.reduction
  )
    throw Error("需要两档不同的假设和支持多情景的引擎。");
  const rules = (["turn", "river"] as const).map((street) => ({
    id: street,
    preset: "underbluff",
    street,
    path: line[street].path,
    action: line[street].action,
    filter: "all",
    hands: q.choice[street],
    method: "frequency",
    change: -1,
    redistribute: "check",
  }));
  return {
    studyId: manual.studyId,
    root: manual.root,
    path: manual.path,
    mode: "response",
    rounds: 1,
    rule: {
      version: line.opponentProtocol,
      kind: "opponent",
      policySha256: manual.paired.policySha256,
      targetPctPot: 1,
      model: {
        version: "asksolver.opponent-model/1",
        name: "Two-street bet reduction",
        seat: line.options.opponent,
        conflict: "reject",
        rules,
        overrides: [],
      },
      scenarios: [q.reduction, other.peer]
        .sort((a, b) => a - b)
        .map((d) => ({ scale: d / 100, weight: 1 })),
      observe: manual.paired.observe[other.observe === "turn" ? 0 : 1],
      inspect: { index: 0, offset: 0 },
    },
  };
}
export type TwoStreetPlan = ReturnType<typeof twoStreetPlan>;
// Suggestions are editable. Avoid silently treating bet sizes, target
// frequencies, or different reductions on different streets as two scenarios.
export function suggestedCuts(question: string) {
  if (
    /底池|范围占比|[注降减少低调]([少低])?[到至]|分别|百分点|pot|bet[- ]to|(?:cut|reduce|down|lower|decrease).{0,20}\bto\s*\d|[-−+]\s*\d|\d+[.,]\d+\s*[%％]/i.test(
      question,
    )
  )
    return;
  const tokens = [...question.matchAll(/(\d+)\s*[%％]/g)];
  const levels = tokens.map((m) => Number(m[1]));
  if (!levels.length || !levels.every((n) => n > 0 && n <= 80)) return;
  const degree = levels[0];
  if (levels.length === 1) return { degree };
  const peer = levels[1];
  if (
    levels.length !== 2 ||
    peer === degree ||
    !/两档|对比|比较|对照|compare|versus|\bvs\b/i.test(question)
  )
    return;
  const between = question.slice(
    tokens[0].index! + tokens[0][0].length,
    tokens[1].index,
  );
  if (/转|河|turn|river/i.test(between)) return;
  return { degree, contrast: { peer, observe: "turn" as const } };
}
