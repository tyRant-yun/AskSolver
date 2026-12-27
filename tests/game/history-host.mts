import { strict as assert } from "node:assert";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { startRuntime } from "../../runtime/server.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { stars, gg, manual } from "./history-fixtures.ts";
import {
  parseFinishedHand,
  manualHand,
} from "../../src/modules/play/history-text.ts";
import type {
  HistoryItem,
  HistorySeed,
} from "../../src/modules/play/history-record.ts";
import { practiceTeachingSchema } from "../../src/modules/play/practice-evidence.ts";

import {
  practiceFromHistory,
  studyFromHistory,
} from "../../src/modules/play/history-study.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { storageIntentForMode } from "../../contracts/solver/storage-target.ts";
import { preparePractice } from "../../src/modules/play/practice-draft.ts";
import { parseRange } from "../../src/modules/analysis/range-text.ts";
const root = process.env.PRACTICE_PAYLOAD;
assert(root);
const dir = mkdtempSync(join(tmpdir(), "b02-history-"));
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
  const record = parseFinishedHand(stars);
  const save = (record: HistoryItem["record"]) =>
    call<HistoryItem>("game_history_save", {
      record,
      confirmation: "finished-off-table/1",
    });
  const first = await save(record);
  assert.equal(first.record.hero, 0);
  assert.equal((await save(manualHand(manual))).id, first.id);
  assert.equal((await call<{ total: number }>("game_history_list")).total, 1);
  const other = await save(parseFinishedHand(gg));
  await runtime!.close();
  ({ call, send } = await boot());
  assert.deepEqual(await call("game_history_get", { id: first.id }), first);
  const target = { id: other.id, decision: 8 };
  const evidence = practiceTeachingSchema.parse(
    await call("game_history_teaching", target),
  );
  assert(
    !/Kc|Ks|Jh|8h|Hero|BTNPlayer|awards|netCbb|RC100000001/.test(
      JSON.stringify(evidence),
    ),
  );
  assert.equal(evidence.combo, "AhAd");
  assert.equal(evidence.actual.toCbb, 3700);
  assert.equal(evidence.actual.contestablePotCbb, 1000);
  assert.equal(evidence.actual.callCbb, 350);
  assert.equal(evidence.verdict, "unrated");
  assert.equal(evidence.lossBb, null);
  const source = { kind: "practice", handId: other.id, decision: 8 };
  const resp = await (
    await send("/api/research/agent", { action: "source-read", source })
  ).json();
  assert(resp.ok, JSON.stringify(resp).slice(0, 250));
  assert.deepEqual(resp.data.packet.review, evidence);
  await call(
    "game_history_teaching",
    { id: other.id, decision: 7 },
    "INFORMATION_RESTRICTED",
  );
  const start = performance.now();
  const draft = await call<HistorySeed>("game_history_draft", target);
  const elapsedMs = performance.now() - start;
  const converted = studyFromHistory(draft);
  assert(converted.studioDraft);
  assert.equal(converted.studioDraft.model, "compressed");
  const gFrame = compactFrame(converted.studioDraft);
  assert(gFrame.includes("1/-/5385/jam/-"));
  assert.equal(converted.studioDraft.stack, "37");
  assert.equal(converted.studioDraft.pot, "6.5");
  assert.equal(
    converted.studioDraft.treeText,
    "过牌 > 下注至 3.5\n过牌 > 下注至 3.5 > 全下",
  );
  const replay = preparePractice(practiceFromHistory(draft), "ranges");
  assert(replay.source.kind === "ranges");
  const ranges = replay.source.ranges;
  for (const side of [0, 1]) {
    const parsed = parseRange(
      side === 0 ? converted.studioDraft.oop : converted.studioDraft.ip,
    );
    assert.equal(Object.keys(parsed).length, 1176);
    for (const [combo, w] of Object.entries(draft.ranges[side])) {
      assert(Math.abs(parsed[combo] / 10000 - w) < 1e-12);
      assert(Math.abs(ranges[side][combo] - w) < 1e-12);
    }
  }
  assert.equal(draft.potCbb, 650);
  assert.deepEqual(draft.stacksCbb, [3700, 9700]);
  assert.deepEqual(draft.board, ["Tc", "4s", "7d"]);
  assert.deepEqual(
    draft.ranges[0]["AdAh"] !== undefined ||
      draft.ranges[0]["AhAd"] !== undefined,
    true,
  );
  const second = await call<HistorySeed>("game_history_draft", {
    id: first.id,
    decision: 9,
  });
  assert.equal(
    studyFromHistory(second).studioDraft!.treeText,
    "过牌 > 下注至 12",
  );
  const same = studyFromHistory(second).studioDraft!;
  assert.equal(same.model, "compressed");
  const frame = compactFrame(same);
  assert(frame.includes("0/-/10000/-/-"));
  const input = {
    action: "plan",
    frame,
    mode: "compact",
    bits: 32,
    threads: 1,
    rounds: 10,
    ms: 250,
    target: 0.1,
    name: same.name,
    audit: false,
    targetIntent: storageIntentForMode("policy"),
  };
  let preflight = await (await send("/api/compact", input)).json();
  for (
    let i = 0;
    i < 200 && !["failed", "planned"].includes(preflight.stage);
    i++
  ) {
    await new Promise((r) => setTimeout(r, 25));
    preflight = await (
      await send("/api/compact", {
        action: "status",
        owner: "desktop",
        id: preflight.id,
      })
    ).json();
  }
  assert.equal(
    preflight.stage,
    "planned",
    JSON.stringify(preflight).slice(0, 500),
  );
  assert.deepEqual(preflight.plan.blocked, []);
  assert.equal(second.potCbb, 1200);
  assert.equal(second.assumption, "public-prefix");
  const masked = await save({
    ...other.record,
    cards: other.record.cards.map((c, i) => (i === 1 ? c : null)),
    board: ["Tc", "4s", "7d", "Qh", "2d"],
  });
  const alt = await call<HistorySeed>("game_history_draft", {
    id: masked.id,
    decision: 8,
  });
  assert.deepEqual(
    alt.ranges,
    draft.ranges,
    "later board and opponent hand cannot leak into hypotheses",
  );
  const mod = await call<HistorySeed>("game_history_draft", {
    id: other.id,
    decision: 6,
  });
  assert.deepEqual(
    mod.ranges,
    draft.ranges,
    "current street choices do not retrospectively alter the street's initial ranges",
  );
  await call(
    "game_history_save",
    { record: { ...record, raw: stars }, confirmation: "finished-off-table/1" },
    "VALIDATION_ERROR",
  );
  await call(
    "game_history_save",
    {
      record: { ...record, potCbb: 2000 },
      confirmation: "finished-off-table/1",
    },
    "VALIDATION_ERROR",
  );
  const q = await call<{ id: string }>("game_drill_start", { mode: "mixed" });
  for (const tool of [
    "game_history_teaching",
    "game_history_draft",
    "game_history_get",
    "game_history_list",
  ]) {
    await call(
      tool,
      tool.endsWith("_list")
        ? {}
        : tool.endsWith("_get")
          ? { id: first.id }
          : target,
      "INFORMATION_RESTRICTED",
    );
  }
  await call("game_drill_cancel", { id: q.id });
  assert.equal(
    (await call<{ overall: { observed: number } }>("game_practice_profile"))
      .overall.observed,
    0,
  );
  console.log(
    JSON.stringify({
      evidence,
      agentPacket: resp.data.packet,
      reference: resp.data.receipt,
      elapsedMs,
      preflight: {
        stage: preflight.stage,
        blocked: preflight.plan.blocked,
        nodes: preflight.plan.nodes,
        frame: frame.split("\n").at(-2),
      },
      draft: {
        ...draft,
        ranges: draft.ranges.map((r) => Object.keys(r).length),
      },
      later: {
        ...second,
        ranges: second.ranges.map((r) => Object.keys(r).length),
      },
      persisted: true,
      isolated: true,
    }),
  );
} finally {
  await runtime?.close();
  rmSync(dir, { recursive: true, force: true });
}
