import test from "node:test";
import assert from "node:assert/strict";
import { ArchiveWork } from "../../src/modules/analysis/archive-work.ts";
import {
  prepareArchive,
  requestedCombos,
  checkedCombo,
  checkParts,
  type Check,
} from "../../src/modules/analysis/archive-readiness.ts";
import {
  readNodeMetric,
  verifiedPreviousValues,
  completePolicyEquity,
  metricRequestKey,
} from "../../src/modules/analysis/archive-query.ts";
import { checkBreakdown } from "../../src/modules/analysis/archive-breakdown.ts";
import { askAgent } from "../../src/modules/analysis/agent-client.ts";
import { restore, savedTurns } from "../../src/modules/analysis/agent-history.ts";
import {
  actualPresentation,
  canTakeOverPresentation,
  loadedHarnessIdentity,
  matchesPresentation,
  matchesProofFocus,
} from "../../src/modules/analysis/presentation.ts";
import { groupReadings, legalGroupCounts } from "../../src/modules/analysis/archive-groups.ts";
import {
  breakdown,
  contributions,
  hands,
  position,
  readPosition,
  targetPath,
} from "../fixtures/archive-readiness.ts";

test("manual takeover of a matched strategy never proves cold EV or authorizes a different source", () => {
  const strategy = position();
  const identity = loadedHarnessIdentity(position(true, 0, "values"))!;
  const command = {
    id: crypto.randomUUID(),
    study: strategy.key,
    seat: 0 as const,
    initialPath: targetPath,
    panel: "ev" as const,
    combo: hands[0],
    proofTarget: { identity, panel: "ev" as const, combo: hands[0] },
  };
  assert.equal(canTakeOverPresentation(strategy, command), true);
  assert.equal(matchesPresentation(strategy, command), false);
  for (const other of [
    position(true, 1),
    position(false),
    { ...strategy, publicBoard: ["Jh", "9d", "2d", "2h"] },
    { ...strategy, study: { ...strategy.study, contextId: "a".repeat(64), path: [1, 0, "2c"] } },
  ])
    assert.ok(!canTakeOverPresentation(other, command));
});

