import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { askAgent, researchTrace } from "../../contracts/research-agent.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { evidenceTrace } from "../../runtime/research/evidence.ts";
import { hasVisibleAnswer } from "../../runtime/research/final-answer.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";

// Exact failure shape from the public teaching archive trial, without its
// private context or any hidden assistant-tool-call prose.
const onlyStatus =
  "上面已完整回答。补充说明：本轮证据回执（`ref e1`，views 含 full/frequency/ev）已直接携带该根节点的全部核验值，**无需再单独展示**；刚才的展示调用失败（`INVALID_INPUT`，根节点无行动线），但结论已基于回执实测数据给出，不受影响。可复查路径：`studyId=38a6c986…`、`path=[]`、`seat=0`、`combo=7h7d`。";

test("final answer gate rejects only concrete empty/metadata/reference shapes", () => {
  for (const answer of [
    "",
    "  ",
    "上面已完整回答。",
    "See the previous answer.",
    "INVALID_INPUT",
    "工具调用失败（`INVALID_INPUT`）。",
    onlyStatus,
    "\n```asksolver-ui\n{}\n```",
  ])
    assert.equal(hasVisibleAnswer(answer), false, answer);
  for (const answer of [
    "上面已完整回答。当前小注频率是42.87%，只针对该节点。",
    "本轮证据回执显示下注频率更高。",
    "无法读取该未建尺度的EV。",
    "展示调用失败。当前策略仍需查询实际节点。",
    "AA",
    "OOP",
    "SPR",
    "0.35",
  ])
    assert.equal(hasVisibleAnswer(answer), true, answer);
});

const syntheticKey = "fixture-provider-key";
const config = {
  grant: { read: "library" as const, plans: false },
  provider: "deepseek" as const,
  model: "deepseek-v4-pro",
  key: syntheticKey,
  reasoning: "high" as const,
  researchBudget: "standard" as const,
};
const ask = (cfg: unknown = config) =>
  askAgent.parse({
    config: cfg,
    focus: null,
    question: "列出档案",
    turn: randomUUID(),
    history: [],
  });
const fn = (id: string, name: string, args: string) => ({
  id,
  type: "function",
  function: { name, arguments: args },
});
const chat = (m: object) => Response.json({ choices: [{ message: m }] });
const responses = (...output: unknown[]) =>
  Response.json({ status: "completed", output });
const ri = {
  type: "reasoning",
  id: "r1",
  encrypted_content: "ephemeral-opaque",
  summary: [],
};
const incomplete = (content: string) => ({
  type: "message",
  role: "assistant",
  content: [{ type: "output_text", text: content }],
});
const signal = new AbortController().signal;

for (const provider of ["deepseek", "openai"] as const)
  test(
    provider +
      " retains intermediate protocol message but refuses an invisible final reference without extra request",
    async () => {
      const q = ask(
        provider === "openai"
          ? { ...config, provider, model: "gpt-6.3-astra" }
          : config,
      );
      const budget = turnBudget(q.config, q.question);
      const trace = evidenceTrace(q.turn);
      let requests = 0,
        executed = 0;
      const answer = await runAgent(
        q,
        null,
        async () => {
          executed++;
          return { ok: true, data: { entries: [] } };
        },
        signal,
        async (_, init) => {
          const body = JSON.parse(String(init?.body));
          const wire = JSON.stringify(body);
          assert.match(wire, /最终回答必须独立完整/);
          if (++requests === 1)
            return provider === "deepseek"
              ? chat({
                  content: "intermediate-not-visible",
                  reasoning_content: "private-thought-only",
                  tool_calls: [
                    fn("c1", "study_list", '{"limit":1}'),
                    fn("c2", "view_show", "{}"),
                  ],
                })
              : responses(
                  ri,
                  incomplete("intermediate-not-visible"),
                  {
                    type: "function_call",
                    call_id: "c1",
                    name: "study_list",
                    arguments: '{"limit":1}',
                  },
                  {
                    type: "function_call",
                    call_id: "c2",
                    name: "view_show",
                    arguments: "{}",
                  },
                );
          assert.match(wire, /intermediate-not-visible/);
          assert.match(wire, /INVALID_INPUT/);
          return provider === "deepseek"
            ? chat({
                content: onlyStatus,
                reasoning_content: "private-final-thought",
              })
            : responses(incomplete(onlyStatus));
        },
        budget,
        (op, started, failed) => {
          trace.record(op, started, failed, []);
        },
      );
      assert.equal(requests, 2);
      assert.equal(executed, 1);
      assert.match(answer, /本机阶段性结果（不是模型结论）/);
      assert.doesNotMatch(
        answer,
        /intermediate-not-visible|上面已完整回答|private-final-thought/,
      );
      assert.equal(budget.receipt().status, "partial");
      assert.equal(budget.receipt().stop, "provider-incomplete");
      assert.equal(budget.receipt().semanticCalls, 2);
      assert.deepEqual(
        researchTrace
          .parse(trace.snapshot())
          .events.map((e) => [e.operation, e.code]),
        [["view.show", "INVALID_INPUT"]],
      );
    },
  );

