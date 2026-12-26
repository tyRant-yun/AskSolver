import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const args = ["--import", "tsx", "runtime/agent/cli.ts"];
function cli(file: string, tool: string, input?: unknown) {
  return new Promise<{ code: number; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = execFile(
        process.execPath,
        input === undefined ? [...args, tool] : [...args, tool, "-"],
        {
          env: { ...process.env, RIVERLINE_RESEARCH_FILE: file },
          timeout: 10_000,
          encoding: "utf8",
        },
        (error, stdout, stderr) => {
          if (error && error.code !== 1) reject(error);
          else resolve({ code: error ? 1 : 0, stdout, stderr });
        },
      );
      // Hosts can leave stdin open. Only the explicit "-" mode should need EOF.
      if (input !== undefined) child.stdin?.end(JSON.stringify(input));
    },
  );
}

test(
  "CLI stdin and MCP stdio share scope, request identity and local transport",
  { timeout: 30_000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "riverline-client-"));
    const file = join(dir, "research-v1.json");
    const token = randomUUID();
    const seen: unknown[] = [];
    let redirects = 0;
    const server = createServer(async (req, res) => {
      if (req.url === "/redirected") redirects++;
      if (
        req.url !== "/api/research" ||
        req.method !== "POST" ||
        req.headers.authorization !== "Bearer " + token
      ) {
        res.writeHead(403).end();
        return;
      }
      const call = JSON.parse(await text(req));
      seen.push(call);
      if (call.tool === "study.list") {
        res.writeHead(307, { Location: "/redirected" }).end();
      } else {
        res.end(JSON.stringify({ ok: true, data: { jobId: "receipt" } }));
      }
    });
    const client = new Client({ name: "research-test", version: "1.0" });
    t.after(async () => {
      try {
        await client.close();
      } finally {
        server.close();
        server.closeAllConnections();
        rmSync(dir, { recursive: true, force: true });
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    const url = "http://127.0.0.1:" + address.port;
    const grant = (scope: string, base = url) =>
      writeFileSync(file, JSON.stringify({ url: base, token, scope }));
    grant("compute");
    const input = {
      intentId: randomUUID(),
      previewId: "a".repeat(64),
      plan: {
        studyId: "b".repeat(64),
        root: [],
        path: [1],
        mode: "equilibrium",
        rounds: 100,
        rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
      },
    };
    const result = await cli(file, "experiment.submit", input);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout.includes(token), false);
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [...args, "mcp"],
        env: { RIVERLINE_RESEARCH_FILE: file },
      }),
    );
    const tools = await client.listTools();
    const submit = tools.tools.find(
      (tool) => tool.name === "experiment_submit",
    );
    assert(submit && !submit.inputSchema.required?.includes("requestId"));
    const call = () =>
      client.callTool({ name: "experiment_submit", arguments: input });
    const replay = await call();
    assert.deepEqual(replay.structuredContent, JSON.parse(result.stdout));
    const expected = {
      tool: "experiment.submit",
      input: { ...input, requestId: input.intentId },
    };
    assert.deepEqual(seen, [expected, expected]);
    const root = [0, 0, "2c", 0, 0, "6s"];
    const plan = {
      ...input.plan,
      root,
      path: [...root, 2],
      referencePolicy: "decoded",
    };
    const decoded = { ...input, plan, intentId: randomUUID() };
    await client.callTool({ name: "constraint_preview", arguments: plan });
    await client.callTool({ name: "experiment_submit", arguments: decoded });
    assert.deepEqual(seen.slice(2), [
      { tool: "constraint.preview", input: plan },
      {
        tool: "experiment.submit",
        input: { ...decoded, requestId: decoded.intentId },
      },
    ]);
    grant("read");
    const read = await client.listTools();
    assert(read.tools.some((tool) => tool.name === "node_inspect"));
    assert(!read.tools.some((tool) => tool.name === "experiment_submit"));
    assert.equal((await call()).isError, true);
    assert.equal(seen.length, 4);
    grant("compute");
    const splitPlan = {
      kind: "solve",
      name: "Per-seat CPU preflight",
      board: ["2c", "7d", "Jh", "9s", "4c"],
      ranges: { kind: "explicit", oop: "AA", ip: "KK" },
      potBb: 10,
      stackBb: 50,
      mode:"compact",
      targetIntent:{profile:"policy-lossless-1",audit:"writer-and-index",qualityAudit:false},
      bits: 32,
      threads: 1,
      rounds: 2,
      maxSeconds: 10,
      audit: false,
      targetPctPot: 0.5,
      streets: [
        {
          oopBetsPct: [33],
          ipBetsPct: [75],
          raiseCap: 2,
          oopRaises: [],
          ipRaises: ["60%", "jam"],
        },
      ],
    };
    const viaCli = await cli(file, "solve.preview", splitPlan);
    assert.equal(viaCli.code, 0);
    const viaMcp = await client.callTool({
      name: "solve_preview",
      arguments: splitPlan,
    });
    assert.equal(viaMcp.isError, false);
    assert.deepEqual(
      seen.slice(-2),
      [0, 1].map(() => ({ tool: "solve.preview", input: splitPlan })),
    );
    const legacy={...splitPlan,mode:"full",targetIntent:undefined};
    assert.equal((await cli(file,"solve.preview",legacy)).code,1);
    const invalid = {
      ...splitPlan,
      streets: [{ ...splitPlan.streets[0], raises: ["jam"] }],
    };
    assert.equal((await cli(file, "solve.preview", invalid)).code, 1);
    assert.equal(seen.length, 6);
    grant("read");
    const noInput = await cli(file, "capabilities.get");
    assert.equal(noInput.code, 0);
    assert.deepEqual(seen.at(-1), { tool: "capabilities.get", input: {} });
    const redirect = await client.callTool({
      name: "study_list",
      arguments: {},
    });
    assert.equal(redirect.isError, true);
    assert.equal(redirects, 0);
    grant("read", url + "@localhost");
    const refused = await cli(file, "study.list", {});
    assert.equal(refused.code, 1);
    assert.equal(JSON.parse(refused.stdout).code, "AUTH_UNAVAILABLE");
    assert.equal((refused.stdout + refused.stderr).includes(token), false);
  },
);

