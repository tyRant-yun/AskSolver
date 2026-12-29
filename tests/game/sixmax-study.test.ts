import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { independentRankMade } from "../../runtime/engines/independent-hand-rank.mjs";
import {
  refineContinuation,
  stratifiedMatchups,
} from "../../scripts/sixmax-continuation.ts";
import {
  auditPayoffs,
  buildSixTree,
  classFor,
  dealer,
  solveSixStudy,
} from "../../scripts/solve-sixmax-study.ts";
import { cardId } from "../../src/modules/analysis/studio-strength.ts";
import { handClasses } from "../../src/modules/study/domain.ts";
import {
  exportSixStudy,
  loadSixStudy,
  lookupSixStudy,
  matchingSixNode,
  sixActionWeights,
  sixRequest,
} from "../../src/modules/analysis/sixmax-study.ts";
import {
  referenceRun,
  sixNodes,
  sixSeats,
  type SixPacket,
} from "../../src/modules/analysis/sixmax-study-model.ts";
import {
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";

const bundled = () =>
  readFileSync(
    new URL(
      "../../src/modules/analysis/sixmax-100-checkdown-v1.json",
      import.meta.url,
    ),
    "utf8",
  );
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, actual + " vs. " + expected);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

test("six-seat game uses physical hole cards, legal contribution trees and ties at every terminal", () => {
  const draw = dealer(44123, 8);
  for (const [index, hand] of handClasses.entries())
    for (const c of hand.combos) {
      const a = cardId(c.slice(0, 2)),
        b = cardId(c.slice(2));
      assert.equal(classFor(a, b), index);
      assert.equal(classFor(b, a), index);
    }
  const tree = buildSixTree();
  assert.equal(tree.nodes.length, 191);
  assert.equal(tree.terminals.length, 237);
  assert.deepEqual(
    new Set(tree.nodes.map((n) => n.actor)),
    new Set([0, 1, 2, 3, 4, 5]),
  );
  for (const node of tree.nodes) {
    const paid = [0, 0, 0, 0, 50, 100];
    const active = new Set(sixSeats.map(String));
    for (const key of node.history) {
      const [seat, act] = key.split(":");
      const actor = sixSeats.findIndex((s) => s === seat);
      assert.ok(active.has(seat));
      if (act === "fold") active.delete(seat);
      else if (act === "call") paid[actor] = Math.max(...paid);
      else {
        const to = Number(act.slice(9));
        assert.ok(to > Math.max(...paid) && to <= 10000);
        paid[actor] = to;
      }
    }
    assert.ok(active.has(sixSeats[node.actor]));
    assert.equal(
      node.actions.includes("call"),
      paid[node.actor] < Math.max(...paid) &&
        node.history.some((s) => s.includes("raise-to")),
    );
  }
  for (let d = 0; d < 20; d++) {
    const cards = draw().slice();
    assert.equal(new Set(cards).size, 52);
    if (d === 0) {
      // A royal flush on the board causes a split in every multiway showdown.
      cards.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 32, 36, 40, 44, 48]);
    }
    const board = [...cards.slice(12, 17)];
    const rank = sixSeats.map((_, i) =>
      independentRankMade([cards[2 * i], cards[2 * i + 1], ...board]),
    );
    for (const { paid, active, values } of auditPayoffs(cards)) {
      const live = rank.map((r, i) => (active & (1 << i) ? r : -1));
      const best = Math.max(...live);
      const winners = live.filter((r) => r === best).length;
      const commitments = paid.filter((_, i) => active & (1 << i));
      assert.equal(new Set(commitments).size, 1);
      close(sum(values), 0);
      for (let i = 0; i < 6; i++)
        close(
          values[i],
          (live[i] === best ? sum(paid) / winners : 0) - paid[i],
        );
    }
  }
  const conflict = draw().slice();
  conflict[4] = conflict[0];
  assert.throws(() => auditPayoffs(conflict), /collision/);
});

