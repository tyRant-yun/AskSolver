import assert from "node:assert/strict";
import test from "node:test";
import { experimentQuality } from "../../src/modules/analysis/coach-paired.ts";
import { hasLessonFigures } from "../../runtime/research/coach-experiment-lesson.ts";

test("source evaluation stays distinct from a successful response calculation", () => {
  for (const en of [false, true]) {
    const text = (zh: string, english: string) => (en ? english : zh);
    assert.match(
      experimentQuality("gpu-checkpoint-not-evaluated", text),
      en ? /GPU.*lacks a global evaluation/ : /GPU.*未做全局评估/,
    );
    const cpu = experimentQuality("training-source", text);
    assert.doesNotMatch(cpu, /GPU/);
    assert.match(cpu, en ? /source study.*convergence/ : /原档.*收敛/);
  }
});

test("receipt lessons leave sign, seat and units to the verified local report", () => {
  for (const text of [
    "收益 +0.0003 bb。",
    "１％",
    "−5 cbb",
    "错误的 7bb",
    "Reach 0",
    "1. Delta 0.2 bb",
    "call ٦٠%",
  ])
    assert.equal(hasLessonFigures(text), true, text);
  for (const text of [
    "No reach. Do not infer a call rate.",
    "1. Discuss the turn.\n2. Keep the assumption explicit.",
    "原档未改。假设只适用于所选组合。",
  ])
    assert.equal(hasLessonFigures(text), false, text);
});