test(
  "read-only CLI and MCP distinguish a direct archive derivation from a matching game",
  { timeout: 30000 },
  async (t) => {
    // Same node shape for all studies: shape cannot establish lock provenance.
    const source = "a".repeat(64),
      child = "b".repeat(64),
      sibling = "c".repeat(64);
    const root = [0, 0, "Ac", 0, 0, "3h"];
    const studies = {
      hasArchive: async () => true,
      research: async (id: string, path: (number | string)[]) => ({
        node: {
          gameId: "d".repeat(64),
          path,
          board: ["9c", "6s", "2d", "Ac", "3h"],
          kind: "decision",
          actor: 0,
          potBb: 10,
          actions: ["check", "bet-to:500"],
          frequencies: [0.3, 0.7],
          eq: [0.4, 0.6],
          ev: [4, 6],
          absoluteReach: 1,
        },
        meta: {
          scope: "complete-subtree",
          mode: "equilibrium",
          provenance:
            id === source
              ? {}
              : { referenceStudyId: source, referenceRoot: root },
          units: {
            amount: "cbb",
            ev: "display-bb",
            quality: "centred-bb",
            frequency: "fraction",
            equity: "fraction",
          },
        },
      }),
    } as unknown as OfflineStudies;
    const service = researchService(studies, () => true);
    const token = randomUUID(),
      dir = mkdtempSync(join(tmpdir(), "asksolver-parity-"));
    const file = join(dir, "grant.json");
    const server = createServer(async (req, res) => {
      if (
        req.method !== "POST" ||
        req.url !== "/api/research" ||
        req.headers.authorization !== "Bearer " + token
      ) {
        res.writeHead(403).end();
        return;
      }
      const { tool, input } = JSON.parse(await text(req));
      res.end(JSON.stringify(await service.call(tool, input, false)));
    });
    const client = new Client({ name: "parity", version: "1" });
    t.after(async () => {
      await client.close();
      server.close();
      server.closeAllConnections();
      await service.close();
      rmSync(dir, { recursive: true, force: true });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    writeFileSync(
      file,
      JSON.stringify({
        url: "http://127.0.0.1:" + address.port,
        token,
        scope: "read",
      }),
    );
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [...args, "mcp"],
        env: { RIVERLINE_RESEARCH_FILE: file },
      }),
    );
    const tools = (await client.listTools()).tools;
    assert.ok(
      tools.find((v) => v.name === "node_compare")?.inputSchema.properties
        ?.requireRelation,
    );
    assert.ok(tools.some((v) => v.name === "range_lineage"));
    assert.ok(!tools.some((v) => v.name === "experiment_submit"));
    const query = {
      studyId: source,
      path: [...root, 1],
      otherStudyId: child,
      otherPath: [1],
      requireRelation: "direct-derivation",
    };
    const invoke = async (input: Record<string, unknown>) => {
      const r = await client.callTool({
        name: "node_compare",
        arguments: input,
      });
      return r.structuredContent as {
        ok: boolean;
        code?: string;
        data?: {
          relation: string;
          before: { studyId: string };
          after: { studyId: string };
        };
      };
    };
    const first = await invoke(query);
    assert.ok(first.ok);
    assert.equal(first.data?.relation, "direct-derivation");
    assert.ok(first.data);
    assert.equal(first.data.before.studyId, source);
    assert.equal(first.data.after.studyId, child);
    assert.deepEqual(
      JSON.parse((await cli(file, "node.compare", query)).stdout),
      first,
    );
    const noParent = { ...query, studyId: sibling, path: [1] };
    assert.equal((await invoke(noParent)).code, "INCOMPARABLE");
    assert.equal(
      JSON.parse((await cli(file, "node.compare", noParent)).stdout).code,
      "INCOMPARABLE",
    );
    assert.equal((await invoke({ ...query, path: [1] })).code, "INCOMPARABLE");
    assert.equal(
      (await invoke({ ...query, studyId: child, path: [1] })).code,
      "INCOMPARABLE",
    );
    const { requireRelation: _, ...loose } = noParent;
    assert.equal((await invoke(loose)).data?.relation, "matching-game");
    assert.equal(
      (await invoke({ ...loose, studyId: child })).data?.relation,
      "same-study",
    );
  },
);
