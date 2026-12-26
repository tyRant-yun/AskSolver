/** Run on a build with Practice wiring. Only a synthetic copy of public W1 is used. */
import { strict as assert } from "node:assert";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { startRuntime } from "../../runtime/server.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import type { HandView } from "../../src/modules/play/domain.ts";
import { practiceTeachingSchema } from "../../src/modules/play/practice-evidence.ts";
const root = process.env.PRACTICE_PAYLOAD,
  archives = process.env.PRACTICE_ARCHIVES;
assert(root && archives, "Both reviewed host and public inputs required");
const dir = mkdtempSync(join(tmpdir(), "b01-host-"));
const catalog = managedStudies(dir),
  archive = join(catalog.library, randomUUID() + ".rls");
let runtime: ReturnType<typeof startRuntime> | undefined;
try {
  const name = "turn",
    source = join(archives, name);
  const studyId: string = JSON.parse(
    readFileSync(join(source, "policy.json"), "utf8"),
  ).manifestSha256;
  copyFileSync(join(source, "policy.rls"), archive);
  const host = {
    python: join(root, "compact", "python", "python.exe"),
    evaluationRoot: join(root, "compact", "solver"),
    compact: true as const,
  };
  const proof = await verifyPolicyImport(host, {
    archive,
    manifestSha256: studyId,
    label: name,
  });
  catalog.publish(archive, proof, name, studyId);
  runtime = startRuntime({
    directory: dir,
    workspaceId: "local",
    port: 0,
    compact: { root, ...compactPin },
  });
  await once(runtime.server, "listening");
  const addr = runtime.server.address();
  assert(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port;
  const session = await (await fetch(base + "/api/analysis/session")).json();
  const send = (path: string, message?: unknown) =>
    fetch(base + path, {
      method: message === undefined ? "GET" : "POST",
      headers: {
        "X-Riverline-Session": session.token,
        "Content-Type": "application/json",
        Origin: base,
      },
      ...(message === undefined ? {} : { body: JSON.stringify(message) }),
    });
  const call = async <T = HandView,>(
    tool: string,
    input: Record<string, unknown>,
  ) => {
    const r = await (
      await send("/api/analysis/call", {
        tool,
        input: {
          ...input,
          workspaceId: "local",
          expectedRevision: runtime!.service.state.revision,
          requestId: randomUUID(),
        },
      })
    ).json();
    assert(r.ok, JSON.stringify(r));
    return r.data as T;
  };
  const lookup =
    "/api/analysis/offline-turn?profile=solutions&board=study-" +
    studyId +
    "&player=0";
  const before = await send(lookup);
  assert.equal(before.status, 200);
  assert((await before.text()).includes(studyId));
  const h = await call("game_practice_start", {
    hero: 0,
    heroCombo: "7h7d",
    source: { kind: "study", studyId },
    seed: "w1-turn",
  });
  assert.deepEqual(h.practice?.sizesCbb, [66, 150]);
  for (const path of [
    lookup,
    lookup + "&values=1",
    "/api/analysis/offline-turn/equity",
    "/api/analysis/reference/session",
    "/api/analysis/policy-evaluation",
    "/api/analysis/resident-flop",
    "/api/compact",
    "/api/research",
    "/api/research/agent",
    "/api/research/tutor",
    "/api/research/notebook",
  ]) {
    const r = await send(
      path,
      path.startsWith(lookup) || path.endsWith("/session") ? undefined : {},
    );
    assert.equal(r.status, 403, path);
    const body = await r.json();
    assert.equal(body.code, "INFORMATION_RESTRICTED", path);
    assert(!JSON.stringify(body).includes(studyId));
  }
  const service = runtime.service;
  const teach = () =>
    service.executeAsync("game_practice_teaching", {
      workspaceId: service.state.workspaceId,
      handId: h.id,
      decision: 0,
    });
  let a = await teach();
  assert(!a.ok && a.code === "INFORMATION_RESTRICTED");
  let next = h;
  for (let i = 0; !next.complete && i < 10; i++) {
    const move = next.legal.find(
      (b) => b.kind === "call" || b.kind === "check",
    );
    assert(move);
    next = await call("game_act", {
      handId: h.id,
      handRevision: next.revision,
      kind: move.kind,
    });
  }
  assert(next.complete);
  a = await teach();
  assert(a.ok, JSON.stringify(a));
  const evidence = practiceTeachingSchema.parse(a.data);
  assert.equal(evidence.combo, "7d7h");
  assert.equal(evidence.coverage, "exact");
  assert.deepEqual(evidence.board, ["Jh", "9d", "2d", "3c"]);
  const after = await send(lookup);
  assert.equal(after.status, 200);
  assert((await after.text()).includes(studyId));
  console.log(
    JSON.stringify({
      blocked: 11,
      readBefore: true,
      readAfter: true,
      teaching: evidence,
    }),
  );
} finally {
  await runtime?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
