import { test } from "node:test";
import assert from "node:assert/strict";
import { compactPhaseClock } from "../../runtime/engines/compact-job-progress";

test("phase wall observations keep the last cancelled save duration, not an imagined ETA", () => {
  let now = 0;
  const clock = compactPhaseClock(() => now);
  clock.observe("cpu-1", "planning");
  now = 120;
  clock.observe("cpu-1", "running");
  now = 420;
  clock.observe("cpu-1", "iteration");
  now = 700;
  clock.observe("cpu-1", "quality");
  now = 1000;
  clock.observe("cpu-1", "iteration");
  now = 1100;
  clock.observe("cpu-1", "encoding");
  now = 1500;
  clock.observe("cpu-1", "saving");
  now = 2000;
  clock.observe("cpu-1", "saving"); // another bank, same phase
  now = 3150;
  assert.equal(clock.currentElapsed("cpu-1"), 1650);
  clock.observe("cpu-1", "failed");
  assert.deepEqual(clock.seconds("cpu-1"), {
    planning: 0.12,
    running: 0.3,
    iteration: 0.38,
    quality: 0.3,
    encoding: 0.4,
    saving: 1.65,
  });
  now = 5000;
  clock.observe("cpu-2", "planning");
  assert.deepEqual(clock.seconds("cpu-1"), {});
  assert.deepEqual(clock.seconds("cpu-2"), {});
});
