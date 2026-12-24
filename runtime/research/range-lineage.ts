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
import { problem } from "./observe.ts";

type Seat = LineageQuery["seat"];
type Node = StudyNode & {
  studyId: string;
  scope: StudyMeta["scope"];
  lockReference: { encoding: string };
  source: StudyMeta["provenance"];
};
type Read = (
  studyId: string,
  path: StudyNode["path"],
  seat: Seat,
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
      data = await read(q.studyId, path, q.seat);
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
      (root && n.gameId !== root.gameId)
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
    const rows = new Map(r.rows.map((row) => [pair(row.combo), row]));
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
              selectedJointWeightedFrequency:
                actionKnown && actionDenominator > 0
                  ? actionNumerator / actionDenominator
                  : null,
            }
          : {
              kind: "opponent-action",
              actor: prev.actor!,
              action: prev.actions[edge],
            };
    // The archive may omit a compatible row. Never turn omitted rows into zero mass.
    const known = missing === 0 && matching > 0;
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
    });
    prev = n;
    previousRows = rows;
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
  const t: LineageResult = {
    version: 1,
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
