import { riverContext } from "./practice-roles.ts";
import type { Topic } from "../../src/modules/play/player-profile.ts";
import { z } from "zod";
import { observations, type Cpu } from "../research/observe.ts";
import type { OfflineStudies } from "../analysis/offline-study.ts";
import type { StudyNode } from "../../contracts/solver/offline-study.ts";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
import { practicalCombo } from "../../engines/policy-core/practical.ts";
import { hash } from "../store.ts";
import type { GameAction } from "../../src/modules/play/domain.ts";
import {
  practiceStudy,
  type PracticeQuality,
  type PracticeRoot,
  type PracticeSeat,
  type PracticeSession,
  type PracticeStudy,
  type PracticeStudyPreview,
  type PracticeStudyPage,
} from "../../src/modules/play/practice.ts";
import {
  actionPrice,
  terminalValueMatches,
  actionLabel,
  practiceSeat,
  type PracticeEvidence,
  type PracticeReview,
} from "../../src/modules/play/practice-evidence.ts";
import { riverShowdown } from "./practice-showdown.ts";
import { normalizedRoot, splitCombo } from "./practice-deal.ts";
import { legalPracticeAction } from "./practice-opponent.ts";

type Read = Awaited<ReturnType<OfflineStudies["research"]>>;
type Pause = NonNullable<PracticeSession["pause"]>;
export class PracticeMiss extends Error {
  constructor(
    readonly causeCode: Pause,
    message: string,
  ) {
    super(message);
  }
}
function match(ok: unknown, message = "档案与当前物理局面不一致"): asserts ok {
  if (!ok) throw new PracticeMiss("mismatch", message);
}
function requireReach(live: unknown): asserts live {
  if (!live)
    throw new PracticeMiss("unreachable", "此节点或组合在原解没有正到达");
}
const same = (a: unknown, b: unknown) => hash(a) === hash(b);
const money = (bb: number) => {
  const value = Math.round(bb * 100);
  match(
    Number.isSafeInteger(value) && Math.abs(value - bb * 100) < 1e-6,
    "档案金额不能精确转换为 cbb",
  );
  return value;
};
const specSchema = z.object({
  minBet: z.number().int().positive(),
  stack: z.number().int().positive(),
});

function source(studyId: string, r: Read): PracticeStudy {
  const { meta, node } = r,
    p = meta.provenance;
  match(
    meta.scope === "complete-tree" &&
      meta.mode === "fixed-policy" &&
      (meta.sourceKind === "cpu-physical-average/2" ||
        meta.sourceKind === "resident-policy/1") &&
      !!p.policySha256 &&
      meta.strategyEncoding === "raw-average-fp32" &&
      !meta.nodeLock &&
      !p.constraintSha256 &&
      !p.referenceStudyId &&
      !p.prefix?.length &&
      meta.game.paidBb.every((n) => n === 0) &&
      meta.gameId === node.gameId &&
      (r.valueStatus === "deferred" || r.valueStatus === "ready"),
    "本档不是从零投入起始的完整物理策略，不能作为同档对手",
  );
  return practiceStudy.parse({
    studyId,
    gameId: meta.gameId,
    contextId: meta.contextId,
    sourceKind: meta.sourceKind,
    policySha256: p.policySha256,
    ...(p.inputSha256 ? { inputSha256: p.inputSha256 } : {}),
    ...(p.rounds === undefined ? {} : { rounds: p.rounds }),
  });
}
function streetWeights(r: Read, seat: PracticeSeat) {
  match(
    r.node.actor === 0 && r.node.kind === "decision" && r.report?.seat === seat,
  );
  const weights: Record<string, number> = {};
  for (const row of r.report.rows) {
    if (row.blocked || row.reach === 0) continue;
    match(
      Number.isFinite(row.reach) &&
        row.reach > 0 &&
        !splitCombo(row.combo).some((c) => r.node.board.includes(c)),
    );
    const combo = practicalCombo(splitCombo(row.combo));
    match(!Object.hasOwn(weights, combo) && row.reach <= 1);
    weights[combo] = row.reach;
  }
  match(Object.keys(weights).length > 0, "研究没有本席的物理范围");
  return weights;
}
function ledger(
  r: Read,
  pot: number,
  bets: readonly number[],
  stacks: readonly number[],
) {
  const l = r.ledger;
  match(
    l?.status === "verified" &&
      l.actor === r.node.actor &&
      l.streetCommitmentsBb &&
      l.remainingStacksBb &&
      money(l.potBb) === pot &&
      money(r.node.potBb) === pot &&
      same(l.streetCommitmentsBb.map(money), bets) &&
      same(l.remainingStacksBb.map(money), stacks),
    "原档行动前底池、投入或后手无法核对",
  );
}
function action(s: PublicObservation, label: string): GameAction {
  const actor = s.actor;
  if (label === "fold" || label === "call" || label === "check")
    return { actor, kind: label };
  const hit = /^(bet|raise)-to:([1-9]\d*)$/.exec(label);
  match(hit && (hit[1] === "raise") === s.bets[actor] < s.bets[1 - actor]);
  return { actor, kind: "raise", amount: Number(hit[2]) };
}
function liveRow(r: Read, own: readonly string[]) {
  const key = practicalCombo(own);
  const rows = r.report?.rows;
  match(rows && r.report?.seat === r.node.actor);
  const row = rows.find((v) => practicalCombo(splitCombo(v.combo)) === key);
  requireReach(row && !row.blocked && row.reach > 0 && row.jointMass > 0);
  const total = rows.reduce((n, v) => n + v.jointMass, 0);
  match(
    row.strategy &&
      row.strategy.length === r.node.actions.length &&
      Math.abs(row.strategy.reduce((n, f) => n + f, 0) - 1) <= 1e-6 &&
      total >= row.jointMass,
  );
  return { row, share: row.jointMass / total, frequencies: row.strategy };
}

