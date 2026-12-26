// Explicit integration gate. Both inputs must be present, no stub host or solver.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, toNamespacedPath } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { researchService } from "../../runtime/research/service.ts";
import { lockService } from "../../runtime/research/lock.ts";
import { lockPlan } from "../../contracts/research.ts";
import { hash } from "../../runtime/store.ts";
import { readPairedReceipt } from "../../runtime/research/paired-evidence.ts";
import { pairedFeatures } from "../../runtime/research/paired-worker.ts";

const studyId = "977b45bcbcbcb3c4785a6b54dacdf81848cbe12c29e778e5623a0b2b9a646f05";
const policySha256 = "f4723f3254d5e6a645c99f1770a8dadc3b3ce4719e0796ff41e012b4dbd04ce1";
const actions = ["fold", "call"];
const plan = lockPlan.parse({
  studyId, root: [], path: [1], mode: "response", rounds: 1,
  rule: { kind: "manual", rows: { "9hTd": { fold: .75 } } },
  paired: {
    version: "node-lock/2", actor: 1, actions, policySha256, targetPctPot: .01,
    extra: [{ path: [2], actor: 1, actions, rows: { QcAc: { call: .35 }, QsAs: { call: .35 } } }],
    observe: [[1, 1], [1, 1, "7d"]],
  },
});
const id = z.string().uuid();
const pending = z.object({ jobId: id, status: z.string(), message: z.string().optional() });
const preview = z.object({ intentId: id, previewId: z.string().length(64), plan: lockPlan });
const capability = z.object({ lock: z.object({ paired: z.object({
  version: z.literal("node-lock/2"), streets: z.tuple([z.literal("flop"), z.literal("turn"), z.literal("river")]),
}).optional() }).nullable() });

