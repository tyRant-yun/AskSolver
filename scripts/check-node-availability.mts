/** Opt-in desktop acceptance: node --import tsx scripts/check-node-availability.mts <pinned-assets-dir> <tiny-frozen-rlp-dir> <new-artifact-dir>.
 * Requires a compact-trial dist/. Uses only a copy of an already solved fixture. No solver training or external provider.
 */
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chromium } from "playwright";
import { startRuntime } from "../runtime/server.ts";

const args = process.argv.slice(2);
assert.equal(args.length, 3);
const [assets, fixture, out] = args.map((p) => resolve(p));
const id = basename(fixture);
const hash = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const pin = json(join(assets, "gpu/resident-manifest.json"));
const manifest = json(join(fixture, "receipt.json")).manifestSha256;
const before = hash(join(fixture, "policy.rlp"));
mkdirSync(out); // Refuse to overwrite any previous evidence.
const copy = join(out, "data/resident-flop-v1", id);
mkdirSync(copy, { recursive: true });
for (const file of ["frozen.json", "policy.rlp", "receipt.json"])
  copyFileSync(join(fixture, file), join(copy, file));
const compact = join(assets, "compact-stage"),
  python = join(compact, "compact/python/python.exe");
const evaluationRoot = join(assets, "study-runtime");
const runtime = startRuntime({
  directory: join(out, "data"),
  port: 0,
  serve: true,
  frontendDirectory: resolve("dist"),
  compact: {
    root: compact,
    pin: hash(join(compact, "compact/manifest.json")),
    adapter: hash(join(compact, "compact-entry.py")),
  },
  residentFlop: {
    python,
    worker: join(assets, "gpu/cuda/worker/worker.py"),
    sourceCommit: pin.sourceCommit,
    buildSha256: pin.buildSha256,
    evaluationRoot,
  },
  studyHost: { python, evaluationRoot },
});
let browser;
try {
  await once(runtime.server, "listening");
  const addr = runtime.server.address();
  assert(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port,
    raw = base + "/solver/real#gpu=" + id + "." + manifest;
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1500, height: 960 },
  });
  page.setDefaultTimeout(25000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const close = () =>
    page.getByRole("dialog").getByRole("button", { name: "关闭弹窗" }).click();
  const archives: string[] = [],
    mcp: string[] = [],
    tutor: unknown[] = [],
    gpuOps: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/analysis/resident-flop")) {
      const b = r.postDataJSON();
      gpuOps.push(b.op);
      if (b.op === "archive") archives.push(b.storageMode ?? "full");
    }
    if (r.url().endsWith("/api/research/access")) mcp.push(r.postData() ?? "");
    if (r.url().endsWith("/api/research/tutor"))
      tutor.push(r.postDataJSON()?.focus);
  });
  await page.goto(raw);
  async function check() {
    await button("过牌 · 走这条线").click();
  }
  async function deal(rank: string) {
    await page
      .getByRole("button", {
        name: new RegExp(
          rank + "♥|" + rank + " ♥|红桃" + rank + "|" + rank + "h",
        ),
      })
      .first()
      .click();
  }
  await check();
  await check();
  await deal("A");
  await page.locator(".hu-players button").nth(1).click();
  await button("节点锁定").click();
  await page
    .getByRole("dialog")
    .getByText(/请从研究库打开受管理的研究档/)
    .waitFor();
  assert.equal(
    await page.getByRole("dialog").locator("option[value=full]").count(),
    0,
  );
  await close();
  await button("AI · 节点未绑定").click();
  await page
    .getByRole("dialog")
    .getByText(/原始 RLP 可以浏览/)
    .waitFor();
  await page.screenshot({ path: join(out, "raw-rlp.png") });
  await button("转存并打开研究档").click();
  await page.waitForURL(/offlineStudy=study-[0-9a-f]{64}/, { timeout: 120000 });
  const study = new URL(page.url()).searchParams.get("offlineStudy")!.slice(6);
  assert.notEqual(study, manifest);
  await button("AI · 节点已绑定").waitFor();
  await button("节点锁定").click();
  await page
    .getByRole("dialog")
    .getByText(/河牌局部实验/)
    .waitFor();
  await close();
  const facts = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/research/tutor") &&
      r.request().postDataJSON().focus.studyId === study,
  );
  await button("AI 研究助手").click();
  const reply = await (await facts).json();
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.deepEqual(reply.facts.board, [
    ...json(join(fixture, "frozen.json")).board,
    "Ah",
  ]);
  assert.deepEqual((tutor.at(-1) as { path: unknown[] }).path, [0, 0, "Ah"]);
  assert.equal((tutor.at(-1) as { seat: number }).seat, 1);
  await page.screenshot({ path: join(out, "registered-verified-node.png") });
  await button("收起研究助手").click();
  // Navigate using the product controls. Chance card order is never assumed from an RLP offset.
  await page.locator(".hu-players button").nth(0).click();
  await check();
  await check();
  await deal("K");
  await button("节点锁定").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "预览约束", exact: true })
    .waitFor();
  await page.screenshot({ path: join(out, "river-lock-editor.png") });
  await close();
  assert.equal(
    mcp.length,
    0,
    "Built-in AI should never request external access",
  );
  await page.goto(raw);
  await button("AI · 节点未绑定").click();
  await page
    .getByRole("dialog")
    .getByText(/原始 RLP 可以浏览/)
    .waitFor();
  await button("转存并打开研究档").click();
  await page.waitForURL(
    (u) => u.searchParams.get("offlineStudy") === "study-" + study,
  );
  assert.deepEqual(
    archives,
    ["standard"],
    "Reopening should not create a second study",
  );
  for (const mode of ["compact", "full"]) {
    await page.goto(raw);
    await button("AI · 节点未绑定").click();
    await page.getByLabel("研究档格式").selectOption(mode);
    await button("转存并打开研究档").click();
    await page.waitForURL(/offlineStudy=study-[0-9a-f]{64}/, {
      timeout: 120000,
    });
    await button("AI · 节点已绑定").waitFor();
    assert.notEqual(
      new URL(page.url()).searchParams.get("offlineStudy"),
      "study-" + manifest,
    );
  }
  assert.deepEqual(archives, ["standard", "compact", "full"]);
  assert.equal(before, hash(join(fixture, "policy.rlp")));
  assert(
    gpuOps.every((op) => ["study", "archive", "catalog"].includes(op)),
    JSON.stringify(gpuOps),
  );
  writeFileSync(
    join(out, "evidence.json"),
    JSON.stringify(
      {
        source: manifest,
        study,
        archives,
        tutor,
        board: reply.facts.board,
        externalMcpCalls: mcp.length,
        gpuOps: [...new Set(gpuOps)],
        sourceUnchanged: true,
      },
      null,
      2,
    ),
  );
  console.log("PASS", study);
} finally {
  await browser?.close();
  await runtime.close();
}
