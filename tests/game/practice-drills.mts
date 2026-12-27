import { strict as assert } from "node:assert";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { startRuntime } from "../../runtime/server.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import type {
  DailyPlan,
  DrillQuestion,
  DrillResult,
} from "../../src/modules/play/practice-drills.ts";

const root = process.env.PRACTICE_PAYLOAD;
assert(root);
const dir = mkdtempSync(join(tmpdir(), "b02-drills-"));
let runtime: ReturnType<typeof startRuntime> | undefined;
async function boot() {
  runtime = startRuntime({
    directory: dir,
    workspaceId: "local",
    port: 0,
    compact: { root: root!, ...compactPin },
  });
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  assert(address && typeof address !== "string");
  const origin = "http://127.0.0.1:" + address.port;
  const { token } = await (
    await fetch(origin + "/api/analysis/session")
  ).json();
  const send = (path: string, data?: object) =>
    fetch(origin + path, {
      method: data ? "POST" : "GET",
      headers: {
        "X-Riverline-Session": token,
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: JSON.stringify(data),
    });
  const call = async <T,>(
    tool: string,
    data: object = {},
    failure?: string,
  ) => {
    const res = await (
      await send("/api/analysis/call", {
        tool,
        input: {
          expectedRevision: runtime!.service.state.revision,
          workspaceId: "local",
          requestId: randomUUID(),
          ...data,
        },
      })
    ).json();
    if (failure) {
      assert(
        !res.ok && res.code === failure,
        tool + JSON.stringify(res).slice(0, 200),
      );
      return null as T;
    }
    assert(res.ok, tool + JSON.stringify(res).slice(0, 300));
    return res.data as T;
  };
  return { call, send };
}
try {
  let { call, send } = await boot();
  const before = await call<DailyPlan>("game_practice_plan");
  assert.equal(before.today.completed, 0);
  assert.equal(before.archiveCount, 0);
  await call("game_drill_start", { mode: "mistake" }, "VALIDATION_ERROR");
  const start = { mode: "sizing", requestId: randomUUID() };
  const question = await call<DrillQuestion>("game_drill_start", start);
  assert.deepEqual(await call("game_drill_start", start), question);
  assert(
    !/answer|correct|expected|studyId|handId|seed|solution|reference|choicesEv/.test(
      JSON.stringify(question),
    ),
  );
  const id = question.id;
  await call(
    "game_drill_answer",
    { id, answer: { choice: "call" } },
    "VALIDATION_ERROR",
  );
  await call("game_drill_cancel", { id: randomUUID() }, "VALIDATION_ERROR");
  const protectedTools = [
    "game_practice_plan",
    "game_practice_profile",
    "game_list",
    "game_practice_progress",
    "game_drill_start",
    "game_practice_reset",
  ];
  for (const tool of protectedTools)
    await call(
      tool,
      tool === "game_drill_start"
        ? { mode: "daily" }
        : tool === "game_practice_reset"
          ? { confirmation: "reset-practice-progress/1" }
          : {},
      "INFORMATION_RESTRICTED",
    );
  const paths = [
    "/api/analysis/reference-catalog",
    "/api/compact",
    "/api/research",
    "/api/analysis/offline-turn",
  ];
  for (const path of paths) assert.equal((await send(path)).status, 403, path);
  await runtime!.close();
  ({ call, send } = await boot());
  assert.deepEqual(await call("game_drill_get"), question);
  const answer = { id, requestId: randomUUID(), answer: { amountCbb: 1 } };
  const miss = await call<DrillResult>("game_drill_answer", answer);
  assert.equal(miss.correct, false);
  assert.deepEqual(await call("game_drill_answer", answer), miss);
  assert.equal(await call("game_drill_get"), null);
  await call(
    "game_drill_answer",
    { id, answer: answer.answer },
    "VALIDATION_ERROR",
  );
  const retry = await call<DrillQuestion>("game_drill_start", {
    mode: "retry",
  });
  assert.notEqual(retry.id, id);
  assert.deepEqual({ ...retry, id }, question);
  await call("game_drill_answer", answer, "INFORMATION_RESTRICTED");
  await call("game_drill_start", start, "INFORMATION_RESTRICTED");
  const correct = await call<DrillResult>("game_drill_answer", {
    id: retry.id,
    answer: {
      amountCbb:
        retry.callCbb + ((retry.potCbb + retry.callCbb) * retry.sizePct!) / 100,
    },
  });
  assert.equal(correct.correct, true);
  const daily = await call<DailyPlan>("game_practice_plan");
  assert.equal(daily.today.completed, 2);
  assert.equal(daily.today.correct, 1);
  assert.equal(daily.retryCount, 0);
  const kinds = [
    "frequency",
    "range",
    "blocker",
    "choice",
    "adjust",
    "mixed",
    "daily",
  ];
  for (const mode of kinds) {
    const q = await call<DrillQuestion>("game_drill_start", { mode });
    assert.equal((await call<DrillQuestion>("game_drill_get")).id, q.id);
    await call("game_drill_cancel", { id: q.id });
    assert.equal(await call("game_drill_get"), null);
  }
  assert.equal(
    (await call<DailyPlan>("game_practice_plan")).today.completed,
    2,
  );
  await call("game_practice_reset", {
    confirmation: "reset-practice-progress/1",
  });
  assert.deepEqual(await call("game_practice_plan"), before);
  console.log(
    JSON.stringify({
      protectedTools,
      paths,
      kinds,
      question,
      miss,
      correct,
      daily,
      reopened: true,
      reset: true,
    }),
  );
} finally {
  await runtime?.close();
  rmSync(dir, { recursive: true, force: true });
}