const signal = new AbortController().signal;
const original = {
  studyId: position().identity,
  path: position().study.path,
  seat: 0 as const,
  panel: "ev" as const,
  combo: hands[0],
  hand: "T8s",
};
test("a detached answer remains readable but a pending plan is released with no action", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, options?: RequestInit) => {
    if (input === "/api/analysis/session") return Response.json({ token: "" });
    assert.equal(input, "/api/research/agent");
    const request = JSON.parse(String(options?.body));
    calls.push(request.action ?? "ask");
    if (request.action === "reject") return Response.json({ ok: true, data: null });
    const proposal = {
      id: crypto.randomUUID(),
      kind: "lock",
      description: "ignored",
      plan: {},
      cost: {},
      decoded: false,
      expires: Date.now() + 30000,
    };
    const events = [
      { type: "draft", turn: request.turn, seq: 1, text: "late draft" },
      { type: "done", result: { answer: "original answer", context: "original context", proposal } },
    ];
    return new Response(events.map((e) => JSON.stringify(e) + "\n").join(""), {
      headers: { "content-type": "application/x-ndjson" },
    });
  });
  const config = {
    provider: "compatible" as const,
    model: "fixture",
    key: "",
    endpoint: "http://127.0.0.1:1/chat/completions",
  };
  const done = await askAgent(
    { question: "what if?", config, focus: original, history: [] },
    signal,
    () => {},
    { current: () => original, detached: () => true, show: async () => assert.fail("late display") },
    undefined,
    () => assert.fail("late draft"),
  );
  assert.equal(done.answer, "original answer");
  assert.equal(done.proposal, undefined);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["ask", "reject"]);
});
test("notebook v1 restoration separates the asked hand and shown group, and a group proof rejects extra filters", () => {
  const { studyId, path, seat } = original;
  const shown = { studyId, path, seat, panel: "composition" as const };
  const context = "提问时 " + JSON.stringify(original) + "\n最后定位 " + JSON.stringify(shown);
  const [record] = savedTurns([
    {
      id: 1,
      question: "groups",
      source: "",
      snapshot: "",
      location: "",
      steps: [],
      outcome: { answer: "group answer", context },
    },
  ]);
  assert.ok(!("startedFocus" in record));
  assert.deepEqual(restore(record, 2).startedFocus, original);
  assert.deepEqual(restore(record, 2).displayedFocus, shown);
  assert.equal(restore({ ...record, context: "最后定位 {" }, 3).displayedFocus, undefined);
  const manual = {
    study: position().key,
    id: crypto.randomUUID(),
    initialPath: targetPath,
    expectedPath: original.path,
    panel: shown.panel,
  };
  assert.equal(matchesPresentation(position(), manual), true);
  assert.equal(matchesPresentation(position(), { ...manual, expectedPath: [0, 0, "3d"] }), false);
  const identity = loadedHarnessIdentity(position())!;
  const target = { identity, panel: shown.panel };
  for (const selection of [{ hand: original.hand }, { combo: original.combo }]) {
    assert.equal(matchesProofFocus({ ...shown, ...selection }, target), false);
    assert.equal(actualPresentation(target, identity, { panel: shown.panel, ...selection }), undefined);
  }
});
function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}
test("coalesced subscribers release separately; only final departure cancels; a late reply cannot refill a reset cache", async () => {
  const work = new ArchiveWork(),
    first = new AbortController(),
    other = new AbortController();
  const started = gate(),
    end = gate();
  let calls = 0,
    producer: AbortSignal | undefined;
  const load = async (s: AbortSignal) => {
    calls++;
    producer = s;
    started.release();
    await end.wait;
    return 10;
  };
  const a = work.read("one", first.signal, load),
    b = work.read("one", other.signal, load);
  await started.wait;
  first.abort();
  await assert.rejects(a, { name: "AbortError" });
  assert.equal(producer!.aborted, false);
  end.release();
  assert.equal(await b, 10);
  assert.equal(calls, 1);
  const delay = gate(),
    controller = new AbortController();
  const read = work.read("two", controller.signal, async (s) => {
    producer = s;
    await delay.wait;
    return 20;
  });
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(read, { name: "AbortError" });
  assert.equal(producer!.aborted, true);
  work.clear();
  delay.release();
  assert.equal(await work.read("three", signal, async () => 30), 30);
  assert.equal(work.peek("one"), undefined);
  assert.equal(work.peek("two"), undefined);
});
test("serialize heavy work, prioritize visible items, let independent EQ pass, never cache timeouts", async () => {
  const work = new ArchiveWork(),
    hold = gate(),
    start = gate(),
    order: string[] = [];
  const run = work.read("bank", signal, async () => {
    start.release();
    await hold.wait;
    return 1;
  });
  await start.wait;
  const idle = work.read("idle", signal, async () => order.push("idle"), false);
  const foreground = work.read("active", signal, async () => order.push("active"));
  await work.read("eq", signal, async () => order.push("eq"), true, true, "equity");
  assert.deepEqual(order, ["eq"]);
  hold.release();
  await Promise.all([run, idle, foreground]);
  assert.deepEqual(order, ["eq", "active", "idle"]);
  await assert.rejects(
    work.read("retry", signal, async () => {
      throw Error("timeout");
    }),
  );
  assert.equal(await work.read("retry", signal, async () => 0), 0);
});
test("physical cards, scope, reader, strategy, lock, denominator and metric version protect reusable values", () => {
  const base = position(),
    ready = position(true, 0, "values");
  assert.ok(verifiedPreviousValues(base, ready));
  const key = metricRequestKey(base, "solutions", "values");
  for (const alt of [
    position(false),
    position(true, 1),
    { ...base, identity: "b".repeat(64) },
    { ...base, publicBoard: ["Jh", "9d", "2d", "3c"] },
    ...[
      { readerRevision: "new" },
      { path: [0, 0, "3c"] },
      { absoluteReach: 0.3 },
      { mode: "response" as const },
      { nodeLock: { mode: "equilibrium" } as NonNullable<typeof base.study.nodeLock> },
      { provenance: { ...base.study.provenance, policySha256: "d".repeat(64) } },
    ].map((p) => ({ ...base, study: { ...base.study, ...p } })),
  ]) {
    assert.notEqual(metricRequestKey(alt, "solutions", "values"), key);
    assert.equal(verifiedPreviousValues(alt, ready), undefined);
  }
  assert.notEqual(metricRequestKey(base, null, "values"), key);
  assert.notEqual(metricRequestKey(base, "solutions", "equity"), key);
  ready.study.evaluation!.evaluatorSha256 = "";
  assert.equal(verifiedPreviousValues(base, ready), undefined);
});
test("positive joint weights, finite rows, valid frequencies and action accounting gate group and combo readings", () => {
  const full = position(true, 0, "values"),
    rows = full.rows!;
  assert.equal(checkedCombo(full, "8sTs").evBb, 0);
  assert.throws(() => checkedCombo(full, "Jh2c"));
  assert.throws(() => checkedCombo(position(true, 1, "values"), hands[0]));
  assert.equal(completePolicyEquity({ rows: [] }), false);
  const groups = () => groupReadings(rows, full.publicBoard, 2);
  const legal = legalGroupCounts(full.publicBoard);
  assert.equal(
    [...legal.values()].reduce((n, count) => n + count, 0),
    (48 * 47) / 2,
  );
  assert.ok(groups().every((g) => g.count <= legal.get(g.key)!));
  assert.ok(groups().some((g) => g.direct && g.eq === 0 && g.ev === 0));
  rows[2].equity = null;
  assert.ok(groups().some((g) => g.eq === null));
  assert.equal(completePolicyEquity(full), false);
  rows[0].actionEvBb![0] = 0.5;
  assert.throws(() => checkedCombo(full, hands[0]));
  rows[0].allocation = [1, 1];
  assert.equal(groups().length, 0);
  assert.deepEqual(requestedCombos("8♠T♠ 7h5c"), ["8sTs", "5c7h"]);
  for (const bad of ["", "AK", "AsAs", "AsKs KsAs", "zz7c7s"]) assert.equal(requestedCombos(bad), undefined);
});
test("reject incomplete or incompatible terminal rows and action contributions", () => {
  const full = position(true, 0, "values");
  assert.ok(checkBreakdown(full, breakdown()));
  for (const mutate of [
    (b: ReturnType<typeof breakdown>) => b.rows.pop(),
    (b: ReturnType<typeof breakdown>) => b.rows[0].probabilities.fill(0),
    (b: ReturnType<typeof breakdown>) => b.rows[1].contributions.fill(NaN),
    (b: ReturnType<typeof breakdown>) => (b.rows[0].reach = 0),
  ]) {
    const b = breakdown();
    mutate(b);
    assert.throws(() => checkBreakdown(full, b));
  }
  assert.ok(checkParts(full, hands[0], contributions()));
  assert.throws(() => checkParts(full, hands[0], { ...contributions(), physicalPath: [] }));
  assert.throws(() =>
    checkParts(full, hands[0], { ...contributions(), parts: [{ ...contributions().parts[0], ev: 1 }] }),
  );
});
test("prepare exact cold archive, retry a failed request, share with visible reader, and invalidate after eviction", async (t) => {
  const work = new ArchiveWork(),
    checks = new Map<string, Check>(),
    calls: string[] = [];
  let fail = true;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const q = new URL(url, "http://test").searchParams;
    if (q.has("values")) {
      assert.equal(q.get("path"), targetPath);
      calls.push(q.get("player")!);
      if (fail) {
        fail = false;
        return Response.json({ code: "POLICY_VALUE_TIMEOUT" }, { status: 408 });
      }
    }
    return Response.json(readPosition(q));
  });
  const prepare = () =>
    prepareArchive(
      work,
      position(),
      hands.slice(0, 2),
      signal,
      (key, c) => checks.set(key, c),
      async () => contributions(),
    );
  await assert.rejects(prepare(), /POLICY_VALUE_TIMEOUT/);
  assert.equal(checks.get("oop")?.state, "failed");
  assert.ok(!checks.has("parts"));
  const valid = await prepare();
  assert.ok(valid?.());
  assert.equal(checks.size, 9);
  assert.ok([...checks.values()].every((c) => c.state === "verified"));
  assert.equal((await readNodeMetric(work, position(), "solutions", signal, "values")).rows![0].equity, 0);
  assert.deepEqual(calls, ["0", "0", "1"]);
  for (let i = 0; i < 24; i++) await work.read(String(i), signal, async () => i);
  assert.equal(valid?.(), false);
});
test("a stale projection is rejected and evicted so a retry can re-read the current strategy", async (t) => {
  const work = new ArchiveWork();
  const base = position(),
    old = position(true, 0, "values");
  old.rows![0].allocation = [0, 1];
  const key = metricRequestKey(base, "solutions", "values");
  await work.read(key, signal, async () => old);
  await assert.rejects(readNodeMetric(work, base, "solutions", signal, "values"), /strategy mismatch/);
  assert.equal(work.peek(key), undefined);
  t.mock.method(globalThis, "fetch", async () => Response.json(position(true, 0, "values")));
  assert.deepEqual(
    (await readNodeMetric(work, base, "solutions", signal, "values")).rows![0].allocation,
    [1, 0],
  );
});

