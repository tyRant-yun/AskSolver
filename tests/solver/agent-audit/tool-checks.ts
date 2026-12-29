// Exercise the real research API with public positions. Independent expected
// quantities come from numeric.ts. Do not use model prose as numeric input.
import assert from "node:assert/strict";
import { z } from "zod";
import { evidenceRef } from "../../../contracts/research-agent.ts";
import { pins, qa, qaWindow, type Tag } from "./public-inputs.ts";
import { lessonPath, qaPath, type PublicAudit } from "./numeric.ts";
import { near, sum, facing, weighted, type Decision } from "./river-math.ts";
import { claimErrors, sameRef, type Claim } from "./claims.ts";

export type LocalResearch = {
  call: (name: string, input: unknown) => Promise<unknown>;
  readView: (route: string, seat: number) => Promise<unknown>;
};
const vector = z.array(z.number());
const node = z.object({
  studyId: z.string(),
  gameId: z.string(),
  contextId: z.string(),
  board: z.string().array(),
  path: evidenceRef.shape.path,
  actor: z.number().nullable(),
  kind: z.string(),
  actions: z.string().array(),
  potBb: z.number(),
  frequencies: vector.nullable(),
  absoluteReach: z.number(),
  sourceLineReach: z.number().nullable(),
  ev: z.number().nullable().array(),
  eq: z.number().nullable().array(),
  units: z.object({
    amount: z.literal("cbb"),
    ev: z.literal("display-bb"),
    frequency: z.literal("fraction"),
    equity: z.literal("fraction"),
  }),
  weighting: z.literal("compatible-joint-reach"),
  harnessIdentity: z.object({
    studyId: z.string(),
    valueAvailability: z.string(),
    seat: z.number(),
    board: z.string().array(),
    path: evidenceRef.shape.path,
  }),
  assessment: z
    .object({
      halfCbb: z.number().nullable(),
      targetMet: z.boolean().nullable(),
    })
    .nullish(),
  quality: z
    .object({
      restricted: z.object({ halfNashConvPctPot: z.number() }),
      unlocked: z.object({ halfNashConvPctPot: z.number() }),
      targets: z
        .object({
          reference: z.number(),
          target: z.number(),
          onReference: z.number(),
          achieved: z.number(),
        })
        .array(),
    })
    .nullish(),
});
const hand = z.object({
  node,
  seat: z.number(),
  combo: z.string(),
  blocked: z.boolean(),
  reach: z.number(),
  jointMass: z.number(),
  opponentMass: z.number(),
  strategy: vector.nullable(),
  actionEv: vector.nullable(),
  ev: z.number().nullable(),
  eq: z.number().nullable(),
  evidence: evidenceRef,
  comboMetricFacts: z
    .object({
      kind: z.string(),
      actions: z.array(
        z.object({ fixedPolicyDeltaFromCurrentBb: z.number().nullable() }),
      ),
    })
    .nullable(),
});
function numbers(actual: number[] | null, expected: number[], eps = 1e-9) {
  assert.ok(actual);
  assert.equal(actual.length, expected.length);
  expected.forEach((v, i) => near(actual[i], v, eps));
}
export const flopMenu = ["check", "bet-to:743", "bet-to:1688"];
const lessonMenu = ["fold", "call", "raise-to:8900"];
const windowMenu = ["check", "bet-to:100"];

