import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { startRuntime } from "../runtime/server.ts";
import { desktopResident, desktopStudy } from "../runtime/desktop-resident.ts";
import { compactFrame } from "../src/modules/analysis/cpu-adapter.ts";
import { newStudyDraft } from "../src/modules/analysis/study-draft.ts";
import { url } from "../src/modules/analysis/study-file-info.ts";
import { checkBuild } from "./product-delivery.mjs";

const args = process.argv.slice(2);
const inspectorOnly = args.includes("--inspector-only");
const [root, frontend = "dist"] = args.filter(
  (arg) => arg !== "--inspector-only",
);
if (!root)
  throw Error(
    "Provide the trusted Windows payload directory with Compact CPU and resident GPU.",
  );
const payload = resolve(root);
const frontendDirectory = resolve(frontend);
const sha = async (file: string) =>
  createHash("sha256")
    .update(await readFile(join(payload, file)))
    .digest("hex");
const manifest = JSON.parse(
  await readFile(join(payload, "gpu", "resident-manifest.json"), "utf8"),
);
const python = join(payload, "compact", "python", "python.exe");
const assets = desktopStudy(
  payload,
  desktopResident(
    payload,
    {
      sourceCommit: manifest.sourceCommit,
      buildSha256: manifest.buildSha256,
      manifestSha256: await sha("gpu/resident-manifest.json"),
    },
    undefined,
    () => python,
  ),
);