test("unknown names and malformed JSON are counted and safely traced; no raw model inputs in trace", async () => {
  const q = ask();
  const budget = turnBudget(q.config, q.question);
  const trace = evidenceTrace(q.turn);
  let requests = 0,
    executed = 0;
  const answer = await runAgent(
    q,
    null,
    async () => {
      executed++;
      return { ok: true, data: { entries: [] } };
    },
    signal,
    async () =>
      ++requests === 1
        ? chat({
            content: null,
            reasoning_content: "ephemeral",
            tool_calls: [
              fn("a", "unknown-secret-tool-name", '{"data":"not-to-save"}'),
              fn("b", "study_list", "malformed private data"),
              fn("c", "study_list", '{"limit":1}'),
              fn("d", "experiment_submit", '{"payload":"not allowed"}'),
            ],
          })
        : chat({
            content: "实际仅取得档案列表；另外三项无效或无权限。",
            reasoning_content: "never save",
          }),
    budget,
    (op, t, f) => {
      trace.record(op, t, f, []);
    },
  );
  assert.equal(executed, 1);
  assert.equal(requests, 2);
  assert.match(answer, /实际仅取得档案列表/);
  assert.equal(budget.receipt().semanticCalls, 4);
  const events = researchTrace.parse(trace.snapshot()).events;
  assert.deepEqual(
    events.map((e) => [e.operation, e.code, e.references]),
    [
      ["tool.unknown", "UNKNOWN_TOOL", []],
      ["study.list", "INVALID_INPUT", []],
      ["experiment.submit", "INFORMATION_RESTRICTED", []],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(events),
    /unknown-secret-tool-name|not-to-save|private data|never save/,
  );
});

test("over-budget, duplicate and final tool attempts have negative trace without execution or extra requests", async () => {
  const q = ask({ ...config, researchBudget: "quick" });
  const budget = turnBudget(q.config, q.question);
  const trace = evidenceTrace(q.turn);
  let requests = 0,
    executed = 0;
  const answer = await runAgent(
    q,
    null,
    async () => {
      executed++;
      return { ok: true, data: { entries: [] } };
    },
    signal,
    async (_, init) => {
      const body = JSON.parse(String(init?.body));
      if (++requests === 3) {
        assert.equal(body.tool_choice, "none");
        assert.match(body.messages.at(-1).content, /最终回答必须独立完整/);
        return chat({
          content: null,
          reasoning_content: "ignored",
          tool_calls: [fn("final", "study_list", '{"limit":1}')],
        });
      }
      return chat({
        content: null,
        reasoning_content: "ephemeral",
        tool_calls: Array.from({ length: 3 }, (_, i) =>
          fn(requests + "-" + i, "study_list", '{"limit":1}'),
        ),
      });
    },
    budget,
    (op, t, f) => {
      trace.record(op, t, f, []);
    },
  );
  assert.match(answer, /本机阶段性结果/);
  assert.equal(executed, 4);
  assert.equal(requests, 3);
  assert.equal(budget.receipt().semanticCalls, 4);
  assert.equal(budget.receipt().rejectedToolAttempts, 3);
  assert.deepEqual(
    trace.snapshot().events.map((e) => [e.status, e.code]),
    [
      ["error", "RESEARCH_BUDGET_EXHAUSTED"],
      ["error", "RESEARCH_BUDGET_EXHAUSTED"],
      ["denied", "INFORMATION_RESTRICTED"],
    ],
  );
  const duplicate = turnBudget(q.config, q.question);
  const dupTrace = evidenceTrace(q.turn);
  const dup = await runAgent(
    q,
    null,
    async () => assert.fail("duplicate must not execute"),
    signal,
    async () =>
      chat({
        reasoning_content: "ephemeral",
        tool_calls: [
          fn("same", "study_list", "{}"),
          fn("same", "study_list", "{}"),
        ],
      }),
    duplicate,
    (op, t, f) => {
      dupTrace.record(op, t, f, []);
    },
  );
  assert.match(dup, /本机阶段性结果/);
  assert.equal(duplicate.receipt().providerRequests, 1);
  assert.equal(duplicate.receipt().rejectedToolAttempts, 2);
  assert.equal(dupTrace.snapshot().events.length, 2);
  assert.ok(
    dupTrace.snapshot().events.every((e) => e.code === "INVALID_INPUT"),
  );
});

test("user opt-out and review-only context refuse tools with safe negative receipts", async () => {
  for (const mode of ["opt-out", "review"] as const) {
    const q = {
      ...ask(),
      ...(mode === "opt-out"
        ? { question: "只读数据，不检索理论" }
        : { resultJobId: randomUUID() }),
    };
    const b = turnBudget(q.config, q.question);
    const trace = evidenceTrace(q.turn);
    let calls = 0;
    const answer = await runAgent(
      q,
      null,
      async () => assert.fail("forbidden tool reached execute"),
      signal,
      async () =>
        ++calls === 1
          ? chat({
              reasoning_content: "ephemeral",
              tool_calls: [
                fn(
                  "a",
                  mode === "opt-out" ? "theory_search" : "study_list",
                  "{}",
                ),
              ],
            })
          : chat({
              reasoning_content: "ephemeral",
              content: "本轮不查理论，只能提供已核验数据。",
            }),
      b,
      (op, t, f) => {
        trace.record(op, t, f, []);
      },
    );
    assert.equal(calls, mode === "review" ? 1 : 2);
    assert.equal(b.receipt().semanticCalls, mode === "review" ? 0 : 1);
    assert.deepEqual(
      trace.snapshot().events.map((e) => [e.status, e.code]),
      [["denied", "INFORMATION_RESTRICTED"]],
    );
    assert.match(
      answer,
      mode === "review" ? /本机阶段性结果/ : /只提供|只能提供/,
    );
  }
});
