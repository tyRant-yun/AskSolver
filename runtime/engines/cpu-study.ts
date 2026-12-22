import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  openSync,
  closeSync,
  writeSync,
  fsyncSync,
  unlinkSync,
  linkSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { TurnPath } from "../../contracts/solver/turn.ts";
import { studyMeta, studyNode } from "../../contracts/solver/offline-study.ts";
import type { CompleteTurnNode } from "./query-session.ts";

const digest = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
const encode = (v: unknown) =>
  Buffer.from(
    JSON.stringify(v, (_, x) => {
      if (typeof x === "number" && !Number.isFinite(x))
        throw Error("研究档中有非有限数值");
      return x;
    }),
  );
const steps = (p: TurnPath) =>
  p.map((s) => (s.kind === "deal" ? s.card : s.index));
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export function studyAction(label: string, facing: boolean) {
  if (["Fold", "Check", "Call"].includes(label)) return label.toLowerCase();
  const m = /^(Bet|Raise|AllIn)\(([1-9][0-9]*)\)$/.exec(label);
  if (!m) throw Error("未知的 CPU 行动");
  return (
    (m[1] === "Raise" || (m[1] === "AllIn" && facing)
      ? "raise-to:"
      : "bet-to:") + m[2]
  );
}
function compatible(cards: string[], weights: number[]) {
  let total = 0;
  const byCard = new Map<string, number>(),
    byHand = new Map<string, number>();
  const pair = (a: string, b: string) => (a < b ? a + b : b + a);
  cards.forEach((c, i) => {
    const a = c.slice(0, 2),
      b = c.slice(2),
      w = weights[i];
    total += w;
    byHand.set(pair(a, b), w);
    for (const k of [a, b]) byCard.set(k, (byCard.get(k) ?? 0) + w);
  });
  return (c: string) => {
    const a = c.slice(0, 2),
      b = c.slice(2);
    return Math.max(
      0,
      total -
        (byCard.get(a) ?? 0) -
        (byCard.get(b) ?? 0) +
        (byHand.get(pair(a, b)) ?? 0),
    );
  };
}
function seatRows(n: CompleteTurnNode, s: 0 | 1) {
  const side = n.privateCards[s],
    opp = compatible(n.privateCards[1 - s], n.weights[1 - s]);
  return side.map((combo, i) => {
    const blocked =
      n.board.includes(combo.slice(0, 2)) || n.board.includes(combo.slice(2));
    const reach = blocked ? 0 : n.weights[s][i],
      jointMass = blocked ? 0 : n.compatibleWeights[s][i];
    const opponentMass =
      reach > 0 ? jointMass / reach : blocked ? 0 : opp(combo);
    const live = jointMass > 0,
      acting = n.player === s && !blocked;
    const strategy = acting
      ? n.actions.map((_, j) => n.strategy[j * side.length + i])
      : null;
    if ((live && !reach) || (strategy && Math.abs(sum(strategy) - 1) > 1e-5))
      throw Error("CPU 组合权重或行动概率异常");
    return {
      combo,
      reach,
      opponentMass,
      jointMass,
      eq: live ? n.equity[s][i] : null,
      ev: live ? n.ev[s][i] / 100 : null,
      strategy,
      actionEv:
        acting && live
          ? n.actions.map((_, j) => n.actionEv[j * side.length + i] / 100)
          : null,
    };
  });
}
export type CpuStudyOrigin = {
  pot: number;
  stack: number;
  algorithm: string;
  rounds: number;
  inputSha256: string;
  binaryHash: string;
  quality: string;
  prefix: TurnPath;
  solution: string;
};
const maxManifest = 64 * 1024 ** 2;
const tooLarge = () =>
  Error("完整子树超过 Study 单档预算，请在下一街保存。原解仍可使用。");