export type StudyReadout = Pick<
  PracticeEvidence,
  | "actions"
  | "reach"
  | "jointMass"
  | "nodeReach"
  | "share"
  | "path"
  | "indexPath"
  | "quality"
  | "selectedIndex"
  | "coverage"
  | "valueIssue"
  | "evaluatorSha256"
  | "terminalProof"
>;
export function noReadout(
  coverage: Exclude<StudyReadout["coverage"], "exact">,
): StudyReadout {
  return {
    coverage,
    actions: [],
    reach: null,
    jointMass: null,
    share: null,
    path: null,
    indexPath: null,
    quality: { state: "unknown" },
    selectedIndex: null,
  };
}

function valueIssue(e: unknown): NonNullable<StudyReadout["valueIssue"]> {
  const code = e instanceof Error && "code" in e ? e.code : undefined;
  switch (code) {
    case "POLICY_VALUE_TIMEOUT":
      return "timeout";
    case "POLICY_VALUE_RESOURCE_LIMIT":
      return "resource-limit";
    case "BUSY":
      return "busy";
    case "POLICY_VALUE_CANCELLED":
      return "cancelled";
    case "POLICY_VALUE_UNAVAILABLE":
      return "unavailable";
    default:
      return "verification";
  }
}
export function practiceStudies(studies: OfflineStudies, cpu?: Cpu) {
  const catalog = observations(studies, cpu);
  const verifiedRoots = new Map<string, string>();
  async function list(
    offset: number,
    limit: number,
  ): Promise<PracticeStudyPage> {
    const { entries, total } = await catalog.list(offset, limit);
    return {
      offset,
      total,
      entries: entries.map((e) => ({
        studyId: e.studyId,
        title: e.title,
        board: e.board,
        gameId: e.gameId,
        supported: e.storage === "policy-lossless-1" && !e.referenceStudyId,
      })),
    };
  }
  async function attach(studyId: string) {
    const entry = cpu?.find(studyId);
    if (cpu && entry) {
      match(
        entry.digest === studyId &&
          entry.analysisProfile === "fixed-policy-lazy/1",
        "请选择完整无损策略档",
      );
      await studies.trial(entry, cpu.host);
    } else if (!(await studies.hasArchive("study-" + studyId))) {
      throw new PracticeMiss("unavailable", "未找到研究，可能已移至回收站");
    }
  }
  async function current(studyId: string, r: Read) {
    if (
      r.managed
        ? cpu?.find(studyId)?.digest !== studyId
        : !(await studies.hasArchive("study-" + studyId))
    )
      throw new PracticeMiss("unavailable", "原档已不可读，请先恢复该档");
  }
  function quality(studyId: string, r: Read): PracticeQuality {
    if (
      "qualityBasis" in r.meta &&
      r.meta.qualityBasis === "gpu-checkpoint-not-evaluated"
    )
      return { state: "unknown" };
    return (
      cpu?.catalog.workbenchQuality(
        studyId,
        r.meta.gameId,
        r.rootPotBb,
        r.meta.provenance,
      ) ?? { state: "unknown" }
    );
  }
  async function load(studyId: string): Promise<PracticeStudyPreview> {
    await attach(studyId);
    const a = await studies.research(studyId, [], 0, true, false);
    const identity = source(studyId, a);
    const spec = specSchema.safeParse(a.meta.spec);
    match(spec.success, "档案缺少原始最小下注或后手，无法安全开局");
    const b = await studies.research(studyId, [], 1, true, false);
    match(
      a.node.path.length === 0 &&
        same(source(studyId, b), identity) &&
        same(a.node, b.node) &&
        same(a.meta.game.board, a.node.board),
    );
    const root = normalizedRoot({
      board: a.node.board,
      stacksCbb: [spec.data.stack, spec.data.stack],
      potCbb: money(a.rootPotBb),
      minBetCbb: spec.data.minBet,
      ranges: [streetWeights(a, 0), streetWeights(b, 1)],
      study: identity,
    });
    ledger(a, root.potCbb, [0, 0], root.stacksCbb);
    ledger(b, root.potCbb, [0, 0], root.stacksCbb);
    requireReach(
      a.node.absoluteReach > 0 &&
        [a, b].every((r) => r.report?.rows.some((row) => row.jointMass > 0)),
    );
    await current(studyId, a);
    const rootHash = hash(root);
    if (verifiedRoots.size >= 32)
      verifiedRoots.delete(verifiedRoots.keys().next().value!);
    verifiedRoots.set(studyId, rootHash);
    return { root, rootHash, quality: quality(studyId, a) };
  }

  // OfflineStudies provides immutable, validated reads. Recheck every public edge and
  // use the actual chance card, never the nearest bet, suit representative or a private hand.
  async function locate(
    root: PracticeRoot,
    s: PublicObservation,
    seat?: PracticeSeat,
    signal?: AbortSignal,
  ) {
    const study = root.study;
    match(study);
    const id = study.studyId;
    await attach(id);
    // No trust in a saved hand carrying a valid study ID alongside changed ranges.
    // Only the verified public root is cached. Every current entry and path is reread.
    match(
      (verifiedRoots.get(id) ?? (await load(id)).rootHash) === hash(root),
      "原档范围与起始条件不匹配",
    );
    const path: StudyNode["path"] = [];
    const bets = [0, 0],
      stacks = [...root.stacksCbb],
      board = [...root.board];
    let pot = root.potCbb;
    for (let i = 0; i <= s.history.length; i++) {
      signal?.throwIfAborted();
      const last = i === s.history.length;
      const r = await studies.research(
        id,
        [...path],
        last ? seat : undefined,
        last,
        false,
      );
      match(
        same(source(id, r), study) &&
          same(r.node.path, path) &&
          same(r.node.board, board) &&
          money(r.node.potBb) === pot,
      );
      requireReach(r.node.absoluteReach > 0);
      const actor = last ? s.actor : s.history[i].actor;
      match(r.node.kind === "decision" && r.node.actor === actor);
      if (last) {
        match(
          same(board, s.board) &&
            pot === s.pot &&
            same(bets, s.bets) &&
            same(stacks, s.stacks),
        );
        ledger(r, pot, bets, stacks);
        const actions = r.node.actions.map((label) => action(s, label));
        match(
          actions.every((a) => legalPracticeAction(s, a)),
          "原档策略含超出当前规则的行动",
        );
        await current(id, r);
        return { r, actions, path, id };
      }
      const evt = s.history[i];
      match(evt.street === board.length - 2);
      const actual = actionPrice(
        { bets, stacks, pot, street: evt.street },
        evt,
      );
      const index = r.node.actions.indexOf(actionLabel(actual));
      if (index < 0)
        throw new PracticeMiss("off-tree", "公开行动或下注尺度在原档树外");
      path.push(index);
      bets[actor] = actual.toCbb;
      stacks[actor] -= actual.addedCbb;
      pot += actual.addedCbb;
      const next = s.history[i + 1]?.street ?? s.street;
      if (next !== evt.street) {
        const card = s.board[board.length];
        match(next === evt.street + 1 && !!card && bets[0] === bets[1]);
        board.push(card);
        path.push(card);
        bets.fill(0);
      }
      if (path.length > 24)
        throw new PracticeMiss(
          "unavailable",
          "超过当前档案可定位的最大路径长度",
        );
    }
    throw new PracticeMiss("mismatch", "缺少决定节点");
  }

  async function atStreetStart(root: PracticeRoot, s: PublicObservation) {
    match(
      s.actor === 0 &&
        s.bets.every((v) => v === 0) &&
        s.history.every((e) => e.street < s.street),
    );
    const { r: a, path, id } = await locate(root, s, 0);
    const b = await studies.research(id, [...path], 1, true, false);
    match(same(source(id, b), root.study) && same(a.node, b.node));
    ledger(b, s.pot, s.bets, s.stacks);
    const ranges: PracticeRoot["ranges"] = [
      streetWeights(a, 0),
      streetWeights(b, 1),
    ];
    requireReach(
      [a, b].every((r) => r.report?.rows.some((row) => row.jointMass > 0)),
    );
    await current(id, b);
    return { ranges, path };
  }
  async function play(
    root: PracticeRoot,
    s: PublicObservation,
    own?: readonly string[],
  ) {
    if (!own) {
      const { actions } = await locate(root, s);
      return {
        sizesCbb: actions.flatMap((a) =>
          a.amount === undefined ? [] : [a.amount],
        ),
      };
    }
    const { r, actions, path } = await locate(root, s, practiceSeat(s.actor));
    const { frequencies } = liveRow(r, own);
    return { row: { actions, frequencies }, path };
  }
  async function review(
    root: PracticeRoot,
    s: PublicObservation,
    own: readonly string[],
    chosen: GameAction,
    signal?: AbortSignal,
    includeValues = true,
  ): Promise<StudyReadout> {
    const seat = practiceSeat(s.actor);
    const { r, path, id } = await locate(root, s, seat, signal);
    const { row, share, frequencies } = liveRow(r, own);
    const index = r.node.actions.indexOf(actionLabel(actionPrice(s, chosen)));
    const indexPath = await studies.researchIndices(id, path);
    const facts = {
      reach: row.reach,
      nodeReach: r.node.absoluteReach,
      jointMass: row.jointMass,
      share,
      path,
      indexPath,
      quality: quality(id, r),
      actions: r.node.actions.map((label, i) => ({
        label,
        frequency: frequencies[i],
        evBb: null,
      })),
    };
    if (index < 0)
      return { ...facts, coverage: "off-tree", selectedIndex: null };
    signal?.throwIfAborted();
    if (!includeValues)
      return {
        ...facts,
        coverage: "exact",
        selectedIndex: index,
        valueIssue: "deferred",
      };
    let v: Read;
    try {
      v = await studies.research(id, path, seat, true, true, signal);
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof PracticeMiss) throw error;
      // Keep the verified strategy and exact path when numerical evaluation is not available.
      await current(id, r);
      const live = await studies.research(id, path);
      match(
        same(source(id, live), root.study) &&
          same(live.node.actions, r.node.actions),
      );
      return {
        ...facts,
        coverage: "exact",
        selectedIndex: index,
        valueIssue: valueIssue(error),
      };
    }
    signal?.throwIfAborted();
    await current(id, v);
    match(
      same(source(id, v), root.study) &&
        same(v.node.path, path) &&
        same(v.node.board, s.board) &&
        same(v.node.actions, r.node.actions) &&
        v.node.actor === s.actor &&
        v.evaluation?.archiveSha256 === id &&
        v.valueStatus === "ready",
    );
    ledger(v, s.pot, s.bets, s.stacks);
    const evaluated = liveRow(v, own);
    match(
      evaluated.row.combo === row.combo &&
        evaluated.frequencies.length === frequencies.length &&
        evaluated.frequencies.every(
          (f, i) => Math.abs(f - frequencies[i]) < 1e-6,
        ),
    );
    const vector = evaluated.row.actionEv;
    match(vector !== null && vector.length === r.node.actions.length);
    const actions = facts.actions.map((a, i) => ({ ...a, evBb: vector[i] }));
    const actual = actionPrice(s, chosen);
    const terminalProof =
      actual.callCbb > 0 &&
      s.board.length === 5 &&
      (s.stacks[1 - seat] === 0 || s.stacks[seat] === actual.callCbb)
        ? riverShowdown(s.board, own, root.ranges[1 - seat])
        : undefined;
    if (terminalProof)
      match(
        terminalValueMatches(terminalProof, actual, actions),
        "跟注和弃牌的价值差与所有相容底牌的摊牌结算不符",
      );
    return {
      ...facts,
      coverage: "exact",
      selectedIndex: index,
      evaluatorSha256: v.evaluation.evaluatorSha256,
      actions,
      ...(terminalProof ? { terminalProof } : {}),
    };
  }
  // Optional descriptors for a *completed*, verified decision. Never used for grading.
  async function riverTopics(
    review: PracticeReview,
    signal: AbortSignal,
  ): Promise<Topic[]> {
    const { board, hero, path, study, combo, actual, actions } = review;
    if (
      board.length !== 5 ||
      !study ||
      !path ||
      review.verdict === "unrated" ||
      review.seat !== hero
    )
      return [];
    const id = study.studyId,
      other = practiceSeat(1 - hero);
    const tags: Topic[] = [];
    async function read(edgePath: StudyNode["path"], actor: PracticeSeat) {
      signal.throwIfAborted();
      const r = await studies.research(
        id,
        edgePath,
        other,
        true,
        false,
        signal,
      );
      match(
        same(source(id, r), study) &&
          same(r.node.path, edgePath) &&
          same(r.node.board, board) &&
          r.node.kind === "decision" &&
          r.node.actor === actor &&
          r.node.absoluteReach >= 1e-5 &&
          r.ledger?.status === "verified" &&
          r.ledger.actor === actor &&
          r.report?.seat === other,
      );
      await current(id, r);
      return { rows: r.report.rows, labels: r.node.actions };
    }
    const descriptor = (q: ReturnType<typeof riverContext>) => {
      if (q && Math.abs(q.blockedRate - q.baseRate) >= 0.03)
        tags.push("blocker");
    };
    if (actual.callCbb) {
      const edge = path.at(-1),
        prev = review.prefix.at(-1);
      if (typeof edge !== "number" || prev?.kind !== "raise") return [];
      const parent = await read(path.slice(0, -1), other);
      match(parent.labels[edge] === actionLabel(prev));
      const q = riverContext(board, combo, parent.rows, edge);
      descriptor(q);
      if (q && q.equity > 0 && q.equity < 0.5) tags.push("bluff-catch");
    } else {
      if (
        hero === 0 &&
        actions.some((x) => x.label === "check" && x.frequency >= 0.05)
      ) {
        const at = await read(path, hero);
        const q = riverContext(board, combo, at.rows);
        if (q && q.equity >= 0.75) tags.push("protection");
      }
      const bet = actions
        .map((x, i) => ({ ...x, i }))
        .filter((x) => x.label.startsWith("bet-to:") && x.frequency >= 0.05)
        .sort((a, b) => b.frequency - a.frequency)[0];
      if (bet && path.length < 24) {
        const response = await read([...path, bet.i], other);
        const idx = response.labels.indexOf("call");
        if (idx >= 0) {
          const q = riverContext(board, combo, response.rows, idx);
          descriptor(q);
          if (q && q.equity > 0.5 && q.equity <= 0.65) tags.push("thin-value");
        }
      }
    }
    return tags;
  }
  // A live hand has no access to the library browser. Only an explicit
  // request may restore the exact managed entry from this hand's receipt.
  function canRestore(study: PracticeStudy) {
    return !!cpu?.catalog
      .list()
      .entries.some(
        ({ trash, available, receipt }) =>
          trash &&
          available &&
          receipt.manifestSha256 === study.studyId &&
          receipt.gameId === study.gameId &&
          receipt.analysisProfile === "fixed-policy-lazy/1",
      );
  }
  function restore(study: PracticeStudy) {
    if (!cpu || !canRestore(study)) throw Error("回收站中没有可恢复的原研究");
    cpu.catalog.ensureWritable();
    cpu.catalog.manage({ action: "restore", key: study.studyId });
  }
  return {
    load,
    list,
    play,
    review,
    riverTopics,
    canRestore,
    restore,
    atStreetStart,
  };
}
export type PracticeStudies = ReturnType<typeof practiceStudies>;
