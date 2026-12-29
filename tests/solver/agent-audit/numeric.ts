import assert from "node:assert/strict";
import {
  lesson,
  lessonWindow,
  pins,
  qa,
  qaWindow,
  type Tag,
} from "./public-inputs.ts";
import {
  advance,
  deal,
  dot,
  evaluate,
  joint,
  near,
  sum,
  weighted,
  type Decision,
  type Game,
  type Mix,
} from "./river-math.ts";

export const lessonPath = [0, 0, "Ac", 0, 0, "3h", 1];
export const qaPath = [0, 0, "2c", 0, 0, "2h", 0];
const masses = (game: Game) => joint(game, 1).map((pair) => pair.jointMass);
function identity(
  file:
    | ReturnType<typeof lesson>
    | ReturnType<typeof qa>
    | ReturnType<typeof lessonWindow>
    | ReturnType<typeof qaWindow>,
) {
  const { gameId, contextId, provenance: p } = file.meta;
  const quality =
    "nodeLock" in file.meta
      ? file.meta.nodeLock
      : "quality" in file.meta
        ? file.meta.quality.solution
        : null;
  const rounds =
    p.rounds ?? (p.fixture === "frozen-native-packed8-5r" ? 5 : null);
  return {
    gameId,
    contextId,
    rounds,
    quality: quality
      ? {
          restrictedHalfPctPot: quality.restricted.halfNashConvPctPot,
          unlockedHalfPctPot: quality.unlocked.halfNashConvPctPot,
        }
      : p.halfCbb === undefined
        ? null
        : {
            halfCbb: p.halfCbb,
            targetCbb: p.targetCbb,
            targetMet: p.targetMet,
          },
  };
}

function street(game: Game, [oop, ip]: Mix[], card: string) {
  return deal(advance(advance(game, 0, oop, 0), 1, ip, 0), card);
}
function verifyWindow(
  source: "A" | "Q",
  game: Game,
  window: ReturnType<typeof lessonWindow> | ReturnType<typeof qaWindow>,
) {
  const path = source === "A" ? lessonPath : qaPath;
  const { provenance } = window.meta;
  assert.equal(provenance.referenceStudyId, pins[source].id);
  assert.deepEqual(provenance.referenceRoot, path.slice(0, -1));
  assert.deepEqual(provenance.referencePath, path);
  assert.deepEqual(window.meta.game.board, game.board);
  assert.deepEqual(window.meta.game.hands, game.hands);
  assert.deepEqual(window.meta.game.weights, game.weights);
  assert.equal(window.meta.game.potBb, game.potBb);
}

function response(game: Game, [bet, mix, reply]: Mix[]) {
  // P=22.5. IP faces 16.88. If OOP folds to raise-to 89, the
  // overhang comes back to IP. The entire 89 is at risk only if called.
  assert.equal(game.potBb, 22.5);
  const atBet = advance(game, 0, bet, 1);
  const atRaise = advance(atBet, 1, mix, 2);
  const ip = evaluate(atBet, 1, mix, (e, j) => {
    const [fold, call] = reply[j]!;
    return [0, 56.26 * e - 16.88, fold * 39.38 + call * (200.5 * e - 89)];
  });
  const oop = evaluate(atRaise, 0, reply, (e) => [0, 200.5 * e - 72.12]);
  return { ip, oop };
}
function checkWindow(game: Game, [check, mix, reply]: Mix[]) {
  assert.equal(game.potBb, 2);
  const turn = advance(game, 0, check, 0);
  const ip = evaluate(turn, 1, mix, (e, j) => {
    const [fold, call] = reply[j]!;
    return [2 * e, fold * 2 + call * (4 * e - 1)];
  });
  const oop = evaluate(advance(turn, 1, mix, 1), 0, reply, (e) => [
    0,
    4 * e - 1,
  ]);
  return { ip, oop };
}

function verifyPage(
  page: ReturnType<ReturnType<typeof lessonWindow>["at"]>,
  d: Decision,
) {
  const { node, rows } = page;
  assert.equal(node.actor, d.seat);
  assert.equal(rows.length, d.rows.length);
  const errors = {
    reach: 0,
    opponentMass: 0,
    jointMass: 0,
    ev: 0,
    eq: 0,
    actionEv: 0,
  };
  function check(
    metric: keyof typeof errors,
    stored: number | null,
    value: number | null,
  ) {
    if (value === null) {
      assert.equal(stored, null);
      return;
    }
    assert.ok(stored !== null);
    near(stored, value, 1e-9, metric);
    errors[metric] = Math.max(errors[metric], Math.abs(stored - value));
  }
  d.rows.forEach((row, i) => {
    const archive = rows[i];
    assert.equal(row.combo, archive.combo);
    check("reach", archive.reach, row.reach);
    if (row.jointMass)
      check("opponentMass", archive.opponentMass, row.opponentMass);
    check("jointMass", archive.jointMass, row.jointMass);
    check("ev", archive.ev, row.ev);
    check("eq", archive.eq, row.eq);
    if (!row.actionEv) {
      assert.equal(archive.actionEv, null);
      return;
    }
    assert.equal(archive.actionEv?.length, row.actionEv.length);
    row.actionEv.forEach((ev, j) =>
      check("actionEv", archive.actionEv![j], ev),
    );
  });
  d.frequencies.forEach((f, i) => near(node.frequencies[i], f));
  near(node.ev[d.seat], d.ev);
  near(sum(node.ev), node.potBb);
  near(node.eq[d.seat], d.eq);
  near(sum(node.eq), 1);
  return {
    rows: rows.length,
    positive: d.rows.filter((r) => r.jointMass > 0).length,
    maxAbsoluteError: errors,
  };
}

