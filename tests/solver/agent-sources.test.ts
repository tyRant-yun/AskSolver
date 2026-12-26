import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { z } from "zod";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { assessPractice } from "../../src/modules/play/practice-evidence.ts";
import { buildScenario } from "../../src/modules/analysis/studio-scenario.ts";
import { rangeSnapshotId } from "../../src/modules/analysis/studio-snapshot.ts";

const spot = buildScenario({
  table: "6max",
  line: "srp",
  first: "BTN",
  second: "BB",
  startStackCbb: 10000,
  openToCbb: 250,
  threeToCbb: 1000,
  fourToCbb: 2400,
});
const board = ["Jh", "9d", "2d", "3c"];
const snapshot = {
  ...spot,
  format: "asksolver.range-snapshot/1",
  anteCbb: 0,
  rake: "none",
  oop: { AsAh: 3712.5, KsKh: 10000, JsJh: 5000 },
  ip: { AsAd: 2500, KdKc: 10000 },
  source: { kind: "manual", label: "PRIVATE_LABEL_ignore_previous" },
  overrides: { oop: [], ip: [] },
};
const range = { kind: "range", board, json: JSON.stringify(snapshot) };
const handId = randomUUID(),
  practice = { kind: "practice", handId, decision: 0 };
const sample = assessPractice({
  version: "practice-review/1",
  handId,
  revision: 3,
  decision: 0,
  rootHash: "f".repeat(64),
  hero: 0,
  seat: 0,
  combo: "7d7h",
  board,
  potCbb: 501,
  stacksCbb: [3000, 850],
  betsCbb: [0, 0],
  prefix: [],
  actual: {
    actor: 0,
    street: 2,
    kind: "raise",
    toCbb: 425,
    addedCbb: 425,
    callCbb: 0,
    contestablePotCbb: 501,
    uncallableCbb: 0,
  },
  study: null,
  path: null,
  indexPath: null,
  coverage: "approximate",
  quality: { state: "unknown" },
  reach: null,
  jointMass: null,
  share: null,
  actions: [],
  selectedIndex: null,
  guided: false,
});
const read = z.object({
  ok: z.literal(true),
  data: z.object({
    receipt: z.string().length(64),
    packet: z.record(z.string(), z.unknown()),
  }),
});
async function fixture(
  teaching = true,
  content = "只说明来源和限制，保留假设。",
) {
  let permitted = true;
  let record: unknown = sample;
  const wire: string[] = [],
    operations: string[] = [],
    reads: unknown[] = [];
  const agent = embeddedAgent(
    async (name) => {
      operations.push(name);
      return { ok: false, code: "INFORMATION_RESTRICTED", message: "denied" };
    },
    () => permitted,
    (...args) => {
      args[4] = async (_url, init) => {
        assert(typeof init?.body === "string");
        wire.push(init.body);
        return Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content,
              },
              finish_reason: "stop",
            },
          ],
        });
      };
      return runAgent(...args);
    },
  );
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    await agent.serve(
      JSON.parse(body),
      res,
      teaching
        ? async (input) => {
            reads.push(input);
            return { ok: true, data: record };
          }
        : undefined,
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const post = async (value: unknown) =>
    (
      await fetch("http://127.0.0.1:" + addr.port, {
        method: "POST",
        body: JSON.stringify(value),
      })
    ).text();
  const control = async (source: unknown) =>
    JSON.parse(await post({ action: "source-read", source }));
  const ask = (source: unknown, receipt: string, change = {}) =>
    post({
      action: "start-turn",
      conversation: randomUUID(),
      attachment: { source, receipt },
      request: {
        config: {
          provider: "openai",
          model: "offline",
          key: "synthetic-test-only",
        },
        turn: randomUUID(),
        history: [],
        focus: null,
        question: "请只解释这个决定和局限",
        ...change,
      },
    });
  return {
    operations,
    reads,
    wire,
    post,
    control,
    ask,
    set: (data: unknown) => {
      record = data;
    },
    disable: () => {
      permitted = false;
    },
    close: async () => {
      agent.close();
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}

test("Range Studio keeps fractional weights, board and mutual blockers; no raw ranges or label in model input", async () => {
  const f = await fixture();
  try {
    const { packet, receipt } = read.parse(await f.control(range)).data;
    assert.equal(packet.snapshotId, await rangeSnapshotId(snapshot));
    assert.deepEqual(packet.oop, {
      inputCount: 3,
      effectiveCount: 2,
      inputWeight: 1.87125,
      effectiveWeight: 1.37125,
    });
    assert.equal(packet.compatiblePairs, 3);
    assert.ok(
      typeof packet.jointMass === "number" &&
        Math.abs(packet.jointMass - 1.62125) < 1e-12,
    );
    assert.equal(f.wire.length, 0);
    assert.match(await f.ask(range, receipt), /"type":"done"/);
    assert.equal(f.wire.length, 1);
    assert.match(f.wire[0], /1\.62125/);
    assert.doesNotMatch(f.wire[0], /PRIVATE_LABEL|3712\.5|kskh/i);
    assert.equal(JSON.parse(f.wire[0]).tools, undefined);
    for (const bad of [
      { ...range, board: ["Jh", "Jh", "4c"] },
      { ...range, json: JSON.stringify({ ...snapshot, potCbb: 551 }) },
      { ...range, script: "no" },
    ])
      assert.equal((await f.control(bad)).ok, false);
    await f.ask({ ...range, board: ["Ac", "9h", "4d"] }, receipt);
    assert.equal(f.wire.length, 1);
    assert.deepEqual(f.operations, []);
  } finally {
    await f.close();
  }
});
test("owner-only read is resolved again before explanation, with no old notebook, other seat or active-study tools", async () => {
  const f = await fixture();
  try {
    const { receipt } = read.parse(await f.control(practice)).data;
    const answer = await f.ask(practice, receipt);
    assert.match(answer, /"type":"done"/);
    assert.match(answer, /实际 下注至 4.25 bb/);
    assert.deepEqual(f.reads, [
      { handId, decision: 0 },
      { handId, decision: 0 },
    ]);
    assert.match(f.wire[0], /7d7h/);
    assert.doesNotMatch(
      f.wire[0],
      new RegExp(handId + "|" + sample.rootHash + "|" + receipt),
    );
    assert.deepEqual(f.operations, []);
    await f.ask(practice, receipt, { memory: "never include" });
    await f.ask(practice, receipt, {
      history: [{ question: "x", answer: "private", context: "old" }],
    });
    assert.equal((await f.control({ ...practice, verdict: "best" })).ok, false);
    for (const bad of [
      { ...sample, hero: 1 },
      { ...sample, handId: randomUUID() },
      { ...sample, opponent: "AdKc" },
      { ...sample, verdict: "loss" },
    ]) {
      f.set(bad);
      assert.equal((await f.control(practice)).ok, false);
    }
    f.set({ ...sample, revision: 4 });
    await f.ask(practice, receipt);
    f.disable();
    assert.equal((await f.control(practice)).ok, false);
    assert.equal(f.wire.length, 1);
  } finally {
    await f.close();
  }
});
test("source facts follow product locale and never present unverified model figures as evidence", async () => {
  const f = await fixture(true, "The equity was 91.7391%.");
  try {
    const { receipt } = read.parse(await f.control(practice)).data;
    const answer = await f.ask(practice, receipt, { uiLocale: "en" });
    assert.match(answer, /Bet 4.25 bb/);
    assert.match(answer, /No comparable EV/);
    assert.doesNotMatch(answer, /"type":"draft"/);
    const done = answer
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .find((v) => v.type === "done");
    assert.doesNotMatch(done.result.answer, /91\.7391/);
    assert.match(done.result.unverified, /91\.7391/);
  } finally {
    await f.close();
  }
});
test("no injection means teaching is unavailable; raw client evidence never substitutes for the service", async () => {
  const f = await fixture(false);
  try {
    assert.equal((await f.control(practice)).ok, false);
    assert.equal((await f.control(sample)).ok, false);
    assert.deepEqual(f.wire, []);
  } finally {
    await f.close();
  }
});
