import { remainingStacksFromCommitments } from "../../contracts/solver/remaining-stacks.ts";
import { createHash } from "node:crypto";
import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  allCombos,
  handByCombo,
  handClasses,
  legalCombo,
} from "../../src/modules/analysis/content.ts";
import type {
  RealInputs,
  RealSolution,
} from "../../src/modules/analysis/real-domain.ts";
import { independentRankSeven } from "./independent-hand-rank.mjs";
import { turnSelection } from "../analysis/turn-query.ts";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const hex40 = z.string().regex(/^[0-9a-f]{40}$/);
const markerSchema = z
  .object({
    protocol: z.literal("riverline-local-resident-study/1"),
    manifestSha256: digest,
    indexSha256: digest,
    nativeTreeSourceCommit: hex40,
    kernelSha256: digest,
  })
  .strict();
const fileSchema = z
  .object({
    file: z.string(),
    bytes: z.number().int().positive(),
    cells: z.number().int().positive(),
    sha256: digest,
  })
  .strict();
const manifestSchema = z.object({
  protocol: z.literal("riverline-resident-fp32-acceptance/1"),
  source: z.literal("validated-resident-replay"),
  rounds: z.literal(256),
  nodes: z.literal(2348076),
  board: z.tuple([z.literal(26), z.literal(21), z.literal(0)]),
  potCbb: z.literal(2000),
  effectiveStackCbb: z.literal(9000),
  bbOptions: z.tuple([z.literal(33), z.literal(75)]),
  sbOptions: z.tuple([z.literal(75), z.literal(100)]),
  flopOptions: z.tuple([z.literal(33), z.literal(75)]),
  turnOptions: z.tuple([z.literal(50), z.literal(75)]),
  operandEncoding: z.literal("little-endian-fp32-unnormalized-average-cfr"),
  strategyBanks: z.array(fileSchema).length(50),
  halfNashConvPct: z.number().min(0).lt(0.5),
  rangeWidths: z.tuple([z.literal(671), z.literal(451)]),
  residency: z.object({
    resident_samples: z.number().int().positive(),
    local_peak: z.number().int().positive(),
    nonlocal_peak: z.number().int().nonnegative(),
    nonlocal_base: z.number().int().nonnegative(),
  }),
});
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const entry = z.tuple([
  z.string().regex(/^([2-9TJQKA][cdhs]){2}$/),
  z.number().positive().max(1),
]);
const i = z.number().int();
const node = z.tuple([
  z.enum(["c", "d", "f", "s"]),
  i.min(-1).max(1),
  i.min(-1).max(47),
  i.nonnegative(),
  i.nonnegative(),
  z.array(z.tuple([i.min(-2).max(9000), i.nonnegative()])).max(49),
]);
const indexSchema = z
  .object({
    protocol: z.literal("riverline-resident-study-index/1"),
    board: z.tuple([card, card, card]),
    turns: z.array(card).length(49),
    hands: z.tuple([z.array(entry).length(671), z.array(entry).length(451)]),
    trunk: z.array(node).min(1).max(4096),
    group: z.array(node).min(1).max(100000),
  })
  .strict();
type N = z.output<typeof node>;
type Query = RealInputs["real_turn_solution_query"];
const keys = new Set(allCombos);
const canonical = (c: string) => (keys.has(c) ? c : c.slice(2) + c.slice(0, 2));
const parts = (c: string) => [c.slice(0, 2), c.slice(2)];
const deck = Array.from("23456789TJQKA").flatMap((r) =>
  Array.from("cdhs").map((s) => r + s),
);
const unique = (v: unknown[]) => new Set(v).size === v.length;
const cmp = (a: string, b: string) => a === b;

