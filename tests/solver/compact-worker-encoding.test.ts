import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import { solvePlan } from "../../contracts/research-solve.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compileSolve } from "../../runtime/research/model.ts";
import { startRuntime } from "../../runtime/server.ts";

const root = process.env.TEST_COMPACT_ROOT;

test("isolated Compact CPU preserves Unicode paths through plan, save and frozen recovery", {
  skip: !root && "requires the pinned Compact bundle in TEST_COMPACT_ROOT",
}, async (t) => {
  assert(root);
  const directory = mkdtempSync(join(tmpdir(), "cpu-合成-𠮷🂡-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const compact = { root, ...compactPin };
  const options = { directory, port: 0, workspaceId: "cpu-unicode", compact };
  const first = startRuntime(options);
  if (!first.server.listening) await once(first.server, "listening");
  await first.close();

  const input = {
    name: "合成 CPU",
    mode: "compact", bits: 32, threads: 1, rounds: 4, audit: false,
    targetIntent: { profile: "policy-lossless-1", audit: "writer-and-index", qualityAudit: false },
  } as const;
  const plan = solvePlan.parse({
    ...input, kind: "solve", board: ["Ac", "9h", "7d", "4s", "2c"],
    ranges: { kind: "explicit", oop: "AA:37.125,QhQd:50.125", ip: "KK,QhJs:40.25,9h9c:30" },
    potBb: 10, stackBb: 30, maxSeconds: 20, targetPctPot: 0,
    streets: [{ oopBetsPct: [25], ipBetsPct: [50], raiseCap: 1, raises: ["2.5x"] }],
  });
  const request = { ...input, frame: compileSolve(plan).frame, ms: 20000, target: 0 };
  const signal = new AbortController().signal;
  const cpu = compactTrial(compact, directory, undefined, undefined, true);
  const jobId = randomUUID();
  let frozen: string;
  try {
    const result = await cpu.research(request, signal);
    assert.equal(result.stage, "planned", result.message);
    z.object({ nodes: z.literal(15), blocked: z.tuple([]) }).parse(result.plan);

    // Stop after the real worker publishes its frozen source, before catalog registration.
    const failed = await cpu.research(request, signal, {
      jobId,
      verify() { throw Error("TEST_PUBLICATION_STOP"); },
    });
    assert.equal(failed.stage, "failed");
    assert.equal(failed.message, "TEST_PUBLICATION_STOP");
    frozen = z.object({ id: z.literal(jobId), frozenSourceSha256: z.string().regex(/^[a-f0-9]{64}$/) })
      .parse(failed.recovery).frozenSourceSha256;
  } finally {
    await cpu.close();
  }

  const reopened = startRuntime(options);
  try {
    if (!reopened.server.listening) await once(reopened.server, "listening");
    const address = reopened.server.address();
    assert(address && typeof address === "object");
    const origin = "http://127.0.0.1:" + address.port;
    const { token } = z.object({ token: z.string() }).parse(
      await (await fetch(origin + "/api/analysis/session")).json(),
    );
    async function post(action: string, id?: string): Promise<unknown> {
      const response = await fetch(origin + "/api/compact", {
        method: "POST", headers: { origin, "x-riverline-session": token, "content-type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      const body: unknown = await response.json();
      assert(response.ok, JSON.stringify(body));
      return body;
    }
    z.tuple([z.object({ id: z.literal(jobId), name: z.literal(input.name),
      frozenSourceSha256: z.literal(frozen), cleanupPending: z.literal(false) })])
      .parse(await post("frozen-sources"));
    const { id } = z.object({ id: z.uuid() }).parse(await post("resume-frozen", jobId));
    const status = z.object({ stage: z.string(), message: z.string().optional(), receipt: z.unknown().optional() });
    const deadline = Date.now() + 30000;
    let result;
    do {
      assert(Date.now() < deadline, "CPU resume timed out");
      await wait(25);
      result = status.parse(await post("status", id));
    } while (result.stage !== "saved" && result.stage !== "failed");
    assert.equal(result.stage, "saved", result.message);
    const receipt = z.object({
      nodes: z.literal(15), frozenSourceSha256: z.literal(frozen),
      manifestSha256: z.string().regex(/^[a-f0-9]{64}$/), sourceQuality: z.object({ rounds: z.literal(4) }),
    }).parse(result.receipt);
    assert.deepEqual(await post("frozen-sources"), []);
    const timing = JSON.parse(readFileSync(join(directory, "research", "last-cpu-timings.json"), "utf8"));
    assert.equal(timing.action, "resume");
    assert.equal(timing.id, id);
    const query = new URLSearchParams({ profile: "solutions", board: "study-" + receipt.manifestSha256,
      player: "0", path: "", values: "1" });
    const response = await fetch(origin + "/api/analysis/offline-turn?" + query);
    assert(response.ok);
    z.object({ study: z.object({ valueStatus: z.literal("ready"),
      evBb: z.tuple([z.number(), z.number()]) }) }).parse(await response.json());
    t.diagnostic(JSON.stringify(receipt));
  } finally {
    await reopened.close();
  }
});
