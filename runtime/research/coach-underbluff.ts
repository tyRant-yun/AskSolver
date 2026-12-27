import { z } from "zod";
import { hash } from "../store.ts";
import {
  actionId,
  physicalBoard,
  physicalCard,
  physicalPath,
  positionSeat,
  sha,
  fraction,
} from "../../contracts/research-harness.ts";
import {
  rangeAnalyzeResult,
  type RangeAnalyzeQuery,
} from "../../contracts/research-matrix.ts";
import { hand } from "../../contracts/research-paired.ts";
import type {
  ResearchOperation,
  ResearchReply,
} from "../../contracts/research.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";
import {
  lineStudy,
  type LineRequest,
  type LineStudy,
} from "../../src/modules/analysis/coach-underbluff.ts";
import { bindEvidence } from "./evidence.ts";

const node = z.object({
  studyId: sha,
  gameId: sha,
  contextId: sha,
  board: physicalBoard,
  path: physicalPath,
  kind: z.enum(["decision", "chance", "terminal"]),
  actor: positionSeat.nullable(),
  actions: actionId.array(),
  frequencies: fraction.array().nullable(),
  absoluteReach: z.number().nonnegative(),
  potBb: z.number().positive(),
  lockReference: z.object({
    paired: z.literal("node-lock/2").optional(),
    sourcePolicySha256: sha.nullish(),
  }),
});
const report = z.object({
  node,
  seat: positionSeat,
  classes: z.record(z.string(), z.object({ combos: hand.array() })),
});
const chance = z.object({
  node,
  result: z.object({
    cards: z
      .object({ card: physicalCard, probability: fraction.nullable() })
      .array()
      .min(1)
      .max(49),
  }),
});
const cap = z.object({
  operations: z.string().array(),
  lock: z
    .object({
      paired: z
        .object({
          version: z.string(),
          opponentProtocol: z.string().optional(),
        })
        .nullish(),
    })
    .nullish(),
});
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const mismatch = () => Error("研究档、牌面或行动已变化，请回原节点重新核对。");
type Node = z.infer<typeof node>;
type Read = (name: ResearchOperation, input: unknown) => Promise<ResearchReply>;