// At a completed board, evaluate showdown equity against compatible opponent
// reach weights. This is deliberately independent of continuation/action EV.
export function residentRiverEquity(
  hero: readonly string[][],
  villain: readonly string[][],
  heroRanks: readonly number[],
  villainRanks: readonly number[],
  villainReach: readonly number[],
  mass: readonly number[],
) {
  return hero.map(([a, b], i) => {
    if (!(mass[i] > 0)) return null;
    let numerator = 0,
      denominator = 0;
    for (let j = 0; j < villain.length; j++) {
      const w = villainReach[j],
        [c, d] = villain[j];
      if (w <= 0 || a === c || a === d || b === c || b === d) continue;
      denominator += w;
      if (heroRanks[i] === villainRanks[j]) numerator += w / 2;
      else if (heroRanks[i] > villainRanks[j]) numerator += w;
    }
    return denominator > 0 ? numerator / denominator : null;
  });
}

export const residentStudyMedia =
  "application/x-riverline-local-resident-study+json";

function data(folder: string, name: string, cap: number, pin?: string) {
  const path = join(folder, name),
    st = lstatSync(path);
  if (!st.isFile() || st.size > cap)
    throw Error("ARTIFACT_INCOMPLETE: resident library file invalid");
  const bytes = readFileSync(path);
  if (pin && createHash("sha256").update(bytes).digest("hex") !== pin)
    throw Error("ARTIFACT_INCOMPLETE: resident library checksum mismatch");
  return JSON.parse(bytes.toString("utf8"));
}
function bankDigest(path: string, size: number) {
  const fd = openSync(path, "r");
  try {
    const b = Buffer.allocUnsafe(1024 * 1024),
      digest = createHash("sha256");
    let erased = 0;
    while (erased < size) {
      const n = readSync(fd, b, 0, Math.min(size - erased, b.length), erased);
      if (!n) throw Error("ARTIFACT_INCOMPLETE: resident bank truncated");
      digest.update(b.subarray(0, n));
      erased += n;
    }
    return digest.digest("hex");
  } finally {
    closeSync(fd);
  }
}

export function residentStudyCandidates(root: string): string[] {
  const actual = realpathSync(root);
  const folderHas = (d: string) => {
    try {
      return lstatSync(join(d, "riverline-study.json")).isFile();
    } catch {
      return false;
    }
  };
  return [
    actual,
    ...readdirSync(actual, { withFileTypes: true })
      .filter((x) => x.isDirectory() && !x.isSymbolicLink())
      .slice(0, 128)
      .map((x) => join(actual, x.name)),
  ].filter(folderHas);
}