function sourceLine(d: Decision, source: Game) {
  // Two specified public cards with four private cards already removed.
  return d.total / sum(masses(source)) / (45 * 44);
}
function targetCheck(
  target: {
    reference: number;
    target: number;
    onReference: number;
    achieved: number;
  },
  before: Decision,
  after: Decision,
  delta: number,
) {
  const onReference = weighted(
    before.rows.map((r) => r.jointMass),
    after.rows.map((r) => r.strategy),
  )[0];
  const reference = before.frequencies[0],
    achieved = after.frequencies[0];
  near(reference, target.reference);
  near(reference + delta, target.target);
  near(onReference, target.target);
  near(onReference, target.onReference);
  near(achieved, target.achieved);
  return { reference, deltaPp: delta * 100, onReference, achieved };
}

export function auditPublic(root: string) {
  const a = lesson(root),
    q = qa(root);
  const flop = a.meta.game;
  const lessonRiver = street(street(flop, a.flop, "Ac"), a.turn, "3h");
  const qaRiver = street(street(q.meta.game, q.flop, "2c"), q.turn, "2h");
  const original = response(lessonRiver, a.river);
  const baseline = checkWindow(qaRiver, q.river);
  const flopPairs = joint(flop, 0);
  const flopMass = flopPairs.map((r) => r.jointMass);
  const total = sum(flopMass);
  const flopRoot: Decision = {
    seat: 0,
    board: flop.board,
    total,
    frequencies: weighted(flopMass, a.flop[0]),
    rows: flopPairs.map(({ weights: _, ...pair }, i) => {
      const value = a.rootValue(i);
      const strategy = a.flop[0][i]!;
      near(
        dot(strategy, value.actionEv),
        value.ev,
        0.00001,
        "stored fp32 policy identity",
      );
      return { ...pair, ...value, strategy, share: pair.jointMass / total };
    }),
    ev: sum(flopMass.map((w, i) => w * a.rootValue(i).ev)) / total,
    eq: sum(flopMass.map((w, i) => w * a.rootValue(i).eq)) / total,
  };
  function sibling(tag: "B" | "C") {
    const file = lessonWindow(root, tag);
    verifyWindow("A", lessonRiver, file);
    const bet = file.at([]),
      ipPage = file.at([1]),
      oopPage = file.at([1, 2]);
    assert.deepEqual(
      [bet, ipPage, oopPage].map((p) => p.node.actions),
      [
        ["check", "bet-to:1688"],
        ["fold", "call", "raise-to:8900"],
        ["fold", "call"],
      ],
    );
    const { ip, oop } = response(lessonRiver, [
      bet.policy,
      ipPage.policy,
      oopPage.policy,
    ]);
    const absoluteReach = ip.total / sum(masses(lessonRiver));
    near(absoluteReach, ipPage.node.absoluteReach);
    near(oop.total / sum(masses(lessonRiver)), oopPage.node.absoluteReach);
    const target = targetCheck(
      file.meta.quality.solution.targets[0],
      original.ip,
      ip,
      tag === "B" ? 0 : 0.1,
    );
    return {
      ...identity(file),
      ip,
      oop,
      target,
      absoluteReach,
      sourceLineReach: sourceLine(ip, flop),
      storedRows: [verifyPage(ipPage, ip), verifyPage(oopPage, oop)],
    };
  }
  function locked(tag: "M" | "G") {
    const file = qaWindow(root, tag);
    verifyWindow("Q", qaRiver, file);
    const { ip, oop } = checkWindow(qaRiver, file.river);
    const referenceMass = baseline.ip.rows.map((r) => r.jointMass);
    ip.rows.forEach((row, i) => near(row.jointMass, referenceMass[i]));
    let target = null;
    if (tag === "G") {
      const stored = file.meta.constraintEvidence!.referenceJointMass;
      assert.equal(stored.length, referenceMass.length);
      referenceMass.forEach((w, i) => near(stored[i], w));
      target = targetCheck(
        file.meta.nodeLock.targets[0],
        baseline.ip,
        ip,
        0.08,
      );
    } else {
      assert.equal(file.meta.nodeLock.targets.length, 0);
      near(ip.rows.find((row) => row.combo === "TcQd")!.strategy![0], 0.3);
    }
    return {
      ...identity(file),
      ip,
      oop,
      absoluteReach: 1,
      sourceLineReach: sourceLine(ip, q.meta.game),
      target,
    };
  }
  return {
    A: {
      ...identity(a),
      root: flopRoot,
      ...original,
      sourceLineReach: sourceLine(original.ip, flop),
    },
    B: sibling("B"),
    C: sibling("C"),
    Q: {
      ...identity(q),
      ...baseline,
      sourceLineReach: sourceLine(baseline.ip, q.meta.game),
    },
    M: locked("M"),
    G: locked("G"),
  };
}
export type PublicAudit = ReturnType<typeof auditPublic>;
export function summarize(audit: PublicAudit) {
  function pick({ rows, ...decision }: Decision, combo: string) {
    const row = rows.find((r) => r.combo === combo);
    assert.ok(row?.jointMass);
    return { ...decision, row };
  }
  return Object.fromEntries(
    (Object.keys(audit) as Tag[]).map((tag) => {
      const { ip, oop, ...other } = audit[tag];
      const historical = ["A", "B", "C"].includes(tag);
      return [
        tag,
        {
          ...pins[tag],
          ...other,
          ...(tag === "A" ? { root: pick(audit.A.root, "7d7h") } : {}),
          path:
            tag === "A"
              ? lessonPath
              : tag === "Q"
                ? qaPath
                : historical
                  ? [1]
                  : [0],
          ip: pick(ip, historical ? "7d7h" : "TcQd"),
          oop: pick(oop, historical ? "7d7h" : "7c8c"),
        },
      ];
    }),
  );
}
