import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  history,
  restore,
  savedTurns,
  type Turn,
} from "../../src/modules/analysis/agent-history.ts";
import { savedTurn } from "../../contracts/research-notebook.ts";
import {
  sourceIntent,
  verifySourceReply,
} from "../../src/modules/analysis/coach-source-context.ts";

const handId = randomUUID(),
  receipt = "a".repeat(64);
const source = { kind: "practice", handId, decision: 2 } as const;
function sample(range = false) {
  const facts = range
    ? { snapshotId: "b".repeat(64), board: ["Ac", "9h", "7s"], receipt }
    : { handId, decision: 2, receipt };
  return {
    answer: "attached-only private answer",
    context:
      (range ? "范围快照 " : "本人练习 ") +
      JSON.stringify(facts) +
      "\n提问时 null\n结束位置 null",
    trace: {
      version: 1 as const,
      turn: randomUUID(),
      events: [
        {
          seq: 1,
          status: "ok" as const,
          durationMs: 1,
          references: [],
          operation: range ? "range.snapshot" : "practice.teaching",
          receiptSha256: receipt,
        },
      ],
    },
  };
}
test("saved source cards can be rechecked locally but never enter subsequent history or its digest", () => {
  const make = (
    outcome: Turn["outcome"],
    question: string,
    id: number,
  ): Turn => ({
    id,
    outcome,
    question,
    source: "offline",
    steps: [],
    location: "",
    snapshot: "local",
  });
  const turns = [
    make(sample(), "private question", 1),
    ...Array.from({ length: 10 }, (_, i) =>
      make({ answer: "public", context: "ok" }, "normal " + i, i + 2),
    ),
    make(sample(true), "confidential snapshot", 12),
  ];
  const reopened = savedTurns(turns).map((t, i) =>
    restore(savedTurn.parse(t), i),
  );
  for (const items of [turns, reopened]) {
    const outbound = history(items);
    assert.equal(outbound.history.length, 8);
    assert.match(outbound.digest ?? "", /normal 0/);
    assert.doesNotMatch(
      JSON.stringify(outbound),
      /private|confidential|attached-only|本人练习|范围快照/,
    );
    assert.deepEqual(sourceIntent(items[0].outcome!), { ...source, receipt });
    assert.deepEqual(sourceIntent(items[11].outcome!), {
      kind: "range",
      receipt,
      snapshotId: "b".repeat(64),
      board: ["Ac", "9h", "7s"],
    });
  }
});
test("a mismatched source, decision, receipt or unexpected action cannot be attached or restored", () => {
  const input = { source, receipt };
  assert.doesNotThrow(() => verifySourceReply(input, sample()));
  for (const altered of [
    sample(true),
    { ...sample(), context: sample().context.replace(receipt, "b".repeat(64)) },
    { ...sample(), trace: undefined },
  ]) {
    assert.throws(() => verifySourceReply(input, altered));
  }
  assert.throws(() =>
    verifySourceReply(
      { ...input, source: { ...source, decision: 0 } },
      sample(),
    ),
  );
  assert.throws(() => verifySourceReply(input, { ...sample(), visuals: [] }));
  assert.equal(
    sourceIntent({ ...sample(), context: sample().context + "\n本人练习 {}" }),
    undefined,
  );
});
