import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { z } from "zod";
import { approvals } from "../../runtime/research/agent-approval.ts";
import { cpuResourceMessage } from "../../runtime/research/cpu-resources.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { operations } from "../../contracts/research.ts";
import {
  outcome,
  proposal,
  taskState,
} from "../../contracts/research-agent.ts";
import { turnAttempt } from "../../contracts/research-harness.ts";

const studyId = "7".repeat(64);
const lock = operations["constraint.preview"].parse({
  studyId,
  root: [],
  path: [1],
  rounds: 99,
  mode: "response",
  rule: { kind: "manual", rows: { "9hTd": { fold: 1, call: 0 } } },
});
const solve = operations["solve.preview"].parse({
  kind: "solve",
  board: ["Jh", "9d", "2d", "3c", "4d"],
  name: "isolated",
  ranges: {
    kind: "line",
    oop: { base: { topPct: 10 } },
    ip: { base: { topPct: 10 } },
  },
  potBb: 2,
  stackBb: 4,
  streets: [{ oopBetsPct: [33], ipBetsPct: [50], raises: [], raiseCap: 0 }],
  threads: 1,
  rounds: 4,
  maxSeconds: 20,
  mode: "compact",
  bits: 32,
  targetPctPot: 0,
  audit: false,
  targetIntent: {
    profile: "policy-lossless-1",
    audit: "writer-and-index",
    qualityAudit: false,
  },
});
const cost = {
  estimatedBytes: 1048576,
  estimatedReaderBytes: 2097152,
  estimatedArchiveBytes: 524288,
};
const raw = (plan: unknown) => ({
  plan,
  previewId: "a".repeat(64),
  intentId: randomUUID(),
  cost,
  summary: { board: solve.board },
});
const reply = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  message: z.string().optional(),
});

const pairedLock = operations["constraint.preview"].parse({
  ...lock, rounds: 30, mode: "equilibrium",
  rule: { kind: "manual", rows: { KhAd: { fold: 1, call: 0 } } },
  paired: {
    version: "node-lock/2", policySha256: "b".repeat(64), actor: 1,
    actions: ["fold", "call"], extra: [], observe: [], targetPctPot: 1,
  },
});
function pairedReceipt() {
  const { paired, root, path, mode, rounds } = pairedLock;
  assert.ok(paired);
  const { version, policySha256, actions, actor, targetPctPot } = paired;
  return {
    plan: pairedLock, previewId: studyId, intentId: randomUUID(), engineCommit: "a".repeat(40),
    version, referenceStudyId: studyId, referenceRoot: root, referencePath: path,
    referencePolicySha256: policySha256, gameId: studyId, contextId: studyId, actor,
    inputSha256: null, topologySha256: null, referenceReach: 1,
    qualityBasis: "training-source", sourceRounds: 100, effectiveStackCbb: 400,
    rootBoard: solve.board, board: solve.board, actions, rootPotCbb: 200,
    sourceKind: "cpu-physical-average/2", mode, rounds, targetPctPot,
    cost: { ...cost, nodes: 5, pairCells: 20, terminalCells: 12, actionCells: [4, 4],
      maxDepth: 2, work: 100, backend: "cpu-fp64", rounds, vramBytes: 0 },
    constraints: [{
      path, board: solve.board, actor, kind: "decision", actions, paidCbb: [66, 0],
      callCbb: 66, potCbb: 266, referenceReach: 0.5, affectedMass: 0.1,
      rows: [{ combo: "KhAd", reference: [0.5, 0.5], fixed: [1, 0],
        uniformRemainder: false, referenceJointMass: 0.1 }],
    }],
    constraintSha256: studyId, reportSha256: studyId, openMs: 1, workerMs: 1,
  };
}

