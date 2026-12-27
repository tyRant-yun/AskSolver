/** Single-threaded real CPU river. Run on the wired Practice host with a
 * reviewed PRACTICE_PAYLOAD. The 2 x 2 deals and six nodes are synthetic.
 * No result here establishes general full-game strength. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import {
  dailyPlanSchema,
  drillQuestionSchema,
  drillResultSchema,
} from "../../src/modules/play/practice-drills.ts";
import { startRuntime } from "../../runtime/server.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { storageIntentForMode } from "../../contracts/solver/storage-target.ts";
import {
  practiceDistribution,
  practiceObservation,
} from "../../runtime/game/practice-opponent.ts";
import { practiceDeck, splitCombo } from "../../runtime/game/practice-deal.ts";
import { Rules } from "../../runtime/game/rules.ts";
import {
  practiceReviewSchema,
  practiceTeachingSchema,
} from "../../src/modules/play/practice-evidence.ts";
import {
  practiceGradeSchema,
  practiceProgressSchema,
} from "../../src/modules/play/practice-progress.ts";
import { practiceSnapshotSchema } from "../../src/modules/play/practice-snapshot.ts";
import { practiceRoot } from "../../src/modules/play/practice.ts";
import type { GameTool } from "../../src/modules/play/domain.ts";

const root = z.string().min(1).parse(process.env.PRACTICE_PAYLOAD);
const dir = mkdtempSync(join(tmpdir(), "b02-strength-"));
const rules = new Rules();
const live = z.object({
  id: z.string().uuid(),
  revision: z.number(),
  complete: z.boolean(),
  heroCards: z.array(z.string()),
  events: z.array(
    z.object({
      actor: z.number(),
      kind: z.string(),
      amount: z.number().optional(),
      street: z.number(),
    }),
  ),
  board: z.array(z.string()),
  legal: z.array(z.object({ kind: z.string(), amount: z.number().optional() })),
});
let runtime: ReturnType<typeof startRuntime> | undefined;
let base: string, token: string;
async function boot() {
  runtime = startRuntime({
    directory: dir,
    workspaceId: "local",
    port: 0,
    compact: { root, ...compactPin },
  });
  await once(runtime.server, "listening");
  const addr = runtime.server.address();
  assert(addr && typeof addr !== "string");
  base = "http://127.0.0.1:" + addr.port;
  token = z
    .object({ token: z.string() })
    .parse(await (await fetch(base + "/api/analysis/session")).json()).token;
}
async function post(path: string, data: object): Promise<unknown> {
  const r = await fetch(base + "/api/" + path, {
    method: "POST",
    headers: {
      "X-Riverline-Session": token,
      "Content-Type": "application/json",
      Origin: base,
    },
    body: JSON.stringify(data),
  });
  const out: unknown = await r.json();
  assert(r.ok, JSON.stringify(out));
  return out;
}
async function call(tool: GameTool, data: object = {}) {
  assert(runtime);
  const out = await post("analysis/call", {
    tool,
    input: {
      ...data,
      workspaceId: "local",
      requestId: randomUUID(),
      expectedRevision: runtime.service.state.revision,
    },
  });
  const parsed = z
    .object({ ok: z.literal(true), data: z.unknown() })
    .safeParse(out);
  assert(parsed.success, JSON.stringify(out));
  return parsed.data.data;
}
const cfg = {
  frame: [
    "riverline-current/2",
    "2c,8s,Jh,3c,4d",
    500,
    500,
    100,
    "AcAd:1,AhAs:1",
    "7d7h:1,7c7h:0.5",
    "0/10000/-/-/-",
    "",
  ].join("\n"),
  mode: "compact",
  bits: 32,
  threads: 1,
  rounds: 1000,
  ms: 7000,
  target: 0.01,
  name: "Independent river · AS-B02",
  audit: false,
  targetIntent: storageIntentForMode("policy"),
};
const response = z.object({ id: z.string(), stage: z.string() });
async function job(action: "plan" | "run", input = cfg) {
  const start = performance.now();
  let q = await post("compact", { action, ...input });
  for (let n = 0; n < 2000; n++) {
    const { id, stage } = response.parse(q);
    assert.notEqual(stage, "failed", JSON.stringify(q));
    if (stage === "planned" || stage === "saved")
      return { raw: q, ms: performance.now() - start };
    await delay(25);
    q = await post("compact", { action: "status", id, owner: "desktop" });
  }
  throw Error("CPU micro river timeout");
}

try {
  await boot();
  const plan = await job("plan");
  assert.equal(
    z
      .object({
        stage: z.literal("planned"),
        plan: z.object({
          nodes: z.number(),
          blocked: z.array(z.unknown()).length(0),
        }),
      })
      .parse(plan.raw).plan.nodes,
    6,
  );
  const saved = await job("run");
  const { key: studyId, receipt } = z
    .object({
      stage: z.literal("saved"),
      key: z.string().length(64),
      receipt: z.object({
        targetCbb: z.number(),
        halfCbb: z.number(),
        targetMet: z.literal(true),
        rounds: z.number(),
        scoreSource: z.string(),
        stop: z.string(),
      }),
    })
    .parse(saved.raw);
  const timing = z
    .object({
      timings: z.record(z.string(), z.unknown()),
      observedPhaseSeconds: z.record(z.string(), z.number()),
    })
    .parse(
      JSON.parse(
        readFileSync(join(dir, "research", "last-cpu-timings.json"), "utf8"),
      ),
    );
  assert(runtime);
  await runtime.close();
  const open = performance.now();
  await boot();
  const preview = z
    .object({
      root: practiceRoot,
      quality: z.object({ state: z.literal("met"), actualPct: z.number() }),
    })
    .parse(await call("game_practice_preview", { studyId }));
  const reopenMs = performance.now() - open;
  assert.equal(preview.root.study?.studyId, studyId);
  assert(preview.quality.actualPct < 0.001);
  const cfgStart = {
    source: { kind: "study", studyId },
    hero: 1,
    seed: "strength-0",
  };
  const play = async (seed: string, heroCombo?: string, kind = "call") => {
    const start = performance.now();
    const h = live.parse(
      await call("game_practice_start", {
        ...cfgStart,
        seed,
        ...(heroCombo ? { heroCombo } : {}),
      }),
    );
    const dealMs = performance.now() - start;
    assert.deepEqual(h.events, [
      { actor: 0, kind: "raise", amount: 500, street: 3 },
    ]);
    assert.deepEqual(h.legal, [
      { kind: "fold" },
      { kind: "call", amount: 500 },
    ]);
    const completed = live.parse(
      await call("game_act", { handId: h.id, handRevision: h.revision, kind }),
    );
    assert(completed.complete);
    const snap = practiceSnapshotSchema.parse(
      await call("game_practice_snapshot", { handId: h.id }),
    );
    assert.equal(snap.bot.length, 1);
    assert.deepEqual(snap.returnedCbb, [kind === "call" ? 0 : 500, 0]);
    const decision = { handId: h.id, decision: 1 };
    const t = performance.now();
    const g = practiceGradeSchema.parse(
      await call("game_practice_grade", decision),
    );
    const gradeMs = performance.now() - t;
    assert.equal(g.review.lossBb, kind === "call" ? 5 : 0);
    assert.equal(g.review.terminalProof?.outcome, "lose");
    assert.equal(g.review.terminalProof.compatible, 2);
    assert.equal(g.review.verdict, kind === "call" ? "loss" : "best");
    const opening = practiceReviewSchema.parse(
      await call("game_practice_review", { handId: h.id, decision: 0 }),
    );
    assert.equal(opening.coverage, "exact");
    assert((opening.gapBb ?? Infinity) <= 0.001);
    return {
      snap,
      g,
      decision,
      opening,
      dealMs,
      gradeMs,
      botMs: snap.bot[0].elapsedMs,
    };
  };
  const first = await play(cfgStart.seed);
  assert.equal(first.g.status, "counted");
  assert.deepEqual(
    practiceTeachingSchema.parse(
      await call("game_practice_teaching", first.decision),
    ),
    first.g.review,
  );
  assert.equal(
    practiceGradeSchema.parse(await call("game_practice_grade", first.decision))
      .status,
    "duplicate",
  );
  await runtime.close();
  await boot();
  const duplicate = await play(cfgStart.seed);
  assert.deepEqual(duplicate.snap.combos, first.snap.combos);
  assert.deepEqual(duplicate.snap.actions, first.snap.actions);
  assert.deepEqual(duplicate.g.review.actions, first.g.review.actions);
  assert.equal(duplicate.g.status, "duplicate");
  const guided = live.parse(
    await call("game_practice_repeat", { ...first.decision, mode: "decision" }),
  );
  assert.deepEqual(guided.events, [
    { actor: 0, kind: "raise", amount: 500, street: 3 },
  ]);
  await call("game_act", {
    handId: guided.id,
    handRevision: guided.revision,
    kind: "fold",
  });
  const guidedGrade = practiceGradeSchema.parse(
    await call("game_practice_grade", { handId: guided.id, decision: 1 }),
  );
  assert(guidedGrade.review.guided && guidedGrade.status === "unrated");

  const samples: (typeof first)[] = [];
  const comparison: Record<string, number> = {};
  for (const oop of Object.keys(preview.root.ranges[0])) {
    // Select each public test fixture before launching the hand, never read a live deck.
    const seed = Array.from({ length: 32 }, (_, i) => "proof-" + i).find(
      (seed) =>
        practiceDeck({ root: preview.root, seed, hero: 1 })
          .slice(0, 2)
          .join("") === oop,
    );
    assert(seed);
    for (const ip of Object.keys(preview.root.ranges[1])) {
      const r = await play(seed, ip, ip === "7c7h" ? "fold" : "call");
      assert.deepEqual(r.snap.combos, [oop, ip]);
      assert.equal(r.g.status, "counted");
      samples.push(r);
      const call = r.g.review.actions.find((a) => a.label === "call");
      assert(call && call.evBb === -5 && call.frequency < 0.0001);
      assert.equal(r.g.review.actions.find((a) => a.label === "fold")?.evBb, 0);
      // Any two aces win on this board. Check nets 5 bb, shoving nets
      // 5 plus 5 times the matching opponent's call probability.
      const openBet = r.opening.actions.find((a) => a.label === "bet-to:500");
      assert(openBet && openBet.evBb !== null);
      assert.equal(r.opening.actions.find((a) => a.label === "check")?.evBb, 5);
      assert.equal(r.g.review.actions.length, 2);
      const same = samples.filter((v) => v.snap.combos[0] === oop);
      assert.deepEqual(r.opening.actions, same[0].opening.actions);
    }
  }
  assert.equal(new Set(samples.map((s) => s.snap.combos.join(""))).size, 4);
  const avgCall =
    samples.reduce(
      (sum, s) =>
        sum +
        s.g.review.actions.find((a) => a.label === "call")!.frequency *
          preview.root.ranges[1][s.snap.combos[1]],
      0,
    ) / 3;
  for (const s of samples)
    assert(
      Math.abs(
        s.opening.actions.find((a) => a.label === "bet-to:500")!.evBb! -
          (5 + 5 * avgCall),
      ) < 0.000001,
    );
  // Independent best responses: OOP always jams vs IP's call probability c.
  // IP always folds. Half the sum of unilateral improvements is 2.5*c bb
  // regardless of OOP's jam probability. No games won enter the estimate.
  const independentHalfCbb = 250 * avgCall;
  assert(Math.abs(independentHalfCbb - receipt.halfCbb) < 0.0001);
  assert(independentHalfCbb < cfg.target);
  const spot = preview.root;
  const state = await rules.replay({
    players: 2,
    deck: practiceDeck({ root: spot, seed: "strength-0", hero: 1 }),
    actions: [{ actor: 0, kind: "raise", amount: 500 }],
    spot: { board: spot.board, potCbb: spot.potCbb, minBetCbb: spot.minBetCbb },
    stacks: spot.stacksCbb,
  });
  const observed = practiceObservation(spot, state);
  for (const style of ["balanced", "aggressive", "tight"] as const) {
    let regret = 0;
    for (const [combo, w] of Object.entries(spot.ranges[1])) {
      const row = practiceDistribution(
        observed,
        splitCombo(combo),
        spot.ranges[0],
        style,
      );
      assert(row.actions.every((a) => a.kind === "call" || a.kind === "fold"));
      const i = row.actions.findIndex((a) => a.kind === "call");
      regret += (w * 5 * (i < 0 ? 0 : row.frequencies[i])) / 1.5;
    }
    comparison[style] = regret;
  }
  comparison.policy = 5 * avgCall;
  const progress = practiceProgressSchema.parse(
    await call("game_practice_progress"),
  );
  assert.deepEqual([progress.opportunities, progress.errors], [5, 3]);
  const g = progress.groups[0];
  assert.equal(g.meanLossBb, 5);
  assert.equal(g.errorRate, 0.6);
  assert(g.focus);
  const profile = (await call("game_practice_profile")) as {
    version: string;
    groups: {
      topic: string;
      errors: number;
      observed: number;
      frequencies: { action: string; actual: number; reference: number }[];
    }[];
  };
  assert.equal(profile.version, "player-profile/1");
  const river = profile.groups.find((row) => row.topic === "river");
  assert.equal(river?.observed, 5);
  assert.equal(river.errors, 3);
  const calls = river.frequencies.find((row) => row.action === "call");
  assert.equal(calls?.actual, 0.6);
  assert(Math.abs(calls.reference - avgCall) < 0.0001);
  assert(
    !/AcAd|7d7h|seed|board":\[|policySha256|ranges/.test(
      JSON.stringify(profile),
    ),
  );
  const original = practiceSnapshotSchema.parse(
    await call("game_practice_snapshot", { handId: g.focus.handId }),
  );
  assert.equal(original.actions[g.focus.decision].kind, "call");
  const planToday = dailyPlanSchema.parse(await call("game_practice_plan"));
  assert.equal(planToday.next.mode, "mistake");
  assert.equal(planToday.mistakeCount, 3);
  assert.equal(planToday.archiveCount, 5);
  assert.equal(planToday.focus, null);
  const q = drillQuestionSchema.parse(
    await call("game_drill_start", { mode: "daily" }),
  );
  assert.equal(q.source, "archive");
  assert.deepEqual(q.menu, ["fold", "call"]);
  assert.equal(q.callCbb, 500);
  assert.equal(q.potCbb, 1000);
  assert.equal(q.history?.length, 1);
  assert(
    !/AcAd|AhAs|studyId|policySha256|handId|frequency|evBb|verdict|lossBb|seed/i.test(
      JSON.stringify(q),
    ),
  );
  await runtime.close();
  await boot();
  assert.deepEqual(await call("game_drill_get"), q);
  const accepted = drillResultSchema.parse(
    await call("game_drill_answer", { id: q.id, answer: { choice: "fold" } }),
  );
  assert.equal(accepted.correct, true);
  assert.equal(accepted.gapBb, 0);
  assert(accepted.reference && accepted.policy);
  const freq = drillQuestionSchema.parse(
    await call("game_drill_start", { mode: "archive-frequency" }),
  );
  const estimate = drillResultSchema.parse(
    await call("game_drill_answer", {
      id: freq.id,
      answer: { percent: freq.target === "fold" ? 100 : 0 },
    }),
  );
  assert.equal(estimate.correct, true);
  const wrong = drillQuestionSchema.parse(
    await call("game_drill_start", { mode: "mistake" }),
  );
  const loss = drillResultSchema.parse(
    await call("game_drill_answer", {
      id: wrong.id,
      answer: { choice: "call" },
    }),
  );
  assert.equal(loss.correct, false);
  assert.equal(loss.gapBb, 5);
  assert(loss.nextDue);
  const retry = drillQuestionSchema.parse(
    await call("game_drill_start", { mode: "retry" }),
  );
  assert.deepEqual({ ...retry, id: wrong.id }, wrong);
  await runtime.close();
  managedStudies(dir).manage({ action: "trash", key: studyId });
  await boot();
  const unavailable = drillResultSchema.parse(
    await call("game_drill_answer", {
      id: retry.id,
      answer: { choice: "fold" },
    }),
  );
  assert.equal(unavailable.correct, null);
  assert.equal(unavailable.reason, "missing");
  assert(!unavailable.policy);
  await runtime.close();
  managedStudies(dir).manage({ action: "restore", key: studyId });
  await boot();
  const again = drillQuestionSchema.parse(
    await call("game_drill_start", { mode: "retry" }),
  );
  const restored = drillResultSchema.parse(
    await call("game_drill_answer", {
      id: again.id,
      answer: { choice: "fold" },
    }),
  );
  assert.equal(restored.correct, true);
  assert(restored.nextDue);
  assert.deepEqual(await call("game_practice_profile"), profile);
  const afterDaily = dailyPlanSchema.parse(await call("game_practice_plan"));
  assert.equal(afterDaily.today.completed, 5);
  assert.equal(afterDaily.today.correct, 3);
  assert.equal(afterDaily.today.unrated, 1);
  assert.equal(afterDaily.retryCount, 0);
  await call("game_practice_reset", {
    confirmation: "reset-practice-progress/1",
  });
  assert.equal(
    practiceGradeSchema.parse(await call("game_practice_grade", first.decision))
      .status,
    "excluded",
  );
  await runtime.close();
  await boot();
  assert.equal(
    practiceProgressSchema.parse(await call("game_practice_progress"))
      .opportunities,
    0,
  );
  assert.deepEqual(
    practiceSnapshotSchema.parse(
      await call("game_practice_snapshot", { handId: first.snap.handId }),
    ),
    first.snap,
  );
  // Same board, price, IP physical hand and path. Replace only the opposing
  // range. Alternating reads after reopening must still give opposite results.
  const inverted = {
    ...cfg,
    name: "Independent river · reversed matchup",
    frame: cfg.frame.replace("AcAd:1,AhAs:1", "6c6d:1,6h6s:1"),
  };
  await job("plan", inverted);
  const mirror = z
    .object({ key: z.string().length(64) })
    .parse((await job("run", inverted)).raw);
  assert.notEqual(mirror.key, studyId);
  const h = live.parse(
    await call("game_practice_start", {
      ...cfgStart,
      hero: 0,
      source: { kind: "study", studyId: mirror.key },
    }),
  );
  assert.deepEqual(h.board, first.snap.board);
  const end = live.parse(
    await call("game_act", {
      handId: h.id,
      handRevision: h.revision,
      kind: "raise",
      amount: 500,
    }),
  );
  assert(end.complete);
  await runtime.close();
  await boot();
  const crossReads = [];
  for (const reverse of [true, false, true]) {
    const review = practiceReviewSchema.parse(
      await call(
        "game_practice_review",
        reverse ? { handId: h.id, decision: 1 } : first.decision,
      ),
    );
    assert.deepEqual(review.board, first.g.review.board);
    assert.deepEqual(review.path, first.g.review.path);
    assert.equal(review.combo, first.g.review.combo);
    assert.equal(review.study?.studyId, reverse ? mirror.key : studyId);
    assert.equal(review.terminalProof?.outcome, reverse ? "win" : "lose");
    const ev = (label: string) =>
      review.actions.find((a) => a.label === label)!.evBb!;
    const difference = ev("call") - ev("fold");
    assert(Math.abs(difference - (reverse ? 10 : -5)) < 0.001);
    crossReads.push({
      id: review.study.studyId,
      policy: review.study.policySha256,
      board: review.board,
      path: review.path,
      combo: review.combo,
      difference,
    });
  }
  assert.notEqual(crossReads[0].policy, crossReads[1].policy);
  assert.deepEqual(
    ((await call("game_practice_profile")) as typeof profile).groups,
    [],
  );
  const all = [first, duplicate, ...samples];
  console.log(
    JSON.stringify({
      scope: "6 nodes, 4 river deals, single bet, no rake. CPU only.",
      compactPin,
      cfg,
      studyId,
      receipt,
      planMs: plan.ms,
      runAndSaveMs: saved.ms,
      reopenAndPreviewMs: reopenMs,
      timing,
      crossReads,
      independentHalfCbb,
      conditionalRegretBb: comparison,
      progress,
      profile,
      drills: {
        planToday,
        q,
        accepted,
        freq,
        estimate,
        wrong,
        loss,
        retry,
        unavailable,
        restored,
        afterDaily,
      },
      reset: true,
      replay: true,
      first,
      metrics: all.map((a) => ({
        combos: a.snap.combos,
        botMs: a.botMs,
        dealMs: a.dealMs,
        gradeMs: a.gradeMs,
        status: a.g.status,
      })),
      peakNodeKiB: process.resourceUsage().maxRSS,
    }),
  );
} finally {
  rules.close();
  await runtime?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