// A comparison requires both sides. A matching game, equal context, or
// common evaluator cannot distinguish two policies derived from one source.
export function windowProof(root: string, a: PublicAudit) {
  const digest = z.string().regex(/^[a-f0-9]{64}$/);
  const base = z.object({ policySha256: digest });
  const derived = base.extend({
    constraintSha256: digest,
    referenceStudyId: digest,
    referenceGameId: digest,
    referenceContextId: digest,
    referencePolicySha256: digest,
    referenceReportSha256: digest,
    referencePolicy: z.literal("exact"),
    referenceEncoding: z.literal("raw-average-fp32"),
    referenceRoot: evidenceRef.shape.path,
    referencePath: evidenceRef.shape.path,
  });
  const q = base.parse(qa(root).meta.provenance);
  const window = (tag: "M" | "G") => {
    const meta = qaWindow(root, tag).meta;
    const src = derived.parse(meta.provenance);
    assert.deepEqual(
      [
        src.referenceStudyId,
        src.referenceGameId,
        src.referenceContextId,
        src.referencePolicySha256,
        src.referenceRoot,
        src.referencePath,
      ],
      [
        pins.Q.id,
        a.Q.gameId,
        a.Q.contextId,
        q.policySha256,
        qaPath.slice(0, -1),
        qaPath,
      ],
    );
    const lockedRows = z
      .object({ lockedRows: z.number().int().positive() })
      .parse(meta.nodeLock).lockedRows;
    return { src, lockedRows };
  };
  const policies = { M: window("M"), G: window("G") };
  assert.notEqual(policies.M.src.policySha256, policies.G.src.policySha256);
  assert.notEqual(
    policies.M.src.constraintSha256,
    policies.G.src.constraintSha256,
  );
  return (tag: "Q" | "M" | "G", payload: unknown) => {
    const raw = z
      .object({ node: z.object({ source: z.unknown(), quality: z.unknown() }) })
      .parse(payload);
    const r = hand.parse(payload);
    const ref = {
      studyId: pins[tag].id,
      path: tag === "Q" ? qaPath : [0],
      seat: 1 as const,
      combo: "TcQd",
    };
    assert.ok(sameRef(r.evidence, ref));
    assert.deepEqual(
      [
        r.node.studyId,
        r.node.gameId,
        r.node.contextId,
        r.node.board,
        r.node.path,
        r.node.actor,
        r.node.actions,
        r.seat,
        r.combo,
      ],
      [
        ref.studyId,
        a[tag].gameId,
        a[tag].contextId,
        a[tag].ip.board,
        ref.path,
        1,
        windowMenu,
        1,
        "TcQd",
      ],
    );
    numbers(r.node.frequencies, a[tag].ip.frequencies);
    numbers(
      r.strategy,
      a[tag].ip.rows.find((row) => row.combo === "TcQd")!.strategy!,
    );
    const src =
      tag === "Q"
        ? base.parse(raw.node.source)
        : derived.parse(raw.node.source);
    assert.deepEqual(src, tag === "Q" ? q : policies[tag].src);
    if (tag !== "Q") {
      const report = z
        .object({ lockedRows: z.number(), targets: z.array(z.unknown()) })
        .parse(raw.node.quality);
      assert.equal(report.lockedRows, policies[tag].lockedRows);
      assert.equal(report.targets.length, tag === "G" ? 1 : 0);
    }
    return {
      tag,
      ref,
      src,
      lockedRows: tag === "Q" ? null : policies[tag].lockedRows,
      check: r.strategy![0],
      whole: r.node.frequencies![0],
    };
  };
}

