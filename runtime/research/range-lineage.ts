import { z } from "zod";
import {
  lineageQuery,
  lineageResult,
  type LineageQuery,
  type LineageResult,
} from "../../contracts/research-lineage.ts";
import type {
  StudyNode,
  StudyRow,
  StudyMeta,
} from "../../contracts/solver/offline-study.ts";
import { researchFocus } from "../../contracts/research.ts";
import {
  harnessNodeIdentity,
  type HarnessNodeIdentity,
} from "../../contracts/research-harness.ts";
import { problem } from "./observe.ts";
import { postflopActionLineReachDetail } from "../../src/modules/analysis/postflop-line-reach.ts";
import type {EquityRangeWire} from "../../contracts/research-numeric.ts";

type Seat = LineageQuery["seat"];
type Node = StudyNode & {
  studyId: string;
  scope: StudyMeta["scope"];
  lockReference: { encoding: string };
  source: StudyMeta["provenance"];
  harnessIdentity?: HarnessNodeIdentity;
};
type Read = (
  studyId: string,
  path: StudyNode["path"],
  seat: Seat,
  includeLedger?: boolean,
  includeValues?: boolean,
  signal?: AbortSignal,
) => Promise<{
  observation: Node;
  report?: { node: StudyNode; seat: Seat; jointMass: number; rows: StudyRow[] };
}>;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const pair = (combo: string) => combo.match(/../g)!.sort().join("");
const suits = "cdhs",
  ranks = "AKQJT98765432";
const cards = [...ranks].flatMap((r) => [...suits].map((s) => r + s));
const allCombos = cards.flatMap((a, i) =>
  cards.slice(i + 1).map((b) => pair(a + b)),
);
const handOf = (combo: string) => {
  const [a, b] = combo
    .match(/../g)!
    .sort((a, b) => ranks.indexOf(a[0]) - ranks.indexOf(b[0]));
  return a[0] + b[0] + (a[0] === b[0] ? "" : a[1] === b[1] ? "s" : "o");
};
const identityFailure = () =>
  problem("EVIDENCE_MISMATCH", "范围追溯身份不一致");
