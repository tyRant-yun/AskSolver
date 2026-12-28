import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { askAgent } from "../../contracts/research-agent.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { coachMemory } from "../../runtime/agent/coach-memory.ts";

const here = {
  studyId: "a".repeat(64),
  seat: 0 as const,
  panel: "strategy",
  path: [0],
  combo: "7d7h",
};
const old = { ...here, studyId: "b".repeat(64), combo: "QcAc" };
const q = askAgent.parse({
  config: {
    provider: "compatible",
    key: "fake-not-used",
    endpoint: "https://example.invalid/v1/chat/completions",
    model: "test",
  },
  focus: here,
  turn: randomUUID(),
  question: "Explain briefly. Don't look up local theory.",
  digest:
    "早期研究目标 FOREIGN_GOAL\n" +
    JSON.stringify({ turn: 1, asked: old, question: "FOREIGN_OLD" }) +
    "\n" +
    JSON.stringify({
      turn: 2,
      asked: here,
      question: "kept",
      refsToRecheck: [old.studyId],
    }),
  history: [old, here].map((x) => ({
    question: x === old ? "FOREIGN_QUESTION" : "matched",
    answer: x === old ? "FOREIGN_REPLY" : "current",
    context: "提问时 " + JSON.stringify(x) + "\n结束位置 " + JSON.stringify(x),
  })),
});
test("no prior study ID, cards, questions, answers or pointers go to a new study by default", () => {
  const text = JSON.stringify(coachMemory(q));
  assert.doesNotMatch(text, /FOREIGN|QcAc|b{64}/);
  assert.match(text, /matched/);
  assert.match(text, /kept/);
});
test("mixed or malformed pointers cannot establish current-study access", () => {
  for (const context of [
    "提问时 {bad",
    "提问时 " + JSON.stringify(here) + "\n结束位置 {bad",
    "提问时 " + JSON.stringify(here) + "\n最后定位 " + JSON.stringify(old),
  ]) {
    const m = coachMemory({ ...q, history: [{ ...q.history[0], context }] });
    assert.equal(m.history.length, 0);
  }
});
test("unadvertised library writes and reads cannot expand a scoped catalog", async () => {
  const calls: string[] = [],
    bodies: any[] = [];
  const end = await runAgent(
    q,
    null,
    async (name) => {
      calls.push(name);
      return {
        ok: false,
        code: "INFORMATION_RESTRICTED",
        message: "not allowed",
      };
    },
    new AbortController().signal,
    async (_, init) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      const tools = [
        "study_list",
        "job_list",
        "job_cancel",
        "constraint_preview",
        "solve_preview",
      ];
      return Response.json({
        choices: [
          bodies.length === 1
            ? {
                finish_reason: "tool_calls",
                message: {
                  role: "assistant",
                  tool_calls: tools.slice(0, 2).map((name, i) => ({
                    id: "test" + i,
                    type: "function",
                    function: { name, arguments: "{}" },
                  })),
                },
              }
            : { finish_reason: "stop", message: { content: "完成" } },
        ],
      });
    },
  );
  assert.equal(end, "完成");
  assert.deepEqual(calls, []);
  for (const body of bodies) {
    assert(!JSON.stringify(body).includes(old.studyId));
    const names = body.tools.map((x: any) => x.function.name);
    assert(names.includes("node_inspect"));
    assert(names.includes("chance_report"));
    for (const name of [
      "study_list",
      "job_list",
      "job_cancel",
      "constraint_preview",
      "solve_preview",
    ])
      assert(!names.includes(name), name);
  }
});
test("a listed tool denied by its parameters still produces an unavailable evidence trace", async () => {
  const denied: string[] = [];
  let n = 0;
  await runAgent(
    q,
    null,
    async () => assert.fail("no service access"),
    new AbortController().signal,
    async () => {
      const message =
        n++ === 0
          ? {
              content: null,
              tool_calls: [
                {
                  id: "bad",
                  type: "function",
                  function: {
                    name: "combo_inspect",
                    arguments: JSON.stringify({
                      studyId: old.studyId,
                      path: [],
                      seat: 0,
                      combo: old.combo,
                    }),
                  },
                },
              ],
            }
          : { content: "无法读取" };
      return Response.json({
        choices: [{ message, finish_reason: n === 1 ? "tool_calls" : "stop" }],
      });
    },
    undefined,
    (name, _, result) => denied.push(name + "." + result.code),
  );
  assert.deepEqual(denied, ["combo.inspect.INFORMATION_RESTRICTED"]);
});
test("ordinary chat strips private context from the actual provider body, including tools and implicit current view", async () => {
  const config = {
    ...q.config,
    grant: { read: "dialogue" as const, plans: false },
  };
  const sent: string[] = [];
  await runAgent(
    { ...q, config },
    { node: { studyId: here.studyId }, other: "STUDY_MUST_BE_LOCAL" },
    async () => assert.fail("no read"),
    new AbortController().signal,
    async (_, i) => {
      sent.push(String(i?.body));
      return Response.json({
        choices: [{ finish_reason: "stop", message: { content: "收到" } }],
      });
    },
  );
  assert.equal(sent.length, 1);
  assert.doesNotMatch(
    sent[0],
    /STUDY_MUST_BE_LOCAL|QcAc|a{64}|b{64}|7d7h|FOREIGN/,
  );
  assert.deepEqual(
    JSON.parse(sent[0])
      .tools.map((t: any) => t.function.name)
      .sort(),
    ["theory_lookup", "theory_search"],
  );
  assert(
    !askAgent.safeParse({
      ...q,
      config: { ...config, grant: { read: "dialogue", plans: true } },
    }).success,
  );
});
test("changing back after a foreign question must not make an older turn the immediate antecedent", () => {
  const m = coachMemory({ ...q, history: [q.history[1], q.history[0]] });
  assert.equal(m.history.length, 0);
});
test("only library scope may read a second ID; review, planning and submit permissions do not follow from reading", async () => {
  const { researchOpAllowed: allowed } = await import(
    "../../contracts/research-grant.ts"
  );
  for (const read of ["current", "library"] as const)
    for (const plans of [true, false]) {
      const r = { ...q, config: { ...q.config, grant: { read, plans } } };
      assert.equal(allowed(r, "node.inspect", here), true);
      assert.equal(allowed(r, "node.inspect", old), read === "library");
      assert.equal(
        allowed(r, "node.compare", { ...here, otherStudyId: old.studyId }),
        read === "library",
      );
      assert.equal(allowed(r, "constraint.preview", here), plans);
      assert.equal(allowed(r, "job.cancel"), read === "library" && plans);
      assert.equal(
        allowed(r, "job.get", { jobId: "other" }),
        read === "library",
      );
      assert.equal(allowed(r, "study.list"), read === "library");
      assert(!allowed(r, "solve.submit"));
      assert(!allowed(r, "experiment.submit"));
    }
});
test("provider guidance follows the same scope as its real tools", async () => {
  async function capture(
    read: "current" | "library" | "dialogue",
    plans: boolean,
    source?: string,
  ) {
    let wire: any;
    await runAgent(
      {
        ...q,
        config: { ...q.config, grant: { read, plans } },
        focus: source ? null : q.focus,
        history: [],
        digest: undefined,
      },
      source ? { sourceReview: source } : null,
      async () => assert.fail("no tools requested"),
      new AbortController().signal,
      async (_, init) => {
        wire = JSON.parse(String(init?.body));
        return Response.json({
          choices: [{ finish_reason: "stop", message: { content: "收到" } }],
        });
      },
    );
    return {
      system: wire.messages[0].content as string,
      tools: wire.tools?.map((t: any) => t.function.name) ?? [],
    };
  }
  const read = await capture("current", false),
    library = await capture("library", false),
    plan = await capture("current", true),
    all = await capture("library", true);
  for (const { system, tools } of [read, library, plan, all]) {
    assert.equal(/solve_preview/.test(system), tools.includes("solve_preview"));
    assert.equal(
      /constraint_preview/.test(system),
      tools.includes("constraint_preview"),
    );
    assert.equal(/study_list/.test(system), tools.includes("study_list"));
    assert.equal(/job_get/.test(system), tools.includes("job_get"));
    assert.match(system, /includeContributions/);
    assert.match(system, /stored-deferred/);
    assert.match(system, /未获回执/);
    assert.match(system, /targetMet/);
  }
  assert.match(read.system, /只读允许范围预览.*当前研究.*允许提出计算方案/);
  assert.match(library.system, /只读允许范围预览.*研究库.*允许提出计算方案/);
  assert.doesNotMatch(plan.system, /只读允许范围预览/);
  assert.match(plan.system, /threeBetBands/);
  assert.match(plan.system, /node-lock\/2/);
  for (const { system } of [
    await capture("dialogue", false),
    await capture("current", false, "practice"),
  ]) {
    assert.doesNotMatch(
      system,
      /study_list|node_inspect|action_response|view_show|solve_preview|constraint_preview/,
    );
    assert.match(system, /模型边界/);
  }
});
