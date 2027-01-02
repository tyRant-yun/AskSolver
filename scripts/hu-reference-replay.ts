/** Full-tree counterfactual values and deterministic best responses in the
 * public model. The acting player observes their own class, never the other
 * private cards. All values are bb net of contributions from before blinds.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEALS, type PublicNode } from "./hu-reference-source.ts";
import { labels, ordered } from "./hu-physical-equity.ts";

export function readPhysical(file: string) {
  const table = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(table.model, "hu-physical-showdown-v1");
  assert.deepEqual(table.labels, labels);
  const eq = table.eq as number[],
    se = table.se as number[];
  assert.equal(eq.length, 169 * 169);
  assert.equal(se.length, eq.length);
  for (let i = 0; i < 169; i++)
    for (let j = 0; j < 169; j++) {
      const k = i * 169 + j;
      assert(
        eq[k] >= 0 &&
          eq[k] <= 1 &&
          Math.abs(eq[k] + eq[j * 169 + i] - 1) < 1e-12,
      );
      assert(se[k] >= 0 && se[k] <= 0.5 && se[k] === se[j * 169 + i]);
    }
  return { eq, se, seed: table.seed as number, trials: table.trials as number };
}
const sum = (row: number[]) => row.reduce((a, b) => a + b, 0);
const blank = () => Array<number>(169).fill(0);
const ones = () => Array<number>(169).fill(1);

export type Evaluation = {
  node: PublicNode;
  own: number[];
  opponent: number[];
  shares: number[];
  reach: number;
  frequencies: number[];
  ownFrequencies: number[];
  actionEv: number[][];
  localGain: number[];
  meanLocalGain: number;
};
export function replay(tree: PublicNode, counts: number[], eq: number[]) {
  assert.equal(counts.length, 169 * 169);
  assert.equal(sum(counts), DEALS);
  assert.equal(eq.length, counts.length);
  const records = new Map<string, Evaluation>();
  function evaluate(hero: 0 | 1) {
    function values(opp: number[]) {
      const mass = blank(),
        balance = blank();
      for (let i = 0; i < 169; i++) {
        let m = 0,
          v = 0;
        for (let j = 0; j < 169; j++) {
          // The public table always looks up BTN as the first player.
          // BB gets 1-EQ of that cell, NOT a transposed lookup as BTN.
          const index = hero === 0 ? i * 169 + j : j * 169 + i;
          const pair = counts[index] * opp[j];
          m += pair;
          v += pair * (2 * eq[index] - 1);
        }
        mass[i] = m;
        balance[i] = hero === 0 ? v : -v;
      }
      return { mass, balance };
    }
    // Values contain the opponent's previous actions and the compatible pair
    // counts, not our own previous actions. Keeping the latter out allows a
    // best response to visit branches with zero incumbent probability.
    function visit(
      node: PublicNode,
      own: number[],
      opponent: number[],
    ): { base: number[]; br: number[] } {
      const acting = hero === node.actor;
      const current = acting ? values(opponent) : null;
      const child = node.actions.map((move, k) => {
        const updated = (acting ? own : opponent).map(
          (w, h) => w * node.policy[h][k],
        );
        const opp = acting ? opponent : updated;
        const next = node.children[k];
        if (next) return visit(next, acting ? updated : own, opp);
        const { mass, balance } = current ?? values(opp);
        assert(move === "fold" || move === "call" || move === "check");
        const base =
          move === "fold"
            ? mass.map((m) => m * node.paid[node.actor] * (acting ? -1 : 1))
            : balance.map((v) => v * Math.max(...node.paid));
        return { base, br: base };
      });
      const base = blank(),
        br = blank();
      if (!current) {
        for (const c of child)
          for (let i = 0; i < 169; i++) {
            base[i] += c.base[i];
            br[i] += c.br[i];
          }
        return { base, br };
      }
      const weights = own.map((p, i) => p * current.mass[i]);
      const ownWeights = own.map((p, i) => p * ordered[i].combos.length);
      const ownSum = sum(ownWeights),
        total = sum(weights);
      assert(ownSum > 0 && total > 0, "zero reach in pinned source");
      const shares = weights.map((w) => w / total);
      const frequencies = node.actions.map(() => 0),
        ownFrequencies = node.actions.map(() => 0);
      const actionEv: number[][] = [],
        localGain: number[] = [];
      for (let i = 0; i < 169; i++) {
        assert(current.mass[i] > 0);
        const row = child.map((c) => c.base[i] / current.mass[i]);
        actionEv.push(row);
        br[i] = -Infinity;
        for (let k = 0; k < child.length; k++) {
          const p = node.policy[i][k];
          base[i] += p * child[k].base[i];
          br[i] = Math.max(br[i], child[k].br[i]);
          frequencies[k] += shares[i] * p;
          ownFrequencies[k] += (ownWeights[i] * p) / ownSum;
        }
        localGain.push(
          Math.max(0, Math.max(...row) - base[i] / current.mass[i]),
        );
      }
      assert(Math.abs(sum(frequencies) - 1) < 1e-11);
      assert(!records.has(node.history));
      records.set(node.history, {
        node,
        own,
        opponent,
        shares,
        reach: total / DEALS,
        frequencies,
        ownFrequencies,
        actionEv,
        localGain,
        meanLocalGain: sum(shares.map((w, i) => w * localGain[i])),
      });
      return { base, br };
    }
    const result = visit(tree, ones(), ones());
    const value = sum(result.base) / DEALS,
      br = sum(result.br) / DEALS;
    assert(br >= value - 1e-11);
    return { value, br, gain: br - value };
  }
  const btn = evaluate(0),
    bb = evaluate(1);
  assert(Math.abs(btn.value + bb.value) < 1e-10, "not zero-sum");
  for (const { node, reach, frequencies } of records.values()) {
    for (const [k, c] of node.children.entries())
      if (c) {
        const expected = reach * frequencies[k],
          next = records.get(c.history)!;
        assert(
          Math.abs(next.reach - expected) <= Math.max(1e-30, expected * 1e-10),
        );
      }
  }
  return { records, btn, bb, nashConv: btn.gain + bb.gain };
}
export type Replay = ReturnType<typeof replay>;
