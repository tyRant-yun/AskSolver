import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { openBench, studies } from "./public-studies.mts";
import { embeddedAgent } from "../../../runtime/research/embedded.ts";
import {
  pairedBrief,
  bypassesCheck,
} from "../../../src/modules/analysis/coach-paired.ts";
import { pairedExplanation } from "../../../runtime/research/agent-paired.ts";
import { runAgent } from "../../../runtime/research/agent-engine.ts";

test("desktop coach: investigate, adjust, recheck, confirm once and read actual paired responses", async (t) => {
  const b = await openBench(["turn", "flop", "river"]);
  let sent = "";
  let allowed = true,
    changed = false,
    submits = 0,
    provider = 0,
    previews = 0;
  const agent = embeddedAgent(
    async (name, q, c, l) => {
      if (name === "experiment.submit") submits++;
      if (name === "constraint.preview") previews++;
      const result = await b.service.call(name, q, c, l);
      if (changed && name === "range.analyze" && result.ok)
        (result.data as any).proof.identity.contextId = "0".repeat(64);
      return result;
    },
    () => allowed,
    (...args) => {
      assert.equal(args[0].focus?.studyId, studies.turn.id);
      args[4] = async (_url, init) => {
        provider++;
        assert(typeof init?.body === "string");
        sent = init.body;
        const frames = [
          {
            delta: { content: "请谨慎。额外收益 71.83591 bb，" },
            finish_reason: null,
          },
          { delta: { content: "跟注 91.7391%。" }, finish_reason: null },
          { delta: {}, finish_reason: "stop" },
        ];
        return new Response(
          frames
            .map(
              (frame) =>
                "data: " +
                JSON.stringify({ choices: [{ index: 0, ...frame }] }) +
                "\n\n",
            )
            .join("") + "data: [DONE]\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        );
      };
      return runAgent(...args);
    },
  );
  const s = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    await agent.serve(JSON.parse(raw), res);
  });
  t.after(async () => {
    agent.close();
    s.close();
    await b.close();
  });
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const addr = s.address();
  assert(addr && typeof addr !== "string");
  const { port } = addr;
  async function post(input: unknown, expected = true) {
    const r: any = await (
      await fetch("http://127.0.0.1:" + port, {
        method: "POST",
        body: JSON.stringify(input),
      })
    ).json();
    assert.equal(r.ok, expected, r.message || "unexpected success");
    return expected ? r.data : r.message;
  }
  const conversation = randomUUID(),
    focus = {
      studyId: studies.turn.id,
      seat: 0,
      path: [],
      combo: "7d7h",
      panel: "strategy",
    };
  const scope = () => ({
    conversation,
    attempt: randomUUID(),
    turn: randomUUID(),
    focus,
  });
  const read = {
    action: "underbluff-read",
    scope: scope(),
    options: { opponent: 1, river: "6h" },
  };
  const line = await post(read);
  assert.equal(line.version, "coach-underbluff/1");
  assert.deepEqual(line.turn.path, [0]);
  assert.deepEqual(line.river.path, [0, 1, 1, "6h", 0]);
  assert.equal(line.turn.action, "bet-to:100");
  assert.equal(line.river.action, "bet-to:200");
  assert.equal(line.turn.proof.identity.seat, 1);
  assert.equal(line.river.proof.identity.studyId, focus.studyId);
  assert.equal(line.paired, true);
  assert.equal(line.deals.river.length, 48);
  const combos = ["KcAd", "KsAd", "QcAc", "QsAs"];
  for (const [street, point] of [
    ["turn", line.turn],
    ["river", line.river],
  ] as const) {
    assert.deepEqual(point.rows.map((r: any) => r.combo).sort(), combos);
    const full = await b.reference("turn", point.path, 1);
    for (const row of point.rows) {
      const source = full.rows.find((r) => r.combo === row.combo)!;
      assert(source.jointMass > 0);
      assert.deepEqual(source.strategy, row.strategy);
      assert.equal(source.jointMass, row.jointMass);
    }
    assert.equal(point.proof.identity.board.length, street === "turn" ? 4 : 5);
  }
  // W1 flop has a turn lead for OOP only and a river bet for IP only.
  // The two players must never be collapsed into one opponent.
  for (const opponent of [1, 0]) {
    const failure = await post(
      {
        ...read,
        scope: { ...scope(), focus: { ...focus, studyId: studies.flop.id } },
        options: { opponent },
      },
      false,
    );
    assert.match(failure, opponent ? /转牌.*IP.*下注/ : /河牌.*OOP.*下注/);
  }
  const suggested = await post({
    ...read,
    scope: scope(),
    options: { opponent: 1 },
  });
  assert(suggested.river.rows.length && suggested.deals.river.length === 48);
  assert(!suggested.river.proof.identity.board[4].startsWith("2"));
  const filtered = await post({
    ...read,
    scope: scope(),
    options: { ...read.options, turnHand: "AQs", riverHand: "AQs" },
  });
  assert.deepEqual(filtered.turn.rows.map((r: any) => r.combo).sort(), [
    "QcAc",
    "QsAs",
  ]);
  assert.equal(previews, 0);
  await post({ ...read, options: { ...read.options, river: "9d" } }, false);
  await post(
    {
      ...read,
      scope: { ...scope(), focus: { ...focus, studyId: studies.river.id } },
    },
    false,
  );
  const choice = { turn: combos, river: combos };
  function preview(reduction: number) {
    return {
      action: "underbluff-preview",
      scope: scope(),
      options: read.options,
      receipt: line.receipt,
      choice,
      reduction,
    };
  }
  await post({ ...preview(20), choice: { ...choice, turn: ["9hTd"] } }, false);
  await post({ ...preview(30), receipt: "0".repeat(64) }, false);
  await post({ ...preview(30), plan: {} }, false);
  await post(
    { ...preview(40), scope: { ...scope(), focus: { ...focus, seat: 1 } } },
    false,
  );
  changed = true;
  await post(preview(20), false);
  changed = false;
  assert.equal(previews, 0);
  const first = preview(10);
  const old = await post(first);
  assert.equal(old.kind, "lock");
  const confirm = (id: string, scope: unknown) => ({
    action: "confirm",
    id,
    scope,
    acceptDecoded: false,
  });
  const next = preview(30);
  const ticket = await post(next);
  assert.match(ticket.descriptionEn, /2 points.*best response.*CPU FP64/);
  assert.doesNotMatch(ticket.descriptionEn, /[\u3400-\u9FFF]/);
  assert.equal(ticket.plan.paired.extra.length, 1);
  assert.deepEqual(ticket.plan.paired.observe, [
    [0, 1],
    [0, 1, 1, "6h", 0, 1],
  ]);
  assert.equal(
    ticket.plan.rule.rows.QcAc["bet-to:100"],
    line.turn.rows.find((r: any) => r.combo === "QcAc").strategy[1] * 0.7,
  );
  await post(confirm(old.id, first.scope), false);
  await post(confirm(ticket.id, first.scope), false);
  assert.equal(submits, 0);
  const [a, b2] = await Promise.all([
    post(confirm(ticket.id, next.scope)),
    post(confirm(ticket.id, next.scope)),
  ]);
  assert.equal(a.jobId, b2.jobId);
  assert.equal(submits, 1);
  let job = a;
  for (let i = 0; i < 200 && ["queued", "running"].includes(job.status); i++) {
    await new Promise((r) => setTimeout(r, 70));
    job = await post({ action: "status", jobId: a.jobId });
  }
  assert.equal(job.status, "succeeded");
  const p = job.paired;
  assert.equal(p.referenceStudyId, focus.studyId);
  assert(Math.abs(p.deltaBb - 0.016381834755789304) < 1e-9);
  const [turn, river] = p.observations;
  assert.equal(turn.action, "call");
  assert(Math.abs(turn.source - 0.1508873347706456) < 1e-8);
  assert.equal(turn.baseline, 0);
  assert.equal(turn.locked, 0);
  assert.equal(river.baseline, null);
  assert.equal(river.locked, null);
  assert.equal(river.lockedReach, 0);
  assert.equal(submits, 1);
  assert.equal(provider, 0);
  const rejectWrongResult = await (
    await fetch("http://127.0.0.1:" + port, {
      method: "POST",
      body: JSON.stringify({
        config: { provider: "openai", key: "fake-local", model: "no-provider" },
        history: [],
        question: "讲解配对实验。",
        resultJobId: a.jobId,
        turn: randomUUID(),
        focus: { ...focus, studyId: studies.flop.id },
      }),
    })
  ).text();
  assert.equal(provider, 0, "must not send the wrong study to a model");
  assert(!rejectWrongResult.includes(p.evidenceSha256));
  assert.match(rejectWrongResult, /原研究|身份不符/);
  const renewed = preview(50),
    fresh = await post(renewed);
  allowed = false;
  await post(confirm(fresh.id, renewed.scope), false);
  allowed = true;
  await post(confirm(fresh.id, renewed.scope), false);
  assert.equal(submits, 1);
  const same = await (
    await fetch("http://127.0.0.1:" + port, {
      method: "POST",
      body: JSON.stringify({
        config: { provider: "openai", key: "fake-local", model: "no-provider" },
        history: [
          {
            question: "LOCAL_EXPERIMENT_PRIOR",
            answer: "history",
            context: "old",
          },
        ],
        memory: "LOCAL_MEMORY_PRIVATE",
        question: "讲解配对实验。",
        resultJobId: a.jobId,
        turn: randomUUID(),
        focus,
      }),
    })
  ).text();
  assert.equal(
    provider,
    1,
    "only the explicitly requested matching job enters the scripted explainer",
  );
  assert.match(same, /"type":"done"/);
  assert.match(same, /河牌|未到达/);
  assert.doesNotMatch(same, /intentId|previewId|requestId/);
  const events = same
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const result = events.find((event) => event.type === "done").result;
  const payload = JSON.parse(sent).messages;
  const { evidence } = JSON.parse(
    payload.filter((m: any) => m.role === "user").at(-1).content,
  );
  assert.equal(evidence.experiment.deltaBb, p.deltaBb);
  assert.equal(evidence.experiment.qualityBasis, "training-source");
  assert.match(result.answer, /原档.*收敛/);
  assert.equal(evidence.experiment.observations[1].locked, null);
  const issues = [
    ...[
      p.jobId,
      p.evidenceSha256,
      p.referenceStudyId,
      p.engineCommit,
      "LOCAL_EXPERIMENT_PRIOR",
      "LOCAL_MEMORY",
    ]
      .filter((value) => sent.includes(value.slice(0, 12)))
      .map((value) => "provider: " + value.slice(0, 6)),
    ...[
      "jobId",
      "verified",
      "referenceStudyId",
      "engineCommit",
      "evidenceSha256",
      "combo",
      "sample",
      "hands",
    ].filter((key) => JSON.stringify(evidence).includes('"' + key + '"')),
    ...(events.some(
      (e) => e.type === "draft" && /71\.83591|91\.7391/.test(e.text),
    )
      ? ["unverified draft"]
      : []),
    ...(/71\.83591|91\.7391/.test(result.answer) ? ["unverified answer"] : []),
    ...(!result.unverified?.includes("71.83591")
      ? ["missing local original"]
      : []),
  ];
  assert.deepEqual(issues, []);
  assert.match(result.answer, /0\.01638/);
  assert(result.answer.includes(p.evidenceSha256.slice(0, 12)));

  const recorded = (task: any, reduction: number) => ({
    jobId: task.jobId,
    evidence: task.paired.evidenceSha256,
    note: {
      version: line.version,
      focus,
      options: read.options,
      receipt: line.receipt,
      choice,
      reduction,
    },
  });
  const left = recorded(job, 30);
  const slice = {
    action: "response-sheet",
    studyId: focus.studyId,
    street: "turn",
    move: "call",
    runs: [left],
  };
  const single = await post(slice);
  assert.equal(single.runs.length, 1);
  assert(Math.abs(single.source.frequency - turn.source) < 1e-12);
  assert.equal(single.baseline.frequency, 0);
  assert.deepEqual(single.path, [0, 1]);
  assert.equal(single.runs[0].reduction, 30);
  assert.equal(
    single.runs[0].locked.rows.find((r: any) => r.combo === "7d7h").frequency,
    0,
  );
  assert(
    Math.abs(
      single.runs[0].locked.rows.find((r: any) => r.combo === "7d7h").evBb +
        1.613462557256076,
    ) < 1e-8,
  );
  const another = preview(60);
  const nextTicket = await post(another);
  let second = await post(confirm(nextTicket.id, another.scope));
  for (
    let i = 0;
    i < 200 && ["queued", "running"].includes(second.status);
    i++
  ) {
    await new Promise((r) => setTimeout(r, 70));
    second = await post({ action: "status", jobId: second.jobId });
  }
  assert.equal(second.status, "succeeded");
  const right = recorded(second, 60);
  const pair = { ...slice, runs: [left, right] };
  const sheet = await post(pair);
  assert.deepEqual(
    sheet.runs.map((r: any) => r.reduction),
    [30, 60],
  );
  assert(Math.abs(sheet.runs[1].deltaBb - 0.03276366951157844) < 1e-9);
  assert.equal(sheet.runs[1].locked.frequency, 0);
  const fold = (await post({ ...pair, move: "fold" })).runs[1].locked.frequency;
  assert(Math.abs(fold - 1) <= 4 * Number.EPSILON);
  const last = await post({ ...pair, street: "river" });
  assert.equal(last.baseline.frequency, null);
  assert.equal(last.runs[1].locked.frequency, null);
  assert.deepEqual(last.runs[0].locked.rows, []);
  assert(last.source.frequency > 0);
  assert.equal(last.runs[1].locked.reach, 0);
  await post({ ...pair, studyId: studies.flop.id }, false);
  await post({ ...pair, runs: [left, left] }, false);
  await post({ ...pair, move: "raise-to:1234" }, false);
  await post(
    { ...pair, runs: [left, { ...right, evidence: left.evidence }] },
    false,
  );
  for (const note of [
    { reduction: 45 },
    { options: { opponent: 1, river: "Ac" } },
    { choice: { ...choice, turn: combos.slice(1) } },
  ]) {
    await post(
      { ...pair, runs: [left, { ...right, note: { ...right.note, ...note } }] },
      false,
    );
  }
  assert.equal(submits, 2);
  assert.equal(provider, 1, "a matrix read must not contact the model");

  // Same physical bets, but give the responder its first decision back.
  // A preview for the checked-through spot cannot authorize the larger run.
  const wide = { ...preview(30), fromStudyRoot: true };
  const narrow = preview(30);
  const obsolete = await post(narrow);
  await post({ ...wide, contrast: { peer: 60, observe: "turn" } }, false);
  const wider = await post(wide);
  assert.deepEqual(wider.plan.root, []);
  assert.deepEqual(wider.plan.path, [0]);
  assert.deepEqual(wider.plan.paired, ticket.plan.paired);
  assert.deepEqual(wider.plan.rule, ticket.plan.rule);
  assert.match(wider.descriptionEn, /study start/i);
  assert.match(wider.description, /原档起点/);
  await post(confirm(obsolete.id, narrow.scope), false);
  await post(confirm(wider.id, narrow.scope), false);
  assert.equal(submits, 2);
  let whole = await post(confirm(wider.id, wide.scope));
  for (
    let i = 0;
    i < 200 && ["queued", "running"].includes(whole.status);
    i++
  ) {
    await new Promise((r) => setTimeout(r, 70));
    whole = await post({ action: "status", jobId: whole.jobId });
  }
  assert.equal(whole.status, "succeeded");
  assert.deepEqual(whole.paired.referenceRoot, []);
  assert.equal(
    p.opening,
    undefined,
    "no earlier action inside the checked window",
  );
  const opening = whole.paired.opening;
  assert.deepEqual(
    opening?.map((a: any) => a.action),
    ["check", "bet-to:66", "bet-to:150"],
  );
  assert.deepEqual(
    opening.map((a: any) => a.baseline),
    [0, 1, 0],
  );
  assert.deepEqual(
    opening.map((a: any) => a.locked),
    [0, 1, 0],
  );
  const firstRead = await b.reference("turn", [], 0);
  const mass = firstRead.rows.reduce((sum, row) => sum + row.jointMass, 0);
  for (const [i, move] of opening.entries()) {
    const before =
      firstRead.rows.reduce(
        (sum, row) => sum + row.jointMass * (row.strategy?.[i] ?? 0),
        0,
      ) / mass;
    assert(Math.abs(before - move.source) < 1e-7);
  }
  const complete = pairedBrief.parse(whole.paired);
  assert(bypassesCheck(complete));
  assert.match(pairedExplanation(complete).verified, /都不过牌/);
  assert.match(
    pairedExplanation(complete, true).verified,
    /Neither best response checks/,
  );
  const mixed = structuredClone(complete);
  mixed.opening![0].locked = 1e-13;
  mixed.opening![1].locked -= 1e-13;
  assert(
    !bypassesCheck(mixed),
    "a tiny mix must not suppress the subsequent line",
  );
  const other = structuredClone(complete);
  other.points[1].path[0] = 1;
  assert(
    !bypassesCheck(other),
    "the second change can be on a different branch",
  );
  const invalid = structuredClone(complete);
  invalid.opening![0].source = 1;
  assert(!pairedBrief.safeParse(invalid).success);
  t.diagnostic(JSON.stringify({ opening }));
  assert(Math.abs(whole.paired.deltaBb) < 1e-10);
  assert(whole.paired.evidenceSha256 !== p.evidenceSha256);
  const full = {
    ...recorded(whole, 30),
    note: { ...left.note, fromStudyRoot: true },
  };
  const fromStart = await post({ ...slice, runs: [full] });
  assert.deepEqual(fromStart.root, []);
  assert.deepEqual(fromStart.path, single.path);
  await post({ ...slice, runs: [recorded(whole, 30)] }, false);
  await post({ ...slice, runs: [{ ...left, note: full.note }] }, false);
  await post({ ...slice, runs: [full, right] }, false);
  assert.equal(submits, 3);
  assert.equal(provider, 1);
  t.diagnostic(
    JSON.stringify({
      afterCheck: p.deltaBb,
      atStart: whole.paired.deltaBb,
      observed: fromStart.path,
      turnReach: fromStart.runs[0].locked.reach,
    }),
  );
  t.diagnostic(
    JSON.stringify({
      before: sheet.runs[0].deltaBb,
      after: sheet.runs[1].deltaBb,
      turn: sheet.source.frequency,
      river: last.runs[1].locked.frequency,
    }),
  );
  t.diagnostic(
    JSON.stringify({
      delta: p.deltaBb,
      adaptation: p.adaptationBb,
      turn,
      river,
      submits,
      provider,
    }),
  );
});
