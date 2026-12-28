import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { coachCoverage } from "../../src/modules/analysis/coach-coverage.ts";
import { restore, savedTurns, type Turn } from "../../src/modules/analysis/agent-history.ts";
import {
  turnAttempt,
  harnessVersion,
  harnessNodeIdentity,
} from "../../contracts/research-harness.ts";
import type { ResearchReply } from "../../contracts/research.ts";

const studyId = "a".repeat(64),
  gameId = "b".repeat(64),
  contextId = "c".repeat(64),
  board = ["9c", "6s", "2d"];
const focus = { studyId, path: [], seat: 0 as const, panel: "strategy" };
const identity = harnessNodeIdentity.parse({
  version: harnessVersion,
  studyId,
  gameId,
  contextId,
  path: [],
  seat: 0,
  archiveKind: "policy-lossless-1",
  rootBoard: board,
  board,
  kind: "decision",
  actor: 0,
  actions: ["check", "bet-to:500"],
  scope: "complete-tree",
  encoding: "raw-average-fp32",
  valueAvailability: "deferred",
  evaluatorSha256: null,
});
const node = {
  studyId,
  gameId,
  contextId,
  path: [],
  board,
  kind: "decision",
  actor: 0,
  potBb: 20,
  absoluteReach: 1,
  actions: ["check", "bet-to:500"],
  frequencies: [0.5, 0.5],
  ev: [null, null],
  eq: [null, null],
  harnessIdentity: identity,
  valueStatus: "deferred",
  evidence: { studyId, path: [], seat: 0 },
};
const input = { studyId, path: [], seat: 0 };
const publicQuestion = "Why are the two draw groups different?";
async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + (server.address() as { port: number }).port;
}
async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
}
function parsedLines(body: string) {
  return body
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((x) => JSON.parse(x));
}
function finish(events: any[]) {
  return turnAttempt.parse(
    events.filter((e) => e.type === "attempt").at(-1)?.attempt,
  );
}
function fixture(directory: string, rangeSeat: 0 | 1 | "both" = 0,
  probe?:(seat:0|1)=>Promise<"missing"|"moved"|undefined>) {
  let reads = 0,
    menus = 0,
    allowed = true,
    stale = false;
  const agent = embeddedAgent(
    async (name, raw, _compute, local): Promise<ResearchReply> => {
      if (name === "view.current")
        return {
          ok: true,
          data: {
            focus,
            revision: local?.revision,
            node: stale
              ? {
                  ...node,
                  harnessIdentity: { ...identity, contextId: "d".repeat(64) },
                }
              : node,
            facts: {},
          },
        };
      if (name === "node.inspect") {
        menus++;
        return { ok: true, data: stale ? {...node, harnessIdentity:{...identity,contextId:"d".repeat(64)}} : node };
      }
      if (name === "range.report") {
        reads++;
        const seat=rangeSeat==="both"&&raw&&typeof raw==="object"&&"seat" in raw ? raw.seat : rangeSeat;
        const issue=probe?await probe(seat as 0|1):undefined;
        if(issue==="missing")return {ok:false,code:"REPORT_UNAVAILABLE",message:"missing range"};
        return {
          ok: true,
          data: {
            node: {...node, harnessIdentity: {...identity, seat,...(issue==="moved"?{contextId:"f".repeat(64)}:{})}, evidence: {...node.evidence,seat}},
            seat,
            jointMass: 2,
            classes: {
              77: {
                jointMass: 2,
                share: 1,
                frequencies: [0.5, 0.5],
                combos: ["7h7d"],
                ev: null,
                eq: null,
              },
            },
            evidence: { studyId, path: [], seat },
          },
        };
      }
      if (name === "theory.search" || name === "theory.lookup")
        return {
          ok: false,
          code: "KNOWLEDGE_UNAVAILABLE",
          message: "Unavailable",
        };
      return { ok: false, code: "UNKNOWN_TOOL", message: "Unknown" };
    },
    () => allowed,
    undefined,
    undefined,
    undefined,
    directory,
  );
  return {
    agent,
    get reads() {
      return reads;
    },
    get menus() {
      return menus;
    },
    deny() {
      allowed = false;
    },
    stale() {
      stale = true;
    },
  };
}
async function agentHttp(agent: ReturnType<typeof embeddedAgent>) {
  // Same embedded.serve NDJSON entry point as the application; authenticated
  // isolated loopback test server, no native training or user data.
  const token = randomUUID();
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== token) {
      res.writeHead(403);
      res.end();
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk.toString();
    await agent.serve(JSON.parse(body), res);
  });
  const url = await listen(server);
  const post = (raw: unknown, signal?: AbortSignal) =>
    fetch(url, {
      method: "POST",
      signal,
      headers: { authorization: token, "content-type": "application/json" },
      body: JSON.stringify(raw),
    });
  return { server, post };
}
function toolResponse() {
  return {
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          content: null,
          tool_calls: [
            {
              id: "read-one",
              type: "function",
              function: {
                name: "range_report",
                arguments: JSON.stringify(input),
              },
            },
          ],
        },
      },
    ],
    usage: { prompt_tokens: 60, completion_tokens: 10 },
  };
}
const finalResponse = {
  choices: [
    {
      finish_reason: "stop",
      message: { content: "The stored strategy is mixed." },
    },
  ],
  usage: { prompt_tokens: 30, completion_tokens: 12 },
};
async function testProvider(
  handler: (
    body: any,
    index: number,
    res: import("http").ServerResponse,
  ) => void,
) {
  const bodies: any[] = [];
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk.toString();
    const b = JSON.parse(raw);
    bodies.push(b);
    handler(b, bodies.length - 1, res);
  });
  const endpoint = (await listen(provider)) + "/chat/completions";
  return { provider, endpoint, bodies };
}
function json(res: import("http").ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}
function request(endpoint: string, turn = randomUUID()) {
  return {
    turn,
    config: {
      provider: "compatible",
      model: "fixture",
      key: "",
      endpoint,
      researchBudget: "standard",
    },
    focus,
    question: publicQuestion,
    history: [],
  };
}
test("schema rejects cancelled and interrupted states claiming recovery or completed coverage", () => {
  const base = {
    version: harnessVersion,
    conversation: randomUUID(),
    turn: randomUUID(),
    attempt: randomUUID(),
    parentAttempt: null,
    state: "cancelled",
    failure: "none",
    authorizationScopeSha256: "a".repeat(64),
    frozenIdentity: identity,
    viewRevision: null,
    coverage: {
      state: "partial",
      verified: ["b".repeat(64)],
      missing: ["ANSWER_INCOMPLETE"],
    },
    budget: null,
    evidence: [],
    sideEffectIds: [],
    recovery: "explicit-continue",
  };
  assert(!turnAttempt.safeParse(base).success);
  assert(
    !turnAttempt.safeParse({
      ...base,
      state: "interrupted",
      failure: "none",
      recovery: "none",
    }).success,
  );
  assert(
    turnAttempt.safeParse({ ...base, failure: "cancelled", recovery: "none" })
      .success,
  );
});
test("canonical length failure uses exactly one short tools-off synthesis; no duplicate successful range read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-a-"));
  const f = fixture(dir),
    p = await testProvider((_, i, res) => {
      if (i === 0) return json(res, toolResponse());
      if (i === 1)
        return json(res, {
          choices: [
            { finish_reason: "length", message: { content: "unfinished" } },
          ],
          usage: { completion_tokens: 11 },
        });
      json(res, finalResponse);
    });
  const h = await agentHttp(f.agent);
  try {
    const conversation = randomUUID(),
      q = {
        ...request(p.endpoint),
        question: "Explain this node; don't look up local theory.",
      };
    const events = parsedLines(
      await (
        await h.post({ action: "start-turn", conversation, request: q })
      ).text(),
    );
    const a = finish(events);
    assert.equal(a.state, "complete", JSON.stringify(events));
    assert.equal(p.bodies.length, 3);
    assert.equal(f.reads, 1);
    const final = p.bodies[2];
    assert.equal(final.tools, undefined);
    assert.equal(final.messages.length, 2);
    assert.equal(
      final.messages.some((m: any) => m.role === "tool"),
      false,
    );
    assert(JSON.stringify(final.messages).includes("deferred"));
    assert.equal(a.budget?.synthesis, true);
    assert.equal(a.budget?.providerRequests, 3);
    assert.equal(events.at(-1).type, "done");
  } finally {
    f.agent.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, { recursive: true, force: true });
  }
});
test("429 after verified evidence stops; warm Continue reauthenticates and reuses group/seat read, exact scope only, no duplicate parent", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-b-"));
  const f = fixture(dir),
    p = await testProvider((_, i, res) => {
      if (i === 0) return json(res, toolResponse());
      if (i === 1) return json(res, { error: "busy" }, 429);
      return json(res, finalResponse);
    });
  const h = await agentHttp(f.agent);
  try {
    const conversation = randomUUID(),
      q = {
        ...request(p.endpoint),
        question: "Explain this node; don't look up local theory.",
      };
    const events = parsedLines(
      await (
        await h.post({ action: "start-turn", conversation, request: q })
      ).text(),
    );
    const a = finish(events);
    assert.equal(a.state, "partial", JSON.stringify(events));
    assert.equal(a.failure, "provider-rate-limit");
    assert.equal(a.budget?.providerFinishes?.at(-1),"rate-limit");
    const fallback=events.find(e=>e.type==="done")?.result.answer;
    assert.match(fallback,/限流/);
    assert.doesNotMatch(fallback,/异常或超时/);
    assert.equal(a.recovery, "explicit-continue");
    assert.equal(p.bodies.length, 2);
    const found = await (
      await h.post({
        action: "recoverable-turns",
        conversation,
        config: q.config,
      })
    ).json();
    assert.equal(found.data?.length, 1);
    assert.equal(found.data[0].attempt.attempt, a.attempt);
    for(const grant of [{read:"dialogue",plans:false},{read:"library",plans:false},{read:"current",plans:true},{read:"current",plans:false,revision:randomUUID()}]){
      const listed=await (await h.post({action:"recoverable-turns",conversation,config:{...q.config,grant}})).json();
      assert.deepEqual(listed.data,[],"scope changes cannot reveal old questions");
      const denied=parsedLines(await (await h.post({action:"continue-turn",conversation,parentAttempt:a.attempt,request:{...q,turn:randomUUID(),config:{...q.config,grant}}})).text());
      assert.equal(denied[0].type,"error");
      assert.equal(p.bodies.length,2);
    }
    const other = await (
      await h.post({
        action: "recoverable-turns",
        conversation: randomUUID(),
        config: q.config,
      })
    ).json();
    assert.deepEqual(other.data, []);
    const mismatch = parsedLines(
      await (
        await h.post({
          action: "continue-turn",
          conversation,
          parentAttempt: a.attempt,
          request: {
            ...q,
            turn: randomUUID(),
            focus: { ...focus, panel: "ev" },
          },
        })
      ).text(),
    );
    assert.equal(mismatch[0].type, "error");
    assert.equal(p.bodies.length, 2);
    const next = parsedLines(
      await (
        await h.post({
          action: "continue-turn",
          conversation,
          parentAttempt: a.attempt,
          request: { ...q, turn: randomUUID() },
        })
      ).text(),
    );
    const b = finish(next);
    assert.equal(b.parentAttempt, a.attempt);
    assert.equal(b.state, "complete", JSON.stringify(next));
    assert.equal(f.reads, 1);
    assert.equal(p.bodies.length, 3);
    assert(!p.bodies[2].tools?.some((tool: any) =>
      ["line_read", "view_show"].includes(tool.function.name)));
    assert(b.evidence.some((e) => e.read === "verified-reuse"));
    const duplicate = parsedLines(
      await (
        await h.post({
          action: "continue-turn",
          conversation,
          parentAttempt: a.attempt,
          request: { ...q, turn: randomUUID() },
        })
      ).text(),
    );
    assert.equal(duplicate[0].type, "error");
    assert.equal(p.bodies.length, 3);
  } finally {
    f.agent.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, { recursive: true, force: true });
  }
});
test("withdrawing access retires just that conversation even if the old grant is sent again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-revoke-"));
  const f=fixture(dir),p=await testProvider((_,i,res)=>i%2===0?json(res,toolResponse()):json(res,{error:"busy"},429));
  const h=await agentHttp(f.agent);
  try {
    const q={...request(p.endpoint),question:"Explain this node; don't look up local theory."};
    const current=randomUUID(),other=randomUUID();
    let parentAttempt="";
    for (const conversation of [current,other]){
      const events=parsedLines(await (await h.post({action:"start-turn",conversation,request:{...q,turn:randomUUID()}})).text());
      const a=finish(events);
      assert.equal(a.recovery,"explicit-continue");
      if(conversation===current)parentAttempt=a.attempt;
    }
    const ack=await (await h.post({action:"revoke-access",conversation:current})).json();
    assert.equal(ack.data?.revoked,true,JSON.stringify(ack));
    for(const conversation of [current,other]){
      const found=await (await h.post({action:"recoverable-turns",conversation,config:q.config})).json();
      assert.equal(found.data.length,conversation===current?0:1);
    }
    const denied=parsedLines(await (await h.post({action:"continue-turn",conversation:current,parentAttempt,request:{...q,turn:randomUUID()}})).text());
    assert.equal(denied[0].type,"error");
    assert.equal(p.bodies.length,4);
  } finally {
    f.agent.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, {recursive:true,force:true});
  }
});
test("interrupted/partial checkpoint cold re-open revalidates archived strategy only; tampering and changed identity rejected", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-c-"));
  let f = fixture(dir);
  const p = await testProvider((_, i, res) => {
    if (i === 0) return json(res, toolResponse());
    if (i === 1) return json(res, { error: "busy" }, 503);
    json(res, finalResponse);
  });
  let h = await agentHttp(f.agent);
  try {
    const conversation = randomUUID(),
      q = {
        ...request(p.endpoint),
        question: "Explain this node; don't look up local theory.",
      };
    const a = finish(
      parsedLines(
        await (
          await h.post({ action: "start-turn", conversation, request: q })
        ).text(),
      ),
    );
    assert.equal(a.failure, "provider-server");
    assert.equal(a.recovery, "explicit-continue");
    const path = join(dir, "agent-turn-checkpoints", a.attempt + ".json");
    const original = readFileSync(path, "utf8");
    assert(!original.includes("reasoning_content"));
    assert(!original.includes("systemPrompt"));
    assert(!original.includes(p.endpoint));
    const modified = JSON.parse(original);
    modified.body.checkpoint.question = "Tampered";
    writeFileSync(path, JSON.stringify(modified));
    const hidden = await (
      await h.post({
        action: "recoverable-turns",
        conversation,
        config: q.config,
      })
    ).json();
    assert.deepEqual(hidden.data, []);
    writeFileSync(path, original);
    f.agent.close();
    await close(h.server);
    f = fixture(dir);
    h = await agentHttp(f.agent);
    const list = await (
      await h.post({
        action: "recoverable-turns",
        conversation,
        config: q.config,
      })
    ).json();
    assert.equal(list.data?.length, 1);
    const b = finish(
      parsedLines(
        await (
          await h.post({
            action: "continue-turn",
            conversation,
            parentAttempt: a.attempt,
            request: { ...q, turn: randomUUID() },
          })
        ).text(),
      ),
    );
    assert.equal(b.state, "complete");
    assert.equal(f.reads, 1);
    assert.equal(p.bodies.length, 3);
    assert.equal(
      readdirSync(join(dir, "agent-turn-checkpoints")).filter((x) =>
        x.endsWith(".json"),
      ).length,
      0,
    );
  } finally {
    f.agent.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, { recursive: true, force: true });
  }
});
test(
  "transport cut / unknown spend does not auto retry; explicit cancellation never produces a recoverable turn",
  { timeout: 5000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "ask-recovery-d-"));
    const f = fixture(dir);
    let second!: () => void;
    const reached = new Promise<void>((r) => (second = r));
    const p = await testProvider((_, i, res) => {
      if (i === 0 || i === 2) return json(res, toolResponse());
      if (i === 1) {
        res.destroy();
        return;
      }
      second(); // hold the second request until caller cancels
    });
    const h = await agentHttp(f.agent);
    try {
      const q = {
          ...request(p.endpoint),
          question: "Explain this node; don't look up local theory.",
        },
        conversation = randomUUID();
      const cut = finish(
        parsedLines(
          await (
            await h.post({ action: "start-turn", conversation, request: q })
          ).text(),
        ),
      );
      assert.equal(cut.failure, "provider-network-unknown-spend");
      assert.equal(cut.state, "partial");
      assert.equal(p.bodies.length, 2);
      const secondConversation = randomUUID(),
        next = { ...q, turn: randomUUID() };
      const response = await h.post({
        action: "start-turn",
        conversation: secondConversation,
        request: next,
      });
      const reader = response.body!.getReader();
      let buffered = "",
        running: string | undefined;
      while (!running) {
        const d = await reader.read();
        assert(!d.done);
        buffered += new TextDecoder().decode(d.value);
        for (const line of buffered.split("\n").slice(0, -1)) {
          const e = JSON.parse(line);
          if (e.type === "attempt") running = e.attempt.attempt;
        }
        if (!running) buffered = buffered.split("\n").at(-1)!;
      }
      await reached;
      const stop = await (
        await h.post({
          action: "cancel-turn",
          conversation: secondConversation,
          turn: next.turn,
          attempt: running,
        })
      ).json();
      assert.equal(stop.ok, true);
      for (;;) {
        const d = await reader.read();
        if (d.done) break;
        buffered += new TextDecoder().decode(d.value);
      }
      const cancelled = finish(parsedLines(buffered));
      assert.equal(cancelled.state, "cancelled");
      assert.equal(cancelled.failure, "cancelled");
      assert.equal(cancelled.recovery, "none");
      const rows = await (
        await h.post({
          action: "recoverable-turns",
          conversation: secondConversation,
          config: q.config,
        })
      ).json();
      assert.deepEqual(rows.data, []);
      assert.equal(p.bodies.length, 4);
      const orphan = await (
        await h.post({ action: "recoverable-conversations", config: q.config })
      ).json();
      assert.equal(orphan.data.length, 1);
      assert.equal(orphan.data[0].attempt.conversation, conversation);
    } finally {
      f.agent.close();
      await close(h.server);
      await close(p.provider);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
test(
  "disconnect preserves interrupted checkpoint, no provider retry; stale immutable identity is refused before fresh provider request",
  { timeout: 5000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "ask-recovery-e-"));
    let f = fixture(dir);
    let second!: () => void;
    const reached = new Promise<void>((r) => (second = r));
    const p = await testProvider((_, i, res) => {
      if (i === 0) return json(res, toolResponse());
      second();
    });
    let h = await agentHttp(f.agent);
    try {
      const q = {
          ...request(p.endpoint),
          question: "Explain this node; don't look up local theory.",
        },
        conversation = randomUUID(),
        controller = new AbortController();
      const response = await h.post(
        { action: "start-turn", conversation, request: q },
        controller.signal,
      );
      await reached;
      controller.abort();
      await response.body?.cancel().catch(() => undefined);
      let a: any;
      for (let i = 0; i < 40 && !a; i++) {
        const rows = await (
          await h.post({
            action: "recoverable-turns",
            conversation,
            config: q.config,
          })
        ).json();
        a = rows.data?.[0]?.attempt;
        if (!a) await new Promise((r) => setTimeout(r, 20));
      }
      assert(a);
      assert.equal(a.state, "interrupted");
      assert.equal(a.failure, "interrupted");
      assert.equal(p.bodies.length, 2);
      f.agent.close();
      await close(h.server);
      f = fixture(dir);
      h = await agentHttp(f.agent);
      f.stale();
      const resumed = parsedLines(
        await (
          await h.post({
            action: "continue-turn",
            conversation,
            parentAttempt: a.attempt,
            request: { ...q, turn: randomUUID() },
          })
        ).text(),
      );
      const terminal = finish(resumed);
      assert.equal(terminal.failure, "stale-context");
      assert.equal(terminal.recovery, "none");
      assert.equal(p.bodies.length, 2);
    } finally {
      f.agent.close();
      await close(h.server);
      await close(p.provider);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
test("valid visible prose alone is not an explicit group comparison; known missing remains partial", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-coverage-")),
    f = fixture(dir);
  const p = await testProvider((_, i, res) =>
    json(res, i === 0 ? toolResponse() : finalResponse),
  );
  const h = await agentHttp(f.agent);
  try {
    const conversation = randomUUID(),
      requestBody = {
        ...request(p.endpoint),
        question: "Compare the two draw groups; don't look up local theory.",
      };
    const events = parsedLines(
      await (
        await h.post({
          action: "start-turn",
          conversation,
          request: requestBody,
        })
      ).text(),
    );
    const a = finish(events);
    assert.equal(a.state, "partial");
    assert(a.coverage.missing.includes("GROUP_EVIDENCE_UNAVAILABLE"));
    assert.equal(events.at(-1).type, "done");
    assert.equal(events.at(-1).result.trace.budget.status, "partial");
  } finally {
    f.agent.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, { recursive: true, force: true });
  }
});
test("integrated service: canonical default group query, real coach event, scoped snapshot cache, explicit warm replay and projected provider payload", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-matrix-"));
  const { researchService } = await import("../../runtime/research/service.ts");
  const { comboHand } = await import(
    "../../src/modules/analysis/workbench-data.ts"
  );
  const { coachEvidenceEvent, confirmedCoachEvidence } = await import(
    "../../contracts/research-coach.ts"
  );
  const { matrixQuerySha } = await import(
    "../../runtime/research/range-matrix.ts"
  );
  const { rangeAnalyzeResult } = await import(
    "../../contracts/research-matrix.ts"
  );
  const actualNode = {
    gameId,
    path: [],
    board,
    kind: "decision" as const,
    actor: 0 as const,
    actions: ["check", "bet-to:500"],
    potBb: 20,
    absoluteReach: 1,
    frequencies: [0.5, 0.5],
    ev: [null, null],
    eq: [null, null],
    eqr: [null, null],
  };
  const deck = [..."AKQJT98765432"]
    .flatMap((r) => [..."cdhs"].map((s) => r + s))
    .filter((c) => !board.includes(c));
  const rows = deck
    .flatMap((a, i) => deck.slice(i + 1).map((b) => a + b))
    .map((combo) => ({
      combo,
      handClass: comboHand(combo),
      reach: 1,
      opponentMass: 1,
      jointMass: 1,
      blocked: false,
      eq: null,
      ev: null,
      eqr: null,
      strategy: [0.5, 0.5],
      actionEv: null,
      bestEvBb: null,
      actionLossBb: null,
      strategyLossBb: null,
    }));
  let rangeReads = 0;
  const studies = {
    hasArchive: async () => true,
    research: async (
      _id: unknown,
      _path: unknown,
      seat?: number,
      _ledger?: boolean,
      includeValues?: boolean,
    ) => {
      assert.notEqual(includeValues, true);
      if (seat !== undefined) rangeReads++;
      return {
        node: actualNode,
        meta: {
          gameId,
          contextId,
          scope: "complete-tree",
          mode: "equilibrium",
          game: { board, paidBb: [0, 0] },
          units: { amount: "cbb", ev: "display-bb", frequency: "fraction" },
          strategyEncoding: "raw-average-fp32",
          provenance: {},
        },
        rootPotBb: 20,
        valueStatus: "deferred",
        report:
          seat === undefined
            ? undefined
            : {
                node: actualNode,
                seat,
                rows,
                jointMass: rows.length,
                classes: {},
              },
      };
    },
  } as unknown as import("../../runtime/analysis/offline-study.ts").OfflineStudies;
  const app = researchService(
    studies,
    () => true,
    undefined,
    undefined,
    join(dir, "research-knowledge.sqlite"),
  );
  const groups = (combo: string) => ({
    studyId,
    path: [],
    seat: 0 as const,
    groups: [
      {
        id: "pair",
        filter: { allOf: [{ kind: "combos" as const, combos: [combo] }] },
      },
    ],
  });
  const q1 = groups("7h7d"),
    q2 = groups("8h8d");
  const p = await testProvider((_, i, res) => {
    if (i === 0)
      return json(res, {
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: [q1, q2].map((q, j) => ({
                id: "matrix-" + j,
                type: "function",
                function: {
                  name: "range_analyze",
                  arguments: JSON.stringify(q),
                },
              })),
            },
          },
        ],
        usage: { completion_tokens: 12 },
      });
    if (i === 1) return json(res, { error: "busy" }, 429);
    if (i === 2)
      return json(res, {
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: [
                {
                  id: "omitted-defaults",
                  type: "function",
                  function: {
                    name: "range_analyze",
                    arguments: JSON.stringify(q1),
                  },
                },
              ],
            },
          },
        ],
        usage: { completion_tokens: 6 },
      });
    json(res, finalResponse);
  });
  const h = await agentHttp(app.agent);
  try {
    const conversation = randomUUID(),
      q = {
        ...request(p.endpoint),
        question: "Explain this node; don't look up local theory.",
      };
    const events = parsedLines(
      await (
        await h.post({ action: "start-turn", conversation, request: q })
      ).text(),
    );
    const a = finish(events);
    assert.equal(a.failure, "provider-rate-limit", JSON.stringify(events));
    assert.equal(a.recovery, "explicit-continue");
    const projected = events
      .filter((e) => e.type === "coach-evidence")
      .map((e) => coachEvidenceEvent.parse(e));
    assert.equal(confirmedCoachEvidence(projected, a).length, 2);
    assert.deepEqual(
      projected.map((e) => e.ref.querySha256),
      [matrixQuerySha(q1), matrixQuerySha(q2)],
    );
    assert.deepEqual(
      projected.map((e) => e.ref.read),
      ["authenticated", "verified-reuse"],
    );
    assert(
      projected.every(
        (e) =>
          rangeAnalyzeResult.parse(e.data).proof.identity.valueAvailability ===
          "deferred",
      ),
    );
    const before = rangeReads;
    assert.equal(before, 1);
    assert.equal(p.bodies.length, 2);
    const outbound = p.bodies[1].messages
      .filter((m: any) => m.role === "tool")
      .map((m: any) => JSON.parse(m.content));
    assert(
      outbound.every(
        (x: any) =>
          x.ok && x.data.proof.identity.valueAvailability === "deferred",
      ),
    );
    const resumed = parsedLines(
      await (
        await h.post({
          action: "continue-turn",
          conversation,
          parentAttempt: a.attempt,
          request: { ...q, turn: randomUUID() },
        })
      ).text(),
    );
    const b = finish(resumed);
    assert.equal(b.state, "complete", JSON.stringify(resumed));
    assert.equal(
      rangeReads,
      before,
      "warm continuation reauthenticates node but does not reread complete raw range",
    );
    const rebound = resumed
      .filter((e) => e.type === "coach-evidence")
      .map((e) => coachEvidenceEvent.parse(e));
    assert.equal(confirmedCoachEvidence(rebound, b).length, 2);
    assert(
      rebound.every(
        (e) => e.ref.read === "verified-reuse" && e.data.proof.reads === 0,
      ),
    );
    assert.equal(p.bodies.length, 4);
    assert(
      (b.budget?.reusedReads ?? 0) >= 3,
      "exact resumed query with omitted defaults is reauthenticated and not recomputed",
    );
    assert(
      p.bodies[0].messages[0].content.includes(
        "Coach the player, not the engineer.",
      ),
    );
  } finally {
    await app.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, { recursive: true, force: true });
  }
});
test("same-attempt duplicate verified range query is reauthorized, not another range read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ask-recovery-repeat-")),
    f = fixture(dir);
  const p = await testProvider((_, i, res) => {
    if (i !== 0) return json(res, finalResponse);
    const first = toolResponse();
    const call = first.choices[0].message.tool_calls[0];
    first.choices[0].message.tool_calls.push({ ...call, id: "read-two" });
    json(res, first);
  });
  const h = await agentHttp(f.agent);
  try {
    const conversation = randomUUID(),
      q = {
        ...request(p.endpoint),
        question: "Explain this node; don't look up local theory.",
      };
    const events = parsedLines(
      await (
        await h.post({ action: "start-turn", conversation, request: q })
      ).text(),
    );
    const a = finish(events);
    assert.equal(a.state, "complete", JSON.stringify(events));
    assert.equal(f.reads, 1);
    assert.equal(f.menus, 1);
    assert.equal(a.budget?.reusedReads, 1);
    assert.equal(p.bodies.length, 2);
  } finally {
    f.agent.close();
    await close(h.server);
    await close(p.provider);
    rmSync(dir, { recursive: true, force: true });
  }
});
test("an explicit two-range question emits verified position and both scoped reads before any model text", async () => {
  const dir=mkdtempSync(join(tmpdir(),"ask-plan-")),f=fixture(dir,"both");
  const p=await testProvider((_,i,res)=>{
    if(i===0){
      const tools=toolResponse(),calls=tools.choices[0].message.tool_calls;
      calls.push({...calls[0],id:"read-duplicate"});
      return json(res,tools);
    }
    json(res,finalResponse);
  });
  const h=await agentHttp(f.agent);
  try{
    const events=parsedLines(await(await h.post({action:"start-turn",conversation:randomUUID(),
      request:{...request(p.endpoint),question:"当前节点为什么下注？请核对双方范围。不查本地资料。"}})).text());
    const steps=events.filter(e=>e.type==="coach-step");
    assert.deepEqual(steps.map(e=>[e.ref.operation,e.ref.identity.seat]),
      [["view.current",0],["range.report",0],["range.report",1]]);
    assert.equal(steps[0].potBb,20);
    assert.equal(steps[1].range.jointMass,2);
    assert.equal(steps[2].range.jointMass,2);
    assert.ok(events.indexOf(steps[2])<events.findIndex(e=>e.type==="done"));
    const a=finish(events);
    assert.equal(a.state,"complete");
    assert.equal(f.reads,2);
    assert.equal(p.bodies.length,2);
    assert.ok(JSON.stringify(p.bodies[0]).includes("verifiedRanges"));
    assert.ok(JSON.stringify(p.bodies[1]).includes("sameResultAs"));
    assert.ok(!JSON.stringify(steps).includes("classes"));
    for(const e of steps)assert.ok(a.evidence.some(x=>x.receiptSha256===e.ref.receiptSha256));
  }finally{
    f.agent.close();await close(h.server);await close(p.provider);
    rmSync(dir,{recursive:true,force:true});
  }
});

