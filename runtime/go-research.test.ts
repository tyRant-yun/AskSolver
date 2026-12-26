import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { callResearch, researchTools } from "./agent/client.ts";
import { callReadPipe } from "./agent/read-pipe.ts";
import type { OfflineStudies } from "./analysis/offline-study.ts";
import { configureGoResearch } from "./go-research.ts";
import { readGrant } from "./go-research-pipe.ts";
import { researchConnectionPath } from "./research/connection-path.ts";
import { researchService } from "./research/service.ts";

test("DesktopV1 grants terminate old reads, including read -> read", {
  skip: process.platform !== "win32", timeout: 15000,
}, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "coach-pipe-"));
  const previous = process.env.ASKSOLVER_RESEARCH_FILE;
  const attach = configureGoResearch({ directory, product: true });
  const file = researchConnectionPath();
  let entered!: () => void;
  let release!: () => void;
  const reading = new Promise<void>((resolve) => { entered = resolve; });
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const studies = {
    async catalog() {
      entered();
      await hold;
      return { entries: [] };
    },
  } as unknown as OfflineStudies;
  const research = researchService(studies, () => true);
  const close = await attach(research);
  t.after(async () => {
    release();
    await close();
    await research.close();
    if (previous === undefined) delete process.env.ASKSOLVER_RESEARCH_FILE;
    else process.env.ASKSOLVER_RESEARCH_FILE = previous;
    rmSync(directory, { recursive: true, force: true });
  });

  const { access } = research;
  assert.equal(access.set(undefined).scope, "off");
  assert.equal(existsSync(file), false);
  assert.throws(() => access.set("compute"));
  assert.equal(access.set("read").readOnly, true);
  const original = readGrant.parse(JSON.parse(readFileSync(file, "utf8")));
  assert.equal(access.authorize("Bearer " + original.token), "off");
  const tools = await researchTools();
  assert(tools.some((t) => t.name === "study.list"));
  assert(!tools.some((t) => t.name === "job.cancel"));
  await assert.rejects(callReadPipe(original, JSON.stringify({ tool: "job.list", input: {} })));
  await assert.rejects(callReadPipe({ ...original, token: "0".repeat(64) },
    JSON.stringify({ tool: "capabilities.get", input: {} })));

  const query = JSON.stringify({ tool: "study.list", input: {} });
  const old = assert.rejects(callReadPipe(original, query));
  await reading;
  access.set("read");
  release();
  await old;
  await assert.rejects(callReadPipe(original, query));
  const reply = await callResearch("study.list", {});
  assert(reply.ok);
  access.set("off");
  assert(!existsSync(file));
  assert(!(await callResearch("study.list", {})).ok);
  access.set("read");
  await close();
  assert(!existsSync(file));
  assert.throws(() => access.set("read"));
});
