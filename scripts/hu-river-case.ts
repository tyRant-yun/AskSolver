/** Compile just the 42o sensitivity example from two reviewed river audits.
 * Do not bundle training policies, individual boards or unreviewed reruns.
 */
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import pins from "../src/modules/analysis/hu-data/pins.json" with { type: "json" };
import {
  decodeHuSnapshot,
  nodeAt,
} from "../src/modules/analysis/hu-reference.ts";

const [a, b, out] = process.argv.slice(2);
assert(a && b && out, "Two audited river files and a new output file required");
const upstream =
  "3b9426e242feb4b0a8ece7b5c95cfb60e19f33160e9eab063b30faf04179dcf0";
assert.equal(pins["single-100"], upstream);
const source = await decodeHuSnapshot(
  readFileSync(
    new URL("../src/modules/analysis/hu-data/single-100.json", import.meta.url),
    "utf8",
  ),
  "single",
  100,
);
const game = source.games.find((g) => g.sizes?.open === 2.5)!;
const hand = source.hands.indexOf("42o");
const bb = nodeAt(game, [2.5])!;
const action = bb.actions.find((a) => a.move === "call")!;
const fold = bb.actions.find((a) => a.move === "fold")!;
function observation(file: string, digest: string) {
  const raw = readFileSync(file);
  assert.equal(createHash("sha256").update(raw).digest("hex"), digest);
  const result = JSON.parse(raw.toString());
  assert.equal(result.version, "hu-river-counterexample/1");
  assert.equal(result.observations.length, result.boards);
  const row = result.bbCallVsFold[hand];
  assert.equal(row.label, "42o");
  assert.equal(action.probability[hand], row.frequency);
  assert.equal(action.netBb[hand] - fold.netBb[hand], row.original);
  assert(
    Math.abs(row.btnOption.mean - row.check.mean - row.change.mean) < 1e-12,
  );
  const num = (n: number) => Number(n.toFixed(7));
  return {
    seed: String(result.seed),
    boards: Number(result.boards),
    rounds: Number(result.steps),
    check: num(row.check.mean),
    option: num(row.btnOption.mean),
    change: num(row.change.mean),
    se: num(row.change.se),
  };
}
const data = {
  upstream,
  hand: "42o",
  samples: [
    observation(
      a,
      "173fd47f17d8842421ca8403bbb633842a87f17f18bee5faeb6ae93a2376d93a",
    ),
    observation(
      b,
      "5c713675977140646fc916d8f1752bd4fbbe78e38d70983a2d5d0415fbdf8d34",
    ),
  ],
};
assert.notEqual(data.samples[0].seed, data.samples[1].seed);
writeFileSync(out, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
console.log(data);