test("verified Compact reader + optional Core + research service + job recovery", async t => {
  const root = process.env.PAIRED_CANDIDATE, turn = process.env.PAIRED_TURN;
  assert(root && turn, "Set PAIRED_CANDIDATE and PAIRED_TURN to the private staged payload and public turn archive");
  const dir = mkdtempSync(join(tmpdir(), "asksolver-paired-"));
  let allowed = true;
  // Match the verified Python root that goSolverOptions passes on Windows.
  const cpu = compactTrial({ root: toNamespacedPath(root), ...compactPin }, dir, undefined, undefined, true);
  const studies = new OfflineStudies(() => allowed);
  let service = researchService(studies, () => allowed, cpu);
  t.after(async () => {
    await service.close();
    await studies.close();
    await cpu.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function call(tool: string, input: unknown, compute = true) {
    const reply = await service.call(tool, input, compute);
    if (!reply.ok) assert.fail(JSON.stringify(reply));
    return reply.data;
  }
  async function denied(tool: string, input: unknown, code: string, compute = true) {
    const reply = await service.call(tool, input, compute);
    assert(!reply.ok, "Unexpected success " + tool);
    assert.equal(reply.code, code, reply.message);
  }
  async function wait(jobId: string, status: string) {
    for (let i = 0; i < 500; ++i) {
      const raw = await call("job.get", { jobId });
      const job = pending.parse(raw);
      if (!["queued", "running", "cancelling"].includes(job.status)) {
        assert.equal(job.status, status, job.message);
        return raw;
      }
      await delay(20);
    }
    assert.fail("No terminal job event");
  }
  assert(cpu.host.policyHost);
  const archive = join(cpu.catalog.library, randomUUID() + ".rls");
  const before = hash(readFileSync(turn));
  copyFileSync(turn, archive);
  const receipt = await verifyPolicyImport(cpu.host.policyHost, { archive, manifestSha256: studyId, label: "C13" });
  cpu.catalog.publish(archive, receipt, "C13", studyId);
  const caps = capability.parse(await call("capabilities.get", {}));
  assert(caps.lock?.paired);
  const unavailable = { ...cpu, host: { ...cpu.host, policyHost: { ...cpu.host.policyHost, evaluationRoot: join(dir, "compact", "solver") } } };
  assert.equal(pairedFeatures(unavailable), undefined);
  cpSync(join(root, "paired-core"), join(dir, "paired-core"), { recursive: true });
  assert(pairedFeatures(unavailable));
  const alias = mkdtempSync(join(dir, "redirect-"));
  symlinkSync(join(dir, "paired-core"), join(alias, "paired-core"), "junction");
  const redirected = toNamespacedPath(join(alias, "compact", "solver"));
  assert.equal(pairedFeatures({ ...cpu, host: { ...cpu.host,
    policyHost: { ...cpu.host.policyHost, evaluationRoot: redirected } } }), undefined);
  writeFileSync(join(dir, "paired-core", "node_lock", "experiment.py"), "# changed");
  assert.equal(pairedFeatures(unavailable), undefined);
  const inspect = { studyId, path: [1] };
  const reference = z.object({ lockReference: z.object({
    policy: z.literal("unsupported"), sourcePolicySha256: z.literal(policySha256), paired: z.string().optional(),
  }) });
  assert.equal(reference.parse(await call("node.inspect", inspect)).lockReference.paired, "node-lock/2");
  assert.equal(reference.parse(await call("node.inspect", inspect, false)).lockReference.paired, undefined);
  assert.equal(capability.parse(await call("capabilities.get", {}, false)).lock, null);
  await denied("constraint.preview", plan, "INFORMATION_RESTRICTED", false);
  await denied("constraint.preview", { ...plan, paired: { ...plan.paired, policySha256: "a".repeat(64) } }, "LOCK_INVALID");
  await denied("constraint.preview", { ...plan, root: [1] }, "WINDOW_MISMATCH");
  const raw = await call("constraint.preview", plan);
  const p = preview.parse(raw);
  const submit = { ...p, requestId: randomUUID() };
  await denied("experiment.submit", { ...submit, plan: { ...plan, mode: "equilibrium" } }, "STALE_PREVIEW");
  const queued = pending.parse(await call("experiment.submit", submit));
  const { jobId } = queued;
  const result = await wait(jobId, "succeeded");
  const value = z.object({ result: z.looseObject({
    version: z.literal("node-lock/2"), referenceStudyId: z.literal(studyId), jobId: z.literal(jobId),
    deltaBb: z.number(), evidenceSha256: z.string(), plan: lockPlan,
  }) }).parse(result).result;
  assert(Math.abs(value.deltaBb - .865513489) < 1e-9);
  assert.deepEqual(value.plan, plan);
  assert(!("studyId" in value));
  const { evidenceSha256, ...body } = value;
  assert.equal(hash(body), evidenceSha256);
  const drift = { ...body, deltaBb: 0 };
  assert.throws(() => readPairedReceipt(jobId, { ...drift, evidenceSha256 }));
  assert.throws(() => readPairedReceipt(jobId, { ...drift, evidenceSha256: hash(drift) }));
  assert.equal(cpu.catalog.list().entries.length, 1);
  assert.equal(hash(readFileSync(cpu.find(studyId)!.archive)), before);
  assert.equal(pending.parse(await call("experiment.submit", submit)).jobId, jobId);
  await denied("experiment.submit", { ...submit, plan: { ...plan, root: [1] } }, "IDEMPOTENCY_CONFLICT");
  const another = preview.parse(await call("constraint.preview", { ...plan, mode: "equilibrium", rounds: 1024 }));
  const toCancel = pending.parse(await call("experiment.submit", { ...another, requestId: randomUUID() }));
  await call("job.cancel", { jobId: toCancel.jobId });
  assert(!z.object({ result: z.unknown().optional() }).parse(await wait(toCancel.jobId, "cancelled")).result);
  await service.close();
  const small = lockService(cpu, () => true, () => 800 * 1024 ** 2);
  try { await assert.rejects(small.preview(plan), { code: "RESOURCE_LIMIT" }); }
  finally { await small.close(); }
  service = researchService(studies, () => allowed, cpu);
  assert.deepEqual(await call("job.get", { jobId }), result);
  const history = z.array(z.object({ jobId: id, referenceStudyId: z.string().optional() })).parse(await call("job.list", {}));
  assert.equal(history.find(r => r.jobId === jobId)?.referenceStudyId, studyId);
  allowed = false;
  await denied("job.get", { jobId }, "INFORMATION_RESTRICTED");
});
