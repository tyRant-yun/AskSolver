/** Explicit real-archive gate. Run with the shared minBet and service wiring applied.
 * PRACTICE_PAYLOAD is the immutable reviewed Compact distribution directory.
 * PRACTICE_ARCHIVES contains the public AS-W1 inputs. No user library is opened.
 */
import assert from "node:assert/strict";
import { mkdtempSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { practiceObservation } from "../../runtime/game/practice-opponent.ts";
import { practiceSeed } from "../../src/modules/analysis/practice-origin.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";
import { GameService } from "../../runtime/game/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import { practiceGateway } from "../../runtime/game/practice-gateway.ts";
import type {
  HandView,
  GameTool,
  ResearchSource,
} from "../../src/modules/play/domain.ts";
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
const dir = mkdtempSync(join(tmpdir(), "b01-public-"));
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
const elapsed: Record<string, number> = {};
async function timed<T>(key: string, fn: () => Promise<T>) {
  const start = performance.now();
  const v = await fn();
  elapsed[key] = Math.round((performance.now() - start) * 100) / 100;
  return v;
}
try {
  const studyId = await publish("turn");
  const list = await call<{ entries: { studyId: string }[] }>(
    "game_practice_studies",
  );
  assert.equal(list.entries[0].studyId, studyId);
  const preview = await timed("preview", () =>
    call<PracticeStudyPreview>("game_practice_preview", { studyId }),
  );
  assert.equal(preview.root.minBetCbb, 1);
  assert.equal(preview.root.potCbb, 200);
  assert(!("actions" in preview));
  assert.deepEqual(preview.root.stacksCbb, [900, 900]);
  const request = {
    hero: 0,
    seed: "w1-turn",
    heroCombo: "7h7d",
    source: { kind: "study", studyId },
  };
  const h = await timed("start", () => call("game_practice_start", request));
  assert.deepEqual(h.practice?.sizesCbb, [66, 150]);
  assert.equal(h.practice?.opponent, "policy");
  assert(
    !/strategy|evaluator|studyId|w1-turn|[a-f0-9]{64}/.test(
      JSON.stringify({ ...h, transition: undefined }),
    ),
  );
  for (const tool of [
    "game_practice_review",
    "game_practice_teaching",
    "game_practice_preview",
    "game_practice_studies",
  ] as const) {
    const denied = await raw(
      tool,
      tool === "game_practice_preview"
        ? { studyId }
        : tool === "game_practice_studies"
          ? {}
          : { handId: h.id, decision: 0 },
    );
    assert(!denied.ok && denied.code === "INFORMATION_RESTRICTED");
  }
  let next = await timed("decision", () =>
    call("game_act", { handId: h.id, handRevision: h.revision, kind: "check" }),
  );
  for (let i = 0; !next.complete && i < 12; i++) {
    assert(
      !next.practice?.pause,
      "policy unexpectedly paused " + JSON.stringify(next),
    );
    const move = next.legal.find(
      (a) => a.kind === "call" || a.kind === "check",
    );
    assert(move);
    next = await call("game_act", {
      handId: h.id,
      handRevision: next.revision,
      kind: move.kind,
    });
  }
  assert(next.complete);
  const key = randomUUID();
  const pending = raw("game_practice_review", {
    handId: h.id,
    decision: 0,
    cancellationId: key,
  });
  // The background reader will be holding the queue. Cancellation must reach it directly.
  await new Promise<void>((done) => setImmediate(done));
  const other = await call<{ cancelled: boolean }>("game_practice_cancel", {
    handId: randomUUID(),
    cancellationId: key,
  });
  assert.equal(other.cancelled, false);
  const cancelled = await call<{ cancelled: boolean }>("game_practice_cancel", {
    handId: h.id,
    cancellationId: key,
  });
  assert.equal(cancelled.cancelled, true);
  const interrupted = await pending;
  assert(!interrupted.ok && interrupted.code === "CANCELLED");
  const evidence = await timed("review", () =>
    call<PracticeReview>("game_practice_review", { handId: h.id, decision: 0 }),
  );
  practiceReviewSchema.parse(evidence);
  assert.equal(evidence.coverage, "exact");
  assert.equal(evidence.combo, "7d7h");
  assert.equal(evidence.quality.state, "unknown");
  assert.equal(evidence.lossBb, null);
  assert(Math.abs(evidence.gapBb! - 1.4129521250724792) < 1e-9);
  const teaching = await call("game_practice_teaching", {
    handId: h.id,
    decision: 0,
  });
  assert.deepEqual(practiceTeachingSchema.parse(teaching), evidence);
  const reviews = [evidence];
  for (let decision = 1; decision < next.events.length; decision++) {
    const r = await call<PracticeReview>("game_practice_review", {
      handId: h.id,
      decision,
    });
    reviews.push(practiceReviewSchema.parse(r));
    assert.deepEqual(r.board, next.board.slice(0, r.actual.street + 2));
    assert.equal(r.coverage, "exact");
    assert.equal(r.prefix.length, decision);
    if (r.seat !== h.hero) {
      const denied = await raw("game_practice_teaching", {
        handId: h.id,
        decision,
      });
      assert(!denied.ok && denied.code === "INFORMATION_RESTRICTED");
    }
  }
  const snapshot = practiceSnapshotSchema.parse(
    await call("game_practice_snapshot", { handId: h.id }),
  );
  assert.deepEqual(
    snapshot.actions,
    reviews.map((r) => r.actual),
  );
  assert.equal(snapshot.root.study?.studyId, studyId);
  assert.deepEqual(snapshot.combos, ["7d7h", "AdKc"]);
  const later = await call<ResearchSource>("game_research", {
    handId: h.id,
    decision: 2,
  });
  const rebuild = await call<ResearchSource>("game_study_get", {
    studyId: later.id,
  });
  assert.equal(rebuild.practiceOrigin?.rootHash, snapshot.rootHash);
  const origin = rebuild.practiceOrigin;
  assert.equal(origin?.rangeSource, "conditioned");
  assert.deepEqual(origin.path, [0, 0, "3d"]);
  assert(origin.ranges);
  const [oop, ip] = origin.ranges;
  assert(Math.abs(oop["7d7h"] - 0.7 * reviews[0].actions[0].frequency) < 1e-9);
  assert(Math.abs(ip.AdKc - 0.3 * reviews[1].actions[0].frequency) < 1e-9);
  assert.notEqual(oop["7d7h"], reviews[2].share);
  const ipSource = await call<ResearchSource>("game_research", {
    handId: h.id,
    decision: 3,
  });
  const ipRebuild = await call<ResearchSource>("game_study_get", {
    studyId: ipSource.id,
  });
  assert.deepEqual(ipRebuild.practiceOrigin, origin);
  const { draft } = practiceSeed(ipRebuild, next);
  for (const [side, weights] of [
    [draft.oop, oop],
    [draft.ip, ip],
  ] as const) {
    const parsed = parseRange(side);
    assert.equal(Object.keys(parsed).length, Object.keys(weights).length);
    for (const [key, w] of Object.entries(weights)) {
      const other = key.slice(2) + key.slice(0, 2);
      assert(Math.abs((parsed[key] ?? parsed[other]) / 10000 - w) < 1e-12);
    }
  }
  const wrong = structuredClone(preview.root);
  wrong.ranges[0]["7d7h"] = 0.2;
  const publicRoot = practiceObservation(preview.root, {
    ...h,
    holes: [],
    shown: [],
  });
  await assert.rejects(gateway.options.studies!.play(wrong, publicRoot));
  cpu.catalog.manage({ action: "trash", key: studyId });
  const absent = await call<ResearchSource>("game_study_get", {
    studyId: later.id,
  });
  assert.equal(absent.practiceOrigin?.ranges, undefined);
  assert.equal(absent.practiceOrigin?.rangeIssue, "unavailable");
  cpu.catalog.manage({ action: "restore", key: studyId });
  const recovered = await call<ResearchSource>("game_study_get", {
    studyId: later.id,
  });
  assert.deepEqual(recovered.practiceOrigin, origin);
  const repeat = await call("game_practice_repeat", {
    handId: h.id,
    mode: "decision",
    decision: 2,
  });
  assert.deepEqual(repeat.board, next.board);
  assert.deepEqual(repeat.events, next.events.slice(0, 2));
  assert.deepEqual(repeat.heroCards, h.heroCards);
  assert.equal(repeat.practice?.repeatFrom, 2);
  const redo = await call("game_act", {
    handId: repeat.id,
    handRevision: repeat.revision,
    kind: "check",
  });
  assert(redo.complete);
  const guided = await call<PracticeReview>("game_practice_review", {
    handId: repeat.id,
    decision: 2,
  });
  assert(guided.guided);
  assert.deepEqual(guided.path, reviews[2].path);
  assert.deepEqual(guided.prefix, reviews[2].prefix);
  const off = await call("game_practice_start", request);
  const paused = await call("game_act", {
    handId: off.id,
    handRevision: 0,
    kind: "raise",
    amount: 67,
  });
  assert.equal(paused.events[0].amount, 67);
  assert.equal(paused.events.length, 1);
  assert.equal(paused.practice?.pause, "off-tree");
  game.close();
  game = new GameService(store, undefined, {}, gateway.options);
  assert.deepEqual(await call("game_get", { handId: off.id }), paused);
  let changed = await call("game_practice_control", {
    handId: off.id,
    handRevision: paused.revision,
    operation: "approximate",
  });
  assert.equal(changed.practice?.switchedAt, 1);
  while (!changed.complete) {
    const move = changed.legal.find(
      (a) => a.kind === "call" || a.kind === "check",
    );
    assert(move);
    changed = await call("game_act", {
      handId: off.id,
      handRevision: changed.revision,
      kind: move.kind,
    });
  }
  const outside = await call<PracticeReview>("game_practice_review", {
    handId: off.id,
    decision: 0,
  });
  assert.equal(outside.coverage, "off-tree");
  assert.equal(outside.selectedIndex, null);
  assert.equal(outside.gapBb, null);
  assert.equal(outside.actual.toCbb, 67);
  const switched = await call<PracticeReview>("game_practice_review", {
    handId: off.id,
    decision: 1,
  });
  assert.equal(switched.coverage, "approximate");
  assert.equal(switched.gapBb, null);
  assert.equal(switched.lossBb, null);
  console.log(
    JSON.stringify({
      studyId,
      snapshot,
      reviews,
      teaching,
      conditioned: origin,
      missing: absent.practiceOrigin,
      restored: true,
      guided,
      outside,
      switched,
      events: next.events,
      elapsed,
      rows: reviews.map((r) => [r.combo, r.coverage, r.gapBb, r.path]),
      offTree: outside.actual,
      peakNodeKiB: process.resourceUsage().maxRSS,
    }),
  );
} finally {
  game.close();
  store.close();
  await archive.close();
  await cpu.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
