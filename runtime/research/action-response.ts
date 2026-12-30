import {
  actionResponseQuery,
  actionResponseResult,
  type ActionResponseQuery,
  type ActionResponseResult,
} from "../../contracts/research-action-response.ts";
import {
  harnessVersion,
  type HarnessNodeIdentity,
} from "../../contracts/research-harness.ts";
import {
  type RangeRead,
  readRangeSnapshot,
  validateRangeSnapshot,
} from "./range-matrix.ts";
import {
  comboKey,
  comboHand,
} from "../../src/modules/analysis/workbench-data.ts";
import { independentRankMade } from "../engines/independent-hand-rank.mjs";
import { problem } from "./observe.ts";

const deck = [..."23456789TJQKA"].flatMap((r) => [..."cdhs"].map((s) => r + s));
const physical = deck.flatMap((a, i) =>
  deck.slice(i + 1).map((b) => comboKey(a + b)),
);
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const pair = (s: string) => s.match(/../g)!;
const close = (a: number, b: number) =>
  (a === 0) === (b === 0) && Math.abs(a - b) <= Math.max(a, b) * 1e-7;
const share = (num: number, denom: number) =>
  denom > 0 ? Math.min(1, Math.max(0, num / denom)) : null;
const mismatch = () =>
  problem(
    "EVIDENCE_MISMATCH",
    "The archived parent and derived action response do not reconcile.",
  );
const invalid = () =>
  problem(
    "INVALID_PATH",
    "The requested action is not a legal archived bet/raise with an opponent response.",
  );
const sameArchive = (a: HarnessNodeIdentity, b: HarnessNodeIdentity) =>
  a.studyId === b.studyId &&
  a.gameId === b.gameId &&
  a.contextId === b.contextId &&
  a.archiveKind === b.archiveKind &&
  a.scope === b.scope &&
  a.encoding === b.encoding &&
  same(a.rootBoard, b.rootBoard) &&
  same(a.board, b.board);
const labels = ["worse", "tie", "better"] as const;
type Distribution = ActionResponseResult["parentConditional"];
type Accumulator = { expected: number; observed: number; actions: number[][] };
const blank = (n: number): Accumulator => ({
  expected: 0,
  observed: 0,
  actions: Array.from({ length: n }, () => [0, 0, 0]),
});
function distribution(a: Accumulator, actions: string[]): Distribution {
  const rows = actions.map((action, i) => {
    const triangle = a.actions[i],
      mass = triangle.reduce((x, y) => x + y, 0);
    return {
      action,
      kind:
        action === "fold"
          ? ("fold" as const)
          : action === "call"
            ? ("call" as const)
            : ("raise" as const),
      mass,
      shareOfExpectedCompatibleMass: share(mass, a.expected),
      made: labels.map((relation, j) => ({
        relation,
        mass: triangle[j],
        shareWithinAction: share(triangle[j], mass),
      })),
    };
  });
  const known = rows.reduce((a, r) => a + r.mass, 0);
  if (known > a.expected && !close(known, a.expected)) throw mismatch();
  return {
    expectedCompatibleMass: a.expected,
    observedCompatibleMass: a.observed,
    knownResponseMass: known,
    unknownResponseMass: Math.max(0, a.expected - known),
    coverage: share(known, a.expected),
    actions: rows,
  };
}

