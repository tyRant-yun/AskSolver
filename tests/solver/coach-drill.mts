import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { openBench, studies } from "./coach-bench/public-studies.mts";
import { rangeAnalyzeResult } from "../../contracts/research-matrix.ts";
import { z } from "zod";

const b = await openBench(["river", "turn"]);
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  await b.service.agent.serve(JSON.parse(body), res);
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const request = async (input: unknown) =>
    z
      .discriminatedUnion("ok", [
        z.object({ ok: z.literal(true), data: z.unknown() }),
        z.object({ ok: z.literal(false), message: z.string() }),
      ])
      .parse(
        await (
          await fetch("http://127.0.0.1:" + address.port, {
            method: "POST",
            body: JSON.stringify(input),
          })
        ).json(),
      );
  const board = ["Jh", "9d", "2d", "3c", "4d"];
  const base = { studyId: studies.river.id, path: [], seat: 0 };
  const query = { action: "inspect-class", ...base, hand: "77", board };
  const inspect = await request(query);
  assert(inspect.ok, JSON.stringify(inspect));
  const result = rangeAnalyzeResult.parse(inspect.data);
  const group = result.groups[0];
  assert.equal(group.coverage.physical, 6);
  assert.equal(group.coverage.boardBlocked, 0);
  assert.ok(Math.abs(group.coverage.jointMass - 2.38) < 1e-7);
  assert.equal(
    group.coverage.positive,
    group.samples.filter((s) => s.availability === "available").length,
  );
  assert.equal(
    group.samples.find((s) => s.combo === "7d7h")?.evBb.state,
    "deferred",
  );
  const withValues = await request({ ...query, values: true });
  assert(withValues.ok);
  const measured = rangeAnalyzeResult.parse(withValues.data).groups[0];
  assert.equal(measured.coverage.jointMass, group.coverage.jointMass);
  assert.ok(
    measured.samples.some(
      (s) => s.combo === "7d7h" && s.evBb.state === "ready",
    ),
  );
  const off = await request({ ...query, hand: "T9o", seat: 1 });
  assert(off.ok);
  const inactive = rangeAnalyzeResult.parse(off.data).groups[0];
  assert.equal(inactive.coverage.physical, 12);
  assert.equal(inactive.coverage.boardBlocked, 3);
  assert.equal(inactive.actions.length, 0);
  assert.ok(inactive.samples.every((s) => !s.frequencies));
  const locate = {
    action: "locate",
    target: { ...base, panel: "strategy", combo: "7h7d" },
    board,
  };
  const valid = await request(locate);
  assert(valid.ok, JSON.stringify(valid));
  const covered = await request({
    ...locate,
    target: { ...locate.target, combo: "JhJc" },
  });
  assert.equal(covered.ok, false);
  for (const wrong of [
    ["Jh", "9d", "2d", "3c", "4h"],
    ["Jh", "9d", "2d", "3c", "Jh"],
    ["Jh", "9d", "2d"],
  ]) {
    assert.equal((await request({ ...locate, board: wrong })).ok, false);
    assert.equal((await request({ ...query, board: wrong })).ok, false);
  }
  assert.equal(
    (await request({ ...query, studyId: studies.turn.id })).ok,
    false,
  );
  assert.equal((await request({ ...query, hand: "7d7h" })).ok, false);
  assert.equal((await request({ ...query, script: "alert(0)" })).ok, false);
  console.log(
    JSON.stringify({
      studyId: base.studyId,
      board,
      actor77: measured.coverage,
      inactiveT9o: inactive.coverage,
      verifiedCombo: valid.data,
      blocked: true,
      wrongBoardBlocked: true,
      wrongStudyBlocked: true,
    }),
  );
} finally {
  server.close();
  server.closeAllConnections();
  await b.close();
}