const dir = await mkdtemp(join(tmpdir(), "riverline-inspector-"));
let runtime: ReturnType<typeof startRuntime> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  runtime = startRuntime({
    directory: dir,
    workspaceId: "independent-original-hu-inspector-check",
    frontendDirectory,
    serve: true,
    port: 0,
    compact: {
      root: payload,
      pin: await sha("compact/manifest.json"),
      adapter: await sha("compact-entry.py"),
    },
    ...assets,
  });
  await once(runtime.server, "listening");
  const address = runtime.server.address();
  if (!address || typeof address === "string")
    throw Error("Missing isolated HTTP server");
  const base = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1480, height: 740 },
  });
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(base + "/")
      ? route.continue()
      : route.abort(),
  );
  page.setDefaultTimeout(10000);

  const ref = (name: string) =>
    execFileSync("git", ["rev-parse", name], { encoding: "utf8" }).trim();
  const identity = await (await page.request.get(base + "/build.json")).json();
  checkBuild(identity, ref("HEAD"), ref("HEAD:src"));
  await page.goto(base + "/solver/real?new=1");
  const launcher = page.getByRole("button", {
    name: "AI 研究助手",
    exact: true,
  });
  const titleMark = page.locator(".rl-tutor-bar .rl-coach-mark");
  const checkAssistantMark = async () => {
    const logo = launcher.locator(".rl-coach-mark");
    const source = await logo.getAttribute("src");
    if (!source) throw Error("Missing brand asset");
    expect(source).toMatch(/^\/asksolver\.svg\?v=[0-9a-f]{8}$/);
    expect(
      await logo.evaluate(
        (el) =>
          el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0,
      ),
    ).toBe(true);
    await launcher.click();
    await expect(titleMark).toBeVisible();
    await expect(titleMark).toHaveAttribute("src", source);
    await page
      .getByRole("button", { name: "收起研究助手", exact: true })
      .click();
    return source;
  };
  const daySource = await checkAssistantMark();
  await page.locator(".product-appearance-toggle").click();
  await page.getByRole("menuitemradio", { name: "黑曜" }).click();
  expect(await checkAssistantMark()).toBe(daySource);
  await page.locator(".product-appearance-toggle").click();
  await page.getByRole("menuitemradio", { name: "暖珊瑚" }).click();
  await page.setViewportSize({ width: 420, height: 640 });
  await checkAssistantMark();
  await page.setViewportSize({ width: 1480, height: 740 });
  const session = await (
    await page.request.get(base + "/api/analysis/session")
  ).json();
  expect(session.residentDirectFull).toBe(true);
  const compact = async (action: string, settings = {}) => {
    const response = await page.request.post(base + "/api/compact", {
      headers: { "X-Riverline-Session": session.token },
      data: { action, ...settings },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const suits = ["s", "h", "d", "c"];
  const oop = suits
    .flatMap((a) => suits.map((q) => "A" + a + "Q" + q + ":100"))
    .concat(["AsAh:100", "AdAc:100"])
    .join("\n");
  const settings = {
    frame: compactFrame({
      ...newStudyDraft,
      board: "Jd Td 9h",
      pot: "20",
      stack: "20",
      oop,
      ip: "KhKd:100\n8c8d:100",
      streetMenus: {
        flop: [
          { bet: "33%,75%", raise: "" },
          { bet: "", raise: "" },
        ],
        turn: [
          { bet: "", raise: "" },
          { bet: "", raise: "" },
        ],
        river: [
          { bet: "", raise: "" },
          { bet: "", raise: "" },
        ],
      },
    }),
    mode: "compact",
    bits: 16,
    threads: 2,
    rounds: 4,
    ms: 30000,
    target: 0,
    name: "AQo 面板回归",
  };
  const wait = async (stage: string) => {
    for (let n = 0; n < 160; n++) {
      const state = await compact("status");
      if (state.stage === stage) return state;
      if (state.stage === "failed") throw Error(JSON.stringify(state));
      await sleep(250);
    }
    throw Error("Compact CPU did not reach " + stage);
  };
  await compact("plan", settings);
  expect((await wait("planned")).plan.blocked).toEqual([]);
  await compact("run", settings);
  const saved = await wait("saved");
  await page.goto(base + url(saved.key));
  const workbench = page.locator('[aria-label="HU 正式研究工作台"]');
  const grid = page.locator('[aria-label="手牌组合"]');
  const cards = grid.locator(":scope > article");
  const matrix = workbench.locator(
    '.hu-main-matrix [aria-label="真实结果矩阵"]',
  );
  const assertCardBounds = async (scenario: string) => {
    const overflow = await cards.evaluateAll((cards) =>
      cards.flatMap((card, index) => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll(":scope > *, :scope > * > *")]
          .filter((child) => child.getClientRects().length > 0)
          .flatMap((child) => {
            const rect = child.getBoundingClientRect();
            if (
              rect.top >= box.top - 1 &&
              rect.bottom <= box.bottom + 1 &&
              rect.left >= box.left - 1 &&
              rect.right <= box.right + 1
            )
              return [];
            return [
              {
                index,
                text: child.textContent?.slice(0, 50),
                card: [box.width, box.height],
                outside: [
                  rect.top - box.top,
                  rect.bottom - box.bottom,
                  rect.left - box.left,
                  rect.right - box.right,
                ],
              },
            ];
          });
      }),
    );
    expect(overflow.slice(0, 2), scenario).toEqual([]);
  };
  const select = async (hand: string, count: number) => {
    const cell = matrix.getByRole("button", { name: hand, exact: true });
    await cell.click();
    await expect(cell).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(1, 1);
    await expect(cards).toHaveCount(count);
    await expect(workbench.locator(".hu-inspector-label > b")).toHaveText(
      "OOP · " + hand,
    );
  };
  const assertStrategyPaint = async () => {
    const mixes = await cards.evaluateAll((all) =>
      all.map((card) => {
        const mix = card.querySelector('[role="img"]');
        const paint = card.querySelector("[data-combo-paint]");
        if (!mix || !paint) return null;
        const [mixPortions, paintPortions] = [mix, paint].map((node) => {
          const width = node.getBoundingClientRect().width;
          return [...node.children].map(
            (segment) => segment.getBoundingClientRect().width / width,
          );
        });
        return {
          mix: mixPortions,
          paint: paintPortions,
          colors: [...paint.children].map(
            (el) => getComputedStyle(el).backgroundColor,
          ),
          pointerEvents: getComputedStyle(paint).pointerEvents,
        };
      }),
    );
    expect(mixes.every((mix) => mix !== null)).toBe(true);
    expect(mixes.some((mix) => (mix?.paint.length ?? 0) > 1)).toBe(true);
    for (const item of mixes) {
      if (!item) throw Error("Combination action paint is missing");
      expect(item.paint).toHaveLength(item.mix.length);
      for (const [index, portion] of item.paint.entries()) {
        expect(portion).toBeCloseTo(item.mix[index], 2);
        expect(item.colors[index]).not.toBe("rgba(0, 0, 0, 0)");
      }
      expect(item.pointerEvents).toBe("none");
    }
  };
  for (const layout of ["top", "left"]) {
    if ((await workbench.getAttribute("data-line")) !== layout) {
      const label = layout === "top" ? "行动线移至顶部" : "行动线移至左侧";
      await workbench.getByRole("button", { name: label, exact: true }).click();
    }
    await expect(workbench).toHaveAttribute("data-line", layout);
    for (const [hand, count] of [
      ["AA", 6],
      ["AQs", 4],
      ["AQo", 12],
    ] as const) {
      await select(hand, count);
      await assertCardBounds(layout + " " + hand);
    }
    const rows = await cards.evaluateAll((cards) => [
      ...new Set(
        cards.map((card) => Math.round(card.getBoundingClientRect().top)),
      ),
    ]);
    expect(rows).toHaveLength(4);
    const inspect = cards.last().getByRole("button", { name: /^关注 / });
    await inspect.getByText(/^节点占比/).click();
    await expect(inspect).toHaveAttribute("aria-pressed", "true");
    await select("AQo", 12);
    await expect(inspect).toHaveAttribute("aria-pressed", "true");
    const keyboard = cards.first().getByRole("button", { name: /^关注 / });
    await keyboard.focus();
    await keyboard.press("Space");
    await expect(keyboard).toHaveAttribute("aria-pressed", "true");
    await workbench.getByText("关注组合 · 逐行动详情", { exact: true }).click();
    const details = workbench.getByRole("table", {
      name: "关注组合逐行动频率与 EV",
    });
    await expect(details.locator("tbody tr")).toHaveCount(3);
    await expect(details).toContainText("行动 EV");
    await workbench.getByText("关注组合 · 逐行动详情", { exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 640 });
    await expect(cards).toHaveCount(12);
    await assertCardBounds(layout + " short viewport");
    await assertStrategyPaint();
    await expect(
      cards.first().locator('[aria-label="组合行动频率"]'),
    ).toBeHidden();
    expect(
      await cards.evaluateAll(
        (cards) =>
          new Set(
            cards.map((card) => Math.round(card.getBoundingClientRect().top)),
          ).size,
      ),
    ).toBe(4);
    await cards.last().scrollIntoViewIfNeeded();
    await expect(cards.last()).toBeInViewport({ ratio: 0.95 });
    await page.setViewportSize({ width: 1480, height: 740 });
    const compactHeight = await grid.evaluate(
      (el) => el.getBoundingClientRect().height,
    );
    await page.setViewportSize({ width: 1480, height: 1140 });
    await expect(
      cards.first().getByRole("group", { name: "组合行动频率" }),
    ).toBeVisible();
    await assertStrategyPaint();
    await expect(
      cards
        .first()
        .getByRole("group", { name: "组合行动频率" })
        .locator(":scope > span")
        .first(),
    ).toHaveCSS("background-image", /linear-gradient/);
    const tall = await grid.evaluate((el) => {
      const scroll = el.parentElement!;
      const gridRect = el.getBoundingClientRect();
      const padding = parseFloat(getComputedStyle(scroll).paddingBottom);
      const cap = parseFloat(getComputedStyle(el).maxBlockSize);
      const available =
        scroll.getBoundingClientRect().top +
        scroll.clientHeight -
        padding -
        gridRect.top;
      const heights = [...el.children].map(
        (card) => card.getBoundingClientRect().height,
      );
      return {
        height: gridRect.height,
        expected: Math.min(available, cap),
        rowDelta: Math.max(...heights) - Math.min(...heights),
      };
    });
    expect(tall.height).toBeGreaterThan(compactHeight + 32);
    expect(Math.abs(tall.height - tall.expected)).toBeLessThan(8);
    expect(tall.rowDelta).toBeLessThan(1);
    await assertCardBounds(layout + " tall viewport");
    await select("AQs", 4);
    await expect(
      cards.first().getByRole("group", { name: "组合行动频率" }),
    ).toBeVisible();
    await assertCardBounds(layout + " suited with action detail");
    await page.setViewportSize({ width: 1480, height: 740 });
    console.log(
      layout,
      "matrix click, card body/keyboard, 3×4, height",
      compactHeight,
      "→",
      tall.height,
    );
  }

  await page.goto(base + url(saved.key) + "&offlinePath=0.0");
  const deals = page.getByRole("region", { name: "合法公共牌" });
  await expect(deals).toContainText("当前行动线的条件发牌概率");
  const probabilities = (
    await deals.getByRole("button").locator("small").allTextContents()
  ).map((text) => parseFloat(text));
  expect(probabilities).toHaveLength(49);
  expect(
    probabilities.reduce((sum, probability) => sum + probability, 0),
  ).toBeCloseTo(100, 1);
  expect(new Set(probabilities).size).toBeGreaterThan(1);
  console.log("Assistant icon, action paint and conditional deals passed.");

  if (!inspectorOnly) {
    await page.goto(base + "/solver/real?new=1");
    const choose = (label: string) =>
      page.getByRole("button", { name: label, exact: true });
    await page.getByRole("tab", { name: "计算", exact: true }).click();
    await choose("GPU").click();
    await page.getByLabel("GPU 保存方式").selectOption("full");
    const report = page.getByRole("table", { name: "GPU 预检资源" });
    const run = choose("开始分析并保存").filter({ visible: true });
    for (const limit of ["4096", "1"]) {
      await page.getByLabel("GPU 显存上限").fill(limit);
      const reply = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/analysis/resident-flop") &&
          r.request().postDataJSON()?.op === "plan",
        { timeout: 35000 },
      );
      await choose("预检资源").filter({ visible: true }).click();
      const r = await reply;
      expect(r.ok(), await r.text()).toBe(true);
      const plan = await r.json();
      await expect(report.locator("tbody tr")).toHaveCount(5);
      if (limit === "1") {
        expect(plan.supported).toBe(false);
        await expect(
          report.getByRole("row", { name: /显存预算/ }),
        ).toContainText("不足");
        await expect(run).toBeDisabled();
      } else {
        expect(plan.supported, JSON.stringify(plan.resources)).toBe(true);
        await expect(run).toBeEnabled();
      }
      console.log("GPU", limit, JSON.stringify(plan.resources));
    }
  }
  await page.goto(base + "/play");
  await expect(
    page.getByText("单挑练习", { exact: true }).first(),
  ).toBeVisible();
} finally {
  await browser?.close();
  await runtime?.close();
  await rm(dir, { recursive: true, force: true });
}
