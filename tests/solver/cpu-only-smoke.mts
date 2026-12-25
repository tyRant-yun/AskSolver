// Opt-in, small real CPU solve and browser readback. The GPU DLL discovery is
// simulated with an empty directory; the physical machine may still have a GPU.
// We never change drivers, system Python, or the user's existing data.
import { startRuntime } from "../../runtime/server.ts";
import {
  desktopResident,
  desktopStudy,
} from "../../runtime/desktop-resident.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  copyFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const root = process.env.CPU_ONLY_PAYLOAD!,
  output = process.env.CPU_ONLY_OUTPUT!;
if (!root || !output)
  throw Error(
    "Set CPU_ONLY_PAYLOAD to an authenticated pinned payload and CPU_ONLY_OUTPUT to a dedicated evidence directory",
  );
const sha = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const gpuManifest = join(root, "gpu/resident-manifest.json"),
  info = JSON.parse(readFileSync(gpuManifest, "utf8"));
const qa = resolve(".artifacts/cpu-only-smoke"),
  label = "data-" + randomUUID(),
  data = join(qa, label),
  system = join(data, "empty-driver-discovery");
mkdirSync(system, { recursive: true });
mkdirSync(output, { recursive: true });
const noGpu = desktopResident(
  root,
  {
    sourceCommit: info.sourceCommit,
    buildSha256: info.buildSha256,
    manifestSha256: sha(gpuManifest),
  },
  system,
  () => {
    throw Error("External Python discovery not allowed");
  },
);
const packaged = join(root, "compact/python/python.exe"),
  options = desktopStudy(root, noGpu, packaged, () => {
    throw Error("External Python discovery not allowed");
  });
