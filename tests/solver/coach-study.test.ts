import { test } from "node:test";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import {
  history,
  restore,
  savedTurns,
  type Turn,
} from "../../src/modules/analysis/agent-history.ts";
import { suggestedCuts } from "../../src/modules/analysis/coach-underbluff.ts";
import { savedTurn } from "../../contracts/research-notebook.ts";

test("a local coach experiment can be resumed without copying private hypotheses or active confirmations into the next model call", () => {
  const checkpoint = {
    version: "coach-underbluff/1" as const,
    focus: {
      studyId: "1".repeat(64),
      path: [],
      seat: 0 as const,
      panel: "strategy",
    },
    receipt: "a".repeat(64),
    options: { opponent: 1 as const, river: "6h" },
    choice: { turn: ["QcAc"], river: ["QsAs"] },
    reduction: 30,
  };
  const id = randomUUID();
  const t: Turn = {
    id: 7,
    question: "只在本地核对诈唬",
    source: "Local",
    snapshot: "3c",
    steps: [],
    location: "[0]",
    lineNote: checkpoint,
    outcome: {
      answer: "本机记录",
      context: "private",
      proposal: {
        id: randomUUID(),
        expires: Date.now() + 60000,
        decoded: false,
        kind: "lock",
        description: "test",
        cost: {},
        plan: { private: true },
      },
    },
    decision: {
      type: "job",
      task: { jobId: id, status: "queued", detail: "等待" },
    },
  };
  const repr = savedTurn.parse(savedTurns([t])[0]);
  assert.deepEqual(repr.lineNote, checkpoint);
  assert(!JSON.stringify(repr).includes(t.outcome!.proposal!.id));
  const contrast = { peer: 60, observe: "river" as const };
  const atStart = { ...checkpoint, fromStudyRoot: true as const };
  const whole = restore(
    savedTurn.parse(savedTurns([{ ...t, lineNote: atStart }])[0]),
    9,
  );
  assert.deepEqual(whole.lineNote, atStart);
  assert.deepEqual(history([whole]), { history: [], digest: undefined });
  assert(
    !savedTurn.safeParse({
      ...repr,
      lineNote: { ...atStart, contrast },
    }).success,
  );
  const run = savedTurn.parse(
    savedTurns([{ ...t, lineNote: { ...checkpoint, contrast } }])[0],
  );
  assert.deepEqual(restore(run, 10).lineNote, { ...checkpoint, contrast });
  assert.deepEqual(history([restore(run, 10)]), {
    history: [],
    digest: undefined,
  });
  const reloaded = restore(repr, 8);
  assert.deepEqual(reloaded.lineNote, checkpoint);
  assert.deepEqual(reloaded.decision, t.decision);
  assert.deepEqual(history([reloaded, t]), { history: [], digest: undefined });
  assert(
    !savedTurn.safeParse({
      ...repr,
      lineNote: { ...checkpoint, id: randomUUID() },
    }).success,
  );
  assert(
    !savedTurn.safeParse({
      ...repr,
      lineNote: { ...checkpoint, choice: { turn: [], river: ["QcAc"] } },
    }).success,
  );
});

test("suggests only explicit relative cuts and never treats pot sizes or different streets as two scenarios", () => {
  assert.deepEqual(suggestedCuts("转河少诈唬 10% 怎么跟"), { degree: 10 });
  assert.deepEqual(
    suggestedCuts("对手转河两街少诈唬，比较 30% 和 60% 两档，怎么应对？"),
    { degree: 30, contrast: { peer: 60, observe: "turn" } },
  );
  assert.deepEqual(
    suggestedCuts("Compare underbluffing by 65% vs 15% on turn and river"),
    { degree: 65, contrast: { peer: 15, observe: "turn" } },
  );
  for (const q of [
    "转河下注 65% 底池，少诈唬 25%",
    "转河分别少诈唬 30% 和 50%",
    "compare 30% turn with 60% river",
    "转河降至 20%",
    "转河少诈唬 90%",
    "对比转河减少 30% 和 30%",
    "比较转河少诈唬 30.5% 和 50%",
    "30% vs 60% vs 80%",
    "对手转河少诈唬 -30%",
    "turn and river bet-to 45% pot underbluff",
    "cut bluffing to 50%",
  ])
    assert.equal(suggestedCuts(q), undefined, q);
});
