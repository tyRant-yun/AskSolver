/** Isolated AS-W1 archive gate. CPU evaluation only, including the resident-produced policy. */
import assert from "node:assert/strict";
import { mkdtempSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import {
  verifyPolicyImport,
  type PolicyHost,
} from "../../runtime/engines/policy-archive-reader.ts";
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
  type PracticeReview,
} from "../../src/modules/play/practice-evidence.ts";

const root = process.env.PRACTICE_PAYLOAD,
  examples = process.env.PRACTICE_ARCHIVES;
assert(
  root && examples,
  "Specify the frozen local Compact host and public policy archives",
);
const dir = mkdtempSync(join(tmpdir(), "practice-migration-"));
const startCpu = () =>
  compactTrial({ root, ...compactPin }, dir, undefined, undefined, true);
let cpu = startCpu();
let archive = new OfflineStudies(() => true);
const store = new DiskStore(dir, "local");
let gateway = practiceGateway(archive, cpu, () => game.restricted());
let game: GameService = new GameService(store, undefined, {}, gateway.options);
const raw = (tool: GameTool, input: Record<string, unknown> = {}) =>
  game.execute(tool, {
    requestId: randomUUID(),
    ...input,
    workspaceId: "local",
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

async function close() {
  game.close();
  await archive.close();
  await cpu.close();
}
async function restart(metricBudgetBytes?: number) {
  await close();
  cpu = startCpu();
  if (metricBudgetBytes) {
    assert(cpu.host.policyHost);
    const host: PolicyHost = cpu.host.policyHost;
    host.metricBudgetBytes = metricBudgetBytes;
  }
  archive = new OfflineStudies(() => true);
  gateway = practiceGateway(archive, cpu, () => game.restricted());
  game = new GameService(store, undefined, {}, gateway.options);
}
const get = (h: HandView) => call("game_get", { handId: h.id });
const act = (h: HandView) =>
  call("game_act", {
    handId: h.id,
    handRevision: h.revision,
    kind: h.legal.some((a) => a.kind === "check") ? "check" : "call",
  });
async function finish(h: HandView) {
  for (let i = 0; i < 15 && !h.complete; i++) {
    assert(!h.practice?.pause, JSON.stringify(h.practice));
    h = await act(h);
  }
  assert(h.complete);
  return h;
}
try {
  for (const name of ["flop", "gpu-device", "river"]) {
    const studyId = await publish(name);
    const { root: spot, rootHash } = await call<PracticeStudyPreview>(
      "game_practice_preview",
      { studyId },
    );
    assert.equal(
      spot.study?.sourceKind,
      name === "gpu-device" ? "resident-policy/1" : "cpu-physical-average/2",
    );
    for (const hero of [0, 1]) {
      let h = await call("game_practice_start", {
        source: { kind: "study", studyId },
        seed: "b02-cross-source-" + name,
        hero,
      });
      const start = performance.now();
      assert.equal(h.hero, hero);
      assert(
        !h.botDecisions &&
          !h.trainingRevealed &&
          !JSON.stringify(h).includes(studyId),
      );
      h = await finish(h);
      const snapshot = practiceSnapshotSchema.parse(
        await call("game_practice_snapshot", { handId: h.id }),
      );
      assert.equal(snapshot.rootHash, rootHash);
      const decision = h.events.findIndex((a) => a.actor === hero);
      assert(decision >= 0);
      const r = practiceTeachingSchema.parse(
        await call("game_practice_teaching", { handId: h.id, decision }),
      );
      assert.equal(r.study?.studyId, studyId);
      assert.equal(r.combo, snapshot.combos[hero]);
      assert.deepEqual(r.board, h.board.slice(0, r.actual.street + 2));
      assert.equal(r.coverage, "exact");
      assert(r.actions.every((a) => a.evBb !== null));
      assert.equal(r.lossBb, null);
      assert.equal(r.quality.state, "unknown");
      console.log(
        JSON.stringify({
          name,
          hero,
          studyId,
          source: r.study?.sourceKind,
          combo: r.combo,
          path: r.path,
          gap: r.gapBb,
          reason: r.reason,
          events: h.events.length,
          elapsed: Math.round(performance.now() - start),
        }),
      );
    }
  }
  const studyId = await publish("turn");
  const start = {
    source: { kind: "study", studyId },
    seed: "w1-turn",
    heroCombo: "7h7d",
    hero: 0,
    requestId: randomUUID(),
  };
  const h = await call("game_practice_start", start);
  assert.deepEqual(h.practice?.sizesCbb, [66, 150]);
  cpu.catalog.manage({ action: "trash", key: studyId });
  await restart();
  const stale = await get(h);
  console.log(
    JSON.stringify({ stage: "reopen-without-study", practice: stale.practice }),
  );
  assert.equal(stale.practice?.pause, "unavailable");
  assert.equal(stale.practice?.sizesCbb, undefined);
  const denied = await raw("game_act", {
    handId: h.id,
    handRevision: h.revision,
    kind: "check",
  });
  assert(!denied.ok);
  assert.equal((await get(h)).events.length, 0);
  const redelivery = await call("game_practice_start", start);
  assert.equal(redelivery.id, h.id);
  assert.equal(redelivery.practice?.sizesCbb, undefined);
  assert.equal(stale.practice?.canRestore, true);
  const retry = await call("game_practice_control", {
    operation: "restore",
    handId: h.id,
    handRevision: h.revision,
  });
  assert.deepEqual(retry.practice?.sizesCbb, [66, 150]);
  const done = await finish(retry);
  const decision = { handId: done.id, decision: 0 };
  const read = async () =>
    practiceReviewSchema.parse(
      await call<PracticeReview>("game_practice_review", decision),
    );
  const original = await read();
  assert.equal(original.study?.studyId, studyId);
  await restart(1024);
  const limited = await read();
  console.log(
    JSON.stringify({
      stage: "limited",
      reason: limited.reason,
      issue: limited.valueIssue,
      coverage: limited.coverage,
      actions: limited.actions,
    }),
  );
  assert.equal(limited.reason, "no-values");
  assert.equal(limited.valueIssue, "resource-limit");
  assert.equal(limited.lossBb, null);
  assert.deepEqual(
    limited.actions,
    original.actions.map((a) => ({ ...a, evBb: null })),
  );
  assert.equal(limited.indexPath, original.indexPath);
  await restart();
  const strategy = practiceReviewSchema.parse(
    await call("game_practice_review", { ...decision, includeValues: false }),
  );
  assert.equal(strategy.valueIssue, "deferred");
  assert.deepEqual(strategy.actions, limited.actions);
  assert.equal(strategy.gapBb, null);
  assert.equal(strategy.nodeReach, original.nodeReach);
  assert.deepEqual(await read(), original);
  cpu.catalog.manage({ action: "trash", key: studyId });
  const missing = await read();
  assert.equal(missing.coverage, "unavailable");
  assert.equal(missing.gapBb, null);
  assert.equal(missing.indexPath, null);
  assert(
    !(await raw("game_practice_repeat", { ...decision, mode: "decision" })).ok,
  );
  cpu.catalog.manage({ action: "restore", key: studyId });
  assert.deepEqual(await read(), original);
  const again = await call("game_practice_repeat", {
    ...decision,
    mode: "decision",
  });
  const metadata = cpu.find(studyId);
  assert(metadata);
  // Replace only our disposable copy with an authentic but unrelated strategy.
  copyFileSync(join(examples, "river", "policy.rls"), metadata.archive);
  const reply = await raw("game_act", {
    handId: again.id,
    handRevision: again.revision,
    kind: "check",
  });
  assert(!reply.ok);
  const paused = await get(again);
  assert.equal(paused.events.length, 0);
  assert(paused.practice?.pause);
  assert.equal(paused.practice?.sizesCbb, undefined);
  const changed = await call("game_practice_control", {
    handId: again.id,
    handRevision: again.revision,
    operation: "approximate",
  });
  assert.equal(changed.practice?.switchedAt, 0);
  assert(!changed.practice?.pause);
  await finish(changed);
  console.log(
    JSON.stringify({
      restore: true,
      stale: "blocked",
      swap: "blocked",
      guided: again.practice?.repeatFrom,
    }),
  );
} finally {
  await close();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
