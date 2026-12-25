// Small CPU-only integration, never a wide-tree solve. Uses a disposable pinned payload and workspace.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { readIndependentProductLaunch } from "../runtime/independent-product-launch.ts";
import { startRuntime } from "../runtime/server.ts";
const [launch, assets, evidence] = process.argv.slice(2);
if (!launch || !assets || !evidence)
  throw Error(
    "Usage: node --import tsx scripts/check-cpu-save-lifecycle.mjs <isolated-launch.json> <pinned-cpu-payload> <evidence>",
  );
const root = resolve(assets),
  out = resolve(evidence);
mkdirSync(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const fileSha = (p) => sha(readFileSync(p));
const selection = await readIndependentProductLaunch([
  "--independent-product-config",
  resolve(launch),
]);
const settings = {
  ...selection,
  serve: true,
  port: 0,
  compact: {
    root,
    pin: fileSha(join(root, "compact/manifest.json")),
    adapter: fileSha(join(root, "compact-entry.py")),
  },
};
const home = join(selection.directory, "research");
const expectGroups = process.env.ASKSOLVER_EXPECT_SAVE_GROUPS === "1";
const report = { runs: [], reopen: [], cancel: null, imports: [], groupTelemetry: expectGroups };
let runtime, browser;
const open = async () => {
  runtime = startRuntime(settings);
  if (!runtime.server.listening) await once(runtime.server, "listening");
  const url = "http://127.0.0.1:" + runtime.server.address().port;
  const token = (await (await fetch(url + "/api/analysis/session")).json())
    .token;
  const request = async (input) => {
    const response = await fetch(url + "/api/compact", {
      method: "POST",
      headers: { "x-riverline-session": token },
      body: JSON.stringify(input),
    });
    const data = await response.json();
    assert(response.ok && data.ok !== false, JSON.stringify(data));
    return data;
  };
  return { url, token, request };
};
const wait = async (api, id, terminal, onProgress = () => {}) => {
  const steps = [], observations = [];
  let previous;
  for (let i = 0; i < 2500; i++) {
    const state = await api.request({ action: "status", id, owner: "desktop" });
    assert.equal(state.id, id);
    if (steps.at(-1) !== state.stage) steps.push(state.stage);
    if (state.saveProgress && JSON.stringify(state.saveProgress) !== JSON.stringify(previous)) {
      const { completedGroups, totalGroups, estimatedRemainingSeconds } = state.saveProgress;
      assert(completedGroups >= (previous?.completedGroups ?? 0));
      if (totalGroups !== null) assert(completedGroups <= totalGroups);
      if (completedGroups < 3) assert.equal(estimatedRemainingSeconds, null);
      observations.push(state.saveProgress);
      previous = state.saveProgress;
    }
    await onProgress(state);
    if (terminal.includes(state.stage)) return { state, steps, observations };
    await sleep(20);
  }
  throw Error("Timed out waiting on CPU job " + id);
};
const options = (mode, board, menus) => ({
  action: "run",
  name: "CPU QA " + mode,
  mode,
  bits: 8,
  threads: 1,
  rounds: 1,
  ms: 1000,
  target: 0,
  audit: false,
  frame: [
    "riverline-current/2",
    board,
    "200",
    "1000",
    "100",
    "AcAd:1,QcQd:0.5",
    "KcKd:1,KhKd:0.5",
    ...menus,
    "",
  ].join("\n"),
});
try {
  let api = await open();
  const caps = await api.request({ action: "capabilities" });
  assert(Number.isInteger(caps.threads) && caps.threads >= 1);
  assert.deepEqual(Object.keys(caps), ["threads"]);
  for (const mode of ["compact", "standard", "full"]) {
    const input = expectGroups
      ? options(mode, "2c,3d,7h", ["0/5000/-/-/-", "0/-/-/-/-", "0/-/-/-/-"])
      : options(mode, "2c,3d,7h,9s,Jc", ["0/5000/-/-/-"]);
    const plan = await api.request({ ...input, action: "plan" });
    const p = await wait(api, plan.id, ["planned", "failed"]);
    assert.equal(p.state.stage, "planned", JSON.stringify(p.state));
    assert.deepEqual(p.state.plan.blocked, []);
    assert(p.state.plan.nodes < (expectGroups ? 30000 : 10000), "Test fixture unexpectedly large");
    const run = await api.request(input);
    const r = await wait(api, run.id, ["saved", "failed"]);
    assert.equal(r.state.stage, "saved", JSON.stringify(r.state));
    if (expectGroups && mode !== "full") {
      assert.equal(r.state.saveProgress?.completedGroups, 50);
      assert.equal(r.state.saveProgress?.totalGroups, 50);
      assert.equal(r.state.saveProgress?.phase, "flush-manifest");
    }
    const receipt = r.state.receipt;
    assert.equal(receipt.mode, mode);
    assert.equal(receipt.source, "CPU");
    const archive = join(home, "library", r.state.key + ".rls");
    assert(existsSync(archive));
    const diagnostics = JSON.parse(
      readFileSync(join(home, "last-cpu-timings.json")),
    );
    assert.equal(diagnostics.id, run.id);
    assert.equal(diagnostics.outcome, "saved");
    for (const k of [
      "fresh_readback_s",
      "fresh_open_s",
      "fresh_root_summary_s",
      "writer_s",
      "catalog_publish_s",
    ])
      assert(
        Number.isFinite(diagnostics.timings[k]) && diagnostics.timings[k] >= 0,
        "Missing " + k,
      );
    if (expectGroups) {
      assert(Number.isFinite(diagnostics.timings.save_total_wall_s));
      assert.equal(diagnostics.saveResources?.encoderWorkers, p.state.plan.encoderWorkers);
      assert.equal(r.state.saveResources?.encoderWorkers, diagnostics.saveResources?.encoderWorkers);
      assert(Number.isFinite(diagnostics.timings.train_s));
      if (mode !== "full") {
        assert.equal(diagnostics.timings.bank_groups_completed, 50);
        assert(Number.isFinite(diagnostics.timings.raw_prepare_wall_s));
        assert.equal(diagnostics.saveProgress?.phase, "flush-manifest");
      }
    }
    const entry = (await api.request({ action: "list" })).entries.find(
      (x) => x.receipt.manifestSha256 === r.state.key,
    );
    assert(entry.available);
    report.runs.push({
      mode,
      nodes: p.state.plan.nodes,
      key: r.state.key,
      bytes: receipt.archiveBytes,
      sha: fileSha(archive),
      steps: r.steps,
      observations: r.observations,
      diagnostics,
    });
  }
  // Full verification of user imports, including same-manifest corruption, is still compulsory.
  const sample = report.runs[1];
  const input = readFileSync(join(home, "library", sample.key + ".rls"));
  const importArchive = async (data) =>
    fetch(
      api.url +
        "/api/compact/import?digest=" +
        sample.key +
        "&name=CPU+QA+duplicate",
      {
        method: "POST",
        headers: {
          "x-riverline-session": api.token,
          "content-type": "application/octet-stream",
        },
        body: data,
      },
    );
  const duplicate = await importArchive(input);
  assert(duplicate.ok);
  const before = (await api.request({ action: "list" })).entries.length;
  const altered = Buffer.from(input);
  altered[12] ^= 1;
  const corrupt = await importArchive(altered);
  assert(
    !corrupt.ok || (await corrupt.json()).ok === false,
    "Damaged import succeeded",
  );
  const after = (await api.request({ action: "list" })).entries;
  assert.equal(after.length, before);
  assert.equal(fileSha(join(home, "library", sample.key + ".rls")), sample.sha);
  report.imports.push({ duplicateAccepted: true, corruptionRejected: true });
  // A check-only, tiny-range flop makes saving observable without a large game tree.
  const cancelInput = options("standard", "2c,3d,7h", [
    "0/-/-/-/-",
    "0/-/-/-/-",
    "0/-/-/-/-",
  ]);
  const preflight = await api.request({ ...cancelInput, action: "plan" });
  const p = await wait(api, preflight.id, ["planned", "failed"]);
  assert.equal(p.state.stage, "planned", JSON.stringify(p.state));
  assert(p.state.plan.nodes < 20000, "Cancellation fixture unexpectedly large");
  let requested = false;
  const run = await api.request(cancelInput);
  const terminal = await wait(api, run.id, ["saved", "failed"], async (st) => {
    if (st.stage === "saving" && !requested) {
      const cancelled = await api.request({ action: "cancel", id: run.id });
      requested = cancelled.cancelRequested === true;
    }
  });
  const diag = JSON.parse(readFileSync(join(home, "last-cpu-timings.json")));
  report.cancel = {
    requested,
    stage: terminal.state.stage,
    message: terminal.state.message,
    failedPhase: terminal.state.failedPhase,
    steps: terminal.steps,
    observations: terminal.observations,
    diagnostics: diag,
  };
  assert(requested, "Small fixture never reached an observable save phase");
  assert.equal(terminal.state.stage, "failed");
  assert.equal(terminal.state.message, "cancelled");
  assert.equal(diag.id, run.id);
  assert.equal(diag.outcome, "cancelled");
  assert.equal(diag.failedPhase, "saving");
  if (expectGroups) {
    assert(terminal.observations.length > 0, "New save-group events not observable");
    assert(Number.isFinite(diag.timings.train_s));
    // A cancellation ahead of the writer admission may have no recorded total.
    // The final partial receipt must not be represented as publication.
    assert.equal(terminal.state.saveProgress?.totalGroups ?? null, diag.saveProgress?.totalGroups ?? null);
  }
  assert(
    diag.observedPhaseSeconds.saving >= 0 &&
      Number.isFinite(diag.timings.post_train_elapsed_s),
  );
  assert.equal((await api.request({ action: "list" })).entries.length, before);
  assert(
    !readdirSync(join(home, "library")).some((x) => x.endsWith(".pending")),
  );
  // Cold application restart, with the same local CPU catalog and archives.
  await runtime.close();
  runtime = undefined;
  api = await open();
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  for (const item of report.runs) {
    const row = (await api.request({ action: "list" })).entries.find(
      (x) => x.receipt.manifestSha256 === item.key,
    );
    assert(row?.available);
    const archive = join(home, "library", item.key + ".rls");
    assert.equal(fileSha(archive), item.sha);
    await page.goto(
      api.url +
        "/solver/real?offlineProfile=solutions&offlineStudy=study-" +
        item.key,
    );
    const matrix = page
      .locator('[data-matrix-role="strategy"]:visible')
      .first();
    await expect(matrix.locator(":scope >button")).toHaveCount(169, {
      timeout: 30000,
    });
    await expect
      .poll(
        () =>
          matrix
            .locator(":scope >button")
            .evaluateAll((es) =>
              es.some(
                (b) =>
                  Number(b.dataset.strategyWeight) > 0 ||
                  b.querySelector('[data-slot-status="strategy"]'),
              ),
            ),
        { timeout: 30000 },
      )
      .toBe(true);
    await page.screenshot({
      path: join(out, "reopened-" + item.mode + ".png"),
    });
    report.reopen.push({ mode: item.mode, archiveUnchanged: true, cells: 169 });
  }
} finally {
  writeFileSync(
    join(out, "cpu-lifecycle.json"),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  await runtime?.close();
}
