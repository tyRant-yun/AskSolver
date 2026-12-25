// Reopen the fixed QA archive created by cpu-only-smoke; never run a solver.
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
  writeFileSync,
  mkdirSync,
  copyFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import assert from "node:assert/strict";
import { workbenchQuality } from "../../contracts/study-quality.ts";

const payload = process.env.CPU_ONLY_PAYLOAD!,
  fixture = process.env.CPU_ONLY_OUTPUT!;
if (!payload || !fixture)
  throw Error(
    "Set CPU_ONLY_PAYLOAD and CPU_ONLY_OUTPUT (the earlier quality UI evidence directory)",
  );
const source = JSON.parse(
  readFileSync(join(fixture, "archive-catalog.json"), "utf8"),
);
assert.equal(source.length, 1);
const id = source[0].receipt.manifestSha256;
assert.equal(source[0].receipt.nodes, 14262);
const sha = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const qa = resolve(".artifacts/cpu-quality-reader");
const records: unknown[] = [];
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const kind of ["unmet", "unknown", "met-fixture"] as const) {
    const label = "data-" + randomUUID(),
      data = join(qa, label);
    const folder = join(data, "research/library"),
      driver = join(data, "empty-driver-discovery");
    mkdirSync(folder, { recursive: true });
    mkdirSync(driver, { recursive: true });
    copyFileSync(join(fixture, id + ".rls"), join(folder, id + ".rls"));
    const rows = structuredClone(source);
    if (kind === "unknown") {
      for (const key of [
        "targetMet",
        "targetCbb",
        "halfCbb",
        "scoreSource",
        "stop",
        "solverTargetMet",
      ])
        delete rows[0].receipt[key];
    }
    writeFileSync(join(data, "research/catalog.json"), JSON.stringify(rows));
    const manifest = join(payload, "gpu/resident-manifest.json"),
      info = JSON.parse(readFileSync(manifest, "utf8"));
    const noGpu = desktopResident(
      payload,
      {
        sourceCommit: info.sourceCommit,
        buildSha256: info.buildSha256,
        manifestSha256: sha(manifest),
      },
      driver,
      () => {
        throw Error("External Python not allowed");
      },
    );
    const options = desktopStudy(
      payload,
      noGpu,
      join(payload, "compact/python/python.exe"),
      () => {
        throw Error("External Python not allowed");
      },
    );
    const rt = startRuntime({
      directory: data,
      port: Number(process.env.CPU_ONLY_PORT ?? 5448),
      serve: true,
      desktopUiCulture: "en",
      ...options,
      compact: {
        root: payload,
        pin: sha(join(payload, "compact/manifest.json")),
        adapter: sha(join(payload, "compact-entry.py")),
      },
    });
    try {
      await once(rt.server, "listening");
      const addr = rt.server.address();
      assert(addr && typeof addr !== "string");
      const base = "http://127.0.0.1:" + addr.port;
      const page = await browser.newPage({
        viewport: { width: 1024, height: 768 },
      });
      let actualResponse: unknown;
      await page.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (
          !["127.0.0.1", "localhost"].includes(u.hostname) &&
          !["data:", "blob:"].includes(u.protocol)
        )
          return route.abort();
        if (
          u.pathname === "/api/analysis/offline-turn" &&
          u.searchParams.get("board") === "study-" + id
        ) {
          const response = await route.fetch();
          const body = await response.json();
          if (body.nonterminalEv === "ARCHIVED") {
            actualResponse = body.quality;
            assert.equal(
              body.quality.state,
              kind === "unknown" ? "unknown" : "unmet",
            );
            if (kind === "met-fixture") {
              // UI-only positive-control fixture, not a claim this archive converged.
              const q = workbenchQuality(
                {
                  ...source[0].receipt,
                  halfCbb: 0.35,
                  targetMet: true,
                  stop: "target",
                },
                5,
              );
              assert.equal(q.state, "met");
              return route.fulfill({ response, json: { ...body, quality: q } });
            }
          }
          return route.fulfill({ response });
        }
        return route.continue();
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        base +
          "/solver/real?offlineProfile=solutions&offlineStudy=study-" +
          id +
          "&offlinePath=",
      );
      await page.locator(".hu-research-workbench").waitFor({ timeout: 20000 });
      await page
        .getByText("Complete tree", { exact: true })
        .waitFor({ timeout: 20000 });
      const quality = page.locator(".rl-archive-quality");
      const badge=page.locator(".rl-quality-badge");
      if (kind === "met-fixture") assert.equal(await badge.count(), 0);
      else {
        await badge.waitFor({ timeout: 20000 });
        assert.equal(await badge.getAttribute("data-quality"), kind);
        assert.equal(await quality.count(),0);
        await badge.click();
        await quality.waitFor({ timeout: 20000 });
        assert.equal(await quality.getAttribute("data-quality"), kind);
        const label = await quality.innerText();
        assert.match(
          label,
          kind === "unknown" ? /no complete assessment/ : /Target not met/,
        );
      }
      assert.deepEqual(errors, []);
      await page.screenshot({
        path: join(fixture, "quality-reopen-" + kind + "-1024.png"),
      });
      records.push({
        kind,
        label: (await quality.count()) ? await quality.innerText() : null,
        actualResponse,
        errors,
      });
      await page.unrouteAll({ behavior: "wait" });
      await page.close();
    } finally {
      await rt.close();
      const target = realpathSync(data);
      if (dirname(target) === realpathSync(qa) && basename(target) === label)
        rmSync(target, { recursive: true });
    }
  }
} finally {
  await browser.close();
  writeFileSync(
    join(fixture, "quality-reopen-tests.json"),
    JSON.stringify(records, null, 2),
  );
}
