import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { askAgent, type Exchange } from "../../contracts/research-agent.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";

const focus = {
  studyId: "b".repeat(64),
  path: [0],
  seat: 1,
  panel: "strategy",
  combo: "7c7d",
};
const other = { ...focus, studyId: "a".repeat(64) };
const context = (asked: unknown, ended = asked) =>
  '明确选牌 {"seat":1,"combo":"7c7d"}\n提问时 ' +
  JSON.stringify(asked) +
  "\n最后定位 " +
  JSON.stringify(ended);
async function provider(history: Exchange[], digest?: string) {
  const q = askAgent.parse({
    turn: randomUUID(),
    question: "Explain briefly. Don't look up local theory.",
    focus,
    config: { provider: "deepseek", model: "fixture", key: "no-real-provider", grant:{read:"library",plans:false} },
    history,
    digest,
  });
  let sent = "";
  const original = JSON.stringify(q);
  await runAgent(
    q,
    null,
    async () => ({
      ok: false,
      code: "KNOWLEDGE_UNAVAILABLE",
      message: "unavailable",
    }),
    new AbortController().signal,
    async (_url, init) => {
      sent = String(init?.body);
      return Response.json({
        choices: [
          { finish_reason: "stop", message: { content: "需要核对。" } },
        ],
      });
    },
  );
  assert.equal(JSON.stringify(q), original);
  assert.ok(sent.length);
  return sent;
}

test("provider keeps checked pointers and user goal, never foreign or damaged replies", async () => {
  const digest =
    "早期研究目标 原始问题\n" +
    JSON.stringify({
      turn: 1,
      asked: other,
      question: "要验证范围",
      hint: "STALE_DIGEST",
    });
  const sent = await provider(
    [
      context(other),
      context(focus, other),
      context({ ...focus, path: [1] }),
      context({ ...focus, combo: "7h7s" }),
      context(null),
      context(focus) + "\n最后定位 null",
      "提问时 {bad",
    ].map((line, i) => ({
      question: "原问题" + i,
      answer: "FOREIGN_" + i,
      context: line,
    })),
    digest,
  );
  assert.ok(!sent.includes("FOREIGN_") && !sent.includes("STALE_DIGEST"));
  for (const text of [
    "原始问题",
    "要验证范围",
    "原问题0",
    other.studyId,
    "明确选牌",
    "7c7d",
  ])
    assert.ok(sent.includes(text), text);
});

test("eight long replies keep a bounded recent explanation and the initial question", async () => {
  const sent = await provider(
    Array.from({ length: 8 }, (_, i) => ({
      context: context(focus),
      question: "初始意图" + i + "次",
      answer: "结论线索" + i + "张".repeat(9000),
    })),
  );
  assert.ok(sent.includes("结论线索7") && sent.includes("初始意图0次"));
  assert.ok(Buffer.byteLength(sent) < 120000, String(Buffer.byteLength(sent)));
});