test("archive replaced during attribution cannot certify the previous reader", async (t) => {
  let replaced = false;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const data = readPosition(new URL(url, "http://test").searchParams);
    if (replaced && "study" in data) data.study.readerRevision = "new";
    return Response.json(data);
  });
  await assert.rejects(
    prepareArchive(
      new ArchiveWork(),
      position(),
      [hands[0]],
      signal,
      () => {},
      async () => {
        replaced = true;
        return contributions();
      },
    ),
    /ARCHIVE_READINESS_MISMATCH/,
  );
});

test("swapped archive, missing combination, unsupported report and incomplete independent equity never satisfy the checklist", async (t) => {
  let mode = "wrong";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const q = new URL(url, "http://test").searchParams;
    const data = readPosition(q);
    if ("study" in data) {
      if (mode === "wrong" && !q.get("path")) data.study.readerRevision = "replaced";
      if (mode === "unsupported") data.study.reportCapabilities!.contributions = false;
      if (mode === "partial" && q.get("player") === "1") data.rows![0].equity = null;
    }
    return Response.json(data);
  });
  for (mode of ["wrong", "missing", "partial", "unsupported"]) {
    const checks = new Map<string, Check>();
    const source = position();
    if (mode === "unsupported") source.study.reportCapabilities!.contributions = false;
    const run = prepareArchive(
      new ArchiveWork(),
      source,
      [mode === "missing" ? "9d9s" : hands[0]],
      signal,
      (key, c) => checks.set(key, c),
      async () => contributions(),
    );
    if (mode === "unsupported") {
      assert.equal(await run, undefined);
      assert.equal(checks.get("parts")?.state, "unsupported");
    } else {
      await assert.rejects(run);
      assert.equal(
        checks.get(mode === "wrong" ? "root" : mode === "missing" ? "combo-0" : "ip")?.state,
        "failed",
      );
    }
  }
});
