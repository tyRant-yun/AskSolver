import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { outcome, taskState } from "../../contracts/research-agent.ts";
import { turnAttempt } from "../../contracts/research-harness.ts";
import { lockPlan } from "../../contracts/research.ts";
import { pairedResult } from "../../contracts/research-paired-report.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { researchService } from "../../runtime/research/service.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { hash } from "../../runtime/store.ts";

const root = process.env.PAIRED_CANDIDATE,
  source = process.env.PAIRED_TURN,
  out = process.argv[2];
assert(
  root && source && out,
  "Set PAIRED_CANDIDATE and PAIRED_TURN; pass a new output JSON file",
);
const studyId =
  "977b45bcbcbcb3c4785a6b54dacdf81848cbe12c29e778e5623a0b2b9a646f05";
const sourceHash = hash(readFileSync(source));
const focus = { studyId, path: [1], seat: 1, combo: "9hTd", panel: "strategy" };
const dir = mkdtempSync(join(tmpdir(), "coach-experiment-"));
const cpu = compactTrial(
  { root, ...compactPin },
  dir,
  undefined,
  undefined,
  true,
);
const library = new OfflineStudies(() => true);
const svc = researchService(library, () => true, cpu);
const { call } = svc;
const conversation = randomUUID();
let submitted = 0,
  injectCorruption = false;
const agent = embeddedAgent(
  async (name, input, compute, local) => {
    if (name === "experiment.submit") submitted++;
    const r = await call(name, input, compute, local);
    if (name === "job.get" && r.ok && injectCorruption) {
      const job = z.looseObject({ result: pairedResult }).parse(r.data);
      return {
        ok: true,
        data: { ...job, result: { ...job.result, deltaBb: 1234 } },
      };
    }
    return r;
  },
  () => true,
  async (q, evidence, execute) => {
    if (q.resultJobId) {
      const presented = JSON.stringify(evidence);
      assert.ok(presented.includes("node-lock/2"));
      assert.doesNotMatch(presented, /intentId|previewId|requestId|actionEvBb/);
      return "只解释本次锁定与无锁窗口的差异。";
    }
    const inspect = await execute("node.inspect", { studyId, path: [1] });
    assert(inspect.ok);
    const n = z
      .object({
        actor: z.literal(1),
        actions: z.string().array(),
        lockReference: z.object({
          paired: z.literal("node-lock/2"),
          sourcePolicySha256: z.string(),
        }),
      })
      .parse(inspect.data);
    const input = lockPlan.parse({
      studyId,
      root: [],
      path: [1],
      mode: "response",
      rounds: 1,
      rule: { kind: "manual", rows: { "9hTd": { fold: 0.75 } } },
      paired: {
        version: n.lockReference.paired,
        policySha256: n.lockReference.sourcePolicySha256,
        actor: n.actor,
        actions: n.actions,
        extra: [
          {
            path: [2],
            actor: 1,
            actions: ["fold", "call"],
            rows: { QcAc: { call: 0.35 }, QsAs: { call: 0.35 } },
          },
        ],
        observe: [
          [1, 1],
          [1, 1, "7d"],
        ],
        targetPctPot: 0.01,
      },
    });
    const p = await execute("constraint.preview", input);
    assert(p.ok, p.ok ? "" : p.code);
    assert.doesNotMatch(JSON.stringify(p.data), /intentId|previewId|requestId/);
    return "请在本机核对两处调整，确认后再计算。";
  },
);
const srv = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk.toString();
  await agent.serve(JSON.parse(raw), res);
});
srv.listen(0, "127.0.0.1");
await once(srv, "listening");
const addr = srv.address();
assert(addr && typeof addr !== "string");
const endpoint = "http://127.0.0.1:" + addr.port;
async function post(input: unknown) {
  return (
    await fetch(endpoint, { method: "POST", body: JSON.stringify(input) })
  ).text();
}
const control = async (input: unknown) =>
  z
    .object({
      ok: z.boolean(),
      data: z.unknown().optional(),
      message: z.string().optional(),
    })
    .parse(JSON.parse(await post(input)));
