import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startRuntime } from "../../runtime/server.ts";
import { allCombos } from "../../src/modules/study/domain.ts";
import type { Reply } from "../../src/modules/analysis/domain.ts";
import {
  displayChanceReportRow,
  chanceReportMean,
  type ChanceReportRow,
} from "../../src/modules/analysis/chance-report.ts";
import {
  actionLabel,
  nodeActionSizeContext,
} from "../../src/modules/analysis/action-label.ts";

test("R1: cached report and node use the same BB100/200 amounts; probability and EQ stay unchanged", () => {
  const row: ChanceReportRow = {
    card: "2d",
    probability: 1,
    status: "已查询",
    ev0: 2,
    ev1: -0.5,
    eq0: 0.75,
    eq1: 0.25,
    actions: [{ action: "Bet(100)", frequency: 0.4 }],
    sizeContext: { potBb: 2, investedBb: [0, 0], actor: 0 },
  };
  for (const blind of [100, 200]) {
    const display = displayChanceReportRow(row, "native-turn-paged/4", blind);
    assert.equal(display.ev0, 200 / blind);
    assert.equal(chanceReportMean([display], 1, "ev0"), 200 / blind);
    assert.equal(display.eq0, row.eq0);
    assert.equal(display.probability, row.probability);
    assert.equal(
      display.actions[0].label,
      actionLabel(
        "Bet(100)",
        nodeActionSizeContext("native-turn-paged/4", row.sizeContext!, blind),
      ),
    );
    assert.match(display.actions[0].label, blind === 100 ? /1 bb/ : /0.5 bb/);
  }
  assert.equal(
    row.ev0,
    2,
    "changing display BB never overwrites native cache values",
  );
});

test("R3 MCP: save and load seven full-range presets with small summary replies", async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-preset-repair-"));
  const runtime = startRuntime({ directory, workspaceId: "local", port: 0 });
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  assert(address && typeof address !== "string");
  const client = new Client({ name: "preset-repair", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve("scripts/mcp.mjs")],
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          (v): v is [string, string] => v[1] !== undefined,
        ),
      ),
      RIVERLINE_RUNTIME: `http://127.0.0.1:${address.port}`,
    },
    stderr: "pipe",
  });
  async function call<T>(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<T> {
    const output = await client.callTool({
      name,
      arguments: {
        workspaceId: "local",
        expectedRevision: runtime.service.state.revision,
        requestId: crypto.randomUUID(),
        ...args,
      },
    });
    const reply = output.structuredContent as Reply;
    assert(reply.ok, JSON.stringify(reply));
    return reply.data as T;
  }
  try {
    await client.connect(transport);
    const weights = Object.fromEntries(allCombos.map((c) => [c, 10000]));
    for (let i = 1; i <= 7; i++) {
      const saved = await call<{ name: string; combos: number }>(
        "real_range_preset_save",
        { name: `宽范围${i}`, weights },
      );
      assert.equal(saved.combos, 1326);
      assert(!("weights" in saved));
    }
    const list =
      await call<{ name: string; combos: number }[]>("real_range_presets");
    assert.equal(list.length, 7);
    assert(Buffer.byteLength(JSON.stringify(list)) < 1500);
    for (const entry of list) {
      const loaded = await call<{ weights: Record<string, number> }>(
        "real_range_preset_get",
        { name: entry.name },
      );
      assert.deepEqual(loaded.weights, weights);
    }
  } finally {
    await client.close();
    await runtime.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