test("conditional solver matches exact plan payoffs with forced wins, losses and a royal board", () => {
  // Both live holdings identify the other exactly in this two-deal game.
  // Swap the two hands first, then condition on BTN opening 4x as often with AA.
  const holes = [
    "2d",
    "3d",
    "3h",
    "4h",
    "5d",
    "6d",
    "Ac",
    "Ad",
    "8s",
    "9s",
    "7c",
    "2s",
  ];
  const aa = classFor(cardId("Ac"), cardId("Ad"));
  const weak = classFor(cardId("7c"), cardId("2s"));
  const open = Array(169).fill(0);
  open[aa] = 1;
  open[weak] = 0.25;
  const folds = Array.from({ length: 4 }, () => Array(169).fill(1));
  const deal = (board: string[]) =>
    Uint8Array.from([...holes, ...board], cardId);
  const run = {
    ...referenceRun,
    boardsPerDeal: 1,
    refinementDeals: 2,
    refinementSteps: 512,
  };
  for (const [board, win] of [
    [["2h", "4d", "6c", "Qd", "Js"], 1],
    [["Th", "Jh", "Qh", "Kh", "Ah"], 0.5],
  ] as const) {
    const cards = deal([...board]);
    assert.equal(new Set(cards).size, 17);
    const {
      policies: [bb, ip, b4, b5],
      gapBb,
      missing,
    } = refineContinuation(() => cards, classFor, folds, open, run);
    assert.equal(missing, 169 * 169 - 2);
    let expectedGap = 0;
    for (const [h, b, q, weight] of [
      [aa, weak, win, 0.8],
      [weak, aa, 1 - win, 0.2],
    ]) {
      const three = bb[3 * b + 2],
        four = ip[3 * h + 2];
      const x = [
        ip[3 * h],
        ip[3 * h + 1],
        four * b5[2 * h],
        four * b5[2 * h + 1],
      ];
      const y = [
        bb[3 * b],
        bb[3 * b + 1],
        three * b4[3 * b],
        three * b4[3 * b + 1],
        three * b4[3 * b + 2],
      ];
      close(sum(x), 1);
      close(sum(y), 1);
      const showdown = (invested: number) =>
        q * (2 * invested + 0.5) - invested;
      const flat = showdown(2.5);
      const call3 = showdown(10);
      const matrix = [
        [1.5, flat, -2.5, -2.5, -2.5],
        [1.5, flat, call3, call3, call3],
        [1.5, flat, 10.5, showdown(24), -24],
        [1.5, flat, 10.5, showdown(24), showdown(100)],
      ];
      const upper = Math.max(
        ...matrix.map((row) => sum(row.map((v, j) => v * y[j]))),
      );
      const lower = Math.min(
        ...y.map((_, j) => sum(x.map((v, i) => v * matrix[i][j]))),
      );
      const value = q === 1 ? 1.5 : q === 0 ? -2.5 : 0.25;
      assert.ok(lower <= value + 1e-9 && upper >= value - 1e-9);
      expectedGap += (upper - lower) * weight;
    }
    close(gapBb, expectedGap);
    assert.ok(gapBb < 0.002, "gap " + gapBb);
  }
  assert.throws(
    () =>
      refineContinuation(
        () => deal(["2h", "4d", "6c", "Qd", "Js"]),
        classFor,
        folds,
        Array(169).fill(0),
        run,
      ),
    /unobserved/,
  );
});

test("stratification recovers every legal ordered matchup, including pair mirrors and suit removal", () => {
  const cards = dealer(873, 8);
  const run = { ...referenceRun, refinementDeals: 131072, boardsPerDeal: 1 };
  const folds = [1, 0.5, 0.75, 1].map((f) => Array(169).fill(f));
  let random = 14,
    deals = 0;
  const { mass, wins } = stratifiedMatchups(
    () => {
      deals++;
      return cards();
    },
    classFor,
    folds,
    run,
    () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0),
  );
  assert.equal(deals, run.refinementDeals);
  const suits = handClasses.map((h) =>
    h.combos.map((c) => [c.slice(0, 2), c.slice(2)]),
  );
  let total = 0;
  for (let a = 0; a < 169; a++)
    for (let b = 0; b < 169; b++) {
      let legal = 0;
      for (const [c, d] of suits[a])
        for (const two of suits[b])
          if (!two.includes(c) && !two.includes(d)) legal++;
      const i = 169 * a + b;
      close(mass[i], legal * 0.5 * 0.75);
      close(wins[i] + wins[169 * b + a], mass[i]);
      assert.ok(wins[i] >= 0 && wins[i] <= mass[i]);
      total += mass[i];
    }
  close(total, 1326 * 1225 * 0.5 * 0.75);
  close(mass[0], 6 * 0.5 * 0.75);
});

test("six-seat solver is deterministic and a new validation seed cannot change the policy", () => {
  const run = {
    ...referenceRun,
    batches: 2,
    batchSize: 256,
    validationDeals: 4096,
    refinementDeals: 131072,
    boardsPerDeal: 1,
    refinementSteps: 32,
  };
  const x = solveSixStudy(run).packet;
  assert.deepEqual(solveSixStudy(run).packet, x);
  const y = solveSixStudy({
    ...run,
    validationSeed: run.validationSeed + 2,
  }).packet;
  for (const [i, row] of x.nodes.entries()) {
    assert.deepEqual(row.policy, y.nodes[i].policy);
    assert.notDeepEqual(row.accepted, y.nodes[i].accepted);
    assert.ok(sum(row.accepted) > 0 && sum(row.accepted) < run.validationDeals);
  }
  assert.throws(
    () => solveSixStudy({ ...run, validationSeed: run.seed }),
    /Invalid sampling/,
  );
});