// Solver Study v1 S1. Every indexed decision/chance edge must be present.
// The native binary stays in the workspace and is never embedded in the archive.
export async function writeCpuStudy(
  folder: string,
  origin: CpuStudyOrigin,
  read: (path: TurnPath) => Promise<CompleteTurnNode>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const root = await read(origin.prefix);
  const prefix = steps(origin.prefix);
  const rootMass = sum(root.compatibleWeights[0]);
  if (!rootMass) throw Error("不能从零到达节点建立研究档");
  if (root.invested[0] !== root.invested[1])
    throw Error("保存起点必须为当前街起点");
  const paid = root.invested[0];
  const game = {
    board: root.board,
    potBb: (origin.pot + 2 * paid) / 100,
    paidBb: [0, 0],
    hands: root.privateCards,
    weights: root.weights,
  };
  const gameId = digest(encode([origin.inputSha256, prefix, game]));
  mkdirSync(folder, { recursive: true });
  const tmp = join(folder, randomUUID() + ".partial");
  let fd: number | undefined = openSync(tmp, "wx");
  let size = 0;
  function append(b: Buffer) {
    if ((size += b.length) > 2 * 1024 ** 3) throw tooLarge();
    for (let i = 0; i < b.length; ) i += writeSync(fd!, b, i, b.length - i);
  }
  try {
    const nodes: unknown[] = [];
    let indexBytes = 0;
    const stack: TurnPath[] = [[]];
    while (stack.length) {
      signal.throwIfAborted();
      const path = stack.pop()!;
      const n = path.length ? await read([...origin.prefix, ...path]) : root;
      const rows = [seatRows(n, 0), seatRows(n, 1)];
      const masses = rows.map((side) => sum(side.map((r) => r.jointMass)));
      if (Math.abs(masses[0] - masses[1]) > 1e-5 * Math.max(1, ...masses))
        throw Error("双方联合质量不一致");
      const weighted = (
        s: number,
        f: (r: (typeof rows)[number][number]) => number,
      ) =>
        masses[s]
          ? sum(rows[s].map((r) => (r.jointMass ? f(r) * r.jointMass : 0))) /
            masses[s]
          : null;
      const actor = n.player;
      const actions = n.actions.map((a) =>
        studyAction(a, n.invested[0] !== n.invested[1]),
      );
      const chance = n.board.length - root.board.length;
      const absoluteReach =
        masses[0] /
        rootMass /
        (chance === 2 ? 45 * 44 : chance ? 48 - root.board.length : 1);
      const potBb =
        (origin.pot +
          (n.terminal ? 2 * Math.min(...n.invested) : sum(n.invested))) /
        100;
      const node = {
        gameId,
        path: steps(path),
        kind: n.kind,
        board: n.board,
        actor,
        actions,
        potBb,
        absoluteReach,
        frequencies:
          actor === null || !masses[actor]
            ? null
            : actions.map((_, i) => weighted(actor, (r) => r.strategy![i])),
        ev: [0, 1].map((s) => weighted(s, (r) => r.ev!)),
        eq: [0, 1].map((s) => weighted(s, (r) => r.eq!)),
      };
      studyNode.parse({ ...node, eqr: [null, null] });
      const blocks = [];
      for (const side of rows)
        for (let i = 0; i < side.length; i += 100) {
          const raw = encode(side.slice(i, i + 100)),
            block = deflateSync(raw, { level: 3 });
          if (Math.max(raw.length, block.length) > 1024 ** 2) throw tooLarge();
          blocks.push([block.length, raw.length, digest(block)]);
          append(block);
        }
      const item = [node, blocks];
      indexBytes += encode(item).length + 1;
      if (indexBytes > maxManifest) throw tooLarge();
      nodes.push(item);
      if (n.kind === "chance") {
        if (n.chanceCards.length !== 52 - n.board.length)
          throw Error("当前引擎未返回完整发牌域，请发牌后保存该街。");
        for (const { card } of n.chanceCards.slice().reverse())
          stack.push([...path, { kind: "deal", card }]);
      } else
        for (let i = actions.length - 1; i >= 0; i--)
          stack.push([...path, { kind: "action", index: i }]);
    }
    const meta = {
      gameId,
      contextId: digest(encode([origin.inputSha256, prefix])),
      currency: "bb",
      game,
      spec: { stack: origin.stack - paid },
      scope: "complete-subtree",
      mode: "fixed-policy",
      analysis: "riverline-policy-evaluation/1",
      units: {
        amount: "cbb",
        ev: "display-bb",
        quality: "centred-bb",
        frequency: "fraction",
        equity: "fraction",
      },
      provenance: {
        ...origin,
        prefix,
        nodes: nodes.length,
        sourceBoard: root.board,
      },
    };
    studyMeta.parse(meta);
    const manifest = encode({
      format: "riverline-study/1",
      meta,
      hands: root.privateCards,
      nodes,
    });
    if (manifest.length > maxManifest) throw tooLarge();
    const footer = Buffer.alloc(16);
    footer.writeBigUInt64LE(BigInt(manifest.length));
    footer.write("RLSTUDY1", 8);
    append(manifest);
    append(footer);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    signal.throwIfAborted();
    const manifestSha256 = digest(manifest);
    const archive = join(folder, manifestSha256 + ".rls");
    if (!existsSync(archive)) linkSync(tmp, archive);
    return { archive, manifestSha256, nodes: nodes.length };
  } finally {
    if (fd !== undefined) closeSync(fd);
    unlinkSync(tmp);
  }
}
