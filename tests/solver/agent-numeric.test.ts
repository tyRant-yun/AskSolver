import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  deal,
  evaluate,
  facing,
  joint,
  near,
  showdownRank,
  weighted,
  type Game,
} from "./agent-audit/river-math.ts";

test("rank via best five handles wheel, straight flush, quads, two trips, kickers, and playing board", () => {
  const rank = (board: string, combo: string) =>
    showdownRank(board.split(" "), combo);
  const board = "As 2c 3d 4h 9s";
  assert.ok(rank(board, "5dKh") < rank(board, "5h6h"));
  assert.ok(rank(board, "5dKh") > rank(board, "AcAd"));
  assert.ok(rank("Ks Qs Js Kd Kh", "AsTs") > rank("Ks Qs Js Kd Kh", "KcQd"));
  assert.ok(rank("Ks Qs Qc Kd Kh", "Qd2h") < rank("Ks Qs Qc Kd Kh", "AcAd"));
  assert.equal(rank("Ks Qs Qc Kd Kh", "Qd2h"), rank("Ks Qs Qc Kd Kh", "QhAs"));
  assert.ok(rank("Jh 9d 2d 2c 2h", "TcQd") > rank("Jh 9d 2d 2c 2h", "Ts8c"));
  assert.equal(rank("Ah Kh Qh Jh Th", "2c3c"), rank("Ah Kh Qh Jh Th", "AsAc"));
  assert.throws(() => rank("Jh 9d 2d 2c 2h", "2c6c"));
});

test("board blockers, private collisions, zero reach, tie and a nonuniform opponent", () => {
  const game: Game = {
    board: ["Jh", "9d", "2d", "2c", "2h"],
    potBb: 2,
    hands: [
      ["QdQh", "QcTs", "4h8c"],
      ["TcQd", "8h8s", "7dTh"],
    ],
    weights: [
      [8, 2, 1],
      [0.25, 1, 0],
    ],
  };
  const mix = [
    [0.3, 0.7],
    [1, 0],
    [0, 1],
  ];
  const result = evaluate(game, 1, mix, (score) => [2 * score, 4 * score - 1]);
  const [hero, pair, absent] = result.rows;
  // TcQd blocks QdQh. Ties QcTs twice and beats 4h8c once.
  assert.equal(hero.opponentMass, 3);
  near(hero.jointMass, 0.75);
  near(hero.eq!, 2 / 3);
  near(hero.actionEv![1], 5 / 3);
  near(hero.ev!, (0.3 * 4) / 3 + (0.7 * 5) / 3);
  near(pair.eq!, 3 / 11);
  near(result.frequencies[0], (0.75 * 0.3 + 11) / 11.75);
  assert.notEqual(result.frequencies[0], weighted(game.weights[1], mix)[0]);
  assert.equal(absent.actionEv, null);
  assert.equal(absent.strategy, null);
  assert.throws(() => weighted([0, 0], [[1], [1]]));
  const bet = advance(game, 1, mix, 1);
  near(bet.weights[1][0], 0.175);
  assert.equal(game.weights[1][0], 0.25);
  const flop = { ...game, board: game.board.slice(0, 3) };
  assert.equal(joint(deal(flop, "Qd"), 1)[0].jointMass, 0);
});
test("percentage of pot, raise-to, amount above call, and uncalled excess use different bases", () => {
  const bet = facing(2250, 1688, 8900, 8900);
  near(bet.betFraction, 1688 / 2250);
  assert.equal(bet.call, 1688);
  assert.equal(bet.raiseBy, 7212);
  near(bet.raiseFraction!, 7212 / 5626);
  const short = facing(200, 300, 125);
  assert.equal(short.call, 125);
  assert.equal(short.refund, 175);
  assert.equal(short.afterCall, 450);
  near(short.odds, 125 / 450);
  assert.throws(() => facing(200, 300, 125, 400));
});

const auditRoot = process.env.ASKSOLVER_AGENT_AUDIT;
test(
  "public six-archive identity, fixed-policy EV and old vs new weight audit",
  {
    skip: auditRoot
      ? false
      : "set ASKSOLVER_AGENT_AUDIT to the public fixture directory",
  },
  async () => {
    const { auditPublic, summarize } = await import("./agent-audit/numeric.ts");
    const a = auditPublic(auditRoot!);
    assert.equal(Object.keys(summarize(a)).length, 6);
    assert.equal(a.B.storedRows[0].positive, 211);
    assert.equal(a.C.storedRows[1].positive, 229);
    assert.equal(a.B.contextId, a.C.contextId);
    assert.equal(a.M.contextId, a.G.contextId);
    assert.equal(a.Q.quality, null);
    const hero = a.A.root.rows.find((r) => r.combo === "7d7h")!;
    const [check, small, large] = hero.actionEv!;
    assert.ok(small < large && large < check);
    assert.ok(hero.strategy![1] > hero.strategy![2]);
    near(a.C.target.onReference - a.B.target.onReference, 0.1);
    assert.ok(a.C.target.achieved - a.B.target.achieved < 0.06);
    near(a.G.ip.frequencies[0] - a.Q.ip.frequencies[0], 0.08);
    near(a.M.ip.rows.find((r) => r.combo === "TcQd")!.strategy![0], 0.3);
    assert.ok(
      a.M.ip.frequencies[0] > a.G.ip.frequencies[0] &&
        a.M.ip.frequencies[0] < 0.3,
    );
    const pure = a.Q.ip.rows.find((r) => r.combo === "QcQh")!;
    assert.equal(pure.strategy![0], 0);
    assert.ok(pure.jointMass > 0 && pure.actionEv![0] > 0);
  },
);
