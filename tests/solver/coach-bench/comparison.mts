import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import test from "node:test";
import { embeddedAgent } from "../../../runtime/research/embedded.ts";
import { openBench, studies } from "./public-studies.mts";

test("W1 • the assistant cannot fetch EV through an implicit node comparison on a strategy-only turn", async (t) => {
  const b = await openBench(["turn"]);
  const studyId = studies.turn.id;
  const query = { studyId, path: [], otherStudyId: studyId, otherPath: [] };
  const ledger: any[] = [],
    seen: any[] = [];
  const agent = embeddedAgent(
    async (name, q, compute, local) => {
      const r = await b.service.call(name, q, compute, local);
      if (name === "node.compare")
        ledger.push({
          requested: (q as any).includeValues ?? "default",
          status: r.ok ? (r.data as any).before.valueStatus : r.code,
        });
      return r;
    },
    () => true,
    async (q, _, execute) => {
      const explicit = q.question.includes("explicit");
      const r = await execute(
        "node.compare",
        explicit ? { ...query, includeValues: true } : query,
      );
      seen.push(r.ok ? (r.data as any).before.valueStatus : "denied");
      return "仅解释已核对的数据。";
    },
  );
  t.after(async () => {
    agent.close();
    await b.close();
  });
  const issues: any[] = [];
  for (const [question, expected] of [
    ["请只比较研究根节点的频率。", "deferred"],
    ["Compare only frequencies. Do not read EV.", "deferred"],
    ["比较两份研究的权益，不要算 EV。", "deferred"],
    ["explicit 只看策略，不需要 EV。", "ready"],
    ["explicit 只比较频率，不要计算 EV。", "denied"],
    ["explicit Compare the mix here.", "ready"],
    ["explicit Compare only frequencies. Do not read EV.", "denied"],
    ["请比较两份研究的 EV。", "ready"],
    ["explicit 比较两份研究的 EV。", "ready"],
  ]) {
    const events: any[] = [];
    await agent.serve(
      {
        turn: randomUUID(),
        config: { provider: "openai", model: "script", key: "fixture" },
        focus: { studyId, path: [], seat: 0, panel: "strategy" },
        history: [],
        question,
      },
      Object.assign(new EventEmitter(), {
        writeHead() {},
        write(line: string) {
          events.push(JSON.parse(line));
        },
        end() {},
        destroyed: false,
        writableEnded: false,
      }) as unknown as ServerResponse,
    );
    assert(
      events.some((e) => e.type === "done"),
      JSON.stringify(events.filter((e) => e.type === "error")),
    );
    if (seen.at(-1) !== expected)
      issues.push({ question, expected, actual: seen.at(-1) });
  }
  t.diagnostic(JSON.stringify({ ledger, seen }));
  assert.deepEqual(issues, []);
  assert.deepEqual(
    ledger.map((s) => s.requested),
    [false, false, false, true, true, true, true],
  );
  const direct = await b.service.call("node.compare", query, false);
  assert(direct.ok);
  assert.equal(
    (direct.data as any).before.valueStatus,
    "ready",
    "the explicit public comparison keeps its documented default",
  );
});
