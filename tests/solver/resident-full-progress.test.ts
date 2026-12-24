import assert from "node:assert/strict";
import test from "node:test";
import { PassThrough } from "node:stream";
import { once } from "node:events";
import { watchTraining, type ResidentProgress } from "../../runtime/engines/resident-progress.ts";

async function observe(lines: string[]) {
  const stderr = new PassThrough();
  const result: ResidentProgress[] = [];
  watchTraining(stderr, 12, 456, p => result.push(p));
  const end = once(stderr, "end");
  stderr.end(lines.join("\n") + "\n");
  await end;
  return result;
}

test("Full progress: final training count is not proof of byte verification", async () => {
  const messages = await observe([
    "rl-progress audit 12", "rl-progress train 4", "rl-progress target 9",
    "rl-progress train 11", "rl-progress audit 8", "untrusted error /private/path",
    "rl-progress audit 9", "rl-progress audit 9", "rl-progress recover 9",
    "rl-progress save 9", "rl-progress audit 9",
  ]);
  assert.deepEqual(messages.map(p => p.stage), ["train","save","audit","recover"]);
  assert.deepEqual(messages.map(p => p.rounds), [4,9,9,9]);
  assert.equal(messages.at(-1)?.reachedTarget, true);
});

test("a writer that does not request byte audit must never display one", async () => {
  assert.deepEqual((await observe(["rl-progress train 12","rl-progress save 12"])).map(p=>p.stage),
    ["train","save"]);
});