async function fixture(retry?: { first: unknown; next?: unknown; code?: string; paired?: boolean; blocked?: boolean }, engine?: typeof runAgent) {
  const hits: string[] = [];
  let solveLimit: string | undefined;
  const jobId = randomUUID();
  let allowed = true,
    capable = true,
    swap = false;
  const service = embeddedAgent(
    async (op, input) => {
      hits.push(op);
      if (op === "capabilities.get")
        return {
          ok: true,
          data: {
            operations: capable
              ? [
                  "job.get",
                  "job.cancel",
                  "solve.preview",
                  "solve.submit",
                  "constraint.preview",
                  "experiment.submit",
                ]
              : [],
            lock: capable
              ? { policyWindow: "policy-explicit-river-window/1", paired: {version:"node-lock/2"} }
              : null,
            solve: capable
              ? {
                  storage: {
                    profile: "policy-lossless-1",
                    startStreets: ["river"],
                  },
                }
              : null,
          },
        };
      if (op === "solve.preview" && solveLimit)
        return { ok: false, code: "RESOURCE_LIMIT", message: solveLimit };
      if (retry?.paired && op === "node.inspect") {
        const at = operations[op].parse(input);
        return { ok: true, data: { ...at, evidence: at, actor: 1, actions: ["fold", "call"],
          lockReference: { paired: "node-lock/2", sourcePolicySha256: "b".repeat(64) } } };
      }
      if (retry && op === "constraint.preview") {
        if (hits.filter(x => x === op).length === 1)
          return { ok: false, code: retry.code ?? "LOCK_INVALID", message: "预检失败" };
        if (retry.paired) return { ok: true, data: pairedReceipt() };
        if (retry.blocked) return { ok: true, data: { ...raw(input), cost: { ...cost, blocked: ["memory"] } } };
      }
      if (op === "constraint.preview" || op === "solve.preview")
        return {
          ok: true,
          data: raw(swap ? { ...lock, studyId: "c".repeat(64) } : input),
        };
      if (op === "experiment.submit" || op === "solve.submit")
        return { ok: true, data: { jobId, status: "queued" } };
      return { ok: false, code: "STUDY_NOT_FOUND", message: "不存在" };
    },
    () => allowed,
    engine ?? (async (q, _, execute) => {
      if (retry) {
        await execute("constraint.preview", retry.first);
        await execute("constraint.preview", retry.next ?? (retry.paired ? pairedLock : lock));
        return "请点击确认卡。";
      }
      if(q.question.includes("检查能力")){
        const caps=await execute("capabilities.get",{});
        assert.ok(caps.ok);
        const {operations}=z.object({operations:z.string().array()}).parse(caps.data);
        assert.ok(operations.includes("constraint.preview"));
        assert.ok(!operations.some(n=>n.endsWith(".submit")));
      }
      const response = q.question.includes("建树")
        ? await execute("solve.preview", solve)
        : await execute("constraint.preview", lock);
      assert.doesNotMatch(JSON.stringify(response), /intentId|previewId/);
      if (q.question.includes("异常"))
        await execute("node.inspect", { studyId, path: [] });
      return "请核对预检。";
    }),
  );
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part.toString();
    await service.serve(JSON.parse(body), res);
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
  const control = async (value: unknown) =>
    reply.parse(JSON.parse(await post(value)));
  const conversation = randomUUID();
  return {
    hits,
    control,
    limit: (message: string) => { solveLimit = message; },
    allow: (x: boolean) => {
      allowed = x;
    },
    enable: (x: boolean) => {
      capable = x;
    },
    swap: () => {
      swap = true;
    },
    ask: async (question = "预检锁定", action = "start-turn", uiLocale = "zh-CN") => {
      const request = {
        uiLocale,
        turn: randomUUID(),
        question: question + " " + studyId,
        focus: null,
        history: [],
        config: {
          provider: engine ? "compatible" : "openai",
          ...(engine ? {endpoint:"http://127.0.0.1:11434/v1/chat/completions"} : {}),
          model: "offline",
          key: "synthetic-intent",
          grant: {read:"library",plans:true},
        },
      };
      const body = await post({ action, conversation, request });
      const events = body
        .trim()
        .split("\n")
        .map((line) =>
          z
            .object({
              type: z.string(),
              result: z.unknown().optional(),
              attempt: z.unknown().optional(),
            })
            .parse(JSON.parse(line)),
        );
      const done = outcome.parse(events.find((e) => e.type === "done")?.result);
      const end = turnAttempt.parse(
        events.filter((e) => e.type === "attempt").at(-1)?.attempt,
      );
      const scope = {
        turn: request.turn,
        conversation,
        attempt: end.attempt,
        focus: null,
      };
      return {
        done,
        end,
        scope,
        confirm: {
          action: "confirm",
          scope,
          id: done.proposal?.id,
          acceptDecoded: false,
        },
      };
    },
    close: async () => {
      service.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test("compatible preflight supplies scoped capabilities up front and still checks live desktop support", async t => {
  // Identical scripted client in both arms: request each missing prerequisite once.
  async function run(full: boolean, loseSupport = false) {
    const bytes: number[] = [];
    const f = await fixture(undefined, (...args) => {
      args[17] = full;
      args[4] = async (_, init) => {
        const raw = String(init?.body);
        bytes.push(Buffer.byteLength(raw));
        assert.doesNotMatch(raw, /solve\.submit|experiment\.submit|intentId|previewId/);
        const {messages} = JSON.parse(raw);
        const user = JSON.parse(messages.find((m: any) => m.role === "user").content);
        const reply = (id: string) => messages.find((m: any) => m.tool_call_id === id)?.content;
        const cap = user.prefetchedCapabilities ?? JSON.parse(reply("caps") ?? "null");
        if (cap) {
          assert(cap.data.operations.includes("solve.preview"));
          assert(cap.data.requiresDesktopConfirmation);
          if (loseSupport) f.enable(false);
        }
        const tool = (id: string, name: string, input: unknown) =>
          ({ id, type:"function", function:{ name, arguments: JSON.stringify(input) } });
        const call = !cap ? tool("caps","capabilities_get",{})
          : !reply("plan") ? tool("plan","solve_preview",solve) : undefined;
        return Response.json({choices:[{finish_reason:call ? "tool_calls":"stop",
          message:call ? {content:null,tool_calls:[call]} : {content:"请核对预检。"}}]});
      };
      return runAgent(...args);
    });
    t.after(f.close);
    const {done} = await f.ask("建树预检，不要查知识库");
    assert.equal(f.hits.filter(op => op === "capabilities.get").length, 2);
    assert(!f.hits.includes("solve.submit"));
    return {plan:done.proposal?.plan, bytes, hits:f.hits};
  }
  const before = await run(true), after = await run(false);
  assert.deepEqual(before.hits, after.hits);
  assert.deepEqual(before.plan, solve);
  assert.deepEqual(after.plan, solve);
  assert.equal(before.bytes.length, 3);
  assert.equal(after.bytes.length, 2);
  const sum = (sizes:number[]) => sizes.reduce((a,b) => a+b,0);
  assert(sum(after.bytes) < sum(before.bytes));
  console.log("compatible preflight request bytes", before.bytes, after.bytes);
  const revoked = await run(false,true);
  assert.equal(revoked.plan, undefined);
  assert(!revoked.hits.includes("solve.preview"));
});

test("a corrected physical hand order in a river paired preview leaves a scoped card and both receipts", async t => {
  const f = await fixture({ paired: true, first: {
    ...pairedLock, rule: { kind: "manual", rows: { AdKh: { fold: 1 } } },
  } });
  t.after(f.close);
  const { done, end, confirm } = await f.ask();
  assert.deepEqual(done.trace?.events.filter(e => e.operation === "constraint.preview").map(e => e.code ?? e.status), ["LOCK_INVALID", "ok"]);
  assert.equal(end.state, "complete");
  assert.equal(done.trace?.budget?.status, "complete");
  assert.deepEqual(done.proposal?.plan, pairedLock);
  assert.ok(!f.hits.includes("experiment.submit"));
  assert.equal((await f.control(confirm)).ok, true);
  assert.equal(f.hits.filter(op => op === "experiment.submit").length, 1);
});

test("a different target, blocked ticket or non-parameter failure still prevents confirmation", async t => {
  const reversed = { ...lock, rule: { kind: "manual", rows: { Td9h: { fold: 1, call: 0 } } } };
  const aggregate = (deltaPp: number) => ({ ...lock, mode: "equilibrium", rule: { kind: "aggregate", action: "fold", deltaPp } });
  const otherStudy = "8".repeat(64);
  for (const retry of [
    { first: { ...lock, studyId: otherStudy } },
    { first: aggregate(20), next: aggregate(1) },
    { paired: true, first: { ...pairedLock, rule: { kind: "manual", rows: { KhAd: { fold: 1, call: 1e-13 } } } } },
    { paired: true, first: { ...pairedLock, paired: { ...pairedLock.paired, targetPctPot: 2 } } },
    { first: { ...lock, path: [2] } }, { first: { ...lock, root: [1] } },
    { first: { ...lock, mode: "equilibrium" } },
    { first: { ...lock, rule: { kind: "aggregate", action: "fold", deltaPp: 5 } } },
    { first: { ...lock, rule: { kind: "manual", rows: { KhAd: { fold: 1, call: 0 } } } } },
    { first: { ...lock, rule: { kind: "manual", rows: { "9hTd": { fold: 0, call: 1 } } } } },
    { first: reversed, blocked: true },
    ...["RESOURCE_LIMIT", "INFORMATION_RESTRICTED", "EVIDENCE_MISMATCH", "WORKER_ERROR"].map(code => ({ first: lock, code })),
  ]) {
    const f = await fixture(retry);
    t.after(f.close);
    const { done, end } = await f.ask("预检锁定 " + otherStudy);
    assert.equal(end.state, "partial", JSON.stringify(retry));
    assert.ok(end.coverage.missing.includes("code" in retry ? retry.code : "LOCK_INVALID"));
    assert.equal(done.proposal, undefined);
    assert.match(done.explanation ?? done.answer, /未生成可操作的确认卡/);
    assert.doesNotMatch(done.answer, /请点击/);
    assert.ok(!f.hits.includes("experiment.submit"));
  }
});

test("desktop approval checks real submit availability without giving it to the provider", async t=>{
  const f=await fixture();
  t.after(f.close);
  const a=await f.ask("检查能力并预检锁定");
  assert.ok(a.done.proposal);
  assert.equal((await f.control({action:"revoke-access",conversation:a.scope.conversation})).ok,true);
  assert.equal((await f.control(a.confirm)).ok,false);
  assert.equal(f.hits.filter(x=>x==="experiment.submit").length,0);
});
test("a partial turn cannot confirm an earlier successful preview, including without a selected study", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const { done, end } = await f.ask("预检锁定后异常", "start-turn", "en");
  assert.match(done.answer, /no confirmation card/i);
  assert.equal(end.state, "partial");
  assert.equal(done.proposal, undefined);
  assert.equal(done.trace?.budget?.status, "partial");
  assert.equal(f.hits.includes("experiment.submit"), false);
});
test("intent is private, scoped, invalidated on another turn or revoked access and joined once on repeated confirmation", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const a = await f.ask();
  assert.ok(a.done.proposal);
  assert.ok(!JSON.stringify(a.end).includes(a.done.proposal.id));
  assert.match(a.done.proposal.description, /1 轮/);
  assert.doesNotMatch(a.done.proposal.description, /99 轮/);
  assert.match(a.done.proposal.description, /3\.0 MiB/);
  assert.match(a.done.proposal.descriptionEn ?? "", /best response.*1 round.*3\.0 MiB/i);
  assert.doesNotMatch(a.done.proposal.descriptionEn ?? "", /99 rounds|[\u3400-\u9FFF]/);
  assert.equal((await f.control({ ...a.confirm, scope: undefined })).ok, false);
  assert.equal(
    (
      await f.control({
        ...a.confirm,
        scope: { ...a.scope, turn: randomUUID() },
      })
    ).ok,
    false,
  );
  const b = await f.ask();
  assert.equal((await f.control(a.confirm)).ok, false);
  f.allow(false);
  assert.equal((await f.control(b.confirm)).ok, false);
  f.allow(true);
  assert.equal((await f.control(b.confirm)).ok, false);
  const c = await f.ask();
  const pair = await Promise.all([f.control(c.confirm), f.control(c.confirm)]);
  assert.equal(
    taskState.parse(pair[0].data).jobId,
    taskState.parse(pair[1].data).jobId,
  );
  assert.equal(f.hits.filter((x) => x === "experiment.submit").length, 1);
});
test("desktop replan preserves only safe CPU resource guidance and never submits", async t => {
  const f = await fixture();
  t.after(f.close);
  const a = await f.ask("建树预检");
  assert.ok(a.done.proposal);
  const change = { action: "replan", id: a.done.proposal.id, scope: a.scope, plan: solve };
  const memory = cpuResourceMessage({ stage: "failed", message: "memory" });
  assert.ok(memory);
  f.limit(memory);
  assert.deepEqual(await f.control(change), { ok: false, message: memory });
  f.limit("内部诊断 private");
  assert.deepEqual(await f.control(change), { ok: false, message: "预检未通过，请检查参数或可用资源。" });
  assert.equal(f.hits.filter(x => x === "solve.preview").length, 3);
  assert.ok(!f.hits.includes("solve.submit"));
});
test("a replan can only replace streets on a live owned solve ticket", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const bad = { action: "replan", id: randomUUID(), plan: solve };
  assert.equal((await f.control(bad)).ok, false);
  const a = await f.ask("建树预检");
  assert.ok(a.done.proposal);
  const change = { ...bad, scope: a.scope, id: a.done.proposal.id };
  assert.equal(
    (await f.control({ ...change, plan: { ...solve, threads: 2 } })).ok,
    false,
  );
  assert.equal((await f.control({ ...change, id: randomUUID() })).ok, false);
  assert.equal(f.hits.filter((x) => x === "solve.preview").length, 1);
  const plan = {
    ...solve,
    streets: [{ ...solve.streets[0], ipBetsPct: [25] }],
  };
  const next = proposal.parse((await f.control({ ...change, plan })).data);
  assert.deepEqual(next.plan, plan);
  assert.match(next.descriptionEn ?? "", /pot 2 bb.*stack 4 bb.*4 rounds.*20 s.*1 thread/i);
  assert.match(next.descriptionEn ?? "", /EV.*EQ.*on demand/);
  assert.equal((await f.control(a.confirm)).ok, false);
  assert.equal((await f.control({ action: "reject", id: next.id })).ok, true);
  assert.equal((await f.control({ ...change, id: next.id })).ok, false);
  assert.ok(!f.hits.includes("solve.submit"));
});
test("no advertised lock capability prevents an executable proposal", async (t) => {
  const f = await fixture();
  t.after(f.close);
  f.enable(false);
  const a = await f.ask();
  assert.equal(a.done.proposal, undefined);
  assert.ok(!f.hits.includes("constraint.preview"));
});
test("a substituted study from a preview never attaches a card", async (t) => {
  const f = await fixture();
  t.after(f.close);
  f.swap();
  const a = await f.ask();
  assert.equal(a.done.proposal, undefined);
  assert.ok(a.done.trace?.events.some((e) => e.code === "EVIDENCE_MISMATCH"));
});
test("temporary turns retain cancellation and intent identity but cannot resume", async (t) => {
  const f = await fixture();
  t.after(f.close);
  const a = await f.ask("锁定预检", "temporary-turn");
  assert.equal(a.end.state, "complete");
  assert.ok(a.done.proposal);
  const b = await f.ask("预检锁定后异常", "temporary-turn");
  assert.equal(b.end.state, "partial");
  assert.equal(b.end.recovery, "none");
  assert.equal((await f.control(a.confirm)).ok, false);
});
test("a pending replan cannot race a confirmation or revive a revoked solve", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const d = approvals(async () => {
    throw Error("must not submit");
  });
  const scope = {
    turn: randomUUID(),
    conversation: randomUUID(),
    attempt: randomUUID(),
    focus: null,
  };
  const card = d.prepare("solve.preview", raw(solve), scope);
  assert.ok(card);
  await assert.rejects(d.confirm(card.id, false, scope), /尚未完成/);
  d.activate(card.id, scope);
  const changed = d.replan(card.id, solve, scope, async () => {
    await gate;
    return { ok: true, data: raw(solve) };
  });
  await assert.rejects(d.confirm(card.id, false, scope), /尚未完成/);
  d.reject(card.id);
  release();
  await assert.rejects(changed, /失效/);
});
test("a rejected in-flight submission never becomes submit-capable again after failure", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const desk = approvals(async () => {
    calls++;
    await gate;
    throw Error("connection lost");
  });
  const card = desk.prepare("constraint.preview", raw(lock));
  assert.ok(card);
  const pending = desk.confirm(card.id, false);
  desk.reject(card.id);
  release();
  await assert.rejects(pending);
  await assert.rejects(desk.confirm(card.id, false));
  assert.equal(calls, 1);
});