// Read-only program. Fixed shape, no commands or query fragments from a provider.
// A game with no legal bet/call/check line is not silently mapped to another size.
export async function studyUnderbluff(
  q: LineRequest,
  read: Read,
): Promise<LineStudy> {
  const { options: o } = q,
    focus = q.scope.focus!;
  const { studyId } = focus,
    seat = o.opponent,
    cache = new Map<string, Promise<Node>>();
  async function get(name: ResearchOperation, input: unknown) {
    const r = await read(name, input);
    if (!r.ok) throw Error("研究读取未完成。" + r.message);
    bindEvidence(name, input, r.data);
    return r.data;
  }
  function at(path: Node["path"]) {
    const k = JSON.stringify(path);
    let p = cache.get(k);
    if (!p) {
      p = get("node.inspect", { studyId, path }).then((raw) => {
        const n = node.parse(raw);
        if (n.studyId !== studyId || !same(n.path, path)) throw mismatch();
        return n;
      });
      cache.set(k, p);
    }
    return p;
  }
  const anchor = await at(focus.path);
  const rootBoard = anchor.board.slice(
    0,
    anchor.board.length -
      focus.path.filter((s) => typeof s === "string").length,
  );
  if (rootBoard.length === 5)
    throw Error("该档从河牌开始，请打开包含转牌的一份原始策略档。");
  function verify(n: Node) {
    if (
      n.contextId !== anchor.contextId ||
      n.gameId !== anchor.gameId ||
      n.studyId !== studyId ||
      !same(n.board, [
        ...rootBoard,
        ...n.path.filter((s) => typeof s === "string"),
      ])
    )
      throw mismatch();
    if (n.absoluteReach <= 0)
      throw Error("这条线在原档中没有到达，请改选牌或尺度。");
    return n;
  }
  const after = async (n: Node, action: string) => {
    const i = n.actions.indexOf(action);
    if (n.kind !== "decision" || i < 0)
      throw Error(
        "当前树没有可继续的过牌、下注和跟注线。请核对节点或改选尺度。",
      );
    return verify(await at([...n.path, i]));
  };
  const deals: LineStudy["deals"] = { turn: [], river: [] };
  async function deal(n: Node, key: "turn" | "river", card?: string) {
    if (n.kind !== "chance")
      throw Error("这次行动不能进入下一街，请检查全下或终局。");
    const d = chance.parse(
      await get("chance.report", { studyId, path: n.path }),
    );
    if (
      !same(verify(d.node).path, n.path) ||
      d.node.absoluteReach !== n.absoluteReach
    )
      throw mismatch();
    const allowed = d.result.cards.flatMap((c) =>
      c.probability !== null && c.probability > 0
        ? [{ card: c.card, probability: c.probability }]
        : [],
    );
    if (
      new Set(allowed.map((c) => c.card)).size !== allowed.length ||
      Math.abs(allowed.reduce((t, c) => t + c.probability, 0) - 1) > 1e-6 ||
      allowed.some((c) => n.board.includes(c.card))
    )
      throw mismatch();
    deals[key] = allowed;
    const choice =
      card ??
      allowed.slice().sort(
        (a, b) =>
          // Prefer a non-pairing example when the user did not specify
          // a card. Board pairs can empty the high-card candidate set.
          Number(n.board.some((c) => c[0] === a.card[0])) -
            Number(n.board.some((c) => c[0] === b.card[0])) ||
          b.probability - a.probability ||
          a.card.localeCompare(b.card, "en"),
      )[0]?.card;
    if (!choice || !allowed.some((c) => c.card === choice))
      throw Error("指定公共牌已被阻断或这条线未到达，请换一张。");
    return verify(await at([...n.path, choice]));
  }
  async function start() {
    if (rootBoard.length === 4) {
      if (o.turn && o.turn !== rootBoard[3]) throw mismatch();
      return verify(await at([]));
    }
    const turnIndex = focus.path.findIndex((x) => typeof x === "string");
    let n = verify(
      await at(turnIndex >= 0 ? focus.path.slice(0, turnIndex) : focus.path),
    );
    // From the flop, follow the actual chosen prefix then close it passively.
    for (let i = 0; n.kind === "decision" && i < 2; i++)
      n = await after(n, n.actions.includes("check") ? "check" : "call");
    return deal(n, "turn", o.turn ?? anchor.board[3]);
  }
  async function bet(n: Node, preferred?: string) {
    const p = n.actor === seat ? n : await after(n, "check");
    if (
      p.actor !== seat ||
      !p.actions.includes("check") ||
      !p.frequencies ||
      p.frequencies.length !== p.actions.length
    )
      throw mismatch();
    const bets = p.actions.filter((a) => a.startsWith("bet-to:"));
    const action =
      preferred ?? bets.find((a) => p.frequencies![p.actions.indexOf(a)] > 0);
    if (!action || !bets.includes(action))
      throw Error(
        (p.board.length === 4 ? "转牌" : "河牌") +
          "的 " +
          (seat ? "IP" : "OOP") +
          " 没有对应的下注尺度。两街须由同一席下注，请切换研究或席位。",
      );
    return { n: p, action };
  }
  const t = await bet(await start(), o.turnAction);
  const tCall = await after(t.n, t.action);
  const river = await deal(
    await after(tCall, "call"),
    "river",
    o.river ?? anchor.board[4],
  );
  const r = await bet(river, o.riverAction);
  const rCall = await after(r.n, r.action);
  if (
    [tCall, rCall].some((n) => n.actor === seat || !n.actions.includes("call"))
  )
    throw mismatch();
  async function point({ n, action }: typeof t, selected?: string) {
    const path = n.path;
    const input: RangeAnalyzeQuery = {
      studyId,
      path,
      seat,
      sampleLimit: 12,
      groups: [
        {
          id: "candidates",
          filter: {
            allOf: [
              selected
                ? { kind: "hand-class", hands: [selected] }
                : { kind: "made", street: "current", made: "high-card" },
            ],
          },
        },
      ],
    };
    const [raw, book] = await Promise.all([
      get("range.analyze", input),
      get("range.report", { studyId, path, seat }),
    ]);
    const {
      proof,
      groups: [g],
    } = rangeAnalyzeResult.parse(raw);
    const full = report.parse(book),
      i = proof.identity;
    if (
      i.studyId !== studyId ||
      i.gameId !== n.gameId ||
      i.contextId !== n.contextId ||
      i.seat !== seat ||
      i.actor !== seat ||
      !same(i.actions, n.actions) ||
      !same(i.board, n.board) ||
      !same(i.path, n.path) ||
      full.seat !== seat ||
      !same(verify(full.node).path, path) ||
      !same(full.node.actions, n.actions) ||
      !same(full.node.frequencies, n.frequencies) ||
      !same(g.filter, input.groups[0].filter)
    )
      throw mismatch();
    // The matrix groups use order-independent keys. The paired reader requires
    // the exact archived card spelling and order, even for suited hands.
    const native = new Map<string, string>();
    for (const c of Object.values(full.classes))
      for (const combo of c.combos) {
        const k = comboKey(combo);
        if (native.has(k)) throw mismatch();
        native.set(k, combo);
      }
    const idx = n.actions.indexOf(action);
    const rows = g.samples.flatMap((s) => {
      if (
        s.availability !== "available" ||
        !s.frequencies?.[idx] ||
        !s.jointMass
      )
        return [];
      const combo = native.get(comboKey(s.combo));
      if (!combo) throw mismatch();
      return [{ combo, jointMass: s.jointMass, strategy: s.frequencies }];
    });
    return {
      proof,
      path,
      action,
      potBb: n.potBb,
      reach: n.absoluteReach,
      rangeFrequency: n.frequencies![idx],
      positive: g.coverage.positive,
      candidateMass: g.coverage.jointMass,
      rangeMass: g.coverage.observedRangeJointMass,
      rows,
    };
  }
  const [turn, last] = await Promise.all([
    point(t, o.turnHand),
    point(r, o.riverHand),
  ]);
  const caps = cap.parse(await get("capabilities.get", { studyId }));
  const policy = t.n.lockReference.sourcePolicySha256 ?? null;
  if (policy !== (r.n.lockReference.sourcePolicySha256 ?? null))
    throw mismatch();
  const paired =
    !!policy &&
    !!t.n.lockReference.paired &&
    !!r.n.lockReference.paired &&
    caps.lock?.paired?.version === "node-lock/2" &&
    caps.operations.includes("constraint.preview") &&
    caps.operations.includes("experiment.submit") &&
    last.path.length < 24;
  const data = {
    version: "coach-underbluff/1",
    focus,
    options: o,
    turn,
    river: last,
    deals,
    paired,
    policySha256: policy,
  };
  const protocol = caps.lock?.paired?.opponentProtocol;
  // A new optional engine does not invalidate an existing single-lock notebook.
  return lineStudy.parse({
    ...data,
    receipt: hash(data),
    ...(paired && protocol === "asksolver.experiment-plan/1"
      ? { opponentProtocol: protocol }
      : {}),
  });
}