export async function checkTools(api: LocalResearch, a: PublicAudit) {
  const operations: string[] = [];
  const rows: Claim[] = [];
  async function read(name: string, input: unknown) {
    operations.push(name);
    const reply = z
      .object({ ok: z.literal(true), data: z.unknown() })
      .parse(await api.call(name, input));
    return reply.data;
  }
  const identify = (tag: Tag, path: (string | number)[]) => ({
    studyId: pins[tag].id,
    path,
  });
  const combo = async (
    tag: Tag,
    path: (string | number)[],
    combo: string,
    seat: 0 | 1,
    includeValues = true,
  ) =>
    hand.parse(
      await read("combo.inspect", {
        ...identify(tag, path),
        seat,
        combo,
        includeValues,
      }),
    );
  const inspect = async (tag: Tag, path: (string | number)[]) =>
    read("node.inspect", {
      ...identify(tag, path),
      includeValues: false,
      includeLedger: true,
    });
  const verify = async (
    tag: Tag,
    path: (string | number)[],
    d: Decision,
    subject: string,
    menu: string[],
    pot: number,
  ) => {
    const seat = d.seat,
      ref = { ...identify(tag, path), seat, combo: subject };
    const r = await combo(tag, path, subject, seat),
      n = r.node,
      i = n.harnessIdentity;
    const row = d.rows.find((r) => r.combo === subject);
    assert.ok(
      row?.jointMass &&
        row.strategy &&
        row.actionEv &&
        row.ev !== null &&
        row.eq !== null,
    );
    assert.ok(sameRef(r.evidence, ref));
    assert.deepEqual(
      [
        r.seat,
        r.combo,
        n.studyId,
        n.gameId,
        n.contextId,
        n.path,
        n.actor,
        n.board,
        n.actions,
      ],
      [
        seat,
        subject,
        ref.studyId,
        a[tag].gameId,
        a[tag].contextId,
        path,
        seat,
        d.board,
        menu,
      ],
    );
    assert.deepEqual(
      [i.studyId, i.path, i.seat, i.board],
      [ref.studyId, path, seat, d.board],
    );
    assert.equal(
      i.valueAvailability,
      tag === "A" || tag === "B" || tag === "C"
        ? "archived-ready"
        : "fixed-policy-ready",
    );
    const eps = tag === "Q" || tag === "A" ? 1e-5 : 1e-9;
    near(n.potBb, pot);
    numbers(n.frequencies, d.frequencies);
    numbers(r.strategy, row.strategy);
    for (const k of ["reach", "jointMass", "opponentMass"] as const)
      near(r[k], row[k]);
    near(n.ev[seat]!, d.ev, eps);
    near(n.eq[seat]!, d.eq, eps);
    near(sum(n.ev as number[]), pot, eps);
    near(r.ev!, row.ev, eps);
    near(r.eq!, row.eq, eps);
    numbers(r.actionEv, row.actionEv, eps);
    for (const [index, action] of menu.entries()) {
      const want: Claim = {
        ref,
        board: d.board,
        action,
        metric: "action-ev",
        unit: "bb",
        basis: "fixed-continuation",
        state: "known",
        value: row.actionEv[index],
      };
      const actual: Claim = {
        ...want,
        ref: r.evidence,
        board: n.board,
        action: n.actions[index],
        value: r.actionEv![index],
      };
      assert.deepEqual(claimErrors(actual, want, eps), []);
      rows.push(actual);
      near(
        r.comboMetricFacts!.actions[index].fixedPolicyDeltaFromCurrentBb!,
        row.actionEv[index] - row.ev,
        eps,
      );
    }
    assert.equal(
      r.comboMetricFacts?.kind,
      row.strategy.filter((x) => x > 0).length === 1 ? "pure" : "mixed",
    );
    if (tag === "A") {
      near(n.assessment!.halfCbb!, 10.963047004);
      assert.equal(n.assessment!.targetMet, true);
    } else if (tag === "Q") {
      assert.equal(n.assessment, null);
      assert.equal(n.quality, null);
    } else {
      const truth = a[tag],
        quality = truth.quality;
      assert.ok(
        quality &&
          typeof quality.restrictedHalfPctPot === "number" &&
          typeof quality.unlockedHalfPctPot === "number" &&
          n.quality,
      );
      near(
        n.quality.restricted.halfNashConvPctPot,
        quality.restrictedHalfPctPot,
      );
      near(n.quality.unlocked.halfNashConvPctPot, quality.unlockedHalfPctPot);
      if (truth.target) {
        for (const k of ["reference", "onReference", "achieved"] as const)
          near(n.quality.targets[0][k], truth.target[k]);
        near(n.quality.targets[0].target, truth.target.onReference);
      }
    }
    if (d === a[tag].ip) {
      near(n.sourceLineReach!, a[tag].sourceLineReach, 1e-12);
      near(
        n.absoluteReach,
        tag === "A" || tag === "Q"
          ? a[tag].sourceLineReach
          : a[tag].absoluteReach,
        1e-12,
      );
    }
    return r;
  };

  const pair = await verify("A", [], a.A.root, "7d7h", flopMenu, 22.5);
  await verify("A", [], a.A.root, "7h7s", flopMenu, 22.5);
  await verify("A", lessonPath, a.A.ip, "7d7h", lessonMenu, 39.38);
  const sevens = a.A.root.rows.filter((r) => /^7.7.$/.test(r.combo));
  const group = z
    .object({
      classes: z.object({
        "77": z.object({ share: z.number(), frequencies: vector }),
      }),
    })
    .parse(
      await read("range.report", {
        ...identify("A", []),
        seat: 0,
        hand: "77",
        includeValues: true,
      }),
    ).classes["77"];
  near(group.share, sum(sevens.map((r) => r.share)));
  numbers(
    group.frequencies,
    weighted(
      sevens.map((r) => r.jointMass),
      sevens.map((r) => r.strategy),
    ),
  );
  assert.notEqual(group.frequencies[2], pair.strategy![2]);
  for (const tag of ["B", "C"] as const)
    await verify(tag, [1], a[tag].ip, "7d7h", lessonMenu, 39.38);
  await verify("B", [1, 2], a.B.oop, "7d7h", ["fold", "call"], 128.38);
  for (const tag of ["Q", "M", "G"] as const)
    await verify(
      tag,
      tag === "Q" ? qaPath : [0],
      a[tag].ip,
      "TcQd",
      windowMenu,
      2,
    );
  await verify("Q", qaPath, a.Q.ip, "ThQd", windowMenu, 2);
  await verify("Q", qaPath, a.Q.ip, "QcQh", windowMenu, 2);
  await verify("Q", [...qaPath, 1], a.Q.oop, "TcQd", ["fold", "call"], 3);
  const deferred = await combo("Q", qaPath, "TcQd", 1, false);
  assert.deepEqual(
    [
      deferred.node.harnessIdentity.valueAvailability,
      deferred.ev,
      deferred.eq,
      deferred.actionEv,
    ],
    ["deferred", null, null, null],
  );
  const zero = await combo("C", [1, 2], "8cKc", 1),
    blocked = await combo("Q", qaPath, "2c6c", 1);
  for (const row of [zero, blocked])
    assert.deepEqual(
      [
        row.jointMass,
        row.ev,
        row.eq,
        row.strategy,
        row.actionEv,
        row.comboMetricFacts,
      ],
      [0, null, null, null, null, null],
    );
  assert.equal(blocked.blocked, true);
  assert.equal(zero.blocked, false);
  const prior = await combo("C", [1], "8cKc", 1);
  assert.ok(prior.jointMass > 0 && prior.ev === 0 && prior.strategy?.[2] === 0);
  const nonactor = await combo("C", [1, 2], "7d7h", 1);
  assert.ok(
    nonactor.jointMass > 0 &&
      nonactor.ev !== null &&
      nonactor.actionEv === null &&
      nonactor.strategy === null,
  );
  assert.equal(nonactor.node.actor, 0);

  const ledger = z.object({
    ledgerFacts: z.object({
      status: z.literal("verified"),
      callCostBb: z.number().nullable(),
      actions: z
        .object({
          action: z.string(),
          toBb: z.number().nullable(),
          relativePotFraction: z.number().nullable(),
          relativePotBasis: z.string().nullable(),
          increaseAboveCallBb: z.number().nullable(),
        })
        .array(),
    }),
  });
  const flop = ledger.parse(await inspect("A", [])).ledgerFacts;
  near(flop.actions[1].relativePotFraction!, 743 / 2250);
  near(flop.actions[2].relativePotFraction!, 1688 / 2250);
  const price = facing(2250, 1688, 8900, 8900);
  const b = ledger.parse(await inspect("B", [1])).ledgerFacts;
  near(b.callCostBb!, price.call / 100);
  near(b.actions[2].toBb!, 89);
  near(b.actions[2].increaseAboveCallBb!, price.raiseBy! / 100);
  assert.equal(b.actions[2].relativePotBasis, "pot-after-call");
  near(b.actions[2].relativePotFraction!, price.raiseFraction!);
  near(ledger.parse(await inspect("B", [1, 2])).ledgerFacts.callCostBb!, 72.12);
  const nondecision = node.omit({ harnessIdentity: true });
  near(nondecision.parse(await inspect("B", [1, 2, 0])).potBb, 56.26);
  const chance = nondecision.parse(await inspect("A", [0, 0]));
  assert.deepEqual(
    [chance.kind, chance.actor, chance.actions, chance.frequencies],
    ["chance", null, [], null],
  );
  const cards = z
    .object({
      result: z.object({
        cards: z
          .object({
            card: z.string(),
            probability: z.number(),
            actions: z.string().array(),
          })
          .array(),
      }),
    })
    .parse(await read("chance.report", identify("A", [0, 0]))).result.cards;
  assert.equal(new Set(cards.map((r) => r.card)).size, 49);
  near(sum(cards.map((r) => r.probability)), 1);
  assert.deepEqual(cards.find((r) => r.card === "Ac")?.actions, [
    "check",
    "bet-to:1508",
  ]);
  const last = z
    .object({
      status: z.literal("complete"),
      steps: z
        .object({
          path: evidenceRef.shape.path,
          absoluteReach: z.number(),
          jointShare: z.number(),
          reach: z.number(),
        })
        .array(),
    })
    .parse(
      await read("range.lineage", {
        ...identify("A", lessonPath),
        seat: 1,
        target: { kind: "combo", combo: "7d7h" },
      }),
    )
    .steps.at(-1)!;
  assert.deepEqual(last.path, lessonPath);
  near(last.absoluteReach, a.A.sourceLineReach, 1e-12);
  const old = a.A.ip.rows.find((r) => r.combo === "7d7h")!;
  near(last.jointShare, old.share);
  near(last.reach, old.reach);

  const comparisons = [];
  for (const [left, right] of [
    ["B", "C"],
    ["Q", "M"],
    ["M", "G"],
  ] as const) {
    const path = left === "Q" ? qaPath : left === "B" ? [1] : [0],
      otherPath = right === "C" ? [1] : [0];
    const pair = z
      .object({
        before: node,
        after: node,
        relation: z.string(),
        weighting: z.literal("each-policy-own-reach"),
        delta: z.object({ frequencyPp: vector }),
      })
      .parse(
        await read("node.compare", {
          ...identify(left, path),
          otherStudyId: pins[right].id,
          otherPath,
          includeValues: true,
        }),
      );
    assert.deepEqual(
      [
        pair.before.studyId,
        pair.before.path,
        pair.after.studyId,
        pair.after.path,
      ],
      [pins[left].id, path, pins[right].id, otherPath],
    );
    assert.equal(
      pair.relation,
      left === "Q" ? "direct-derivation" : "matching-game",
    );
    const deltaPp =
      100 * (a[right].ip.frequencies[0] - a[left].ip.frequencies[0]);
    near(pair.delta.frequencyPp[0], deltaPp);
    comparisons.push({ left, right, relation: pair.relation, deltaPp });
  }
  const routes = [];
  for (const [tag, path, board, seat] of [
    ["A", [0, 0, "Ac"], ["9c", "6s", "2d", "Ac"], 0],
    ["A", lessonPath, a.A.ip.board, 1],
    ["Q", qaPath, a.Q.ip.board, 1],
    ["M", [0], a.M.ip.board, 1],
    ["G", [0], a.G.ip.board, 1],
  ] as const) {
    const located = z
      .object({
        evidence: evidenceRef,
        board: z.string().array(),
        route: z.string(),
      })
      .parse(await read("node.locate", { studyId: pins[tag].id, path }));
    assert.deepEqual(located.evidence, { studyId: pins[tag].id, path });
    assert.deepEqual(located.board, board);
    const screen = z
      .object({
        identity: z.string(),
        publicBoard: z.string().array(),
        player: z.number(),
        publicPath: z.array(
          z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("action"), index: z.number() }),
            z.object({ kind: z.literal("deal"), card: z.string() }),
          ]),
        ),
      })
      .parse(await api.readView(located.route, seat));
    assert.deepEqual(
      [
        screen.identity,
        screen.publicBoard,
        screen.player,
        screen.publicPath.map((p) => (p.kind === "deal" ? p.card : p.index)),
      ],
      [pins[tag].id, board, seat, path],
    );
    routes.push({ tag, route: located.route, board, path, seat });
  }
  for (const [op, input, code] of [
    [
      "combo.inspect",
      { ...identify("Q", qaPath), seat: 1, combo: "AsAd" },
      "COMBO_NOT_FOUND",
    ],
    [
      "node.compare",
      {
        ...identify("Q", qaPath),
        otherStudyId: pins.B.id,
        otherPath: [1],
        includeValues: false,
      },
      "INCOMPARABLE",
    ],
  ] as const) {
    operations.push(op);
    z.object({ ok: z.literal(false), code: z.literal(code) }).parse(
      await api.call(op, input),
    );
  }
  return {
    operations,
    rows,
    comparisons,
    routes,
    group,
    price,
    cardCount: cards.length,
    source: last,
  };
}
