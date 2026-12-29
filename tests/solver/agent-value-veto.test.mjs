import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";

const at = { studyId: "a".repeat(64), path: [], seat: 0 };
const board = ["9c", "6s", "2d"];
const identity = {
  ...at,
  version: "asksolver-harness/1",
  gameId: "b".repeat(64),
  contextId: "c".repeat(64),
  rootBoard: board,
  board,
  actor: 0,
  kind: "decision",
  actions: ["check", "bet-to:743", "bet-to:1688"],
  scope: "complete-tree",
  encoding: "raw-average-fp32",
  evaluatorSha256: null,
  archiveKind: "policy-lossless-1",
  valueAvailability: "deferred",
};
const focus = { ...at, panel: "strategy", combo: "7d7h" };
const node = {
  ...identity,
  harnessIdentity: identity,
  evidence: at,
  potBb: 22.5,
  frequencies: [0.25, 0.35, 0.4],
};
const combo = {
  seat: 0,
  combo: focus.combo,
  strategy: [0.2, 0.4, 0.4],
  jointMass: 1,
};

async function observe(question) {
  const calls = [];
  const frames = [];
  const research = async (name, input, _compute, local) => {
    calls.push({ name, includeValues: input?.includeValues });
    if (name === "view.current") {
      return {
        ok: true,
        data: { focus, revision: local?.revision, node, facts: { combo } },
      };
    }
    // 只记录请求。没有求解器进程，也没有可返回的 EV。
    return {
      ok: false,
      code: "POLICY_VALUE_RESOURCE_LIMIT",
      message: "fixture unavailable",
    };
  };
  const model = async () => {
    calls.push({ name: "model" });
    return Response.json({
      choices: [
        { finish_reason: "stop", message: { content: "先核对当前手牌。" } },
      ],
      usage: { prompt_tokens: 20, completion_tokens: 10 },
    });
  };
  const agent = embeddedAgent(
    research,
    () => true,
    (...args) => {
      args[4] = model;
      return runAgent(...args);
    },
  );
  const response = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(line) {
      frames.push(JSON.parse(line));
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  });
  try {
    await agent.serve(
      {
        turn: randomUUID(),
        question,
        focus,
        history: [],
        config: {
          provider: "compatible",
          model: "local",
          key: "",
          endpoint: "http://127.0.0.1:3100/chat/completions",
          grant: { read: "library", plans: false },
        },
      },
      response,
    );
  } finally {
    agent.close();
  }
  assert.equal(frames.at(-1)?.type, "done");
  assert.ok(calls.some((c) => c.name === "view.current"));
  return calls;
}

test("coach respects Chinese value restrictions before model execution", async () => {
  for (const [question, expectValues] of [
    ["这里这手牌的 EV 是多少？", true],
    ["这里这手牌为啥混合？请不要计算 EV。", false],
    ["这里这手牌为啥混合？禁止读取 EV。", false],
    ["这里这手牌为啥混合？请勿计算 EV。", false],
    ["这里这手牌为啥混合？请勿读取 EV。", false],
    ["这里这手牌为啥混合？我不想计算 EV。", false],
  ]) {
    const calls = await observe(question);
    const requests = calls.filter((c) => c.includeValues === true);
    assert.deepEqual(
      requests.map((c) => c.name),
      expectValues ? ["combo.inspect"] : [],
      question + " " + JSON.stringify(calls),
    );
  }
});
