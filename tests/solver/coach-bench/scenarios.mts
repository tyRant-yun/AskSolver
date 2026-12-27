// Explicit opt-in integration check. Requires the reviewed opponent reader,
// its matching runtime and W1. Missing capabilities must fail this command.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, toNamespacedPath } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { compactPin } from "../../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../../runtime/engines/compact-trial.ts";
import { verifyPolicyImport } from "../../../runtime/engines/policy-archive-reader.ts";
import { OfflineStudies } from "../../../runtime/analysis/offline-study.ts";
import { researchService } from "../../../runtime/research/service.ts";
import { embeddedAgent } from "../../../runtime/research/embedded.ts";

test("authorized two-street coach sweep verifies the live capability, preview, receipt and reopen", async (t) => {
  const candidate = process.env.PAIRED_CANDIDATE,
    root = process.env.OPPONENT_PUBLIC_W1;
  assert(
    candidate && root,
    "Require a matching desktop payload and public W1 files",
  );
  const pin = JSON.parse(
    readFileSync(
      new URL(
        "../../../contracts/solver/paired-lock-engine.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  assert.equal(pin.opponentProtocol, "asksolver.experiment-plan/1");
  const dir = mkdtempSync(join(tmpdir(), "coach-sensitivity-"));
  const cpu = compactTrial(
    {
      root: toNamespacedPath(candidate),
      adapter: compactPin.adapter,
      pin: pin.compactManifestSha256,
    },
    dir,
    undefined,
    undefined,
    true,
  );
  const studies = new OfflineStudies(() => true);
  let service = researchService(studies, () => true, cpu),
    calls = 0,
    ready = true,
    previewed = 0,
    corrupt = false,
    submits = 0;
  const agent = embeddedAgent(
    async (op, raw, compute, local) => {
      if (op === "constraint.preview") previewed++;
      if (op === "experiment.submit") submits++;
      const reply = await service.call(op, raw, compute, local);
      if (op === "job.get" && reply.ok && corrupt) {
        const injected = structuredClone(reply);
        (injected.data as any).result.variants[0].deltaBb += 1;
        return injected;
      }
      return reply;
    },
    () => ready,
    async (q, evidence) => {
      calls++;
      const projection = (evidence as any).experiment;
      assert.equal(projection.version, "asksolver.experiment-plan/1");
      assert(!("rows" in projection));
      assert(!("plan" in projection));
      assert.doesNotMatch(
        JSON.stringify(evidence),
        /jobId|StudyId|Sha256|engineCommit|verified|hands/,
      );
      assert(projection.changes.every((change: any) => change.count > 0));
      assert(
        projection.variants.every((v: any) => v.observe.frequencies === null),
      );
      assert.equal(q.memory, undefined);
      assert.equal(q.focus?.studyId, studyId);
      return q.uiLocale === "en"
        ? "No call frequency can be inferred."
        : "请按观察根比较，河牌未到达时不能推断跟注。";
    },
  );
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    await agent.serve(JSON.parse(body), res);
  });
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    agent.close();
    await service.close();
    await studies.close();
    await cpu.close();
    rmSync(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const request = async (input: unknown) =>
    fetch("http://127.0.0.1:" + address.port, {
      method: "POST",
      body: JSON.stringify(input),
    });
  async function post(input: unknown, expected = true) {
    const r = (await (await request(input)).json()) as any;
    assert.equal(r.ok, expected, r.message || "unexpected success");
    return r.data;
  }
  const studyId =
    "00abf6e4afc48d340ef3690a190593a788103a61c7109e46c5f1e0b56a0a70f9";
  const archive = join(cpu.catalog.library, randomUUID() + ".rls");
  assert(cpu.host.policyHost);
  copyFileSync(join(root, "turn/policy.rls"), archive);
  const receipt = await verifyPolicyImport(cpu.host.policyHost, {
    archive,
    manifestSha256: studyId,
    label: "W1",
  });
  cpu.catalog.publish(archive, receipt, "W1-turn", studyId);
  const conversation = randomUUID(),
    focus = { studyId, path: [], panel: "strategy", seat: 0, combo: "7d7h" };
  const scope = () => ({
    conversation,
    turn: randomUUID(),
    attempt: randomUUID(),
    focus,
  });
  const options = { opponent: 1, river: "6h" };
  const line = await post({
    action: "underbluff-read",
    options,
    scope: scope(),
  });
  assert(line.paired);
  assert.equal(line.opponentProtocol, pin.opponentProtocol);
  const combos = ["KcAd", "KsAd", "QcAc", "QsAs"];
  const preview = (peer: number, observe = "turn") => ({
    action: "underbluff-preview",
    receipt: line.receipt,
    options,
    scope: scope(),
    choice: { turn: combos, river: combos },
    reduction: 30,
    contrast: { peer, observe },
  });
  const confirm = (id: string, scope: unknown) => ({
    action: "confirm",
    id,
    scope,
    acceptDecoded: false,
  });
  await post(preview(30), false);
  await post(
    { ...preview(45), choice: { turn: ["3h3c"], river: combos } },
    false,
  );
  assert.equal(previewed, 0);
  const before = preview(50),
    old = await post(before);
  const current = preview(60),
    proposal = await post(current);
  assert.equal(proposal.plan.rule.kind, "opponent");
  assert.deepEqual(proposal.plan.rule.scenarios, [
    { scale: 0.3, weight: 1 },
    { scale: 0.6, weight: 1 },
  ]);
  assert.deepEqual(proposal.plan.rule.observe, [0, 1]);
  assert.equal(proposal.cost.nodes, 923);
  assert.match(proposal.descriptionEn, /source study.*convergence/);
  assert.match(proposal.description, /原档.*收敛/);
  assert.match(
    proposal.descriptionEn,
    /bet to 1 bb.*bet to 2 bb.*30% \/ 60%.*check.*turn.*CPU FP64.*923 nodes/i,
  );
  assert.doesNotMatch(proposal.descriptionEn, /[\u3400-\u9FFF]/);
  assert.match(
    proposal.description,
    /下注到 1 bb.*下注到 2 bb.*30% \/ 60%.*过牌.*转牌.*923 节点/,
  );
  await post(confirm(old.id, before.scope), false);
  await post(confirm(proposal.id, before.scope), false);
  assert.equal(submits, 0);
  const pair = await Promise.all([
    post(confirm(proposal.id, current.scope)),
    post(confirm(proposal.id, current.scope)),
  ]);
  assert.equal(submits, 1);
  assert.equal(pair[0].jobId, pair[1].jobId);
  async function result(jobId: string) {
    for (let i = 0; i < 160; i++) {
      const j = await post({ action: "status", jobId });
      if (["queued", "running"].includes(j.status)) {
        await delay(65);
        continue;
      }
      assert.equal(j.status, "succeeded", j.detail);
      assert.equal(j.studyId, undefined);
      assert.equal(j.sensitivity.jobId, jobId);
      return j.sensitivity;
    }
    assert.fail("Experiment did not finish");
  }
  const first = await result(pair[0].jobId);
  assert.equal(first.referenceStudyId, studyId);
  assert.equal(first.qualityBasis, "training-source");
  assert.deepEqual(first.hero.path, [0, 1]);
  assert.equal(first.rows.length, 3);
  assert.deepEqual(
    first.rows
      .find((r: any) => r.combo === "7d7h")
      .actionEvBb.map((v: number[]) => Number(v[1].toFixed(5))),
    [-1.61346, -1.66568],
  );
  assert.deepEqual(
    first.variants.map((v: any) => Number(v.deltaBb.toFixed(7))),
    [0.0163818, 0.0327637],
  );
  assert.equal(first.variants[0].observe.frequencies[1], 0);
  assert.equal(calls, 0);
  const next = preview(60, "river"),
    card = await post(next);
  assert.deepEqual(card.plan.rule.observe, [0, 1, 1, "6h", 0, 1]);
  const later = await result((await post(confirm(card.id, next.scope))).jobId);
  assert(
    later.variants.every(
      (v: any) => !v.observe.reach && !v.observe.frequencies,
    ),
  );
  assert.equal(later.rows.length, 3);
  assert(
    later.rows.every((v: any) => v.scenarios.every((r: any) => r === null)),
  );
  assert.equal(submits, 2);
  assert.equal(calls, 0);
  await service.close();
  service = researchService(studies, () => true, cpu);
  assert.deepEqual(await result(first.jobId), first);
  assert.deepEqual(await result(later.jobId), later);

  corrupt = true;
  await post({ action: "status", jobId: first.jobId }, false);
  corrupt = false;
  const explain = async (id: string, uiLocale = "zh-CN") =>
    (
      await request({
        config: { provider: "openai", key: "fake-local", model: "no-provider" },
        history: [],
        uiLocale,
        question:
          uiLocale === "en"
            ? "Explain the two responses."
            : "两档少诈唬如何解释？",
        memory: "LOCAL_PROFILE",
        resultJobId: later.jobId,
        turn: randomUUID(),
        focus: { ...focus, studyId: id },
      })
    ).text();
  const other = await explain("a".repeat(64));
  assert.equal(calls, 0);
  assert(!other.includes(later.evidenceSha256));
  assert.match(other, /原研究|身份不符/);
  const teaching = await explain(studyId);
  assert.equal(calls, 1);
  assert.match(teaching, /未到达/);
  assert.doesNotMatch(teaching, /intentId|requestId|previewId/);
  const en = (await explain(studyId, "en"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .find((e) => e.type === "done").result.answer;
  assert.equal(calls, 2);
  assert.match(en, /Change from baseline.*Adaptation gain.*Unreached/);
  assert.doesNotMatch(en, /\p{Script=Han}/u);
  const pending = preview(40),
    revoked = await post(pending);
  await post({ action: "revoke-access", conversation });
  await post(confirm(revoked.id, pending.scope), false);
  assert.equal(submits, 2);
  ready = false;
  await post({ action: "status", jobId: first.jobId }, false);
  t.diagnostic(
    JSON.stringify({
      turn: first.variants,
      river: later.variants.map((v: any) => v.observe),
      jobs: submits,
      calls,
    }),
  );
});