// No child path, opponent seat, other study, value-materialization flag or
// mutation is accepted from the caller. Derive everything from the parent.
export async function actionResponse(
  input: ActionResponseQuery,
  read: RangeRead,
  guard = () => {},
  signal?: AbortSignal,
  admitChild = () => true,
  withRemovalProof = false,
): Promise<ActionResponseResult> {
  const q = actionResponseQuery.parse(input);
  const checked = () => {
    guard();
    if (signal?.aborted)
      throw problem(
        "INFORMATION_RESTRICTED",
        "Action-response read cancelled.",
      );
  };
  const query = (path: ActionResponseQuery["path"], seat: 0 | 1) => ({
    studyId: q.studyId,
    path,
    seat,
    includeValues: false,
    sampleLimit: 0,
    groups: [{ id: "all", filter: { allOf: [] } }],
  });
  checked();
  const p = await readRangeSnapshot(
    query(q.path, q.seat),
    read,
    checked,
    signal,
  );
  validateRangeSnapshot(p, checked);
  const parent = p.identity,
    actionIndex = parent.actions.indexOf(q.action);
  if (
    parent.kind !== "decision" ||
    parent.actor !== q.seat ||
    actionIndex < 0 ||
    q.path.length >= 96
  )
    throw invalid();
  const board = new Set(parent.board),
    blocked = (combo: string) => pair(combo).some((x) => board.has(x));
  const target = physical.filter((h) =>
    q.target.kind === "combo"
      ? h === comboKey(q.target.combo)
      : comboHand(h) === q.target.hand,
  );
  const parentRows = new Map(p.report.rows.map((r) => [comboKey(r.combo), r]));
  const targetLegal = target.filter((h) => !blocked(h));
  if (!targetLegal.length)
    throw problem(
      "INVALID_INPUT",
      "The requested hero target is blocked by the current board.",
    );
  // The second physical archive read is charged separately by the live host.
  checked();
  if (!admitChild())
    throw problem(
      "RESOURCE_LIMIT",
      "Action-response child read exceeded the local budget.",
    );
  const childPath = [...q.path, actionIndex],
    responder = (1 - q.seat) as 0 | 1;
  const c = await readRangeSnapshot(
    query(childPath, responder),
    read,
    checked,
    signal,
  );
  validateRangeSnapshot(c, checked);
  const child = c.identity;
  if (!sameArchive(parent, child) || !same(child.path, childPath))
    throw mismatch();
  if (
    child.kind !== "decision" ||
    child.actor !== responder ||
    child.seat !== responder ||
    child.actions.some(
      (a) => a !== "fold" && a !== "call" && !a.startsWith("raise-to:"),
    )
  )
    throw invalid();
  const expectedChildJoint = p.report.rows.reduce(
    (sum, r) => sum + r.jointMass * (r.strategy?.[actionIndex] ?? 0),
    0,
  );
  if (!close(expectedChildJoint, c.report.jointMass)) throw mismatch();
  // Verify the stored actor-wide response is consistent with its actual rows.
  if (c.report.jointMass > 0) {
    const freq = c.report.node.frequencies;
    if (!freq || freq.length !== child.actions.length) throw mismatch();
    for (let k = 0; k < freq.length; k++) {
      const actual =
        c.report.rows.reduce(
          (sum, r) => sum + r.jointMass * (r.strategy?.[k] ?? 0),
          0,
        ) / c.report.jointMass;
      if (Math.abs(actual - freq[k]) > 0.0001) throw mismatch();
    }
  }
  const heroes = targetLegal.flatMap((h) => {
    const r = parentRows.get(h);
    return r ? [r] : [];
  });
  const foeRows = c.report.rows.filter((x) => !x.blocked);
  const foeLive = foeRows.filter((x) => x.reach > 0);
  const parentConditional = blank(child.actions.length),
    actualSelectedBet = blank(child.actions.length);
  const boardIds = parent.board.map((x) => deck.indexOf(x));
  const rank = (h: string) =>
    independentRankMade([...boardIds, ...pair(h).map((x) => deck.indexOf(x))]);
  const foes = foeLive.map((r) => ({
    row: r,
    cards: pair(r.combo),
    rank: rank(r.combo),
  }));
  let allMatched = true,
    steps = 0;
  const combos: ActionResponseResult["hero"]["combos"] = [];
  for (const h of heroes) {
    checked();
    const cards = pair(h.combo),
      heroRank = rank(h.combo),
      pBet = h.strategy?.[actionIndex] ?? null;
    let compatible = 0;
    for (const v of foes) {
      if ((steps++ & 127) === 0) checked();
      if (v.cards.some((x) => cards.includes(x))) continue;
      compatible += v.row.reach;
      if (h.reach === 0) continue;
      const w = h.reach * v.row.reach,
        selected = w * (pBet ?? 0),
        relation = v.rank < heroRank ? 0 : v.rank === heroRank ? 1 : 2;
      // A zero-joint-mass opponent's null strategy remains unknown even when
      // that row has positive own reach under the hypothetical hero target.
      const policy = v.row.strategy;
      if (!policy) continue;
      if (
        policy.length !== child.actions.length ||
        Math.abs(policy.reduce((a, b) => a + b, 0) - 1) > 1e-7
      )
        throw mismatch();
      for (let k = 0; k < child.actions.length; k++) {
        const f = policy[k];
        if (f === undefined || !Number.isFinite(f) || f < 0 || f > 1)
          throw mismatch();
        parentConditional.actions[k][relation] += w * f;
        actualSelectedBet.actions[k][relation] += selected * f;
      }
    }
    if (
      h.reach > 0 &&
      compatible > h.opponentMass &&
      !close(compatible, h.opponentMass)
    )
      throw mismatch();
    if (h.reach > 0 && !close(compatible, h.opponentMass)) allMatched = false;
    parentConditional.expected += h.jointMass;
    parentConditional.observed += h.reach * compatible;
    actualSelectedBet.expected += h.jointMass * (pBet ?? 0);
    actualSelectedBet.observed += h.reach * compatible * (pBet ?? 0);
    combos.push({
      combo: comboKey(h.combo),
      reach: h.reach,
      compatibleOpponentMass: h.opponentMass,
      observedCompatibleOpponentMass: compatible,
      betProbability: pBet,
    });
  }
  const fixed = distribution(parentConditional, child.actions),
    actual = distribution(actualSelectedBet, child.actions);
  function weightedEv(index: number) {
    if (index < 0 || fixed.expectedCompatibleMass === 0) return null;
    let numerator = 0;
    for (const h of heroes)
      if (h.jointMass > 0) {
        const ev = h.actionEv?.[index];
        if (ev == null) return null;
        numerator += ev * h.jointMass;
      }
    return numerator / fixed.expectedCompatibleMass;
  }
  const targetAbsentLegal = targetLegal.length - heroes.length;
  const physicalOpponentLegal =
    ((52 - parent.board.length) * (51 - parent.board.length)) / 2;
  const targetOwnReach = heroes.reduce((s, r) => s + r.reach, 0);
  const status =
    fixed.expectedCompatibleMass === 0
      ? "unavailable"
      : targetAbsentLegal > 0 ||
          !allMatched ||
          !close(fixed.knownResponseMass, fixed.expectedCompatibleMass) ||
          (actual.expectedCompatibleMass > 0 &&
            !close(actual.knownResponseMass, actual.expectedCompatibleMass))
        ? "partial"
        : "complete-observed";
  checked();
  // Filter only the already validated child. An exact hand blocks at most
  // two cards. Keep zero-joint strategies unknown, never assume a fold.
  const hero = heroes[0];
  const hole = hero && pair(hero.combo);
  const removal = withRemovalProof && q.target.kind==="combo" && status==="complete-observed" &&
    hole && child.actions.length<=12 && actual.expectedCompatibleMass>0 ? {
      live:foes.length,
      reach:foes.reduce((sum,v)=>sum+v.row.reach,0),
      excluded:foes.filter(v=>v.cards.some(c=>hole.includes(c))).map(({row})=>({
        combo:row.combo,reach:row.reach,strategy:row.strategy,
      })),
    } : undefined;
  return actionResponseResult.parse({
    ...(removal ? {removal} : {}),
    version: harnessVersion,
    method: "fixed-archived-child-response/1",
    comparison: "current-made-rank-not-showdown-equity",
    status,
    query: q,
    parent,
    child,
    actionIndex,
    coverage: {
      targetPhysical: target.length,
      targetBoardBlocked: target.length - targetLegal.length,
      targetArchivedLegal: heroes.length,
      targetAbsentLegal,
      opponentArchivedLegal: foeRows.length,
      opponentAbsentLegal: physicalOpponentLegal - foeRows.length,
      compatibleMassReconciled: allMatched,
    },
    hero: {
      ownReach: targetOwnReach,
      parentCompatibleJointMass: fixed.expectedCompatibleMass,
      actualBetJointMass: actual.expectedCompatibleMass,
      actualBetFrequency: share(
        actual.expectedCompatibleMass,
        fixed.expectedCompatibleMass,
      ),
      betActionEvBb: weightedEv(actionIndex),
      checkActionEvBb: weightedEv(parent.actions.indexOf("check")),
      combos,
    },
    actualChildRange: {
      recordedJointMass: c.report.jointMass,
      expectedJointMass: expectedChildJoint,
      recordedFrequencies: c.report.node.frequencies,
    },
    parentConditional: fixed,
    actualSelectedBet: actual,
    note: "Parent-conditional holds the archived child opponent strategy fixed and uses the target's parent reach, even if it would check. It is an off-policy what-if, not the actual betting range or a new equilibrium. Actual-selected weights also multiply each hero's recorded probability of selecting this bet. Opponent own reach is filtered for physical card compatibility, not unconditioned child joint mass. Unknown or omitted strategy is not fold or call. Worse/tie/better are current made-hand ranks including kickers, not future equity; value-target inference depends on draws, realization and future actions. All claims are limited to the stored tree and observed compatible masses.",
  });
}