export function readResidentStudy(folder: string, verifyAll = false) {
  const actual = realpathSync(folder);
  const marker = markerSchema.parse(data(actual, "riverline-study.json", 8192));
  const m = manifestSchema.parse(
    data(actual, "manifest.json", 128 * 1024, marker.manifestSha256),
  );
  const index = indexSchema.parse(
    data(actual, "study-index.json", 8 * 1024 * 1024, marker.indexSha256),
  );
  const board = m.board.map((i) => deck[i]);
  if (
    !index.board.every((c, i) => cmp(c, board[i])) ||
    !index.turns.every((c, i) =>
      cmp(c, deck.filter((x) => !board.includes(x))[i]),
    ) ||
    m.residency.nonlocal_peak > m.residency.nonlocal_base ||
    index.trunk.length + 49 * index.group.length !== m.nodes ||
    index.hands.some(
      (h) =>
        !unique(h.map(([c]) => canonical(c))) ||
        h.some(([c]) => !keys.has(canonical(c)) || !legalCombo(c, board)),
    )
  )
    throw Error("ARTIFACT_INCOMPLETE: resident snapshot identity mismatch");
  const files = m.strategyBanks.map((b, i) => {
    const name = `bank-${String(i).padStart(2, "0")}.f32`,
      path = join(actual, name),
      st = lstatSync(path);
    if (
      b.file !== name ||
      !st.isFile() ||
      b.bytes !== st.size ||
      b.cells * 4 !== b.bytes ||
      (verifyAll && bankDigest(path, b.bytes) !== b.sha256)
    )
      throw Error("ARTIFACT_INCOMPLETE: resident strategy bank invalid");
    return path;
  });
  if (m.strategyBanks.reduce((n, b) => n + b.bytes, 0) !== 4332827576)
    throw Error("ARTIFACT_INCOMPLETE: resident policy size differs");
  const privateCards = index.hands.map((h) => h.map(([c]) => canonical(c))) as [
    string[],
    string[],
  ];
  const ranges = index.hands.map((h) =>
    Object.fromEntries(h.map(([c, w]) => [canonical(c), w])),
  ) as [Record<string, number>, Record<string, number>];
  const rootWeights = index.hands.map((h) => h.map(([, w]) => w));
  const masks = privateCards.map((cs) => cs.map(parts));
  const layouts = new Map<number, { offset: number; pitch: number }[]>();
  const widths = [671, 451];
  const boardHas = (cards: string[], c: string[]) =>
    cards.includes(c[0]) || cards.includes(c[1]);
  function layout(bank: number) {
    const prev = layouts.get(bank);
    if (prev) return prev;
    const turn = index.turns[bank - 1],
      rivers = index.turns.filter((c) => c !== turn);
    const pitch = masks.map((h) => [
      h.filter((c) => !boardHas([turn], c)).length,
      ...rivers.map((r) => h.filter((c) => !boardHas([turn, r], c)).length),
    ]);
    const out: Array<{ offset: number; pitch: number }> = [];
    let start = 0;
    for (const river of [true, false]) {
      index.group.forEach(([kind, seat, ord, , , edges], i) => {
        if (kind !== "d" || ord >= 0 !== river) return;
        const width = pitch[seat][ord + 1];
        out[i] = { offset: start, pitch: width };
        start += edges.length * width;
      });
    }
    if (start !== m.strategyBanks[bank].cells)
      throw Error("ARTIFACT_INCOMPLETE: resident bank layout mismatch");
    layouts.set(bank, out);
    return out;
  }
  const at = (bank: number, id: number): N => {
    const n =
      bank === 0 ? index.trunk[id] : index.group[id - index.trunk.length];
    if (!n) throw Error("ARTIFACT_INCOMPLETE: invalid public node");
    return n;
  };
  function strategy(id: number, bank: number, n: N, publicCards: string[]) {
    const [, p, , , offset, edges] = n;
    if (n[0] !== "d") throw Error("Unexpected non-decision");
    const shape =
      bank === 0
        ? { offset, pitch: widths[p] }
        : layout(bank)[id - index.trunk.length];
    if (
      !shape ||
      shape.offset < 0 ||
      shape.offset + shape.pitch * edges.length > m.strategyBanks[bank].cells
    )
      throw Error("ARTIFACT_INCOMPLETE: invalid resident policy offset");
    const b = Buffer.allocUnsafe(4 * shape.pitch * edges.length),
      fd = openSync(files[bank], "r");
    try {
      if (readSync(fd, b, 0, b.length, 4 * shape.offset) !== b.length)
        throw Error("ARTIFACT_INCOMPLETE: policy read truncated");
    } finally {
      closeSync(fd);
    }
    let live = 0;
    const out = masks[p].map((c) => {
      if (boardHas(publicCards, c)) return null;
      const row = edges.map((_, a) =>
        b.readFloatLE(4 * (a * shape.pitch + live)),
      );
      if (row.some((x) => !Number.isFinite(x) || x < 0))
        throw Error("ARTIFACT_INCOMPLETE: invalid policy weight");
      live++;
      const sum = row.reduce((s, x) => s + x, 0);
      return row.map((x) => (sum > 0 ? x / sum : 1 / edges.length));
    });
    if (live !== shape.pitch)
      throw Error("ARTIFACT_INCOMPLETE: policy width differs from board");
    return out;
  }

  // A single node cache serves both seats and all pages, with bounded memory.
  let riverCache:
    | {
        key: string;
        rows: Array<Array<number | null> | undefined>;
        ranks: number[][];
      }
    | undefined;
  function query(solution: RealSolution, a: Query) {
    let bank = 0,
      id = 0,
      publicCards = board.slice(),
      current = [0, 0],
      closed = [0, 0];
    let weights = rootWeights.map((w) => w.slice());
    for (const step of a.path) {
      const n = at(bank, id),
        [kind, p, , , , edges] = n;
      if (step.kind === "action") {
        if (kind !== "d" || !edges[step.index])
          throw Error("行动不属于当前节点");
        const [move, child] = edges[step.index];
        const probs = strategy(id, bank, n, publicCards);
        weights[p] = weights[p].map(
          (x, j) => x * (probs[j]?.[step.index] ?? 0),
        );
        if (move === -1) current[p] = current[1 - p];
        else if (move > 0) current[p] = move;
        id = child;
      } else {
        if (
          kind !== "c" ||
          publicCards.includes(step.card) ||
          !deck.includes(step.card)
        )
          throw Error("公共牌不属于当前节点");
        if (bank === 0) {
          bank = index.turns.indexOf(step.card) + 1;
          id = edges[0][1];
        } else {
          const rs = index.turns.filter((c) => c !== index.turns[bank - 1]);
          const edge = edges.find(([move]) => move === rs.indexOf(step.card));
          if (!edge) throw Error("公共牌不属于当前节点");
          id = edge[1];
        }
        publicCards.push(step.card);
        closed = closed.map((x, p) => x + current[p]);
        current = [0, 0];
        weights = weights.map((w, p) =>
          w.map((x, j) => (masks[p][j].includes(step.card) ? 0 : x)),
        );
      }
    }
    const n = at(bank, id),
      [kind, actor, , , , edges] = n;
    const compatible = weights.map((w, p) => {
      const v = 1 - p,
        map = new Map<string, number>(),
        both = new Map<string, number>();
      let total = 0;
      weights[v].forEach((r, j) => {
        const [a, b] = masks[v][j];
        total += r;
        map.set(a, (map.get(a) ?? 0) + r);
        map.set(b, (map.get(b) ?? 0) + r);
        both.set(privateCards[v][j], r);
      });
      return w.map((r, j) =>
        Math.max(
          0,
          r *
            (total -
              (map.get(masks[p][j][0]) ?? 0) -
              (map.get(masks[p][j][1]) ?? 0) +
              (both.get(privateCards[p][j]) ?? 0)),
        ),
      );
    });
    const joint = compatible[0].reduce((s, x) => s + x, 0);
    const decision = kind === "d",
      terminal = kind === "f" || kind === "s";
    const actions = decision
      ? edges.map(([move]) =>
          move === 0
            ? "Check"
            : move === -1
              ? "Call"
              : move === -2
                ? "Fold"
                : move === 9000 - Math.min(...closed)
                  ? `AllIn(${move})`
                  : `${Math.max(...current) > 0 ? "Raise" : "Bet"}(${move})`,
        )
      : [];
    const probs = decision ? strategy(id, bank, n, publicCards) : [];
    const marginal = new Map<string, number>();
    if (kind === "c")
      compatible.forEach((mass, p) =>
        mass.forEach((v, j) => {
          for (const c of masks[p][j])
            marginal.set(c, (marginal.get(c) ?? 0) + v);
        }),
      );
    const chanceCards =
      kind === "c"
        ? deck
            .filter((c) => !publicCards.includes(c))
            .map((c) => ({
              card: c,
              probability:
                joint > 0
                  ? Math.max(
                      0,
                      Math.min(
                        1,
                        (joint - (marginal.get(c) ?? 0)) /
                          joint /
                          (48 - publicCards.length),
                      ),
                    )
                  : null,
            }))
        : [];
    const selection = turnSelection(
      { board, pot: 2000, stack: 9000, ranges },
      privateCards,
      a,
    );
    const lookup = new Map(privateCards[a.player].map((c, j) => [c, j]));
    let equity: Array<number | null> | undefined;
    if (publicCards.length === 5) {
      const key = JSON.stringify(a.path);
      if (riverCache?.key !== key) {
        const full = publicCards.map((c) => deck.indexOf(c));
        const rankByHand = new Map<string, number>();
        const ranks = masks.map((hands, p) =>
          hands.map((c, j) => {
            if (boardHas(publicCards, c)) return 0;
            const key = privateCards[p][j],
              hit = rankByHand.get(key);
            if (hit !== undefined) return hit;
            const rank = independentRankSeven([
              ...full,
              ...c.map((x) => deck.indexOf(x)),
            ]);
            rankByHand.set(key, rank);
            return rank;
          }),
        );
        riverCache = { key, rows: [undefined, undefined], ranks };
      }
      const p = a.player,
        v = 1 - p;
      equity = riverCache.rows[p] ??= residentRiverEquity(
        masks[p],
        masks[v],
        riverCache.ranks[p],
        riverCache.ranks[v],
        weights[v],
        compatible[p],
      );
    }
    const classMass = new Map<string, number>();
    compatible[a.player].forEach((v, j) => {
      const h = handByCombo[privateCards[a.player][j]];
      classMass.set(h, (classMass.get(h) ?? 0) + v);
    });
    const invested = closed.map((v, p) => v + current[p]);
    const returned = terminal
      ? invested.map((x, p) => Math.max(0, x - invested[1 - p]))
      : [0, 0];
    return {
      solution: solution.ref,
      definition: solution.metricDefinition,
      player: a.player,
      total: selection.total,
      nextOffset:
        a.offset + a.limit < selection.total ? a.offset + a.limit : null,
      node: {
        path: a.path,
        kind: decision ? "decision" : terminal ? "terminal" : "chance",
        chanceCards,
        terminal,
        actor: decision ? actor : null,
        actions,
        board: publicCards,
        potBb:
          (2000 + invested[0] + invested[1] - returned[0] - returned[1]) / 100,
        investedBb: invested.map((x) => x / 100),
        remainingStacksBb: terminal ? null : remainingStacksFromCommitments(m.effectiveStackCbb, invested),
        streetInvestedBb: current.map((x) => x / 100),
        returnedBb: returned.map((x) => x / 100),
      },
      items: selection.selected.map((combo) => {
        const j = lookup.get(combo),
          dead = !legalCombo(combo, publicCards);
        const own = j === undefined ? 0 : weights[a.player][j],
          mass = j === undefined ? 0 : compatible[a.player][j];
        const availability = dead
          ? "dead"
          : j === undefined
            ? "outside-input-range"
            : mass <= 0
              ? "unreachable"
              : decision && actor !== a.player
                ? "not-actor"
                : "available";
        return {
          combo,
          hand: handByCombo[combo],
          dead,
          inputWeight: ranges[a.player][combo] ?? 0,
          ownReachWeight: own,
          compatibleMass: mass,
          conditionalProbability: joint > 0 ? mass / joint : null,
          availability,
          allocation:
            !dead &&
            mass > 0 &&
            decision &&
            actor === a.player &&
            j !== undefined
              ? probs[j]
              : null,
          equity: j === undefined ? null : (equity?.[j] ?? null),
          evBb: null,
          actionEvBb: null,
        };
      }),
      aggregate: {
        denominator: joint,
        frequencies: actions.map((action, a) => ({
          action,
          frequency:
            joint > 0
              ? probs.reduce(
                  (s, row, j) => s + (row?.[a] ?? 0) * compatible[actor][j],
                  0,
                ) / joint
              : null,
        })),
        classes: handClasses.map((h) => ({
          hand: h.label,
          probability: joint > 0 ? (classMass.get(h.label) ?? 0) / joint : null,
        })),
      },
    };
  }
  return { actual, marker, manifest: m, board, privateCards, ranges, query };
}