async function ask(resultJobId?: string) {
  const turn = randomUUID();
  const raw = await post({
    action: "start-turn",
    conversation,
    request: {
      turn,
      focus,
      history: [],
      resultJobId,
      question: resultJobId
        ? "讲解这次配对实验"
        : "从转牌根做固定对手实验。66 cbb 分支 IP 的 9hTd 弃 75%，150 cbb 分支 QcAc 和 QsAs 跟 35%。请预检。",
      config: { provider: "openai", model: "offline", key: "synthetic-test", grant:{read:"current",plans:true} },
    },
  });
  const events = raw
    .trim()
    .split("\n")
    .map((line) =>
      z
        .object({
          type: z.string(),
          result: z.unknown().optional(),
          attempt: z.unknown().optional(),
          message: z.string().optional(),
        })
        .parse(JSON.parse(line)),
    );
  const done = events.find((e) => e.type === "done");
  assert(done, events.find((e) => e.type === "error")?.message);
  const attempt = turnAttempt.parse(
    events.filter((e) => e.type === "attempt").at(-1)?.attempt,
  );
  assert.equal(attempt.state, "complete");
  return {
    result: outcome.parse(done.result),
    scope: { turn, conversation, focus, attempt: attempt.attempt },
  };
}

try {
  assert(cpu.host.policyHost);
  const archive = join(cpu.catalog.library, randomUUID() + ".rls");
  copyFileSync(source, archive);
  const label = "C13 public";
  cpu.catalog.publish(
    archive,
    await verifyPolicyImport(cpu.host.policyHost, {
      archive,
      manifestSha256: studyId,
      label,
    }),
    label,
    studyId,
  );
  const { result, scope } = await ask();
  assert.equal(submitted, 0);
  const card = result.proposal;
  assert.ok(card);
  assert.match(card.description, /配对/);
  assert.match(card.description, /2 处/);
  const confirm = {
    action: "confirm",
    id: card.id,
    scope,
    acceptDecoded: false,
  };
  assert.equal(
    (
      await control({
        ...confirm,
        scope: { ...scope, focus: { ...focus, path: [2] } },
      })
    ).ok,
    false,
  );
  const pair = await Promise.all([control(confirm), control(confirm)]);
  const { jobId } = taskState.parse(pair[0].data);
  assert.equal(taskState.parse(pair[1].data).jobId, jobId);
  assert.equal(submitted, 1);
  const status = () => control({ action: "status", jobId });
  const value = taskState.extend({
    paired: z
      .object({
        version: z.literal("node-lock/2"),
        referenceStudyId: z.literal(studyId),
        deltaBb: z.number(),
        evidenceSha256: z.string(),
        responder: z.literal(0),
        mode: z.literal("response"),
      })
      .optional(),
  });
  let final = value.parse(pair[0].data);
  for (
    let i = 0;
    i < 200 && ["queued", "running"].includes(final.status);
    i++
  ) {
    await delay(100);
    const next = await status();
    assert.ok(next.ok, next.message);
    final = value.parse(next.data);
  }
  assert.equal(final.status, "succeeded", final.detail);
  assert.equal(final.studyId, undefined);
  assert.ok(final.paired);
  // Independent public five-card enumeration in the Solver-line C13 gate.
  assert.ok(Math.abs(final.paired.deltaBb - 0.865513489) < 1e-8);
  const summary = (await ask(jobId)).result;
  assert.ok(summary.answer.includes("0.8655"));
  assert.ok(!summary.trace?.events.some((e) => e.operation === "view.show"));
  assert.ok(!summary.proposal);
  injectCorruption = true;
  assert.equal((await status()).ok, false);
  assert.equal(hash(readFileSync(source)), sourceHash);
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
  const record = {
    commit: git("rev-parse", "HEAD"),
    dirty: !!git("status", "--porcelain"),
    node: process.version,
    tool: "scripted selections, real embedded control and paired CPU worker",
    paidRequests: 0,
    plan: card.plan,
    description: card.description,
    answer: summary.answer.split("模型讲解")[0],
    submissions: submitted,
    receipt: final.paired,
    tampering: "rejected",
    original: "unchanged",
  };
  writeFileSync(out, JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
  console.log(
    "Actual two-node receipt",
    final.paired.deltaBb,
    "bb; submissions",
    submitted,
  );
} finally {
  agent.close();
  srv.closeAllConnections();
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  await svc.close();
  await library.close();
  await cpu.close();
  rmSync(dir, { recursive: true, force: true });
}
