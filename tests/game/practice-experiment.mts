/** Local, CPU-only integration of a completed, bound response experiment with
 * practice. Uses the public W1 example, with no access to a player library. */
import assert from "node:assert/strict";
import { playerProfileSchema } from "../../src/modules/play/player-profile.ts";
import { mkdtempSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { GameService } from "../../runtime/game/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import { practiceGateway } from "../../runtime/game/practice-gateway.ts";
import type { HandView, GameTool } from "../../src/modules/play/domain.ts";
import { practiceSnapshotSchema } from "../../src/modules/play/practice-snapshot.ts";
import type { PracticeStudyPreview } from "../../src/modules/play/practice.ts";
import {
  practiceReviewSchema,
  practiceTeachingSchema,
} from "../../src/modules/play/practice-evidence.ts";

import { setTimeout as delay } from "node:timers/promises";
import { researchService } from "../../runtime/research/service.ts";
import { lockPlan } from "../../contracts/research.ts";
import {
  pairedPreview,
  pairedJob,
} from "../../contracts/research-paired-report.ts";
import { readPairedReceipt } from "../../runtime/research/paired-evidence.ts";
const root = process.env.PRACTICE_PAYLOAD,
  examples = process.env.PRACTICE_ARCHIVES;
assert(
  root && examples,
  "Specify the frozen local Compact host and public policy archives",
);
const dir = mkdtempSync(join(tmpdir(), "b02-practice-experiment-"));
const cpu = compactTrial(
  { root, ...compactPin },
  dir,
  undefined,
  undefined,
  true,
);
const archive = new OfflineStudies(() => true);
const store = new DiskStore(dir, "local");
const gateway = practiceGateway(archive, cpu, () => game.restricted());
let game: GameService = new GameService(store, undefined, {}, gateway.options);
const raw = (tool: GameTool, input: Record<string, unknown> = {}) =>
  game.execute(tool, {
    ...input,
    workspaceId: "local",
    requestId: randomUUID(),
    expectedRevision: store.state.revision,
  });
async function call<T = HandView>(
  tool: GameTool,
  input: Record<string, unknown> = {},
): Promise<T> {
  const r = await raw(tool, input);
  assert(r.ok, JSON.stringify(r));
  return r.data as T;
}
async function publish(street: string) {
  const path = join(examples!, street),
    archive = join(cpu.catalog.library, randomUUID() + ".rls");
  const digest = JSON.parse(
    readFileSync(join(path, "policy.json"), "utf8"),
  ).manifestSha256;
  copyFileSync(join(path, "policy.rls"), archive);
  const host = cpu.host.policyHost;
  assert(host);
  const receipt = await verifyPolicyImport(host, {
    archive,
    manifestSha256: digest,
    label: street,
  });
  cpu.catalog.publish(archive, receipt, "练习 · " + street, digest);
  return digest;
}
const research = researchService(archive, gateway.allowed, cpu);
async function ask(op: string, data: unknown) {
  const r = await research.call(op, data, true);
  if (!r.ok) assert.fail(JSON.stringify(r));
  return r.data;
}
async function lock(plan: unknown) {
  const p = pairedPreview.parse(
    await ask("constraint.preview", lockPlan.parse(plan)),
  );
  const { intentId, previewId } = p;
  const { jobId } = pairedJob.parse(
    await ask("experiment.submit", {
      plan: p.plan,
      intentId,
      previewId,
      requestId: randomUUID(),
    }),
  );
  for (let i = 0; i < 250; i++) {
    const j = pairedJob.parse(await ask("job.get", { jobId }));
    if (["running", "queued"].includes(j.status)) {
      await delay(50);
      continue;
    }
    assert.equal(j.status, "succeeded", j.message);
    return readPairedReceipt(jobId, j.result);
  }
  assert.fail("No local experiment");
}
try {
  const studyId = await publish("turn");
  const { root: base } = await call<PracticeStudyPreview>(
    "game_practice_preview",
    { studyId },
  );
  const policySha256 = base.study!.policySha256;
  const holdings = ["9hTd", "QcAc", "QsAs", "KcAd", "KsAd"];
  const all = (row: Record<string, number>) =>
    Object.fromEntries(holdings.map((combo) => [combo, row]));
  const plan = {
    studyId,
    root: [],
    path: [1],
    mode: "response",
    rounds: 1,
    rule: { kind: "manual", rows: all({ fold: 1 }) },
    paired: {
      version: "node-lock/2",
      actor: 1,
      actions: ["fold", "call"],
      policySha256,
      targetPctPot: 0.01,
      extra: [
        {
          path: [0],
          actor: 1,
          actions: ["check", "bet-to:100"],
          rows: all({ check: 1 }),
        },
      ],
      observe: [[0, 0, "3d"]],
    },
  };
  const result = await lock(plan);
  const { jobId, evidenceSha256 } = result;
  const experiment = { jobId, evidenceSha256 };
  const request = {
    source: { kind: "study", studyId, experiment },
    hero: 0,
    heroCombo: "7d7h",
    seed: "w1-turn",
  };
  assert(
    !(await raw("game_practice_start", request)).ok,
    "must not accept an experiment without an authenticated service",
  );
  let reads = 0;
  gateway.options.readExperiment = (id) => {
    assert(!game.restricted(), "No research during a live hand");
    reads++;
    return research.call("job.get", { jobId: id }, true);
  };
  const preview = await call<PracticeStudyPreview>("game_practice_preview", {
    studyId,
    experimentJobId: jobId,
  });
  assert.deepEqual(preview.experiment, {
    version: "node-lock/2",
    ...experiment,
    actor: 1,
    sites: 2,
    rows: 10,
  });
  const target = preview.changes?.[0];
  assert(target && target.callCbb === 66 && target.actions[0].label === "fold");
  assert.equal(target.actions[0].after, 1);
  assert(target.actions[0].before > 0 && target.actions[0].before < 1);
  const bad = async (data: Record<string, unknown>) =>
    assert(!(await raw("game_practice_start", data)).ok);
  await bad({ ...request, hero: 1, heroCombo: undefined });
  await bad({ ...request, hero: "random", heroCombo: undefined });
  await bad({
    ...request,
    source: {
      ...request.source,
      experiment: { ...experiment, evidenceSha256: "f".repeat(64) },
    },
  });
  await bad({
    ...request,
    source: {
      ...request.source,
      experiment: { ...experiment, rows: all({ call: 1 }) },
    },
  });
  await bad({
    ...request,
    source: { ...request.source, studyId: await publish("river") },
  });
  const read = gateway.options.readExperiment;
  gateway.options.readExperiment = async () => ({
    ok: true,
    data: { status: "succeeded", jobId, result: { ...result, deltaBb: 0 } },
  });
  await bad(request);
  gateway.options.readExperiment = read;
  const h = await call("game_practice_start", request);
  const bound = reads;
  assert.equal(h.practice?.experiment, true);
  assert(
    !/evidenceSha256|jobId|actionEvBb|strategy|frequencies|sites|rows|heroCombo|w1-turn|[a-f0-9]{64}/.test(
      JSON.stringify({ ...h, transition: undefined }),
    ),
  );
  assert(
    !(await raw("game_practice_preview", { studyId, experimentJobId: jobId }))
      .ok,
  );
  assert(!(await research.call("job.get", { jobId }, true)).ok);
  game.close();
  game = new GameService(store, undefined, {}, gateway.options);
  assert.equal(
    (await call("game_get", { handId: h.id })).practice?.experiment,
    true,
  );
  const bet = (hand: HandView, amount = 66) =>
    call("game_act", {
      handId: hand.id,
      handRevision: hand.revision,
      kind: "raise",
      amount,
    });
  const end = await bet(h);
  assert.equal(reads, bound);
  assert(end.complete);
  assert.equal(end.events[1].kind, "fold");
  assert.equal(end.botDecisions?.[0].method, "experiment");
  const snapshot = practiceSnapshotSchema.parse(
    await call("game_practice_snapshot", { handId: h.id }),
  );
  assert.deepEqual(snapshot.experiment, preview.experiment);
  assert(!("sites" in snapshot));
  const ref = { handId: h.id, decision: 0 };
  const quick = practiceReviewSchema.parse(
    await call("game_practice_review", { ...ref, includeValues: false }),
  );
  assert.equal(quick.deviation?.kind, "deferred");
  assert.equal(quick.lossBb, null);
  assert.equal(reads, bound);
  const grade = await call<{ status: string; review: unknown }>(
    "game_practice_grade",
    ref,
  );
  assert.equal(grade.status, "unrated");
  const review = practiceReviewSchema.parse(grade.review);
  assert.equal(review.verdict, "unrated");
  assert.equal(review.reason, "experiment");
  assert.equal(review.lossBb, null);
  assert.equal(review.gapBb, null);
  assert(!review.evaluatorSha256);
  assert.deepEqual(review.experiment, preview.experiment);
  const decision = result.nodes[0];
  assert.deepEqual(review.deviation, {
    kind: "response",
    beforeBb: decision.baseline.rows[0].find((r) => r.combo === "7d7h")!
      .actionEvBb,
    afterBb: decision.locked.rows[0].find((r) => r.combo === "7d7h")!
      .actionEvBb,
  });
  // The experiment uses net bb, while the reader counts half of the
  // starting pot as available. Do not substitute either study EV for BR.
  const archiveValues = (
    await archive.research(studyId, [], 0, true, true)
  ).report?.rows.find((row) => row.combo === "7d7h")?.actionEv;
  const net = decision.source.rows[0].find(
    (r) => r.combo === "7d7h",
  )?.actionEvBb;
  assert(net && archiveValues && archiveValues.length === net.length);
  assert(
    archiveValues.every(
      (ev, i) =>
        ev !== null && Math.abs(ev - base.potCbb / 200 - net[i]) < 1e-6,
    ),
  );
  assert(review.deviation?.kind === "response");
  // All opponent holdings fold to 0.66 bb. The uncalled amount returns to hero.
  assert.equal(review.deviation.afterBb[1], base.potCbb / 200);
  assert(
    Math.abs(review.deviation.afterBb[2] - review.deviation.beforeBb[2]) <
      1e-12,
  );
  assert(
    !practiceReviewSchema.safeParse({
      ...review,
      deviation: { kind: "response", beforeBb: [0], afterBb: [1] },
    }).success,
  );
  assert(
    !practiceReviewSchema.safeParse({
      ...review,
      lossBb: 1,
      verdict: "loss",
      reason: "resolved",
    }).success,
  );
  const teaching = practiceTeachingSchema.parse(
    await call("game_practice_teaching", ref),
  );
  assert.deepEqual(teaching, review);
  assert(!JSON.stringify(teaching).includes(snapshot.combos[1]));
  const bot = practiceReviewSchema.parse(
    await call("game_practice_review", { ...ref, decision: 1 }),
  );
  assert.deepEqual(bot.deviation, { kind: "frequency", frequencies: [1, 0] });
  assert.equal(bot.lossBb, null);
  assert(
    !(await raw("game_practice_repeat", { handId: h.id, mode: "swap" })).ok,
  );
  delete gateway.options.readExperiment;
  assert(
    !(await raw("game_practice_repeat", { handId: h.id, mode: "fresh" })).ok,
  );
  const absent = practiceReviewSchema.parse(
    await call("game_practice_review", ref),
  );
  assert.equal(absent.deviation?.kind, "unavailable");
  assert.equal(absent.lossBb, null);
  gateway.options.readExperiment = read;
  const again = await call("game_practice_repeat", {
    ...ref,
    mode: "decision",
  });
  assert.equal(again.practice?.experiment, true);
  assert.deepEqual((await bet(again)).events, end.events);
  let next = await call("game_practice_repeat", {
    handId: h.id,
    mode: "fresh",
  });
  assert.equal(next.practice?.experiment, true);
  const check = (hand: HandView) =>
    call("game_act", {
      handId: hand.id,
      handRevision: hand.revision,
      kind: "check",
    });
  next = await check(next);
  assert.equal(next.events[1].kind, "check");
  assert.equal(next.board.length, 5);
  const live = JSON.stringify({ ...next, transition: undefined });
  assert(
    !/actionEvBb|strategy|frequencies|evidenceSha256|jobId|botDecisions|elapsedMs|[a-f0-9]{64}/.test(
      live,
    ),
  );
  for (let i = 0; !next.complete && i < 6; i++) {
    const move = next.legal.find(
      (a) => a.kind === "check" || a.kind === "call",
    );
    assert(move);
    next = await call("game_act", {
      handId: next.id,
      handRevision: next.revision,
      kind: move.kind,
    });
  }
  assert(next.complete);
  assert.equal(next.botDecisions?.[0].method, "experiment");
  assert(next.botDecisions?.slice(1).every((d) => d.method === "archive"));
  const downstream = practiceReviewSchema.parse(
    await call("game_practice_review", { handId: next.id, decision: 2 }),
  );
  assert.equal(
    downstream.deviation?.kind,
    next.board[4] === "3d" ? "unreachable" : "not-reported",
  );
  assert.equal(downstream.lossBb, null);
  const other = await lock({
    ...plan,
    path: [],
    rule: {
      kind: "manual",
      rows: { "7d7h": { check: 1 }, KcAd: { check: 1 }, KsAd: { check: 1 } },
    },
    paired: {
      ...plan.paired,
      actor: 0,
      actions: ["check", "bet-to:66", "bet-to:150"],
      extra: [],
      observe: [[0]],
    },
  });
  const right = await call("game_practice_start", {
    hero: 1,
    heroCombo: "9hTd",
    seed: "oop-locked",
    source: {
      kind: "study",
      studyId,
      experiment: { jobId: other.jobId, evidenceSha256: other.evidenceSha256 },
    },
  });
  assert.equal(right.hero, 1);
  assert.equal(right.events[0].kind, "check");
  assert(!right.botDecisions);
  let done = await check(right);
  for (let i = 0; !done.complete && i < 5; i++) {
    const a = done.legal.find((v) => v.kind === "check" || v.kind === "call");
    assert(a);
    done = await call("game_act", {
      handId: done.id,
      handRevision: done.revision,
      kind: a.kind,
    });
  }
  assert(done.complete);
  const ip = practiceTeachingSchema.parse(
    await call("game_practice_teaching", { handId: done.id, decision: 1 }),
  );
  assert(ip.deviation?.kind === "response");
  assert.equal(ip.experiment?.actor, 0);
  assert.equal(ip.lossBb, null);
  assert.equal(
    playerProfileSchema.parse(await call("game_practice_profile")).overall
      .observed,
    0,
  );
  const plain = await call("game_practice_start", {
    ...request,
    source: { kind: "study", studyId },
  });
  assert.equal(plain.practice?.experiment, undefined);
  const off = await bet(plain, 67);
  assert.equal(off.practice?.pause, "off-tree");
  await call("game_practice_control", {
    handId: off.id,
    handRevision: off.revision,
    operation: "stop",
  });
  console.log(
    JSON.stringify({
      studyId,
      experiment: preview.experiment,
      events: end.events,
      review,
      opponent: bot.deviation,
      impact: preview.changes,
      archiveValues,
      net,
      ip: ip.deviation,
      downstream: downstream.deviation,
      repeat: next.events,
      ordinary: off.practice?.pause,
      peakNodeKiB: process.resourceUsage().maxRSS,
    }),
  );
} finally {
  game.close();
  store.close();
  await research.close();
  await archive.close();
  await cpu.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
