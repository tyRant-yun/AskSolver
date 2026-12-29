/** Create desktop display data only. No raw archives, training samples, or
 * files accepted by the strategy catalog are produced. Pass a new directory.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handClasses } from "../src/modules/study/domain.ts";
import type {
  HuDepth,
  HuGame,
  HuSnapshot,
  HuMove,
} from "../src/modules/analysis/hu-reference-types.ts";
import { digest, matchups, readSource } from "./hu-reference-source.ts";
import { labels } from "./hu-physical-equity.ts";
import { readPhysical, replay, type Replay } from "./hu-reference-replay.ts";
import { lines, solve } from "./hu-single-size.ts";

const [, , base, firstFile, secondFile, out] = process.argv;
assert(
  out,
  "pass public inputs, two independent equity files and a new output directory",
);
const first = readPhysical(firstFile),
  second = readPhysical(secondFile);
assert.equal(first.trials, 65536);
assert.equal(second.trials, 65536);
assert.equal(first.seed, 1249927);
assert.equal(second.seed, 2511309);
const { counts, equity } = matchups(base);
const average = first.eq.map((v, i) => (v + second.eq[i]) / 2);
const hands = handClasses.map((x) => x.label);
const order = hands.map((h) => labels.indexOf(h));
assert(!order.includes(-1));
const fraction = (x: number) => Number(x.toPrecision(10));
const bb = (x: number) => Number(x.toFixed(6));

function compile(
  source: Replay,
  other: Replay,
  sizes: HuGame["sizes"],
  replica?: Replay,
): HuGame {
  const game: HuGame = {
    sizes,
    nashConvBb: fraction(source.nashConv),
    revaluedNashConvBb: fraction(other.nashConv),
    nodes: [],
  };
  function visit(history: string, path: HuMove[]) {
    // The public comparison shows every initial menu and the complete
    // continuations of 2 and 3 bb opens. Deeper limp, 4 and 5 bb continuations
    // stay in the audited offline replay and do not get substituted here.
    if (!sizes && path.length > 1 && path[0] !== 2 && path[0] !== 3) return;
    const rec = source.records.get(history)!,
      check = other.records.get(history)!;
    const alt = replica?.records.get(history);
    const { node } = rec;
    assert.equal(node.actor, path.length % 2);
    assert.deepEqual(node.actions, check.node.actions);
    if (replica) assert.deepEqual(node.actions, alt?.node.actions);
    game.nodes.push({
      path,
      reach: fraction(rec.reach),
      own: order.map((h) => fraction(rec.own[h])),
      share: order.map((h) => fraction(rec.shares[h])),
      localGainBb: fraction(rec.meanLocalGain),
      actions: node.actions.map((move, k) => ({
        move,
        probability: order.map((h) => fraction(node.policy[h][k])),
        netBb: order.map((h) => bb(rec.actionEv[h][k])),
        revaluedBb: order.map((h) => bb(check.actionEv[h][k])),
        ...(alt && {
          second: order.map((h) => fraction(alt.node.policy[h][k])),
        }),
      })),
    });
    for (const [k, child] of node.children.entries())
      if (child) visit(child.history, [...path, node.actions[k]]);
  }
  visit("", []);
  return game;
}

mkdirSync(out);
const pins: Record<string, string> = {};
function save(file: HuSnapshot) {
  const name = file.model + "-" + file.depth,
    body = JSON.stringify(file);
  pins[name] = digest(body);
  writeFileSync(join(out, name + ".json"), body + "\n", { flag: "wx" });
  console.log(
    name,
    file.games.map((g) => g.nodes.length),
    Buffer.byteLength(body),
    pins[name],
  );
}
for (const depth of [100, 20] as const) {
  const raw = readSource(base, depth);
  if (depth === 100)
    writeFileSync(join(out, "ashen-LICENSE.txt"), raw.license, { flag: "wx" });
  save({
    schema: "asksolver.hu-comparison/1",
    model: "published",
    depth,
    hands,
    reference: raw.sha256,
    games: [
      compile(
        replay(raw.tree, counts, equity),
        replay(raw.tree, counts, average),
        null,
      ),
    ],
  });
}
for (const depth of [100, 50, 20] as HuDepth[]) {
  const games = lines
    .filter((x) => x.stack === depth)
    .map((line) => {
      const main = solve(line, counts, first.eq);
      const independent = solve(line, counts, second.eq);
      const heldOut = replay(main.records.get("")!.node, counts, second.eq);
      const { open, three, four } = line;
      return compile(main, heldOut, { open, three, four }, independent);
    });
  save({
    schema: "asksolver.hu-comparison/1",
    model: "single",
    depth,
    hands,
    reference: "hu-rm-plus-4096-a1249927-b2511309-v1",
    games,
  });
}
writeFileSync(join(out, "pins.json"), JSON.stringify(pins, null, 2) + "\n", {
  flag: "wx",
});
