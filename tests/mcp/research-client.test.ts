import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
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