test("verified library: five public prefixes, parent factors, denominators, duplicate-safe imports and exact individual suit weights", async () => {
  const text = bundled();
  const p = await loadSixStudy(text);
  assert.equal(exportSixStudy(p).trim(), text.trim());
  assert.deepEqual(await loadSixStudy(exportSixStudy(p)), p);
  assert.ok(Object.isFrozen(p.nodes[0].policy[0]));
  for (const [i, spec] of sixNodes.entries()) {
    const q = sixRequest(spec.id);
    const data = lookupSixStudy(p, q);
    assert.equal(data.actor, spec.actor);
    assert.equal(data.rows.length, 169);
    assert.ok(data.count > 10000);
    assert.ok(data.reach > 0 && data.reach < 1);
    close(sum(data.rows.map((r) => r.probability ?? 0)), 1);
    close(sum(data.mixes.map((r) => r.frequency)), 1);
    close(sum(data.mixes.map((r) => r.seatFrequency)), 1);
    if (i === 0)
      assert.ok(data.mixes[1].frequency - data.mixes[1].seatFrequency > 0.01);
    if (i === 4)
      assert.ok(data.mixes[1].seatFrequency - data.mixes[1].frequency > 0.03);
    for (const row of data.rows) {
      if (row.policy) close(sum(row.policy), 1);
      if (!row.samples) assert.equal(row.policy, null);
    }
    for (const [j, action] of spec.actions.entries()) {
      const w = sixActionWeights(p, q, action);
      close(
        sum(Object.values(w)) / 10000 / data.ownMass,
        data.mixes[j].seatFrequency,
      );
      const restored = parseRange(rangeText(w), "percent");
      for (const [h, hand] of handClasses.entries()) {
        const expected =
          p.nodes[i].ownReach[h] * (p.nodes[i].policy[h]?.[j] ?? 0) * 10000;
        for (const c of hand.combos) {
          close(w[c] ?? 0, expected);
          close(restored[c] ?? 0, expected);
        }
      }
    }
    if (i === 2)
      assert.deepEqual(
        p.nodes[i].ownReach,
        p.nodes[0].policy.map((r) => r![1]),
      );
    if (i === 3)
      assert.deepEqual(
        p.nodes[i].ownReach,
        p.nodes[1].policy.map((r) => r![2]),
      );
  }
  const q = sixRequest("bb-vs-open");
  for (const change of [
    { table: "hu" },
    { seats: ["BB", "BTN"] },
    { rake: "5%" },
    { stackCbb: 9900 },
    { anteCbb: 2 },
    { openToCbb: 200 },
    { threeToCbb: 950 },
    { fourToCbb: 2500 },
    { actor: "SB" },
    { history: q.history.slice(0, -1) },
    { history: [...q.history, "BB:call"] },
    { deadCards: ["As"] },
    { actions: ["fold", "call"] },
    { postflop: "normal" },
    { extra: "ignored" },
  ]) {
    assert.throws(() => lookupSixStudy(p, { ...q, ...change }), /six-/);
  }
  assert.throws(() => lookupSixStudy(structuredClone(p), q), /integrity/);
  assert.throws(() => sixActionWeights(p, q, "raise-to-2400"), /tree/);
  const line = {
    slot: "defend" as const,
    sizes: { stack: "100", open: "2.50", three: "10", four: "24" },
  };
  assert.equal(
    matchingSixNode({ ...line, pair: ["BTN", "BB"] }),
    "btn-vs-three",
  );
  assert.equal(matchingSixNode({ ...line, pair: ["SB", "BB"] }), undefined);
  assert.equal(
    matchingSixNode({
      ...line,
      pair: ["BTN", "BB"],
      sizes: { ...line.sizes, open: "2.501" },
    }),
    undefined,
  );
  assert.equal(matchingSixNode(line), undefined);
});

test("foreign or damaged files fail closed even when every frequency vector still sums to one", async () => {
  const original = bundled();
  const changes: [(p: SixPacket) => void, RegExp][] = [
    [
      (p) => {
        Object.assign(p.model, { game: "HU" });
      },
      /model/,
    ],
    [
      (p) => {
        Object.assign(p.model, { rake: "5%" });
      },
      /model/,
    ],
    [
      (p) => {
        p.run = { ...p.run, seed: p.run.seed + 1 };
      },
      /model/,
    ],
    [
      (p) => {
        p.hands.reverse();
      },
      /hands/,
    ],
    [
      (p) => {
        p.nodes[1].history.pop();
      },
      /tree/,
    ],
    [
      (p) => {
        p.nodes[0].policy[0]![1] = 2;
      },
      /schema/,
    ],
    [
      (p) => {
        p.nodes[2].ownReach[0] = 0.987654321;
      },
      /policy/,
    ],
    [
      (p) => {
        p.nodes[0].accepted.fill(0);
      },
      /coverage/,
    ],
    [
      (p) => {
        p.nodes[1].accepted[0]++;
      },
      /integrity/,
    ],
    [
      (p) => {
        p.nodes[4].policy[0]!.reverse();
      },
      /integrity/,
    ],
  ];
  for (const [change, reason] of changes) {
    const p = JSON.parse(original) as SixPacket;
    change(p);
    await assert.rejects(loadSixStudy(JSON.stringify(p)), reason);
  }
  await assert.rejects(loadSixStudy("{"), /schema/);
  await assert.rejects(loadSixStudy(" ".repeat(262145)), /size/);
  await assert.rejects(
    loadSixStudy(original.replace("{", '{"model":{},')),
    /integrity/,
  );
});