assert.equal(options.residentIssue, "driver");
assert.equal(options.residentFlop, undefined);
assert.equal(options.studyHost?.python, packaged);
const original = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  if (!["127.0.0.1", "localhost"].includes(url.hostname))
    throw Error("No outbound requests in this gate");
  return original(input, init);
};
process.env.PYTHONDONTWRITEBYTECODE = "1";
const compact = {
  root,
  pin: sha(join(root, "compact/manifest.json")),
  adapter: sha(join(root, "compact-entry.py")),
};
let runtime: ReturnType<typeof startRuntime> | undefined,
  browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const records: Record<string, unknown> = {
  coverage:
    "native CPU, official product browser and research tools; simulated missing NVIDIA DLLs and no external Python lookup; not physical CPU-only Windows machine",
  noExternalNetwork: true,
};
try {
  runtime = startRuntime({
    directory: data,
    port: Number(process.env.CPU_ONLY_PORT ?? 5433),
    serve: true,
    desktopUiCulture: "zh-CN",
    compact,
    ...options,
  });
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  assert(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  let token = (await (await fetch(base + "/api/analysis/session")).json())
    .token;
  async function call(tool: string, input: unknown = {}) {
    const r = await fetch(base + "/api/research", {
      method: "POST",
      headers: {
        "x-riverline-session": token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ tool, input }),
    });
    const result = await r.json();
    assert.ok(r.ok && result.ok, JSON.stringify(result));
    return result.data;
  }
  const caps = await call("capabilities.get");
  assert.equal(caps.solve.engine, "compact-cpu");
  records.capabilities = caps;
  const check = { oopBetsPct: [], ipBetsPct: [], raiseCap: 0, raises: [] },
    river = { oopBetsPct: [50], ipBetsPct: [], raiseCap: 0, raises: [] };
  const plan = {
    kind: "solve",
    name: "CPU only fractional cbb · small",
    board: ["2c", "7d", "Jh"],
    ranges: { kind: "explicit", oop: "AcAd,QcQd", ip: "KcKd,AsAh" },
    potBb: 5,
    stackBb: 10,
    streets: [check, check, river],
    bits: 32,
    threads: 1,
    mode: "compact",
    rounds: 1,
    targetPctPot: 0.1,
    maxSeconds: 10,
    audit: false,
  };
  const preview = await call("solve.preview", plan);
  assert.deepEqual(preview.cost.blocked, []);
  assert.equal(preview.cost.targetCbb, 0.5);
  assert.equal(preview.cost.effectiveTargetPctPot, 0.1);
  assert(preview.cost.nodes < 30_000, "Refuse any unexpectedly large tree");
  records.preview = preview.cost;
  const started = performance.now();
  let job = await call("solve.submit", {
    plan,
    previewId: preview.previewId,
    intentId: preview.intentId,
    requestId: randomUUID(),
  });
  const phases = new Set<string>();
  for (let i = 0; i < 400 && ["queued", "running"].includes(job.status); i++) {
    if (job.progress?.stage) phases.add(job.progress.stage);
    await sleep(100);
    job = await call("job.get", { jobId: job.jobId });
  }
  assert.equal(job.status, "succeeded", JSON.stringify(job));
  const receipt = job.result.receipt;
  assert.equal(receipt.targetCbb, 0.5);
  assert.equal(receipt.targetMet, receipt.halfCbb <= 0.5);
  assert.equal(receipt.solverTargetMet, receipt.targetMet);
  assert.equal(receipt.rounds, 1);
  assert.equal(receipt.source, "CPU");
  records.job = {
    receipt,
    phases: [...phases],
    clientWallMs: Math.round(performance.now() - started),
  };
  const studyId = job.result.studyId;
  const at = [[], [0, 0, "9s"], [0, 0, "9s", 0, 0, "4c"]];
  for (const path of at) {
    const n = await call("node.inspect", { studyId, path });
    assert.equal(
      n.board.length,
      path.length === 0 ? 3 : path.length === 3 ? 4 : 5,
    );
    assert.equal(n.assessment.targetCbb, 0.5);
    assert.equal(n.assessment.targetMet, receipt.targetMet);
    const combo = await call("combo.inspect", {
      studyId,
      path,
      seat: 0,
      combo: "AcAd",
    });
    assert(combo.ev !== null);
    records.streets ??= [] as unknown[];
    (records.streets as unknown[]).push({
      path,
      board: n.board,
      actions: n.actions,
      assessment: n.assessment,
      combo: {
        combo: combo.combo,
        ev: combo.ev,
        actionEv: combo.actionEv,
        strategy: combo.strategy,
      },
    });
  }
  if (process.env.CPU_ONLY_QUALITY_UI === "1") {
    const catalog = join(data, "research/catalog.json");
    copyFileSync(catalog, join(output, "archive-catalog.json"));
    copyFileSync(
      join(data, "research/library", studyId + ".rls"),
      join(output, studyId + ".rls"),
    );
    await runtime.close();
    runtime = undefined;
    runtime = startRuntime({
      directory: data,
      port: address.port,
      serve: true,
      desktopUiCulture: "zh-CN",
      compact,
      ...options,
    });
    await once(runtime.server, "listening");
    token = (await (await fetch(base + "/api/analysis/session")).json()).token;
    records.coldReopen = true;
  }
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const errors: string[] = [];
  const aiNodes = [];
  for (const path of at) {
    const location = await call("node.locate", { studyId, path });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    await page.route("**/*", (r) => {
      const u = new URL(r.request().url());
      return ["127.0.0.1", "localhost"].includes(u.hostname) ||
        ["data:", "blob:"].includes(u.protocol)
        ? r.continue()
        : r.abort();
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + location.route);
    const wb = page.locator(".hu-research-workbench");
    await wb.waitFor({ timeout: 60000 });
    await wb
      .locator('[aria-label="真实结果矩阵"]')
      .getByRole("button", { name: "AA", exact: true })
      .click();
    await wb.getByRole("button", { name: /^关注 (AcAd|AdAc)$/ }).click();
    const result = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/research/tutor") &&
        r.request().method() === "POST",
      { timeout: 20000 },
    );
    await page.locator("button.rl-tutor-launch").click();
    const facts = await (await result).json();
    assert.ok(facts.ok, JSON.stringify(facts));
    assert.deepEqual(facts.facts.board, location.board);
    assert.match(
      facts.facts.quality,
      receipt.targetMet ? /已达目标/ : /未达目标/,
    );
    aiNodes.push({ path, facts: facts.facts });
    await page.screenshot({
      path: join(
        output,
        "actual-workbench-ai-" + location.board.length + "cards.png",
      ),
    });
    await page.close();
  }
  if (process.env.CPU_ONLY_QUALITY_UI === "1") {
    const ui: unknown[] = [];
    // Same saved archive, cold-opened after process restart; no new solves.
    for (const locale of ["zh-CN", "en"]) {
      for (const path of at) {
        const node = await call("node.locate", { studyId, path });
        const page = await browser.newPage({
          viewport: { width: 1440, height: 900 },
        });
        await page.route("**/*", (r) => {
          const u = new URL(r.request().url());
          return ["127.0.0.1", "localhost"].includes(u.hostname) ||
            ["data:", "blob:"].includes(u.protocol)
            ? r.continue()
            : r.abort();
        });
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(base + node.route);
        const notice = page.locator(".rl-archive-quality");
        const badge=page.locator(".rl-quality-badge");
        await page
          .locator(".hu-research-workbench")
          .waitFor({ timeout: 60000 });
        if (await page.locator(".product-language-select").count()) {
          await page.locator(".product-language-select").selectOption(locale);
        } else {
          throw Error("Product locale control missing");
        }
        await page.waitForFunction(
          (l) => document.documentElement.lang === l,
          locale,
        );
        await badge.waitFor({ timeout: 20000 });
        assert.equal(await badge.getAttribute("data-quality"),"unmet");
        assert.equal(await notice.count(),0);
        await badge.click();
        await notice.waitFor({ timeout: 20000 });
        assert.equal(await notice.getAttribute("data-quality"), "unmet");
        const label = await notice.innerText();
        assert.match(label, locale === "en" ? /Target not met/ : /未达目标/);
        assert.match(label, locale === "en" ? /Iteration limit/ : /迭代上限/);
        assert(label.includes("15.874%"));
        assert(label.includes("0.100%"));
        assert.equal(
          await page
            .locator(
              ".hu-research-workbench .hu-matrix, .hu-research-workbench",
            )
            .first()
            .isVisible(),
          true,
        );
        await page.screenshot({
          path: join(
            output,
            "quality-" + locale + "-" + node.board.length + "cards.png",
          ),
        });
        ui.push({
          locale,
          path,
          board: node.board,
          label,
          notice: await notice.boundingBox(),
        });
        await page.close();
      }
    }
    records.qualityWorkbench = ui;
  }
  records.aiCurrentNodes = aiNodes;
  records.browserErrors = errors;
  assert.deepEqual(errors, []);
  records.completed = true;
} finally {
  writeFileSync(
    join(output, "cpu-only-receipt.json"),
    JSON.stringify(records, null, 2),
  );
  if (browser) await browser.close();
  if (runtime) await runtime.close();
  const target = realpathSync(data);
  if (dirname(target) === realpathSync(qa) && basename(target) === label)
    rmSync(target, { recursive: true });
}
