import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { lockPlan, type ResearchReply } from "../../contracts/research.ts";
import { callResearch, researchTools } from "../../runtime/agent/client.ts";
import { configureGoResearch } from "../../runtime/go-research.ts";
import { researchConnectionPath } from "../../runtime/research/connection-path.ts";
import { openBench, studies } from "./coach-bench/public-studies.mts";

const report = process.argv[2];
assert(report && !existsSync(report), "provide an unused JSON output file");
assert.equal(process.platform, "win32");
assert(
  !process.env.ASKSOLVER_RESEARCH_FILE && !process.env.RIVERLINE_RESEARCH_FILE,
);
const dir = mkdtempSync(join(tmpdir(), "public-pipe-"));
const attach = configureGoResearch({ directory: dir, product: true });
const file = researchConnectionPath();
assert.equal(file, join(dir, "research-v1.json"));
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
const plan = lockPlan.parse({
  studyId: studies.river.id,
  root: [],
  path: [1],
  mode: "equilibrium",
  rounds: 2,
  rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
});
const preview = z.object({
  plan: lockPlan,
  previewId: z.string().regex(/^[0-9a-f]{64}$/),
  intentId: z.uuid(),
});
const job = z.object({
  jobId: z.uuid(),
  status: z.string(),
  result: z
    .object({
      studyId: z.string(),
      archiveBytes: z.number().positive(),
      rounds: z.number().optional(),
    })
    .optional(),
});
function ok(r: ResearchReply) {
  if (!r.ok) throw Error("Unexpected research error: " + r.code);
  return r.data;
}
function denied(r: ResearchReply, expected: string) {
  assert(!r.ok);
  assert.equal(r.code, expected);
  return r.code;
}
const bench = await openBench(["river"]);
const { access, call } = bench.service;
const closePipe = await attach(bench.service);
try {
  const blocked: string[] = [];
  assert.equal(access.set(undefined).scope, "off");
  assert.equal(existsSync(file), false);
  blocked.push(
    denied(await callResearch("study.list", {}), "AUTH_UNAVAILABLE"),
  );
  assert.equal(access.set("read").scope, "read");
  assert(!(await researchTools()).some((t) => t.name === "constraint.preview"));
  blocked.push(
    denied(await callResearch("constraint.preview", plan), "FORBIDDEN"),
  );
  const node = z.object({
    potBb: z.number(),
    actor: z.number(),
    actions: z.string().array(),
    board: z.string().array(),
  });
  const orig = node.parse(
    ok(
      await callResearch("node.inspect", {
        studyId: plan.studyId,
        path: plan.path,
      }),
    ),
  );
  assert.equal(orig.potBb, 2.66);
  assert.equal(orig.actor, 1);
  assert.ok(orig.actions.includes("fold") && orig.actions.includes("call"));
  const root = node.parse(
    ok(await callResearch("node.inspect", { studyId: plan.studyId, path: [] })),
  );
  assert.equal(root.actions[1], "bet-to:66");
  access.set("compute");
  assert((await researchTools()).some((t) => t.name === "constraint.preview"));
  const desktop = preview.parse(
    ok(await call("constraint.preview", plan, true)),
  );
  blocked.push(
    denied(await callResearch("experiment.submit", desktop), "STALE_PREVIEW"),
  );
  const stale = preview.parse(
    ok(await callResearch("constraint.preview", plan)),
  );
  access.set("read");
  blocked.push(
    denied(await callResearch("experiment.submit", stale), "FORBIDDEN"),
  );
  access.set("compute");
  blocked.push(
    denied(await callResearch("experiment.submit", stale), "STALE_PREVIEW"),
  );
  const rotated = preview.parse(
    ok(await callResearch("constraint.preview", plan)),
  );
  access.set("compute");
  blocked.push(
    denied(await callResearch("experiment.submit", rotated), "STALE_PREVIEW"),
  );
  const live = preview.parse(
    ok(await callResearch("constraint.preview", plan)),
  );
  assert.deepEqual(live.plan, plan);
  const ids = () =>
    callResearch("job.list", {}).then((r) =>
      z.array(z.object({ jobId: z.uuid() })).parse(ok(r)),
    );
  assert.equal((await ids()).length, 0);
  const submit = async () =>
    job.parse(ok(await callResearch("experiment.submit", live)));
  const [a, b] = await Promise.all([submit(), submit()]);
  assert.equal(a.jobId, b.jobId);
  let finalJob = a;
  for (
    let i = 0;
    i < 240 && ["running", "queued"].includes(finalJob.status);
    i++
  ) {
    await delay(100);
    finalJob = job.parse(ok(await callResearch("job.get", { jobId: a.jobId })));
  }
  assert.equal(finalJob.status, "succeeded");
  assert.ok(finalJob.result);
  assert.equal((await submit()).jobId, a.jobId);
  assert.equal((await ids()).length, 1);
  const id = finalJob.result.studyId;
  assert.notEqual(id, plan.studyId);
  const reopened = node
    .extend({ ev: z.number().array().length(2) })
    .parse(
      ok(
        await callResearch("node.inspect", {
          studyId: id,
          path: [],
          includeValues: true,
        }),
      ),
    );
  assert.deepEqual(reopened.board, root.board);
  assert.deepEqual(reopened.actions, root.actions);
  const comparison = z
    .object({ delta: z.object({ ev: z.number().array().length(2) }) })
    .parse(
      ok(
        await callResearch("node.compare", {
          studyId: plan.studyId,
          path: [],
          otherStudyId: id,
          otherPath: [],
          requireRelation: "direct-derivation",
        }),
      ),
    );
  access.set("off");
  assert.equal(existsSync(file), false);
  const evidence = {
    gate: "coach-permission/1",
    commit: git("rev-parse", "HEAD"),
    dirty: !!git("status", "--porcelain"),
    node: process.version,
    transport: "isolated Windows DesktopV1 named pipe",
    plan,
    orig,
    blocked,
    independentSubmissions: 1,
    sameJobOnThreeAttempts: true,
    archive: finalJob.result,
    training: "2 lightweight CPU rounds",
    convergence: "not claimed",
    reopened,
    comparison,
    scopeAtClose: "off",
    paidRequests: 0,
  };
  writeFileSync(report, JSON.stringify(evidence, null, 2) + "\n", {
    flag: "wx",
  });
  console.log(
    "off/read/compute/revocation, 3 calls -> 1 job, stored bytes",
    finalJob.result.archiveBytes,
    "reopened EV",
    reopened.ev,
  );
} finally {
  await closePipe();
  await bench.close();
  delete process.env.ASKSOLVER_RESEARCH_FILE;
  rmSync(dir, { recursive: true, force: true });
}