test("two independent strategy reads overlap, publish in seat order and retain only verified partial results",async()=>{
  for(const issue of ["none","missing","moved"] as const){
    const dir=mkdtempSync(join(tmpdir(),"ask-pair-"));
    let active=0,peak=0;
    const ended:number[]=[];
    const f=fixture(dir,"both",async seat=>{
      active++;peak=Math.max(active,peak);
      await new Promise(resolve=>setTimeout(resolve,seat===0?45:5));
      active--;ended.push(seat);
      if(issue==="missing"&&seat===0)return "missing";
      if(issue==="moved"&&seat===1)return "moved";
    });
    const p=await testProvider((_,__,res)=>json(res,finalResponse)),h=await agentHttp(f.agent);
    try{
      const response=await h.post({action:"start-turn",conversation:randomUUID(),
        request:{...request(p.endpoint),question:"请核对双方范围。不查本地资料。"}});
      const events=parsedLines(await response.text());
      const end=finish(events);
      const reads=events.filter(e=>e.type==="coach-step"&&e.ref.operation==="range.report");
      assert.equal(peak,2);
      assert.deepEqual(ended,[1,0]);
      assert.deepEqual(reads.map(e=>e.ref.identity.seat),issue==="none"?[0,1]:issue==="missing"?[1]:[0]);
      assert.equal(end.state,issue==="none"?"complete":"partial");
      if(issue!=="none")assert(end.coverage.missing.includes("RANGE_EVIDENCE_INCOMPLETE"));
      if(issue==="moved"){
        assert.equal(end.recovery,"none");
        assert(!JSON.stringify(p.bodies).includes("f".repeat(64)));
      }
      assert.equal(f.reads,2);
    }finally{
      f.agent.close();await close(h.server);await close(p.provider);
      rmSync(dir,{recursive:true,force:true});
    }
  }
});
test("revoking access during parallel reads cannot publish either delayed range or start a model request", async () => {
  const dir=mkdtempSync(join(tmpdir(),"ask-pair-stop-"));
  let release!:()=>void,ready!:()=>void;
  const waiting=new Promise<void>(resolve=>release=resolve),both=new Promise<void>(resolve=>ready=resolve);
  let started=0;
  const f=fixture(dir,"both",async()=>{
    if(++started===2)ready();
    await waiting;
    return undefined;
  });
  const p=await testProvider((_,__,res)=>json(res,finalResponse)),h=await agentHttp(f.agent);
  try{
    const conversation=randomUUID();
    const result=h.post({action:"start-turn",conversation,request:{...request(p.endpoint),question:"请核对双方范围，不查理论。"}});
    await Promise.race([both,new Promise<void>((_,reject)=>setTimeout(()=>reject(Error("Both reads must start")),2500).unref())]);
    const ack=await(await h.post({action:"revoke-access",conversation})).json();
    assert.equal(ack.data.revoked,true);
    release();
    const events=parsedLines(await (await result).text());
    const end=finish(events);
    assert.equal(end.state,"cancelled");
    assert.equal(end.recovery,"none");
    assert(!events.some(e=>e.type==="done"||e.type==="coach-step"&&e.ref.operation==="range.report"));
    assert.equal(p.bodies.length,0);
  } finally{
    release();
    f.agent.close();await close(h.server);await close(p.provider);
    rmSync(dir,{recursive:true,force:true});
  }
});
test("non-actor range reuse needs both the original seat and a fresh, unchanged actor menu", async () => {
  for(const stale of [false,true]){
    const dir=mkdtempSync(join(tmpdir(),"ask-range-seat-")), f=fixture(dir,1);
    const p=await testProvider((_,i,res)=>{
      if(i>=2)return json(res,finalResponse);
      if(i===1&&stale)f.stale();
      const tool=toolResponse(),call=tool.choices[0].message.tool_calls[0];
      call.id="opponent-"+i;
      call.function.arguments=JSON.stringify({...input,seat:1});
      json(res,tool);
    });
    const h=await agentHttp(f.agent);
    try{
      const q={...request(p.endpoint),question:"Explain the opponent frequency. Don't look up local theory."};
      const events=parsedLines(await(await h.post({action:"start-turn",conversation:randomUUID(),request:q})).text());
      const a=finish(events);
      assert.equal(a.state,stale?"partial":"complete");
      assert.equal(f.reads,1);
      assert.equal(f.menus,1);
      assert.equal(a.budget?.reusedReads,stale?0:1);
      assert.equal(a.evidence.find(e=>e.operation==="range.report")?.identity.seat,1);
    }finally{
      f.agent.close();await close(h.server);await close(p.provider);
      rmSync(dir,{recursive:true,force:true});
    }
  }
});
test("completed explanation with solely structural sparse archive gaps cannot sell a pointless Continue; provider failure remains recoverable", async () => {
  const { researchService } = await import("../../runtime/research/service.ts");
  for (const scenario of ["plain", "interrupted", "filtered", "unfiltered", "empty", "missing-value"]) {
    const transient = scenario === "interrupted";
    const dir = mkdtempSync(join(tmpdir(), "ask-recovery-structural-"));
    const actualNode = {
      gameId,
      path: [],
      board,
      kind: "decision" as const,
      actor: 0 as const,
      actions: ["check", "bet-to:500"],
      potBb: 20,
      absoluteReach: 1,
      frequencies: [0.5, 0.5],
      ev: [null, null],
      eq: [null, null],
      eqr: [null, null],
    };
    const rows = [
      {
        combo: "7h7d",
        handClass: "77",
        reach: 1,
        opponentMass: 1,
        jointMass: 1,
        blocked: false,
        eq: null,
        ev: null,
        eqr: null,
        strategy: [0.5, 0.5],
        actionEv: null,
        bestEvBb: null,
        actionLossBb: null,
        strategyLossBb: null,
      },
    ];
    const studies = {
      hasArchive: async () => true,
      research: async (_id: unknown, _path: unknown, seat?: number) => ({
        node: actualNode,
        meta: {
          gameId,
          contextId,
          scope: "complete-tree",
          mode: "equilibrium",
          game: { board, paidBb: [0, 0] },
          units: { amount: "cbb", ev: "display-bb", frequency: "fraction" },
          strategyEncoding: "raw-average-fp32",
          provenance: {},
        },
        rootPotBb: 20,
        valueStatus: "deferred",
        report:
          seat === undefined
            ? undefined
            : { node: actualNode, seat, rows, jointMass: 1, classes: {} },
      }),
    } as unknown as import("../../runtime/analysis/offline-study.ts").OfflineStudies;
    const app = researchService(
      studies,
      () => true,
      undefined,
      undefined,
      join(dir, "research-knowledge.sqlite"),
    );
    const input = {
      studyId,
      path: [],
      seat: 0,
      groups: [{ id: "test", filter: { allOf: scenario === "unfiltered" || scenario === "plain" ? [] :
        [{kind:"hand-class",hands:[scenario==="empty"?"88":"77"]}] } }],
    };
    const p = await testProvider((_, i, res) => {
      if (i === 0)
        return json(res, {
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "sparse-1",
                    type: "function",
                    function: {
                      name: "range_analyze",
                      arguments: JSON.stringify(input),
                    },
                  },
                ],
              },
            },
          ],
          usage: { completion_tokens: 5 },
        });
      if (transient) return json(res, { error: "busy" }, 429);
      json(res, {
        choices: [
          {
            finish_reason: "stop",
            message: {
              content:
                "The archive only contains an observed subset, not the full legal range.",
            },
          },
        ],
      });
    });
    const h = await agentHttp(app.agent);
    try {
      const conversation = randomUUID(),
        q = {
          ...request(p.endpoint),
          question: scenario==="plain" ? "Explain this node; don't look up local theory." :
            scenario==="missing-value" ? "Compare group betting frequencies and group EV. Don't look up local theory." :
            "Which hand groups should bet here? Don't look up local theory.",
        };
      const events = parsedLines(
        await (
          await h.post({ action: "start-turn", conversation, request: q })
        ).text(),
      );
      const a = finish(events);
      assert.equal(a.state, "partial", JSON.stringify(events));
      assert(a.coverage.missing.includes("RANGE_EVIDENCE_INCOMPLETE"));
      assert.equal(
        a.failure,
        transient ? "provider-rate-limit" : "tool-failure",
      );
      const noRates = scenario==="unfiltered" || scenario==="empty";
      const insufficient = noRates || scenario==="missing-value";
      assert.equal(a.coverage.missing.includes("GROUP_EVIDENCE_UNAVAILABLE"), noRates, scenario);
      assert.equal(a.coverage.missing.includes("GROUP_VALUES_UNAVAILABLE"), scenario==="missing-value", scenario);
      const record: Turn = {
        id: 1, question: q.question, source: "fixture", snapshot: "", location: "", steps: [],
        attempt:a, coachEvidence:events.filter(e=>e.type==="coach-evidence"),
        outcome:events.at(-1).result,
      };
      const expected = !transient && !insufficient;
      assert.equal(coachCoverage(record).observed,expected,scenario);
      assert.equal(coachCoverage(restore(savedTurns([record])[0],2)).observed,expected,scenario);
      assert.equal(coachCoverage({...record,coachEvidence:[]}).observed,false);
      assert.equal(a.recovery, transient || insufficient ? "explicit-continue" : "none");
      const list = await (
        await h.post({
          action: "recoverable-turns",
          conversation,
          config: q.config,
        })
      ).json();
      assert.equal(list.data.length, transient || insufficient ? 1 : 0);
      assert.equal(p.bodies.length, 2);
      if (!transient)
        assert(events.at(-1).result.answer.includes("observed subset"));
    } finally {
      await app.close();
      await close(h.server);
      await close(p.provider);
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
test("known group subject requires actual matching proof; a readable model answer with no or unrelated group result is partial", async () => {
  const { researchService } = await import("../../runtime/research/service.ts");
  for (const wrongGroup of [false, true]) {
    const dir = mkdtempSync(join(tmpdir(), "ask-subject-proof-"));
    const actualNode = {
      gameId,
      path: [],
      board,
      kind: "decision" as const,
      actor: 0 as const,
      actions: ["check", "bet-to:500"],
      potBb: 20,
      absoluteReach: 1,
      frequencies: [0.5, 0.5],
      ev: [null, null],
      eq: [null, null],
      eqr: [null, null],
    };
    const rows = [
      {
        combo: "7h7d",
        handClass: "77",
        reach: 1,
        opponentMass: 1,
        jointMass: 1,
        blocked: false,
        eq: null,
        ev: null,
        eqr: null,
        strategy: [0.5, 0.5],
        actionEv: null,
        bestEvBb: null,
        actionLossBb: null,
        strategyLossBb: null,
      },
    ];
    let fullReads = 0;
    const studies = {
      hasArchive: async () => true,
      research: async (_id: unknown, _path: unknown, seat?: number) => {
        if (seat !== undefined && ++fullReads === 1)
          throw Object.assign(Error("controlled read budget"), {
            code: "RESOURCE_LIMIT",
          });
        return {
          node: actualNode,
          meta: {
            gameId,
            contextId,
            scope: "complete-tree",
            mode: "equilibrium",
            game: { board, paidBb: [0, 0] },
            units: { amount: "cbb", ev: "display-bb", frequency: "fraction" },
            strategyEncoding: "raw-average-fp32",
            provenance: {},
          },
          rootPotBb: 20,
          valueStatus: "deferred",
          report:
            seat === undefined
              ? undefined
              : { node: actualNode, seat, rows, jointMass: 1, classes: {} },
        };
      },
    } as unknown as import("../../runtime/analysis/offline-study.ts").OfflineStudies;
    const app = researchService(
      studies,
      () => true,
      undefined,
      undefined,
      join(dir, "research-knowledge.sqlite"),
    );
    const p = await testProvider((_, i, res) => {
      if (wrongGroup && i === 0)
        return json(res, {
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "unrelated",
                    type: "function",
                    function: {
                      name: "range_analyze",
                      arguments: JSON.stringify({
                        studyId,
                        path: [],
                        seat: 0,
                        groups: [
                          {
                            id: "unrelated-pairs",
                            filter: {
                              allOf: [{ kind: "hand-class", hands: ["77"] }],
                            },
                          },
                        ],
                      }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { completion_tokens: 6 },
        });
      json(res, finalResponse);
    });
    const h = await agentHttp(app.agent);
    try {
      const conversation = randomUUID(),
        q = {
          ...request(p.endpoint),
          question:
            "Compare the frontdoor and backdoor draw groups in this node. Don't look up local theory.",
        };
      const events = parsedLines(
        await (
          await h.post({ action: "start-turn", conversation, request: q })
        ).text(),
      );
      const a = finish(events);
      assert.equal(a.state, "partial", JSON.stringify(events));
      assert(a.coverage.missing.includes("GROUP_EVIDENCE_UNAVAILABLE"));
      assert.equal(
        a.budget?.stop,
        "answer",
        "valid provider stop is not an incomplete provider response",
      );
      if (wrongGroup)
        assert(
          a.evidence.some((e) => e.operation === "range.analyze"),
          "unrelated successful group read must not count for requested groups",
        );
      else
        assert(
          !a.evidence.some(
            (e) =>
              e.operation === "range.analyze" ||
              e.operation === "range.contrast",
          ),
        );
      assert.equal(events.at(-1).type, "done");
    } finally {
      await app.close();
      await close(h.server);
      await close(p.provider);
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