export async function rangeLineage(
  input: LineageQuery,
  read: Read,
  guard = () => {},
  now = Date.now,
  admit = () => true,
  signal?: AbortSignal,
  readEquity?:(base:Awaited<ReturnType<Read>>,target:{studyId:string,path:StudyNode["path"],seat:Seat},signal:AbortSignal|undefined,guard:()=>void)=>Promise<EquityRangeWire>,
): Promise<LineageResult> {
  const q = lineageQuery.parse(input);
  const keys =
    q.target.kind === "combo"
      ? [pair(q.target.combo)]
      : q.target.kind === "hand"
        ? allCombos.filter(
            (c) =>
              handOf(c) === (q.target.kind === "hand" ? q.target.hand : ""),
          )
        : allCombos;
  const steps: LineageResult["steps"] = [];
  let equityPin:string|undefined;
  let rootRows: StudyRow[] = [];
  let root: Node | undefined,
    prev: Node | undefined,
    previousRows = new Map<string, StudyRow>(),
    stop: LineageResult["stop"] = null,
    reads = 0;
  const deadline = now() + 8000;
  for (let i = 0; i <= q.path.length; i++) {
    guard();
    if (i > 0 && now() >= deadline) {
      stop = "time-budget";
      break;
    }
    if (i > 0 && !admit()) {
      stop = "read-budget";
      break;
    }
    const path = q.path.slice(0, i),
      edge = q.path[i - 1];
    if (
      prev &&
      (typeof edge === "number"
        ? prev.kind !== "decision" || !prev.actions[edge] || prev.actor === null
        : prev.kind !== "chance" || prev.board.includes(edge))
    )
      throw problem("INVALID_PATH", "无效范围追溯路径");
    let data: Awaited<ReturnType<Read>>;
    try {
      reads++;
      // Determine the archive capability through its authenticated root.
      // Legacy-valued rows can be recovered from storage. Do not turn an
      // all-street lineage into a new fixed-policy subtree calculation.
      data = await read(q.studyId, path, q.seat, false,
        q.includeValues===true && root?.harnessIdentity?.archiveKind==="legacy-valued", signal);
      if (i===0 && q.includeValues===true &&
          data.observation.harnessIdentity?.valueAvailability==="stored-deferred") {
        guard();signal?.throwIfAborted();
        if (!admit()) {
          // Retain the genuine strategy-only prefix but do not pretend the
          // requested equity was read. Budget exhaustion is explicit.
          stop="read-budget";
        } else {
          const initial=data;
          reads++;
          data=await read(q.studyId,path,q.seat,false,true,signal);
          const a=initial.observation,b=data.observation;
          if (b.harnessIdentity?.valueAvailability!=="archived-ready"||
              !same({...a.harnessIdentity,valueAvailability:"archived-ready"},b.harnessIdentity)||
              a.absoluteReach!==b.absoluteReach||a.potBb!==b.potBb||
              !same(a.frequencies,b.frequencies)||initial.report?.jointMass!==data.report?.jointMass)
            throw identityFailure();
        }
      }
    } catch (e) {
      guard();
      if (
        !root ||
        [
          "INFORMATION_RESTRICTED",
          "EVIDENCE_MISMATCH",
          "OFFLINE_ARCHIVE_INVALID",
          "INVALID_PATH",
        ].includes(String((e as { code?: unknown })?.code))
      )
        throw e;
      stop = "archive-unavailable";
      break;
    }
    guard();
    const n = data.observation,
      r = data.report;
    if (
      n.studyId !== q.studyId ||
      !same(n.path, path) ||
      !r ||
      r.seat !== q.seat ||
      !same(r.node.path, path) ||
      r.node.gameId !== n.gameId ||
      !same(r.node.board, n.board) ||
      !same(r.node.actions, n.actions) ||
      r.node.actor !== n.actor ||
      r.node.kind !== n.kind ||
      (root &&
        (n.gameId !== root.gameId ||
          n.scope !== root.scope ||
          n.lockReference.encoding !== root.lockReference.encoding ||
          n.source.referenceStudyId !== root.source.referenceStudyId ||
          !same(n.source.referenceRoot, root.source.referenceRoot) ||
          (root.harnessIdentity &&
            (!n.harnessIdentity ||
              n.harnessIdentity.contextId !== root.harnessIdentity.contextId ||
              !same(
                n.harnessIdentity.rootBoard,
                root.harnessIdentity.rootBoard,
              )))))
    )
      throw identityFailure();
    if (
      prev &&
      !same(
        n.board,
        typeof edge === "string" ? [...prev.board, edge] : prev.board,
      )
    )
      throw identityFailure();
    root ??= n;
    let equity:EquityRangeWire|undefined,equityReadError:LineageResult["steps"][number]["equityReadError"];
    if(q.includeValues===true&&n.harnessIdentity?.archiveKind==="policy-lossless-1"){
      if(!readEquity)equityReadError="unsupported";
      else if(now()>=deadline)equityReadError="time-budget";
      else if(!admit())equityReadError="read-budget";
      else{
        // Separate reached-equity read for this physical prefix only. Never
        // use combined EV/metric-range to fill an all-street equity lineage.
        const timeout=AbortSignal.timeout(Math.max(1,Math.ceil(deadline-now())));
        const waiter=signal?AbortSignal.any([signal,timeout]):timeout;
        try{reads++;equity=await readEquity(data,{studyId:q.studyId,path,seat:q.seat},waiter,guard);guard();signal?.throwIfAborted();if(equityPin!==undefined&&equityPin!==equity.evaluation.evaluatorSha256)throw identityFailure();equityPin=equity.evaluation.evaluatorSha256;}
        catch(e){guard();signal?.throwIfAborted();if(["INFORMATION_RESTRICTED","EVIDENCE_MISMATCH","INVALID_PATH","OFFLINE_ARCHIVE_INVALID"].includes(String((e as {code?:unknown})?.code)))throw e;equityReadError=timeout.aborted?"time-budget":"unavailable";}
      }
    }
    const rows = new Map((equity?.rows??r.rows).map((row) => [pair(row.combo), row]));
    if (i === 0 && q.includeActionReach) rootRows = r.rows;
    if (rows.size !== r.rows.length) throw identityFailure();
    let own = 0,
      opp = 0,
      joint = 0,
      missing = 0,
      boardBlocked = 0,
      matching = 0,
      positiveSupport = 0,
      zeroOwnRoot = 0,
      zeroOwnAction = 0,
      zeroOpponentMass = 0,
      otherZero = 0;
    let actionNumerator = 0,
      actionDenominator = 0,
      actionKnown = true;
    for (const key of keys) {
      const blocked = key.match(/../g)!.some((c) => n.board.includes(c));
      if (blocked) {
        boardBlocked++;
        continue;
      }
      const cur = rows.get(key),
        before = previousRows.get(key);
      if (prev?.actor === q.seat && typeof edge === "number") {
        if (!before && !key.match(/../g)!.some((c) => prev!.board.includes(c)))
          actionKnown = false;
        if (before && before.jointMass > 0) {
          const p = before.strategy?.[edge];
          if (p === undefined) actionKnown = false;
          else {
            actionDenominator += before.jointMass;
            actionNumerator += before.jointMass * p;
          }
        }
      }
      if (!cur || cur.blocked) {
        missing++;
        continue;
      }
      matching++;
      own += cur.reach;
      opp += cur.opponentMass;
      joint += cur.jointMass;
      if (cur.jointMass > 0) positiveSupport++;
      else if (i === 0 && cur.reach === 0) zeroOwnRoot++;
      else if (
        prev &&
        prev.actor === q.seat &&
        typeof edge === "number" &&
        before &&
        before.reach > 0 &&
        before.strategy?.[edge] === 0 &&
        cur.reach === 0
      )
        zeroOwnAction++;
      else if (cur.reach > 0 && cur.opponentMass === 0) zeroOpponentMass++;
      else otherZero++;
    }
    const incoming: LineageResult["steps"][number]["incoming"] = !prev
      ? null
      : typeof edge === "string"
        ? { kind: "chance", card: edge }
        : prev.actor === q.seat
          ? {
              kind: "own-action",
              actor: q.seat,
              action: prev.actions[edge],
              ...(q.target.kind === "range"
                ? {
                    recordedRangeActionFrequency:
                      prev.frequencies?.[edge] ?? null,
                  }
                : {}),
              selectedJointWeightedFrequency:
                actionKnown && actionDenominator > 0
                  ? actionNumerator / actionDenominator
                  : null,
            }
          : {
              kind: "opponent-action",
              actor: prev.actor!,
              action: prev.actions[edge],
              ...(q.target.kind === "range"
                ? {
                    recordedRangeActionFrequency:
                      prev.frequencies?.[edge] ?? null,
                  }
                : {}),
            };
    // The archive may omit a compatible row. Never turn omitted rows into zero mass.
    const known = missing === 0 && matching > 0;
    const leading = new Map<
      string,
      { joint: number; weightedEq: number; known: number }
    >();
    let observedRange = 0;
    if (q.target.kind === "range")
      for (const row of rows.values()) {
        if (
          row.blocked ||
          row.jointMass <= 0 ||
          row.combo.match(/../g)!.some((c) => n.board.includes(c))
        )
          continue;
        observedRange += row.jointMass;
        const label = handOf(pair(row.combo));
        const a = leading.get(label) ?? { joint: 0, weightedEq: 0, known: 0 };
        a.joint += row.jointMass;
        if (row.eq !== null) {
          a.weightedEq += row.eq * row.jointMass;
          a.known += row.jointMass;
        }
        leading.set(label, a);
      }
    if (
      q.target.kind === "range" &&
      observedRange > r.jointMass * (1 + 1e-6) + 1e-9
    )
      throw identityFailure();
    const rangeCoverage =
      r.jointMass > 0 ? Math.min(1, observedRange / r.jointMass) : null;
    const classes =
      r.jointMass > 0
        ? [...leading.entries()]
            .sort((a, b) => b[1].joint - a[1].joint || a[0].localeCompare(b[0]))
            .slice(0, 6)
            .map(([hand, a]) => ({
              hand,
              jointShare: a.joint / r.jointMass,
              equity:
                a.known === a.joint
                  ? Math.min(1, Math.max(0, a.weightedEq / a.joint))
                  : null,
            }))
        : [];
    let foldComposition: LineageResult["steps"][number]["foldComposition"];
    const fold = n.actions.indexOf("fold");
    if (
      q.target.kind === "range" &&
      i === q.path.length &&
      n.actor === q.seat &&
      fold >= 0
    ) {
      const byClass = new Map<
        string,
        { mass: number; known: number; folded: number }
      >();
      let knownMass = 0,
        foldedMass = 0;
      for (const row of rows.values()) {
        if (
          row.blocked ||
          row.jointMass <= 0 ||
          row.combo.match(/../g)!.some((c) => n.board.includes(c))
        )
          continue;
        const label = handOf(pair(row.combo)),
          a = byClass.get(label) ?? { mass: 0, known: 0, folded: 0 };
        a.mass += row.jointMass;
        const f = row.strategy?.[fold];
        if (f !== undefined && Number.isFinite(f) && f >= 0 && f <= 1) {
          knownMass += row.jointMass;
          a.known += row.jointMass;
          foldedMass += row.jointMass * f;
          a.folded += row.jointMass * f;
        }
        byClass.set(label, a);
      }
      const denominator = r.jointMass,
        recorded = n.frequencies?.[fold] ?? null,
        coverage =
          denominator > 0 ? Math.min(1, knownMass / denominator) : null;
      const observed =
        denominator > 0 && knownMass > 0 ? foldedMass / denominator : null;
      foldComposition = {
        recordedFrequency: recorded,
        observedNodeContribution: observed,
        knownCoverage: coverage,
        matchesRecorded:
          recorded !== null &&
          observed !== null &&
          coverage !== null &&
          coverage >= 0.999999 &&
          Math.abs(recorded - observed) <= 0.0001,
        classes:
          denominator > 0
            ? [...byClass.entries()]
                .filter(([, x]) => x.folded > 0)
                .sort(
                  (a, b) =>
                    b[1].folded - a[1].folded || a[0].localeCompare(b[0]),
                )
                .slice(0, 6)
                .map(([hand, x]) => ({
                  hand,
                  nodeContribution: x.folded / denominator,
                  withinClassFrequency:
                    x.known === x.mass ? Math.min(1, x.folded / x.mass) : null,
                }))
            : [],
      };
    }
    steps.push({
      path,
      board: n.board,
      absoluteReach: n.absoluteReach,
      incoming,
      reach: known ? own : null,
      opponentMass: known && q.target.kind === "combo" ? opp : null,
      jointMass: known ? joint : null,
      observedJointMass: matching ? joint : null,
      rangeJointMass: r.jointMass,
      jointShare: known && r.jointMass > 0 ? joint / r.jointMass : null,
      matching,
      missing,
      boardBlocked,
      positiveSupport,
      zeroOwnRoot,
      zeroOwnAction,
      zeroOpponentMass,
      otherZero,
      rangeEquity: equity?.node.eq[q.seat]??n.eq[q.seat],
      ...(equity?{equityEvaluation:equity.evaluation}:{}),
      ...(equityReadError?{equityReadError}:{}),
      ...(foldComposition ? { foldComposition } : {}),
      ...(q.target.kind === "range"
        ? { observedRangeCoverage: rangeCoverage, leadingClasses: classes }
        : {}),
    });
    prev = n;
    previousRows = rows;
    if(stop!==null)break;
  }
  if (!root) throw problem("REPORT_UNAVAILABLE", "原档无可用范围");
  const supported = new Map<string, number>();
  for (const key of keys) {
    const r = previousRows.get(key);
    if (
      !r ||
      r.blocked ||
      r.jointMass <= 0 ||
      key.match(/../g)!.some((c) => prev?.board.includes(c))
    )
      continue;
    const label = q.target.kind === "range" ? handOf(key) : key;
    supported.set(label, (supported.get(label) ?? 0) + r.jointMass);
  }
  const positiveAtLast = [...supported]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([label, jointMass]) => ({ label, jointMass }));
  // The matrix conditions on the observed board. A later public card can
  // remove opponent combos, so the archived flop denominator is not enough.
  const actionReach = async (origin: Node): Promise<NonNullable<LineageResult["actionLine"]>> => {
    if (stop || !prev) return {state:"unavailable",reason:"partial"};
    if (origin.scope !== "complete-tree" || prev.kind !== "decision")
      return {state:"unavailable",reason:"unsupported"};
    if (now() >= deadline || !admit()) return {state:"unavailable",reason:"budget"};
    guard();
    signal?.throwIfAborted();
    const other = q.seat === 0 ? 1 : 0;
    reads++;
    const {observation:n,report:r} = await read(q.studyId,[],other,false,false,signal);
    guard();
    signal?.throwIfAborted();
    if (!r || r.seat !== other || n.studyId !== origin.studyId || n.gameId !== origin.gameId ||
        r.node.gameId !== origin.gameId || n.path.length || r.node.path.length ||
        !same(n.board,origin.board) || !same(r.node.board,origin.board) ||
        n.harnessIdentity?.contextId !== origin.harnessIdentity?.contextId ||
        new Set(r.rows.map(x=>pair(x.combo))).size !== r.rows.length) throw identityFailure();
    const massRows = (rows:StudyRow[]) => rows.filter(x=>!x.blocked).map(x=>({
      combo:x.combo, ownReachWeight:x.reach, compatibleMass:x.jointMass,
    }));
    const own = massRows(rootRows), opp = massRows(r.rows);
    const current = massRows([...previousRows.values()]);
    let detail;
    try {
      detail = postflopActionLineReachDetail(q.seat === 0 ? [own,opp] : [opp,own],
        origin.board, current, prev.board, q.seat);
    } catch {
      return {state:"unavailable",reason:"missing"};
    }
    let numerator=0, denominator=0;
    for (const key of keys) {
      const v = detail.combos[key];
      if (!v || v.status === "no-denominator") continue;
      if (v.status !== "available" || v.numerator == null || v.denominator == null)
        return {state:"unavailable",reason:"missing"};
      numerator += v.numerator;
      denominator += v.denominator;
    }
    return denominator > 0
      ? {state:"ready",numerator,denominator,probability:Math.min(1,numerator/denominator)}
      : {state:"unavailable",reason:"no-support"};
  };
  const actionLine = q.includeActionReach ? await actionReach(root) : undefined;
  const t: LineageResult = {
    version: 1,
    ...(actionLine ? {actionLine} : {}),
    ...q,
    gameId: root.gameId,
    status: stop ? "partial" : "complete",
    stop,
    rootStreet:
      root.board.length === 3
        ? "flop"
        : root.board.length === 4
          ? "turn"
          : "river",
    rootBasis: "study-root-only",
    scope: root.scope,
    encoding: root.lockReference.encoding,
    referenceStudyId: root.source.referenceStudyId,
    referenceRoot:
      root.source.referenceRoot && root.source.referenceRoot.length <= 24
        ? root.source.referenceRoot
        : undefined,
    reads,
    ...(stop === null &&
    prev?.harnessIdentity &&
    harnessNodeIdentity.safeParse(prev.harnessIdentity).success
      ? { harnessIdentity: prev.harnessIdentity }
      : {}),
    steps,
    positiveAtLast,
    note: "仅证实本档内的已存值；根前、未存组合与不可读分支不倒推。reach 是自身权重，不是归一化份额；jointShare 是当节点全席相容联合质量份额。opponentMass 仅对单组合有定义。zeroOwnAction 仅表示本档上一步自身权重正且所选策略为零、子节点权重为零；量化值和显示筛选不能证明原策略的精确删除。缺失为未知，observedJointMass 仅为可读行的和，positiveAtLast 是最后可读节点至多12项，非完整列表；计数按档案可确认组合。",
  };
  return lineageResult.parse(t);
}
// Conservative intent prefetch: only the current verified view and deictic requests.
// Explicit other study/line/hand requests stay in the ordinary tool-driven path.
export function lineagePrefetch(
  q: { question: string; focus?: unknown; selection?: unknown },
  evidence: unknown,
): LineageQuery | undefined {
  const user = q.question;
  if (
    !/(?:这手|这张|这个组合|这类|这个节点|这里|当前|该节点|this hand|this node)/i.test(
      user,
    ) ||
    !/(?:到达|到这|进入|出现|没了|消失|剔除|不在|留下|剩下|筛掉|reach|removed|missing)/i.test(
      user,
    ) ||
    /(?:不要|无需|不用|不必|don't|do not|对比|比较|另一|换|[2-9TJQKA]{2}[so]|[2-9TJQKA][cdhs][2-9TJQKA][cdhs])/i.test(
      user,
    )
  )
    return;
  const p = z
    .object({
      focus: researchFocus,
      node: z.object({
        studyId: z.string(),
        path: lineageQuery.shape.path,
        board: z.string().array(),
      }),
    })
    .safeParse(evidence);
  const f = researchFocus.safeParse(q.focus);
  if (
    !p.success ||
    !f.success ||
    !same(f.data, p.data.focus) ||
    p.data.node.studyId !== f.data.studyId ||
    !same(p.data.node.path, f.data.path)
  )
    return;
  // Explicit selections have additional board/seat constraints: fail closed; let the normal validated tool path resolve them.
  if (q.selection) return;
  const a = f.data;
  const broad = /(?:什么牌|哪些牌|哪些手牌|全范围|which hands)/i.test(user);
  return lineageQuery.safeParse({
    studyId: a.studyId,
    ...(/行动线到达率|到达概率|到达率|action.line reach/iu.test(user) ? {includeActionReach:true} : {}),
    path: a.path,
    seat: a.seat,
    target: broad
      ? { kind: "range" }
      : a.combo
        ? { kind: "combo", combo: a.combo }
        : a.hand
          ? { kind: "hand", hand: a.hand }
          : { kind: "range" },
  }).data;
}
