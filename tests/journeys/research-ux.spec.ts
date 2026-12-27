import { test, expect } from "./test";
import { test as browserTest } from "@playwright/test";
import type { HandView, HandSummary } from "../../src/modules/play/domain";
import type { ReviewReport } from "../../src/modules/play/review";
import {
  blankStudio,
  pairKey,
  parseStudio,
  transfer,
  slots,
} from "../../src/modules/analysis/studio-session";
import {
  generateRange,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model";
import { capacity, editSlot } from "../../src/modules/analysis/studio-line";
import { profileAllocation } from "../../src/modules/analysis/range-studio-profile";
import {
  effectiveStudyRanges,
  parseRange,
} from "../../src/modules/analysis/range-text";

for (const locale of ["zh-CN", "en"] as const) {
  browserTest(
    `Range Studio unsaved generated range can be clipped once (${locale})`,
    async ({ page }, testInfo) => {
      const data = blankStudio();
      const key = pairKey();
      await page.addInitScript(
        ({ key, data }) => {
          if (!localStorage.getItem(key))
            localStorage.setItem(key, JSON.stringify(data));
        },
        { key, data },
      );
      await page.goto("/ranges");
      await page.locator(".product-language-select").selectOption(locale);
      const en = locale === "en";
      const button = (zh: string, english: string) =>
        page.getByRole("button", { name: en ? english : zh, exact: true });
      const matrix = () =>
        page
          .locator("[data-range-cell]")
          .evaluateAll((cells) =>
            cells.map((cell) => [
              cell.getAttribute("title"),
              cell.firstElementChild?.getAttribute("style"),
            ]),
          );
      const stored = () =>
        page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key);
      const original = await matrix();
      expect(original).toHaveLength(169);
      expect(weightedCombos(data.ranges.open)).toBeGreaterThan(1);
      async function generate(shape: "linear" | "polar", pct: number) {
        await button("生成范围", "Generate range").click();
        await (
          shape === "linear"
            ? button("线性", "Linear")
            : button("极化", "Polarized")
        ).click();
        await page
          .getByRole("spinbutton", {
            name: en ? /Target coverage/ : /目标覆盖率/,
          })
          .fill(String(pct));
        expect(await matrix()).not.toEqual(original);
        return matrix();
      }
      const clip = button("裁剪", "Clip");
      const lower = page.getByRole("spinbutton", {
        name: en ? /Exclude top/ : /排除前段/,
      });
      const upper = page.getByRole("spinbutton", {
        name: en ? /Clip at/ : /截取至/,
      });
      const shape = en ? "polar" : "linear";
      const pct = 13.25;
      const first = await generate(shape, pct);
      await clip.click();
      await expect(upper).toHaveValue("100");
      await expect(lower).toHaveValue("0");
      expect(await matrix()).toEqual(first);
      await upper.fill("63");
      await lower.fill("11");
      const clipped = await matrix();
      expect(clipped).not.toEqual(first);
      expect((await stored()).ranges).toEqual(data.ranges);
      await page.screenshot({
        path: testInfo.outputPath("crop-unsaved-" + locale + ".png"),
      });
      // Leaving crop mode restores the uncommitted generated draft, not the
      // earlier saved range and not the already-cropped output.
      await (
        shape === "linear"
          ? button("线性", "Linear")
          : button("极化", "Polarized")
      ).click();
      expect(await matrix()).toEqual(first);
      await clip.click();
      await expect(upper).toHaveValue("100");
      await upper.fill("63");
      await lower.fill("11");
      expect(await matrix()).toEqual(clipped);
      await button("取消预览", "Cancel preview").click();
      expect(await matrix()).toEqual(original);
      expect((await stored()).ranges).toEqual(data.ranges);

      await generate(shape, pct);
      await page
        .getByRole("spinbutton", {
          name: en ? /Target coverage/ : /目标覆盖率/,
        })
        .fill("0");
      await clip.click();
      await expect(
        page.getByRole("button", {
          name: en ? /^Apply to SB Open/ : /^应用到 SB 开池/,
        }),
      ).toBeDisabled();
      expect((await stored()).ranges).toEqual(data.ranges);
      await button("取消预览", "Cancel preview").click();

      expect(await generate(shape, pct)).toEqual(first);
      await clip.click();
      await upper.fill("63");
      await lower.fill("11");
      await button("应用到 SB 开池", "Apply to SB Open").click();
      const generated = profileAllocation({shape,context:{sizes:data.sizes,slot:"open"},capacity:capacity(data.ranges,"open"),parentMass:1326,basis:"deck",percent:pct}).weights;
      const expected = editSlot(
        data.ranges,
        "open",
        generateRange("band", 63, generated, 11),
      );
      await expect.poll(async () => (await stored()).ranges).toEqual(expected);
      expect(await matrix()).toEqual(clipped);
      expect(Object.keys(expected.open).length).toBeLessThanOrEqual(1326);
      expect(
        Object.entries(expected.open).every(
          ([c, w]) => w > 0 && w <= generated[c],
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath("crop-applied-" + locale + ".png"),
      });
      await button("撤销范围编辑", "Undo range edit").click();
      await expect
        .poll(async () => (await stored()).ranges)
        .toEqual(data.ranges);
      await button("重做范围编辑", "Redo range edit").click();
      await expect.poll(async () => (await stored()).ranges).toEqual(expected);
      // The applied slot and its dependent reaches must reach the solver handoff unchanged.
      const next = transfer({ ...data, ranges: expected }, slots.open[1]);
      await page
        .getByRole("button", {
          name: en ? /New postflop study/ : /新建翻后研究/,
        })
        .click();
      const transferred = await page.evaluate(
        () => history.state.usr.studioDraft,
      );
      expect(parseRange(transferred.oop)).toEqual(parseRange(next.oop));
      expect(parseRange(transferred.ip)).toEqual(parseRange(next.ip));
      // Verify the actual solver-facing case request after board blockers,
      // without launching a solve. Preserve original draft frequencies too.
      const board = "2c 3d 7h 8s 9c";
      await page
        .getByRole("textbox", { name: en ? "Board" : "公共牌", exact: true })
        .fill(board);
      await page
        .getByRole("tab", { name: en ? "Compute" : "计算", exact: true })
        .click();
      const request = page.waitForRequest(
        (r) =>
          r.url().endsWith("/api/analysis/call") &&
          r.method() === "POST" &&
          r.postDataJSON()?.tool === "real_case_create",
      );
      await page
        .getByRole("button", {
          name: en ? /Save inputs and run preflight/ : /保存输入并预检/,
        })
        .click();
      const received = await request;
      const payload = received.postDataJSON().input;
      expect(payload.ranges).toEqual(
        effectiveStudyRanges(next.oop, next.ip, board).ranges.map(
          (r) => r.weights,
        ),
      );
      const response = await received.response();
      expect(await response?.json()).toMatchObject({ ok: true });
    },
  );
}

browserTest(
  "Range Studio clipping preserves suit weights in a capacity-constrained preview",
  async ({ page }) => {
    const data = blankStudio();
    data.ranges.call = { AsAh: 2000, KsKh: 6000 };
    data.ranges.three = { AsAh: 5000, AdAc: 7500 };
    data.ranges.last = {};
    const key = pairKey();
    await page.addInitScript(
      ({ key, data }) => localStorage.setItem(key, JSON.stringify(data)),
      { key, data },
    );
    await page.goto("/ranges");
    await page
      .getByRole("complementary")
      .getByRole("button", { name: /^BB 跟注/ })
      .click();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("生成范围").click();
    await button("线性").click();
    await page.getByRole("spinbutton", { name: /目标覆盖率/ }).fill("1");
    await button("裁剪").click();
    await button("严格区间").click();
    await page.getByRole("spinbutton", { name: /截取至/ }).fill("25");
    await button("应用到 BB 跟注").click();
    const limit = capacity(data.ranges, "call");
    const source = profileAllocation({shape:"linear",context:{sizes:data.sizes,slot:"call"},capacity:limit,parentMass:1326,basis:"deck",percent:1}).weights;
    const clipped = generateRange("band", 25, source);
    await expect
      .poll(() =>
        page.evaluate(
          (key) => JSON.parse(localStorage.getItem(key)!).ranges,
          key,
        ),
      )
      .toEqual(editSlot(data.ranges, "call", clipped));
    expect(clipped.AsAh / clipped.AdAc).toBe(2);
  },
);

browserTest(
  "Range Studio 裁剪默认保留整段；只在进入裁剪时重置端点",
  async ({ page }, testInfo) => {
    await page.addInitScript(
      ({ key, data }) => localStorage.setItem(key, JSON.stringify(data)),
      {
        key: pairKey(),
        data: blankStudio(),
      },
    );
    await page.goto("/ranges");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const upper = page.getByRole("spinbutton", { name: /截取至/ });
    const lower = page.getByRole("spinbutton", { name: /排除前段/ });
    const matrix = () =>
      page
        .locator("[data-range-cell]")
        .evaluateAll((cells) =>
          cells.map((cell) => [
            cell.getAttribute("title"),
            cell.firstElementChild?.getAttribute("style"),
          ]),
        );
    await expect(page.locator("[data-range-cell]")).toHaveCount(169);
    const original = await matrix();
    expect(original).toHaveLength(169);
    await button("生成范围").click();
    await button("裁剪").click();
    await expect(lower).toHaveValue("0");
    await expect(upper).toHaveValue("100");
    expect(await matrix()).toEqual(original);
    await page.screenshot({ path: testInfo.outputPath("crop-default.png") });
    await testInfo.attach("crop-default", {
      path: testInfo.outputPath("crop-default.png"),
      contentType: "image/png",
    });
    await upper.fill("63");
    await lower.fill("11");
    await expect(upper).toHaveValue("63");
    expect(await matrix()).not.toEqual(original);
    await button("取消预览").click();
    expect(await matrix()).toEqual(original);
    await button("生成范围").click();
    await button("裁剪").click();
    await expect(upper).toHaveValue("100");
    await expect(lower).toHaveValue("0");
    await button("应用到 SB 开池").click();
    expect(await matrix()).toEqual(original);
  },
);

test("Range Studio 微调按当前覆盖起步，预览可取消、应用后能撤销", async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, data }) => localStorage.setItem(key, JSON.stringify(data)),
    {
      key: pairKey(),
      data: blankStudio(),
    },
  );
  await page.goto("/ranges");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const preview = page.getByLabel("应用前后覆盖率").locator("strong");
  const opener = page.getByRole("complementary").getByRole("button").first();
  const matrix = () =>
    page
      .locator("[data-range-cell]")
      .evaluateAll((cells) =>
        cells.map((c) => [
          c.getAttribute("title"),
          c.firstElementChild?.getAttribute("style"),
        ]),
      );
  await expect(page.locator("[data-range-cell]")).toHaveCount(169);
  const original = await matrix();
  expect(original).toHaveLength(169);
  await button("生成范围").click();
  await expect(button("微调")).toHaveAttribute("aria-pressed", "true");
  expect(await matrix()).toEqual(original);
  await expect(preview).toHaveText("75%");
  await expect(button("拟合")).toHaveCount(0);
  await button("+0.1").click();
  await expect(preview).toHaveText("75.1%");
  await page
    .getByRole("slider", { name: "目标覆盖率滑块" })
    .press("ArrowRight");
  await expect(preview).toHaveText("75.11%");
  await button("线性").click();
  await button("微调").click();
  await expect(preview).toHaveText("75.11%");
  await button("当前").click();
  expect(await matrix()).toEqual(original);
  await button("+1").click();
  await button("取消预览").click();
  await expect(opener).toContainText("75%");
  await button("生成范围").click();
  await expect(preview).toHaveText("75%");
  await button("-1").click();
  await button("应用到 SB 开池").click();
  await expect(opener).toContainText("74%");
  const applied = await matrix();
  await button("生成范围").click();
  await expect(preview).toHaveText("74%");
  expect(await matrix()).toEqual(applied);
  await button("取消预览").click();
  await button("撤销范围编辑").click();
  await expect(opener).toContainText("75%");
});

test("Range Studio 跟注拟合使用导入包，限制上限并可整线撤销", async ({
  page,
}) => {
  const lines = (["BTN", "UTG", "HJ", "CO"] as const).map((opener) => {
    const d = blankStudio([opener, "BB"]);
    d.reference = "同组样本";
    d.ranges = {
      open: { AsAh: 10000 },
      call: opener === "BTN" ? { QsQh: 5000 } : { KsKh: 5000 },
      three: { KdKc: 8000 },
      defend: { AsAh: 7000 },
      four: { AsAh: 3000 },
      last: { KdKc: 6000 },
    };
    return d;
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/ranges");
  await page.getByLabel("行动线文件").setInputFiles({
    name: "samples.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "riverline-lines/1", lines })),
  });
  await button("确认替换").click();
  await button("跟注拟合").click();
  await button("预览 BB 跟开池").click();
  await expect(button("拟合")).toHaveAttribute("aria-pressed", "true");
  await button("取消预览").click();
  const rail = page.getByRole("complementary");
  await rail.getByRole("button", { name: /^BB 3-bet/ }).click();
  await rail.getByRole("button", { name: /^BTN 4-bet/ }).click();
  await rail.getByRole("button", { name: /面对 4-bet/ }).click();
  await button("生成范围").click();
  await button("拟合").click();
  await page.getByRole("spinbutton", { name: /目标覆盖率/ }).fill("100");
  await expect(page.getByText(/目标超过可用上限/)).toBeVisible();
  const last = async () => parseStudio(await page.evaluate(
    (key) => localStorage.getItem(key)!, pairKey(["BTN", "BB"]),
  )).ranges.last;
  await button("应用到 BB 跟注").click();
  await expect.poll(last).toEqual({ KdKc: 8000 });
  await expect(rail.getByRole("button", { name: /面对 4-bet/ })).toContainText(
    "0.06%",
  );
  await button("撤销范围编辑").click();
  await expect(rail.getByRole("button", { name: /面对 4-bet/ })).toContainText(
    "0.045%",
  );
  await expect.poll(last).toEqual({ KdKc: 6000 });
  await page.getByLabel("4-bet 至", { exact: true }).fill("25");
  await button("生成范围").click();
  await expect(button("拟合")).toBeDisabled();
});

test("Range Studio 整包预览使用本席分母，确认后只替换所选位置", async ({
  page,
}) => {
  const hu = blankStudio();
  const six = blankStudio(["CO", "BTN"]);
  six.reference = "六人桌样本";
  six.ranges.open = { AsAh: 4000 };
  six.ranges.defend = { AsAh: 1000 };
  six.ranges.three = { KsKh: 10000 };
  six.anchors.defend = [six.ranges.defend];
  const pack = {
    name: "lines.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ format: "riverline-lines/1", lines: [six, hu] }),
    ),
  };
  await page.goto("/ranges");
  // Establish the previously saved HU line by importing an explicit fixture.
  // Fresh studios intentionally have no bet sizes or ranges.
  await page.getByLabel("行动线文件").setInputFiles({
    name: "existing-hu.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ format: "riverline-hu-line/1", data: hu }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  const storedHu = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), pairKey());
  await expect.poll(storedHu).toEqual(hu);
  const choose = page.getByRole("combobox", { name: "选择研究行动线" });
  const load = async () => page.getByLabel("行动线文件").setInputFiles(pack);
  await load();
  await expect(choose).toHaveValue("1");
  await choose.selectOption("0");
  await expect(page.getByRole("dialog")).toContainText("25.00%");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "SB · 开池 2.5" }),
  ).toBeVisible();
  expect(await storedHu()).toEqual(hu);
  await load();
  await choose.selectOption("0");
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(
    page.getByRole("heading", { name: "CO · 开池 2.5" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^BTN 3-bet/ }).click();
  await expect(page.getByText("其余", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: /^CO 跟注/ }).click();
  await expect(page.getByTitle("应用锚点")).toBeVisible();
  await page.getByRole("button", { name: "HU", exact: true }).click();
  await expect(
    page.getByRole("complementary").getByRole("button").first(),
  ).toContainText("75%");
  expect(await storedHu()).toEqual(hu);
});

test("统一研究：原手记录、旧链接、真实混频与曲线、回放和同场练习", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  async function call<T>(
    tool: string,
    input: Record<string, unknown> = {},
  ): Promise<T> {
    for (let i = 0; i < 8; i++) {
      const s = await (await request.get("/api/analysis/session")).json();
      const r = await (
        await request.post("/api/analysis/call", {
          headers: { "X-Riverline-Session": s.token },
          data: {
            tool,
            input: {
              workspaceId: "local",
              requestId: crypto.randomUUID(),
              expectedRevision: s.revision,
              ...input,
            },
          },
        })
      ).json();
      if (r.code === "REVISION_CONFLICT") continue;
      expect(r.ok, JSON.stringify(r)).toBe(true);
      return r.data;
    }
    throw Error("workspace stayed busy");
  }
  let hand: HandView | undefined, report: ReviewReport | undefined;
  // The focused repair gate requires a closed real fixture; a normal fresh suite can create one.
  const existing = await call<HandSummary[]>("game_list");
  for (const h of existing
    .slice(0, 10)
    .filter((h) => h.complete && h.players === 2)) {
    try {
      const r = await call<ReviewReport>("game_review_report", {
        handId: h.id,
        readOnly: true,
      });
      if (
        r.nodes.some(
          (n) => n.solutionId && n.actions?.some((a) => a.action === "Check"),
        )
      ) {
        hand = await call<HandView>("game_get", { handId: h.id });
        report = r;
        break;
      }
    } catch {
      /* A hand without a saved report is not a numerical fixture. */
    }
  }
  if (process.env.RIVERLINE_STUDY_REUSE === "1")
    expect(
      hand,
      "saved real hand with a Check solution is required",
    ).toBeTruthy();
  if (!hand) {
    hand = await call<HandView>("game_create", {
      players: 2,
      botId: "hu-practical/1",
      stackBb: 100,
      positionMode: "fixed",
      fixedPosition: 0,
    });
    for (let i = 0; i < 40 && !hand.complete; i++) {
      const a: HandView["legal"][number] | undefined =
        hand.legal.find((a) => a.kind === "check") ??
        hand.legal.find((a) => a.kind === "call");
      expect(a).toBeTruthy();
      hand = await call<HandView>("game_act", {
        handId: hand.id,
        handRevision: hand.revision,
        kind: a!.kind,
      });
    }
    expect(hand.complete).toBe(true);
    for (let i = 0; i < 400; i++) {
      report = await call<ReviewReport>("game_review_report", {
        handId: hand.id,
        readOnly: true,
      });
      if (
        report.nodes.some(
          (n) => n.solutionId && n.actions?.some((a) => a.action === "Check"),
        )
      )
        break;
      await page.waitForTimeout(250);
    }
  }
  const h = hand!,
    r = report!,
    selected = r.nodes.find(
      (n) => n.solutionId && n.actions?.some((a) => a.action === "Check"),
    )!;
  expect(selected).toBeTruthy();
  const before = await call<{ jobs: { ref: { id: string } }[] }>(
    "real_workspace_get",
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/play?hand=${h.id}`);
  await expect(
    page.getByRole("navigation", { name: "主导航" }).getByRole("link"),
  ).toHaveCount(2);
  const result = page.getByLabel("本手结果", { exact: true });
  await expect(result.getByRole("button")).toHaveCount(2);
  await result.getByRole("button", { name: "进入研究", exact: true }).click();
  await expect(page).toHaveURL(/\/solver\/real\?.*hand=/);
  await expect(page.getByLabel("原手研究", { exact: true })).toContainText(
    `第 ${h.number} 手`,
  );
  // Compatibility includes exact historical report and decision identity.
  await page.goto(
    `/hands?hand=${h.id}&decision=${selected.sequence}&report=${r.reportId}`,
  );
  await expect(page).toHaveURL(/\/solver\/real\?.*session=/);
  expect(new URL(page.url()).searchParams.get("decision")).toBe(
    String(selected.sequence),
  );
  expect(new URL(page.url()).searchParams.get("report")).toBe(r.reportId);
  const work = page.getByLabel("固定解研究工作台", { exact: true });
  await expect(work).toBeVisible();
  await work
    .getByLabel("矩阵视图", { exact: true })
    .getByRole("button", { name: "策略", exact: true })
    .click();
  await expect(
    work.getByText("正在读取当前节点完整范围与策略…", { exact: true }),
  ).toBeHidden({ timeout: 60000 });
  const matrix = work.getByLabel("真实结果矩阵", { exact: true });
  await expect(matrix.getByRole("button")).toHaveCount(169);
  const check = work.locator('[data-action="Check"]');
  await expect(check).toContainText("%");
  expect(
    await check.evaluate((e) => getComputedStyle(e).backgroundColor),
  ).not.toBe("rgba(0, 0, 0, 0)");
  expect(
    await matrix
      .getByRole("button")
      .first()
      .evaluate((e) => e.getBoundingClientRect().width),
  ).toBeGreaterThanOrEqual(34);
  await work.getByRole("tab", { name: "筛选", exact: true }).click();
  await work
    .getByRole("button", { name: "成牌筛选 一对", exact: true })
    .click();
  await expect(work.getByLabel("已启用筛选", { exact: true })).toContainText(
    "一对",
  );
  await work
    .getByLabel("已启用筛选", { exact: true })
    .getByRole("button")
    .click();
  await work.getByRole("tab", { name: "组合详情", exact: true }).click();
  await matrix.getByRole("button", { name: "AA", exact: true }).click();
  await expect(work.getByLabel("具体组合明细", { exact: true })).toContainText(
    "AA · 具体组合",
  );
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await work.scrollIntoViewIfNeeded();
    const cell = await matrix.getByRole("button").first().boundingBox();
    expect(cell!.width).toBeGreaterThanOrEqual(34);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: process.env.RIVERLINE_E2E_OUTPUT + `/strategy-${width}.png`,
    });
  }
  await page.evaluate(() => {
    document.body.style.zoom = "1.25";
  });
  expect(
    await matrix
      .getByRole("button")
      .first()
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: process.env.RIVERLINE_E2E_OUTPUT + "/strategy-css-125.png",
  });
  await page.evaluate(() => {
    document.body.style.zoom = "";
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await work.getByRole("tab", { name: "双方范围", exact: true }).click();
  const chart = work.getByRole("region", { name: "双方范围分布", exact: true });
  await expect(
    chart.getByRole("img", { name: /权益的条件概率加权分位阶梯图/ }),
  ).toBeVisible({ timeout: 60000 });
  await expect(
    work.getByLabel("OOP范围矩阵", { exact: true }).getByRole("button"),
  ).toHaveCount(169);
  await expect(
    work.getByLabel("IP范围矩阵", { exact: true }).getByRole("button"),
  ).toHaveCount(169);
  await chart.getByRole("slider").fill("75");
  await chart
    .getByRole("button", { name: "定位此组合", exact: true })
    .first()
    .click();
  await chart.getByText("EV 分布", { exact: true }).click();
  await expect(
    chart.getByRole("img", { name: /EV的条件概率加权分位阶梯图/ }),
  ).toBeVisible();
  await chart.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: process.env.RIVERLINE_E2E_OUTPUT + "/ranges-and-curve.png",
  });
  await page.getByRole("button", { name: "原手行动回放", exact: true }).click();
  const replay = page.getByLabel("原手行动前回放", { exact: true });
  await expect(replay).toContainText("行动前底池");
  await replay
    .getByRole("button", { name: "上一原手行动", exact: true })
    .click();
  await expect(page.getByLabel("原手研究", { exact: true })).toContainText(
    `原决定 ${selected.sequence}`,
  );
  await expect(replay).toBeVisible();
  await page.getByRole("link", { name: "返回本场练习", exact: true }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === "/play" && url.searchParams.get("hand") === h.id,
  );
  const returned = await call<HandView>("game_get", { handId: h.id });
  expect(returned.events).toEqual(h.events);
  expect(returned.session?.handIndex).toBe(h.session?.handIndex);
  await page.goto("/solver/real");
  await expect(
    page.getByLabel("翻前全范围矩阵", { exact: true }).getByRole("button"),
  ).toHaveCount(169);
  await page.getByRole("button", { name: "手牌记录", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "手牌记录", exact: true });
  await expect(drawer.getByLabel("手牌列表", { exact: true })).toContainText(
    `第 ${h.number} 手`,
  );
  await page.keyboard.press("Escape");
  await expect(drawer).not.toBeVisible();
  await page.getByRole("link", { name: "新建", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "研究配置面板", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const after = await call<{ jobs: { ref: { id: string } }[] }>(
    "real_workspace_get",
  );
  expect(after.jobs.map((j) => j.ref.id).sort()).toEqual(
    before.jobs.map((j) => j.ref.id).sort(),
  );
  expect(errors).toEqual([]);
});

test("Range Studio 滑块跨过空预览后仍可拖出轨道、折返并精确应用", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1904, height: 836 });
  await page.goto("/ranges");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  // Deliberately establish the prior 75% range through the actual editor.
  // Undo must restore this edit, not a former product default.
  await page.getByLabel("初始筹码", { exact: true }).fill("100");
  await page.getByLabel("开池至", { exact: true }).fill("2.5");
  await button("生成范围").click();
  await button("线性").click();
  await page.getByRole("spinbutton", { name: /目标覆盖率/ }).fill("75");
  await button("应用到 SB 开池").click();
  await expect(
    page.getByRole("complementary").getByRole("button").first(),
  ).toContainText("75%");
  await button("生成范围").click();
  await button("线性").click();
  const slider = page.getByRole("slider", { name: "目标覆盖率滑块" });
  const target = page.getByRole("spinbutton", { name: /目标覆盖率/ });
  const box = await slider.boundingBox();
  if (!box) throw new Error("缺少目标覆盖率滑块");
  const { x, width } = box;
  const y = box.y + box.height / 2;
  await page.mouse.move(x + 1, y);
  await page.mouse.down();
  await expect(target).toHaveValue("0");
  const preview = page.getByLabel("应用前后覆盖率").locator("strong");
  await expect(preview).toHaveText("0%");
  await expect(button("应用到 SB 开池")).toBeDisabled();
  await page.mouse.move(x + width + 20, y - 40, { steps: 12 });
  await expect(target).toHaveValue("100");
  await expect(preview).toHaveText("100%");
  await page.mouse.move(x - 30, y + 60, { steps: 8 });
  await expect(target).toHaveValue("0");
  await page.mouse.move(x + width / 2, y, { steps: 6 });
  await page.mouse.up();
  await expect(target).toHaveValue("50");
  await slider.press("ArrowRight");
  await expect(target).toHaveValue("50.25");
  await expect(preview).toHaveText("50.25%");
  await button("应用到 SB 开池").click();
  await expect(
    page.getByRole("complementary").getByRole("button").first(),
  ).toContainText("50.25%");
  await button("撤销范围编辑").click();
  await expect(
    page.getByRole("complementary").getByRole("button").first(),
  ).toContainText("75%");
});

test("Range Studio 从首入展开，六人桌盲位战保留 SB 翻后先行动", async ({
  page,
}) => {
  await page.goto("/ranges");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const rail = page.getByRole("complementary");
  const stack = page.getByLabel("初始筹码", { exact: true });
  const open = page.getByLabel("开池至", { exact: true });
  const three = page.getByLabel("3-bet 至", { exact: true });
  const createStudy = page.getByRole("button", { name: /新建翻后研究/ });
  await expect(stack).toHaveValue("");
  await expect(open).toHaveValue("");
  await expect(rail.getByRole("button").first()).toContainText("0%");
  await expect(createStudy).toBeDisabled();
  await stack.fill("100");
  await open.fill("2.5");
  await three.fill("10");
  await expect(
    page.getByRole("heading", { name: "SB · 开池 2.5" }),
  ).toBeVisible();
  await expect(rail.getByText(/面对 3-bet/)).toHaveCount(0);
  await rail.getByRole("button", { name: /^BB 3-bet/ }).click();
  await expect(rail.getByText(/面对 3-bet/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "SB · 开池 2.5" }),
  ).toBeVisible();
  await button("六人桌").click();
  await page.getByLabel("开池位置").selectOption("SB");
  await expect(page.getByLabel("应对位置")).toHaveValue("BB");
  await expect(stack).toHaveValue("");
  await expect(open).toHaveValue("");
  await expect(createStudy).toBeDisabled();
  await stack.fill("100");
  await open.fill("3");
  // Explicit, non-overlapping legal test ranges instead of implicit defaults.
  await page
    .locator("[data-range-cell]")
    .filter({ hasText: /^AA$/ })
    .click();
  await button("应用到本牌类").click();
  await rail.getByRole("button", { name: /^BB 跟注/ }).click();
  await page
    .locator("[data-range-cell]")
    .filter({ hasText: /^KK$/ })
    .click();
  await button("应用到本牌类").click();
  await button("新建翻后研究　→").click();
  await expect(page.getByLabel("根底池 bb", { exact: true })).toHaveValue("6");
  await expect(page.getByRole("button", { name: /OOP SB 范围/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /IP BB 范围/ })).toBeVisible();
  const draft = await page.evaluate(() => history.state.usr.studioDraft);
  const oop = Object.keys(parseRange(draft.oop));
  const ip = Object.keys(parseRange(draft.ip));
  expect(oop).toHaveLength(6);
  expect(ip).toHaveLength(6);
  expect(oop.every((c) => c[0] === "A" && c[2] === "A")).toBe(true);
  expect(ip.every((c) => c[0] === "K" && c[2] === "K")).toBe(true);
});

// The compact desktop build exposes the actual floating research assistant.
// This test does not need a solver archive or a model profile.
browserTest(
  "compact assistant drags from the logo, saves position and still opens",
  async ({ page }) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/solver/real?new=1");
    const launcher = page.getByRole("button", {
      name: "AI 研究助手",
      exact: true,
    });
    const panel = page.locator("#rl-research-assistant");
    await expect(launcher).toBeVisible();
    await expect(launcher.locator("img")).toHaveAttribute("draggable", "false");
    const before = await launcher.boundingBox();
    expect(before).not.toBeNull();
    const x = before!.x + before!.width / 2,
      y = before!.y + before!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 220, y - 160, { steps: 15 });
    await page.mouse.up();
    await expect
      .poll(async () => Math.round((await launcher.boundingBox())!.x))
      .toBe(Math.round(before!.x - 220));
    await expect(panel).toHaveAttribute("data-open", "false");
    const moved = await launcher.boundingBox();
    await page.reload();
    await expect(launcher).toBeVisible();
    await expect
      .poll(async () => Math.round((await launcher.boundingBox())!.x))
      .toBe(Math.round(moved!.x));
    await expect
      .poll(async () => Math.round((await launcher.boundingBox())!.y))
      .toBe(Math.round(moved!.y));
    await launcher.click();
    await expect(panel).toHaveAttribute("data-open", "true");
    await page
      .getByRole("button", { name: "收起研究助手", exact: true })
      .click();
    await expect(launcher).toBeVisible();
    await page.setViewportSize({ width: 900, height: 800 });
    await expect
      .poll(async () => {
        const b = await launcher.boundingBox();
        return (
          !!b &&
          b.x >= 8 &&
          b.y >= 8 &&
          b.x + b.width <= 892 &&
          b.y + b.height <= 792
        );
      })
      .toBe(true);
    await launcher.click();
    await expect(panel).toHaveAttribute("data-narrow", "true");
    const key = "riverline.assistant.dock.v1";
    const previous = await page.evaluate((k) => localStorage.getItem(k), key);
    const header = await panel.locator(".rl-tutor-bar strong").boundingBox();
    await page.mouse.move(header!.x + 15, header!.y + 15);
    await page.mouse.down();
    await page.mouse.move(header!.x + 95, header!.y + 70, { steps: 8 });
    await page.mouse.up();
    // The narrow fullscreen panel has no movable viewport; hidden position must not drift.
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(
      previous,
    );
    await page.getByRole("button", { name: "返回牌桌", exact: true }).click();
    await expect(launcher).toBeVisible();
  },
);

// The launcher opens an overlay by default, even on wide desktop viewports.
// Only an explicit pin changes the layout, and narrow screens never dock.
browserTest(
  "compact assistant opens floating by default and remembers an explicit pin",
  async ({ page }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.addInitScript(() => {
      // Old versions saved geometry, not an explicit dock preference.
      const key = "riverline.assistant.dock.v1";
      if (!localStorage.getItem(key))
        localStorage.setItem(
          key,
          JSON.stringify({
            x: 1,
            y: 1,
            width: 442,
            height: 710,
            dockWidth: 480,
          }),
        );
    });
    await page.goto("/solver/real?new=1");
    const launcher = page.getByRole("button", {
      name: "AI 研究助手",
      exact: true,
    });
    const panel = page.locator("#rl-research-assistant");
    const pin = panel.locator(".rl-pin");
    const workspace = page.locator(".product-workspace");
    const width = async () =>
      Math.round((await workspace.boundingBox())!.width);
    const close = page.getByRole("button", {
      name: "收起研究助手",
      exact: true,
    });
    await expect(launcher).toBeVisible();
    const originalWidth = await width();
    await launcher.click();
    await expect(panel).toHaveAttribute("data-open", "true");
    await expect(panel).toHaveAttribute("data-docked", "false");
    await expect(pin).toHaveAttribute("aria-pressed", "false");
    await expect.poll(width).toBe(originalWidth);
    await page.screenshot({
      path: testInfo.outputPath("default-floating.png"),
    });
    await close.click();
    await launcher.click();
    await expect(panel).toHaveAttribute("data-docked", "false");
    await expect.poll(width).toBe(originalWidth);

    await pin.click();
    await expect(panel).toHaveAttribute("data-docked", "true");
    await expect.poll(width).toBeLessThan(originalWidth);
    await page.screenshot({ path: testInfo.outputPath("explicit-pin.png") });
    await close.click();
    await expect.poll(width).toBe(originalWidth);
    await launcher.click();
    await expect(panel).toHaveAttribute("data-docked", "true");
    await page.reload();
    await launcher.click();
    await expect(panel).toHaveAttribute("data-docked", "true");

    // Mid-size windows do not reserve a sidebar. A stored pin must become an
    // overlay, without displacing the table or losing the desktop preference.
    await page.setViewportSize({ width: 1200, height: 800 });
    await expect(panel).toHaveAttribute("data-narrow", "false");
    await expect(panel).toHaveAttribute("data-docked", "false");
    await expect(pin).toBeHidden();
    const floatingWidth = await width();
    await close.click();
    await expect.poll(width).toBe(floatingWidth);
    await launcher.click();

    await page.setViewportSize({ width: 900, height: 800 });
    await expect(panel).toHaveAttribute("data-narrow", "true");
    await expect(panel).toHaveAttribute("data-docked", "false");
    await expect(pin).toBeHidden();
    await expect
      .poll(() => panel.boundingBox())
      .toEqual({
        x: 8,
        y: 8,
        width: 884,
        height: 784,
      });
    await page.screenshot({ path: testInfo.outputPath("narrow.png") });
    await page.getByRole("button", { name: "返回牌桌", exact: true }).click();
    await expect(launcher).toBeVisible();

    await page.setViewportSize({ width: 1600, height: 1000 });
    await launcher.click();
    await expect(panel).toHaveAttribute("data-docked", "true");
    await pin.click();
    await expect(panel).toHaveAttribute("data-docked", "false");
    await expect.poll(width).toBe(originalWidth);
    await page.reload();
    await launcher.click();
    await expect(panel).toHaveAttribute("data-docked", "false");
    await expect.poll(width).toBe(originalWidth);
  },
);
browserTest("CPU progress is bound to its own job even when an unrelated late reply arrives", async ({ page }) => {
  browserTest.skip(process.env.VITE_COMPACT_TRIAL !== "1", "Requires compact production build");
  const idA="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",idB="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const digestA="a".repeat(64),digestB="b".repeat(64);
  const requests: { id?:string; owner?:string }[]=[];
  let running=false,polls=0;
  await page.route("**/api/compact",async route=>{
    const q=JSON.parse(route.request().postData()??"{}");
    let response: unknown;
    if(q.action==="list") response={entries:[],threads:1,home:"fixture",cap:1,revision:"fixture"};
    else if(q.action==="capabilities") response={threads:1,storageTargets:["s3-valued-compact/1"]};
    else if(q.action==="plan") response={stage:"planned",id:idA,plan:{nodes:17,ram:1,room:2,estimate:1,disk:1,blocked:[],targetIntent:q.targetIntent}};
    else if(q.action==="run"){
      running=true;
      response={stage:"running",id:idA,name:"A"};
    }else if(q.action==="status"){
      requests.push({id:q.id,owner:q.owner});
      if(!running) response={stage:"idle"};
      else {
        polls++;
        if(polls===1 || !q.id) response={stage:"saved",id:idB,key:digestB,name:"B"};
        else if(polls===2) {
          await route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"temporary transport failure"})});
          return;
        } else response={stage:"saved",id:idA,key:digestA,name:"A"};
      }
    }else response={stage:"idle"};
    await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(response)});
  });
  await page.goto("/solver/real?new=1");
  await page.getByLabel("根底池 bb", { exact: true }).fill("10");
  await page.getByLabel("有效后手 bb", { exact: true }).fill("10");
  await page.getByLabel("公共牌", { exact: true }).fill("2c 3d 7h");
  await page.getByRole("tab",{name:"计算",exact:true}).click();
  await page.getByRole("button",{name:"预检资源",exact:true}).click();
  await page.getByRole("button",{name:"开始分析并保存",exact:true}).click();
  await expect(page).toHaveURL(new RegExp(digestA),{timeout:15000});
  expect(requests[0]).toEqual({id:undefined,owner:"desktop"});
  expect(requests.slice(1)).toEqual([
    {id:idA,owner:"desktop"},{id:idA,owner:"desktop"},{id:idA,owner:"desktop"},
  ]);
});

// A local scripted model makes waiting, cancellation and failures deterministic;
// the production browser and actual local agent service are exercised.
browserTest(
  "compact assistant shows live model activity and stops cleanly",
  async ({ page }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    const { createServer } = await import("node:http");
    let requests = 0;
    let release: (() => void) | undefined;
    const provider = createServer((req, res) => {
      requests++;
      req.resume();
      if (requests === 3) {
        res.writeHead(503).end();
        return;
      }
      release = () => {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: { content: "本轮已完成本机模型演示。" },
              },
            ],
            usage: { prompt_tokens: 3, completion_tokens: 5 },
          }),
        );
      };
    });
    await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
    const address = provider.address();
    expect(address && typeof address !== "string").toBeTruthy();
    try {
      const port = (address as { port: number }).port;
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.goto("/solver/real?new=1");
      await page
        .getByRole("button", { name: "AI 研究助手", exact: true })
        .click();
      await page.getByRole("button", { name: "模型设置", exact: true }).click();
      await page
        .getByLabel("服务商", { exact: true })
        .selectOption("compatible");
      await page
        .locator(".rl-profile-fields input[maxlength='128']")
        .fill("scripted-local");
      await page
        .locator(".rl-agent-profiles input[type='url']")
        .fill("http://127.0.0.1:" + port + "/chat/completions");
      await page.getByRole("button", { name: "返回问答", exact: true }).click();
      const input = page.getByRole("textbox", {
        name: "研究问题",
        exact: true,
      });
      await input.fill("你好，介绍你自己");
      await input.press("Enter");
      await expect.poll(() => requests).toBe(1);
      const status = page.locator("[data-agent-activity]");
      await expect(status).toHaveAttribute("data-phase", "model");
      await expect(status).toContainText("模型正在分析");
      await expect
        .poll(async () =>
          Number(
            await status
              .locator("[data-elapsed-seconds]")
              .getAttribute("data-elapsed-seconds"),
          ),
        )
        .toBeGreaterThanOrEqual(1);
      await page.screenshot({ path: testInfo.outputPath("model-running.png") });
      await release?.();
      await expect(
        page.getByText("本轮已完成本机模型演示。", { exact: true }),
      ).toBeVisible();
      await expect(status).toHaveCount(0);

      await page.setViewportSize({ width: 900, height: 800 });
      await input.fill("再来一次");
      await input.press("Enter");
      await expect.poll(() => requests).toBe(2);
      await expect(status).toHaveAttribute("data-phase", "model");
      await page.screenshot({
        path: testInfo.outputPath("narrow-running.png"),
      });
      await page.getByRole("button", { name: "停止等待", exact: true }).click();
      await expect(
        page.getByRole("status").filter({hasText:/^已取消本轮。$/}),
      ).toBeVisible();
      await expect(status).toHaveCount(0);

      release?.();
      await input.fill("模拟失败");
      await input.press("Enter");
      await expect.poll(() => requests).toBe(3);
      await expect(page.getByText(/模型服务返回 503/)).toBeVisible();
      await expect(status).toHaveCount(0);
      expect(requests).toBe(3);
    } finally {
      provider.closeAllConnections();
      await new Promise<void>((done) => provider.close(() => done()));
    }
  },
);

browserTest(
  "compact assistant renders public SSE drafts but never treats them as final",
  async ({ page }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    const { createServer } = await import("node:http");
    let requests = 0;
    let release: (() => void) | undefined;
    const first =
      "这是本机脚本提供的公开回答正文，用于观察流式草稿是否在结论核验前逐步显示。".repeat(
        4,
      );
    const suffix = "完整输出已经返回。";
    const provider = createServer((req, res) => {
      requests++;
      req.resume();
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      const write = (data: unknown) =>
        res.write("data: " + JSON.stringify(data) + "\n\n");
      write({
        choices: [
          {
            index: 0,
            delta: { reasoning_content: "不得显示的内部推理" },
            finish_reason: null,
          },
        ],
      });
      write({
        choices: [{ index: 0, delta: { content: first }, finish_reason: null }],
      });
      release = () => {
        if (res.destroyed) return;
        write({
          choices: [
            { index: 0, delta: { content: suffix }, finish_reason: null },
          ],
        });
        write({
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 5, completion_tokens: 15 },
        });
        res.end("data: [DONE]\n\n");
      };
    });
    await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
    try {
      const port = (provider.address() as { port: number }).port;
      await page.setViewportSize({ width: 900, height: 800 });
      await page.goto("/solver/real?new=1");
      await page
        .getByRole("button", { name: "AI 研究助手", exact: true })
        .click();
      await page.getByRole("button", { name: "模型设置", exact: true }).click();
      await page
        .getByLabel("服务商", { exact: true })
        .selectOption("compatible");
      await page
        .locator(".rl-profile-fields input[maxlength='128']")
        .fill("scripted-sse");
      await page
        .locator(".rl-agent-profiles input[type='url']")
        .fill("http://127.0.0.1:" + port + "/chat/completions");
      await page.getByRole("button", { name: "返回问答", exact: true }).click();
      const input = page.getByRole("textbox", {
        name: "研究问题",
        exact: true,
      });
      const draft = page.locator("[data-agent-draft]");
      await input.fill("你好，介绍你自己");
      await input.press("Enter");
      await expect.poll(() => requests).toBe(1);
      await expect(draft).toContainText("生成中的回答草稿");
      await expect(draft).toContainText("这是本机脚本提供的公开回答正文");
      await expect(
        page.getByText("不得显示的内部推理", { exact: true }),
      ).toHaveCount(0);
      await expect(page.getByText(suffix, { exact: true })).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath("public-draft.png") });
      release?.();
      await expect(
        page.getByText(first + suffix, { exact: true }),
      ).toBeVisible();
      await expect(draft).toHaveCount(0);
      await input.fill("再说一次");
      await input.press("Enter");
      await expect.poll(() => requests).toBe(2);
      await expect(draft).toBeVisible();
      await page.getByRole("button", { name: "停止等待", exact: true }).click();
      await expect(draft).toHaveCount(0);
      await expect(
        page.getByRole("status").filter({hasText:/^已取消本轮。$/}),
      ).toBeVisible();
      release?.();
      await expect(page.getByText(first + suffix, { exact: true })).toHaveCount(
        1,
      );
      expect(requests).toBe(2);
    } finally {
      provider.closeAllConnections();
      await new Promise<void>((done) => provider.close(() => done()));
    }
  },
);

browserTest(
  "compact assistant copies only the presented answer and scoped evidence, including restored history",
  async ({ page, context }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const question = "复制验收：请解释这手牌";
    const explanation =
      "## 直接回答\n\nA♠K♦ 是本机测试夹具。\n\n**English answer.**\n\n- 结论一\n- 结论二\n\n| 行动 | EV |\n| --- | --- |\n| 过牌 | 1.200 bb |";
    const studyId = "a".repeat(64);
    let requests = 0;
    let release!: () => void;
    const pending = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/api/research/agent", async (route) => {
      const body = route.request().postDataJSON();
      if (body.action) return route.continue();
      requests++;
      await pending;
      const v = {
        kind: "strategy",
        studyId,
        path: [],
        board: ["9c", "6s", "2d"],
        seat: 0,
        combo: "AsKd",
        potBb: 22.5,
        actions: ["check", "bet-to:743"],
        frequencies: [0.3, 0.7],
        strategy: [0.6, 0.4],
        actionEv: [1.2, 1.1],
        ev: 1.16,
        eq: 0.456,
      };
      if (requests === 2) {
        const other = { ...v, combo: "QhJc", strategy: [0.2, 0.8], actionEv: [0.8, 0.9] };
        const entries = [v, other].map((row, index) => ({
          seq: index + 1, operation: "combo.inspect", status: "ok", durationMs: 1,
          references: [{ studyId, path: [], seat: 0, combo: row.combo }],
          receiptSha256: (index ? "c" : "b").repeat(64),
        }));
        await route.fulfill({
          contentType: "application/x-ndjson",
          body: JSON.stringify({ type: "done", result: {
            answer: "这是同节点两手比较的复制夹具。",
            context: "本机 UI 测试夹具（非真实求解）",
            visuals: [v, other],
            trace: { version: 1, turn: body.turn, events: entries },
            presentation: {
              turn: body.turn, plan: { version: 1, blocks: [{ kind: "parallel", refs: ["e1", "e2"] }] },
              visuals: entries.map((row, index) => ({ id: "e" + row.seq, seq: row.seq, receiptSha256: row.receiptSha256, visualIndex: index })),
              knowledge: [],
            },
          }}) + "\n",
        });
        return;
      }
      await route.fulfill({
        contentType: "application/x-ndjson",
        body:
          JSON.stringify({
            type: "done",
            result: {
              answer: "完整核验资料：不属于主回答的内容",
              explanation,
              context: "本机 UI 测试夹具（非真实求解）",
              unverified: "未核对原文 sentinel",
              visuals: [v],
              trace: {
                version: 1,
                turn: body.turn,
                events: [
                  {
                    seq: 1,
                    operation: "combo.inspect",
                    status: "ok",
                    durationMs: 1,
                    references: [{ studyId, path: [], seat: 0, combo: "AsKd" }],
                    receiptSha256: "b".repeat(64),
                  },
                ],
              },
            },
          }) + "\n",
      });
    });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/solver/real?new=1");
    await page
      .getByRole("button", { name: "AI 研究助手", exact: true })
      .click();
    const configure = async () => {
      await page.getByRole("button", { name: "模型设置", exact: true }).click();
      await page.getByLabel("服务商", { exact: true }).selectOption("compatible");
      await page.locator(".rl-profile-fields input[maxlength='128']").fill("scripted-copy");
      await page.locator(".rl-agent-profiles input[type='url']").fill("http://127.0.0.1:61234/chat/completions");
      await page.getByRole("button", { name: "返回问答", exact: true }).click();
    };
    await configure();
    const input = page.getByRole("textbox", { name: "研究问题", exact: true });
    const copyAnswer = () =>
      page.getByRole("button", { name: "复制回答", exact: true });
    const copyData = () =>
      page.getByRole("button", { name: "复制数据", exact: true });
    const clipboard = async () => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
    await input.fill(question);
    await input.press("Enter");
    await expect.poll(() => requests).toBe(1);
    await expect(copyAnswer()).toHaveCount(0);
    release();
    await expect(
      page.getByText("English answer.", { exact: true }),
    ).toBeVisible();
    await expect(copyAnswer()).toBeVisible();
    await copyAnswer().click();
    expect(await clipboard()).toBe(
      "直接回答\n\nA♠ K♦ 是本机测试夹具。\n\nEnglish answer.\n\n- 结论一\n- 结论二\n\n行动\tEV\n过牌\t1.200 bb",
    );
    await expect(copyAnswer()).toHaveText("已复制回答");
    const strong = page.getByText("English answer.", { exact: true });
    expect(await strong.evaluate((el) => getComputedStyle(el).userSelect)).toBe(
      "text",
    );
    await strong.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
    await page.keyboard.press("Control+c");
    await expect.poll(clipboard).toBe("English answer.");

    await page.getByText("核对策略与数据", { exact: false }).click();
    await expect(copyData()).toBeVisible();
    await copyData().click();
    const data = await clipboard();
    for (const line of [
      "OOP 行动策略",
      "公共牌 9♣ 6♠ 2♦",
      "本手 A♠ K♦",
      "底池 22.5 bb",
      "手牌权益 45.6%",
      "行动\t全范围\t本手\tEV / bb",
      "过牌\t30%\t60%\t1.2",
      "本机档案 · aaaaaaaa · 根节点",
    ])
      expect(data).toContain(line);
    expect(data).not.toContain("未核对原文");
    expect(data).not.toContain("bbbbbbbb");
    await page.setViewportSize({ width: 900, height: 800 });
    await copyAnswer().click();
    await page.screenshot({ path: testInfo.outputPath("copy-answer.png") });

    await expect(
      page.getByText(/复制验收：请解释这手牌.*已保存/),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "AI 研究助手", exact: true })
      .click();
    await configure();
    await page.getByRole("button", { name: "会话与记忆", exact: true }).click();
    await page.getByRole("button", { name: question }).click();
    await expect(copyAnswer()).toBeVisible();
    await copyAnswer().click();
    expect(await clipboard()).toContain("A♠ K♦ 是本机测试夹具。");

    await input.fill("对比 AsKd 和 QhJc");
    await input.press("Enter");
    const comparison = page.locator(".rl-present-parallel");
    await expect(comparison).toBeVisible();
    const comparisonCopy = comparison.getByRole("button", { name: "复制数据", exact: true }).first();
    await comparisonCopy.click();
    const compared = await clipboard();
    expect(compared).toContain("同节点两手对照");
    expect(compared).toContain("公共牌 9♣ 6♠ 2♦");
    expect(compared).toContain("过牌\t60% EV 1.200 bb\t20% EV 0.800 bb");
    expect(compared).toContain("档案 aaaaaaaa · 根节点");
    await comparison.getByText("在工作台核对两个原节点").click();
    await comparisonCopy.click();
    expect(await clipboard()).toBe(compared);
    await page.screenshot({ path: testInfo.outputPath("copy-comparison.png") });
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw Error("denied");
          },
        },
      });
    });
    await copyAnswer().last().click();
    await expect(
      page.getByText("复制失败，请选中文字手动复制。", { exact: true }),
    ).toBeVisible();
    expect(requests).toBe(2);
  },
);

browserTest(
  "compact assistant settings and notebook stay usable with semantic toolbar icons",
  async ({ page }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    let requests = 0;
    let tests = 0;
    await page.route("**/api/research/profiles", async (route) => {
      const body = route.request().postDataJSON();
      if (body.action !== "test") return route.continue();
      expect(body.config.provider).toBe("compatible");
      expect(body.config.endpoint).toBe(
        "http://127.0.0.1:61235/chat/completions",
      );
      expect(body.config.key).toBe("");
      tests++;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, data: { connected: true } }),
      });
    });
    await page.route("**/api/research/agent", async (route) => {
      const request = route.request().postDataJSON();
      if (request.action) return route.continue();
      requests++;
      await route.fulfill({
        contentType: "application/x-ndjson",
        body:
          JSON.stringify({
            type: "done",
            result: {
              answer: "这是本地界面验收用的回答，不是模型实测结果。",
              context: "本机 UI 夹具",
            },
          }) + "\n",
      });
    });
    const panel = page.locator("#rl-research-assistant");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/solver/real?new=1");
    await button("AI 研究助手").click();
    await button("模型设置").click();
    const provider = page.getByLabel("服务商", { exact: true });
    const model = page.locator(".rl-profile-fields input[maxlength='128']");
    const endpoint = page.locator(".rl-agent-profiles input[type='url']");
    await provider.selectOption("deepseek");
    await model.fill("deepseek-v4-pro");
    await page.getByLabel("研究预算", { exact: true }).selectOption("standard");
    await expect(page.getByLabel("推理强度", { exact: true })).toHaveValue(
      "high",
    );
    await expect(endpoint).toHaveAttribute("readonly", "");
    await expect(button("记住并设为默认")).toBeInViewport();
    await panel.screenshot({
      path: testInfo.outputPath("settings-desktop.png"),
    });
    await page.setViewportSize({ width: 900, height: 800 });
    await panel.screenshot({
      path: testInfo.outputPath("settings-narrow.png"),
    });
    await provider.selectOption("compatible");
    await model.fill("scripted-settings-ui");
    await endpoint.fill("http://127.0.0.1:61235/chat/completions");
    const key = page.locator(".rl-agent-profiles input[type=password]");
    await key.fill("synthetic-local-key-not-real");
    await button("清除密钥").click();
    await expect(key).toHaveValue("");
    const save = button("记住并设为默认");
    if (await save.isEnabled()) {
      await save.click();
      await expect(button("更新并设为默认")).toBeVisible();
      await expect(
        page.getByLabel("模型配置", { exact: true }),
      ).not.toHaveValue("");
    }
    await button("测试连接").click();
    await expect(page.getByText(/连接成功，已收到模型回复/)).toBeVisible();
    expect(tests).toBe(1);
    await button("返回问答").click();
    const input = page.getByRole("textbox", { name: "研究问题", exact: true });
    await input.fill("界面验收会话");
    await input.press("Enter");
    await expect(
      page.getByText("这是本地界面验收用的回答，不是模型实测结果。", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(button("复制回答")).toBeVisible();
    await expect(page.getByText(/界面验收会话.*已保存/)).toBeVisible();
    await button("会话与记忆").click();
    await page
      .getByRole("textbox", { name: "偏好笔记", exact: true })
      .fill("中文解释策略，金额统一用 bb。");
    await button("保存记忆").click();
    await page.getByRole("checkbox", { name: "使用偏好记忆" }).check();
    await panel.screenshot({
      path: testInfo.outputPath("notebook-narrow.png"),
    });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await panel.screenshot({
      path: testInfo.outputPath("notebook-desktop.png"),
    });
    await button("返回对话").click();
    await expect(button("复制回答")).toBeVisible();
    const settings = button("模型设置");
    await expect(settings.locator("svg")).toHaveCount(1);
    await expect(settings).toHaveAttribute("title", "模型设置");
    const dock = button("停靠右侧");
    await expect(dock.locator("svg")).toHaveCount(1);
    await dock.click();
    await expect(button("恢复浮动窗口")).toHaveAttribute("aria-pressed", "true");
    await button("恢复浮动窗口").click();
    await expect(button("停靠右侧")).toHaveAttribute("aria-pressed", "false");
    await settings.click();
    await expect(model).toHaveValue("scripted-settings-ui");
    await expect(endpoint).toHaveValue(
      "http://127.0.0.1:61235/chat/completions",
    );
    await button("返回问答").click();
    await button("会话与记忆").click();
    await expect(
      page.getByRole("textbox", { name: "偏好笔记", exact: true }),
    ).toHaveValue("中文解释策略，金额统一用 bb。");
    await expect(
      page.getByRole("checkbox", { name: "使用偏好记忆" }),
    ).toBeChecked();
    await page.getByText("管理当前会话", { exact: true }).click();
    await expect(
      page.getByRole("textbox", { name: "会话标题", exact: true }),
    ).toHaveValue("界面验收会话");
    await button("删除会话").click();
    await expect(button("确认删除")).toBeVisible();
    await button("保留会话").click();
    await expect(
      page.getByRole("button", { name: "界面验收会话" }),
    ).toBeVisible();
    await button("返回对话").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await button("模型设置").press("Enter");
    await expect(button("返回问答")).toBeVisible();
    expect(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBeTruthy();
    await panel.screenshot({
      path: testInfo.outputPath("settings-mobile.png"),
    });
    await button("返回问答").press("Enter");
    await expect(button("复制回答")).toBeVisible();
    expect(requests).toBe(1);
  },
);

browserTest(
  "compact assistant toolbar uses directional and standard window controls",
  async ({ page }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/solver/real?new=1");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const panel = page.locator("#rl-research-assistant");
    const bar = panel.locator(".rl-tutor-bar");
    const position = async () => Math.round((await panel.boundingBox())!.x);
    await button("AI 研究助手").click();
    await panel.screenshot({
      path: testInfo.outputPath("toolbar-floating-right.png"),
    });
    await bar.screenshot({
      path: testInfo.outputPath("toolbar-header-right.png"),
    });
    const moveLeft = button("将浮动窗口移到左侧"),
      moveRight = button("将浮动窗口移到右侧");
    await expect(moveLeft).toHaveAttribute("title", "将浮动窗口移到左侧");
    await expect(moveLeft.locator("svg")).toHaveAttribute(
      "data-icon",
      "moveLeft",
    );
    await expect(button("模型设置").locator("svg")).toHaveAttribute(
      "data-icon",
      "settings",
    );
    await expect(button("模型设置").locator("svg circle")).toHaveCount(1);
    await expect(button("停靠右侧").locator("svg")).toHaveAttribute(
      "data-icon",
      "dockRight",
    );
    const sizes = await bar
      .locator(".rl-header-control:visible")
      .evaluateAll((nodes) =>
        nodes.map((el) => [
          Math.round(el.getBoundingClientRect().width),
          Math.round(el.getBoundingClientRect().height),
        ]),
      );
    expect(sizes).toEqual([
      [32, 32],
      [32, 32],
      [32, 32],
      [32, 32],
    ]);
    await moveLeft.press("Enter");
    await expect.poll(position).toBe(8);
    await expect(moveRight).toHaveAttribute("title", "将浮动窗口移到右侧");
    await expect(moveRight.locator("svg")).toHaveAttribute(
      "data-icon",
      "moveRight",
    );
    await panel.screenshot({
      path: testInfo.outputPath("toolbar-floating-left.png"),
    });
    await bar.screenshot({
      path: testInfo.outputPath("toolbar-header-left.png"),
    });
    await moveRight.press("Space");
    await expect.poll(position).toBeGreaterThan(1000);

    // Dragging across the midpoint changes the destination, never the pin state.
    const header = await bar.locator("strong").boundingBox();
    await page.mouse.move(header!.x + 65, header!.y + 16);
    await page.mouse.down();
    await page.mouse.move(header!.x - 800, header!.y + 16, { steps: 12 });
    await page.mouse.up();
    await expect(moveRight).toBeVisible();
    await expect(panel).toHaveAttribute("data-docked", "false");
    const floated = await position();
    await page.reload();
    await button("AI 研究助手").click();
    await expect.poll(position).toBe(floated);
    await expect(moveRight).toBeVisible();
    await button("停靠右侧").press("Enter");
    await expect(panel).toHaveAttribute("data-docked", "true");
    await expect(moveLeft.or(moveRight)).toBeHidden();
    await expect(button("恢复浮动窗口").locator("svg")).toHaveAttribute(
      "data-icon",
      "floating",
    );
    await panel.screenshot({ path: testInfo.outputPath("toolbar-docked.png") });
    await bar.screenshot({
      path: testInfo.outputPath("toolbar-header-docked.png"),
    });
    await button("恢复浮动窗口").press("Enter");
    await expect.poll(position).toBe(floated);
    await expect(moveRight).toBeVisible();
    await button("模型设置").press("Enter");
    await expect(button("返回问答").locator("svg")).toHaveAttribute(
      "data-icon",
      "back",
    );
    await button("返回问答").press("Enter");
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(panel).toHaveAttribute("data-narrow", "true");
    await expect(button("停靠右侧")).toBeHidden();
    await expect(moveRight).toBeHidden();
    await expect(button("返回牌桌")).toHaveAttribute("title", "返回牌桌");
    await expect(button("返回牌桌").locator("svg")).toHaveAttribute(
      "data-icon",
      "close",
    );
    await panel.screenshot({ path: testInfo.outputPath("toolbar-narrow.png") });
    await bar.screenshot({
      path: testInfo.outputPath("toolbar-header-narrow.png"),
    });
    await button("返回牌桌").press("Enter");
    await expect(button("AI 研究助手")).toBeVisible();
  },
);

browserTest(
  "compact assistant chat reasoning overrides the next provider request without changing its model default",
  async ({ page }, testInfo) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires production compact desktop build",
    );
    const { createServer } = await import("node:http");
    const requests: { model: string; reasoning_effort?: string }[] = [];
    let release: (() => void) | undefined;
    const markers: (true | undefined)[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/research/agent"
      ) {
        const body = request.postDataJSON();
        if (body.action === "start-turn" && body.request.question) markers.push(body.request.fixedReasoning);
      }
    });
    const provider = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push({
        model: body.model,
        reasoning_effort: body.reasoning_effort,
      });
      release = () => {
        if (res.destroyed) return;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: { content: "这是本机强度验收回复。" },
              },
            ],
            usage: { prompt_tokens: 5, completion_tokens: 5 },
          }),
        );
      };
    });
    await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
    try {
      const port = (provider.address() as { port: number }).port;
      const endpoint = "http://127.0.0.1:" + port + "/chat/completions";
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const panel = page.locator("#rl-research-assistant");
      const effort = () => page.getByLabel("聊天推理强度", { exact: true });
      const input = () =>
        page.getByRole("textbox", { name: "研究问题", exact: true });
      async function configure() {
        await button("模型设置").click();
        await page.getByLabel("模型配置", { exact: true }).selectOption("");
        await page
          .getByLabel("服务商", { exact: true })
          .selectOption("compatible");
        await page
          .locator(".rl-profile-fields input[maxlength='128']")
          .fill("scripted-reasoning");
        await page
          .locator(".rl-agent-profiles input[type='url']")
          .fill(endpoint);
        await page.getByLabel("推理强度", { exact: true }).selectOption("low");
        await page.getByLabel("研究预算", { exact: true }).selectOption("auto");
        const save = button("记住并设为默认");
        const saved = await save.isEnabled();
        if (saved) {
          await save.click();
          await expect(button("更新并设为默认")).toBeVisible();
        }
        await button("返回问答").click();
        return saved;
      }
      async function turn(question: string, expected: string) {
        const count = requests.length;
        await input().fill(question);
        await input().press("Enter");
        await expect.poll(() => requests.length).toBe(count + 1);
        expect(requests.at(-1)).toEqual({
          model: "scripted-reasoning",
          reasoning_effort: expected,
        });
        await expect(effort()).toBeDisabled();
        release?.();
        await expect(
          page.getByText("这是本机强度验收回复。", { exact: true }).last(),
        ).toBeVisible();
        await expect(effort()).toBeEnabled();
      }
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.goto("/solver/real?new=1");
      await button("AI 研究助手").click();
      const saved = await configure();
      await expect(effort()).toHaveValue("inherit");
      await expect(effort().locator("option:checked")).toContainText(
        "默认 · 低",
      );
      await effort().selectOption("high");
      await expect(effort()).toHaveValue("high");
      await panel.screenshot({
        path: testInfo.outputPath("reasoning-desktop.png"),
      });
      await turn("你好，请介绍你自己", "high");
      await effort().selectOption("medium");
      await turn("请再说一句", "medium");
      await expect(page.getByText(/你好，请介绍你自己.*已保存/)).toBeVisible();

      await button("会话与记忆").click();
      await button("新建会话").click();
      await expect(effort()).toHaveValue("inherit");
      await turn("换一个话题，介绍自己", "low");
      await button("会话与记忆").click();
      await page.getByRole("button", { name: "你好，请介绍你自己" }).click();
      await expect(effort()).toHaveValue("medium");
      await effort().selectOption("inherit");
      await turn("又见面了，请简单回复", "low");
      await button("模型设置").click();
      await expect(page.getByLabel("推理强度", { exact: true })).toHaveValue(
        "low",
      );
      await button("返回问答").click();

      await page.setViewportSize({ width: 390, height: 844 });
      await effort().selectOption("high");
      await panel.screenshot({
        path: testInfo.outputPath("reasoning-mobile.png"),
      });
      expect(
        await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBeTruthy();
      await page.reload();
      await button("AI 研究助手").click();
      if (!saved) await configure();
      await expect(effort()).toBeEnabled();
      await expect(effort().locator("option:checked")).toContainText("默认 · 低");
      await button("会话与记忆").click();
      await page.getByRole("button", { name: "你好，请介绍你自己" }).click();
      await expect(effort()).toHaveValue("inherit");
      await expect(effort().locator("option:checked")).toContainText(
        "默认 · 低",
      );
      expect(requests).toHaveLength(4);
      expect(markers).toEqual([true, true, undefined, undefined]);

      // The unknown official model must not be given invented effort metadata.
      await button("模型设置").click();
      await page.getByLabel("服务商", { exact: true }).selectOption("deepseek");
      await page
        .locator(".rl-profile-fields input[maxlength='128']")
        .fill("unrecognized-test-model");
      await page
        .locator(".rl-agent-profiles input[type=password]")
        .fill("synthetic-test-key-not-real");
      await button("返回问答").click();
      await expect(effort()).toBeDisabled();
      await expect(effort().locator("option:checked")).toContainText(
        "未确认支持",
      );

      await button("模型设置").click();
      await page
        .locator(".rl-profile-fields input[maxlength='128']")
        .fill("deepseek-v4-pro");
      await button("返回问答").click();
      await expect(effort()).toBeEnabled();
      await expect(effort().locator("option[value=max]")).toHaveCount(1);
      await expect(effort().locator("option[value=medium]")).toHaveCount(0);
      await effort().selectOption("max");
      await expect(effort()).toHaveValue("max");

      await button("模型设置").click();
      await page.getByLabel("服务商", { exact: true }).selectOption("openai");
      await page
        .locator(".rl-profile-fields input[maxlength='128']")
        .fill("gpt-6.3-astra");
      await page
        .locator(".rl-agent-profiles input[type=password]")
        .fill("synthetic-test-key-not-real");
      await button("返回问答").click();
      await expect(input()).toHaveAttribute("placeholder", /需要选择推理强度/);
      await expect(effort().locator("option[value=xhigh]")).toHaveCount(1);
      await effort().selectOption("xhigh");
      await expect(input()).not.toHaveAttribute(
        "placeholder",
        /需要选择推理强度/,
      );
      await input().fill("只检查按钮，不发送");
      await expect(button("发送 ↑")).toBeEnabled();
      expect(requests).toHaveLength(4);
      expect(markers).toEqual([true, true, undefined, undefined]);
    } finally {
      provider.closeAllConnections();
      await new Promise<void>((done) => provider.close(() => done()));
    }
  },
);

browserTest("compact assistant prompt suggestions are local editable starters and contextual follow-ups", async ({ page }, testInfo) => {
  browserTest.skip(process.env.VITE_COMPACT_TRIAL !== "1", "Requires production compact desktop build");
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>(done => { release = done; });
  await page.route("**/api/research/agent", async route => {
    const body = route.request().postDataJSON();
    if (body.action) return route.continue();
    requests++;
    await pending;
    await route.fulfill({ contentType: "application/x-ndjson", body: JSON.stringify({
      type: "done", result: { answer: "这是本机建议问题验收夹具。", context: "非真实模型预测" },
    }) + "\n" });
  });
  const button = (name: string) => page.getByRole("button", {name, exact:true});
  const panel = page.locator("#rl-research-assistant");
  const input = page.getByRole("textbox", {name:"研究问题", exact:true});
  const suggestions = page.getByRole("region", {name:"建议问题", exact:true});
  await page.setViewportSize({width:1600,height:1000});
  await page.goto("/solver/real?new=1");
  await button("AI 研究助手").click();
  await button("模型设置").click();
  await page.getByLabel("模型配置", {exact:true}).selectOption("");
  await page.getByLabel("服务商", {exact:true}).selectOption("compatible");
  await page.locator(".rl-profile-fields input[maxlength='128']").fill("scripted-prompts");
  await page.locator(".rl-agent-profiles input[type=url]").fill("http://127.0.0.1:61236/chat/completions");
  await button("返回问答").click();
  await expect(suggestions).toHaveAttribute("data-suggestions","starter");
  await expect(suggestions.getByRole("button", {name:"从本机解库挑一手",exact:true})).toBeVisible();
  await panel.screenshot({path:testInfo.outputPath("suggest-starter.png")});
  await suggestions.getByRole("button",{name:"从本机解库挑一手",exact:true}).press("Enter");
  await expect(input).toHaveValue("本机有哪些研究档案可以学习？先列出来，由我选择一手。");
  expect(requests).toBe(0);
  await input.fill("My own English draft");
  await expect(suggestions).toHaveCount(0);
  await expect(input).toHaveValue("My own English draft");
  await input.fill("我自己写的中文问题");
  await expect(suggestions).toHaveCount(0);
  await expect(input).toHaveValue("我自己写的中文问题");
  await input.dispatchEvent("compositionstart", {data:"wei"});
  await input.fill("为什么同一手牌");
  await expect(suggestions).toHaveCount(0);
  await input.dispatchEvent("compositionend", {data:"为什么同一手牌"});
  await expect(suggestions).toHaveAttribute("data-suggestions","prefix");
  await suggestions.getByRole("button",{name:"为什么会混合策略？",exact:true}).click();
  await expect(input).toHaveValue("为什么同一手牌有时下注、有时过牌？用德州理论讲讲判断思路。");
  expect(requests).toBe(0);
  await input.fill("为什么同一手牌");
  await input.press("Escape");
  await expect(panel).toHaveAttribute("data-open","true");
  await expect(suggestions).toHaveCount(0);
  await expect(input).toHaveValue("为什么同一手牌");

  await input.fill("我自己问一个问题");
  await input.press("Enter");
  await expect.poll(() => requests).toBe(1);
  await expect(suggestions).toHaveCount(0);
  release();
  await expect(page.getByText("这是本机建议问题验收夹具。",{exact:true})).toBeVisible();
  await expect(suggestions).toHaveAttribute("data-suggestions","followup");
  await page.setViewportSize({width:390,height:844});
  await panel.screenshot({path:testInfo.outputPath("suggest-followup.png")});
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth+1)).toBeTruthy();
  await suggestions.getByRole("button",{name:"下一步怎么研究？",exact:true}).press("Enter");
  await expect(input).toHaveValue("接下来我应该研究什么，才能把刚才的思路验证清楚？");
  expect(requests).toBe(1);
  await expect(page.getByText(/我自己问一个问题.*已保存/)).toBeVisible();
  await button("会话与记忆").click();
  await button("新建会话").click();
  await expect(suggestions).toHaveAttribute("data-suggestions","starter");
  await expect(input).toHaveValue("");
  expect(requests).toBe(1);
});

browserTest(
  "compact coach restores original portraits, locale, draft and floating position",
  async ({ page }) => {
    browserTest.skip(
      process.env.VITE_COMPACT_TRIAL !== "1",
      "Requires compact product build",
    );
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/solver/real?new=1");
    const shell = page.locator("#rl-research-assistant");
    const launch = shell.locator("button.rl-tutor-launch");
    const zhPicker = shell.getByRole("button", {
      name: "教练外观",
      exact: true,
    });
    const pot = page.getByLabel("根底池 bb", { exact: true });
    await expect(pot).toHaveValue("");
    await pot.fill("17");
    await expect(launch.locator("img")).toHaveAttribute(
      "src",
      /asksolver\.svg/,
    );
    await launch.click();
    await expect(shell).toHaveAttribute("data-docked", "false");
    for (const [id, label, file] of [
      ["whale", "DeepSeek 鲸鱼娘", "deepseek-whale.png"],
      ["dragon", "GPT 龙娘", "gpt-dragon.png"],
    ]) {
      await zhPicker.click();
      const menu = shell.getByRole("dialog", { name: "教练外观" });
      await menu.getByRole("button", { name: label, exact: false }).click();
      await expect(shell).toHaveAttribute("data-coach-appearance", id);
      await expect(pot).toHaveValue("17");
      await shell
        .getByRole("button", { name: "收起研究助手", exact: true })
        .click();
      const image = launch.locator("img");
      await expect(image).toHaveAttribute("src", "/coach-skins/" + file);
      await expect
        .poll(() => image.evaluate((n) => (n as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      await page.reload();
      await expect(shell).toHaveAttribute("data-coach-appearance", id);
      await launch.click();
      await zhPicker.click();
      await expect(
        menu.getByRole("button", { name: label, exact: false }),
      ).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(shell).toHaveAttribute("data-open", "true");
      // The new-spot route may initialize a blank draft again on reload.
      await pot.fill("17");
    }
    await page
      .getByRole("combobox", { name: "语言", exact: true })
      .selectOption("en");
    await expect(
      shell.getByRole("button", { name: "Coach appearance", exact: true }),
    ).toBeVisible();
    await shell
      .getByRole("button", { name: "Coach appearance", exact: true })
      .click();
    const english = shell.getByRole("dialog", { name: "Coach appearance" });
    await expect(
      english.getByRole("button", { name: /GPT dragon girl/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await page
      .getByRole("combobox", { name: "Language", exact: true })
      .selectOption("zh-CN");
    await expect(pot).toHaveValue("17");
    await shell
      .getByRole("button", { name: "收起研究助手", exact: true })
      .click();
    const b = (await launch.boundingBox())!;
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 130, y - 95, { steps: 12 });
    await page.mouse.up();
    await expect(shell).toHaveAttribute("data-open", "false");
    await expect
      .poll(async () => Math.round((await launch.boundingBox())!.x))
      .toBe(Math.round(b.x - 130));
    await launch.click();
    await zhPicker.click();
    await shell
      .getByRole("dialog", { name: "教练外观" })
      .getByRole("button", { name: /珊瑚讲解气泡/ })
      .click();
    await shell
      .getByRole("button", { name: "收起研究助手", exact: true })
      .click();
    await expect(launch.locator("img")).toHaveAttribute(
      "src",
      /asksolver\.svg/,
    );
  },
);

browserTest("fresh storage UI sends direct capability-gated targets and explicit legacy choices", async ({ page }, testInfo) => {
  browserTest.skip(process.env.VITE_COMPACT_TRIAL !== "1", "Requires compact production build");
  const profiles=["s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1"];
  let modern=true;
  const gpu: Record<string,unknown>[]=[],cpu:Record<string,unknown>[]=[];
  const reply=(route:import("@playwright/test").Route,body:unknown)=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body)});
  await page.route("**/api/analysis/session",async route=>{
    const session=await (await route.fetch()).json();
    return reply(route,{...session,
    residentFlop:true,residentDcfr:true,residentDirectFull:true,residentReducedSave:true,
    residentStorageTargets:modern?profiles:undefined});});
  await page.route("**/api/compact",async route=>{
    const q=JSON.parse(route.request().postData()??"{}");
    if(q.action==="capabilities")return reply(route,{threads:1,...(modern?{storageTargets:profiles,nativeFreeze:"physical-average-native/1"}:{})});
    if(q.action==="list")return reply(route,{entries:[],threads:1,home:"fixture",cap:1,revision:"fixture"});
    if(q.action==="plan"){
      cpu.push(q);return reply(route,{stage:"planned",id:"fixture-cpu",plan:{nodes:17,ram:1,room:2,estimate:1,disk:1,blocked:[],targetIntent:q.targetIntent,
        sourceSpoolEncoding:q.nativeExport?"physical-average-native/1":"physical-average/2"}});
    }
    if(q.action==="run"){cpu.push(q);return reply(route,{stage:"failed",id:"fixture-cpu",message:"Request captured; solver not invoked."});}
    return reply(route,{stage:"idle"});
  });
  await page.route("**/api/analysis/resident-flop",route=>{
    const q=JSON.parse(route.request().postData()??"{}");
    if(q.op==="plan"){
      gpu.push(q);return reply(route,{supported:true,nodes:17,archiveBytes:1,resources:[],handSharing:false,layoutSavedMiB:0,targetIntent:q.targetIntent});
    }
    if(q.op==="solve"){gpu.push(q);return route.fulfill({status:409,contentType:"application/json",body:JSON.stringify({code:"FIXTURE_REQUEST_CAPTURED"})});}
    return reply(route,[]);
  });
  async function openSetup(){
    await page.goto("/solver/real?new=1");
    await page.getByLabel("根底池 bb",{exact:true}).fill("10");
    await page.getByLabel("有效后手 bb",{exact:true}).fill("10");
    await page.getByLabel("公共牌",{exact:true}).fill("2c 3d 7h");
    for(const [seat,hand] of [["OOP","AcAd:100"],["IP","KhKd:100"]]){
      await page.locator(".study-range-switch button").filter({hasText:seat}).click();
      const raw=page.locator(".study-range-raw:visible");
      if(!(await raw.locator("textarea").isVisible()))await raw.locator("summary").click();
      await raw.locator("textarea").fill(hand);
    }
    await page.getByRole("tab",{name:"计算",exact:true}).click();
  }
  const plan=()=>page.getByRole("button",{name:"预检资源",exact:true});
  const run=()=>page.getByRole("button",{name:"开始分析并保存",exact:true});
  const mode=()=>page.getByLabel("GPU 保存方式",{exact:true});
  await openSetup();
  const native=page.getByRole("checkbox",{name:"原生宽度落盘（无损）"});
  await expect(native).toBeChecked();
  await plan().click();await expect(run()).toBeEnabled();
  expect(cpu.at(-1)).toMatchObject({action:"plan",nativeExport:true,mode:"compact",targetIntent:{profile:"s3-valued-compact/1",audit:"writer-and-index",qualityAudit:false}});
  await run().click();await expect.poll(()=>cpu.length).toBe(2);
  expect(cpu.at(-1)).toMatchObject({action:"run",nativeExport:true,targetIntent:cpu[0].targetIntent});
  await native.uncheck();await plan().click();await expect(run()).toBeEnabled();
  expect(cpu.at(-1)?.nativeExport).toBeUndefined();
  await page.getByRole("button",{name:"GPU",exact:true}).click();
  await expect(mode()).toHaveValue("full");
  for(const value of ["full","standard","compact"]){
    await mode().selectOption(value);await plan().click();await expect(run()).toBeEnabled();
    expect(gpu.at(-1)).toMatchObject({op:"plan",directFull:false,targetIntent:{profile:`s3-valued-${value}/1`,audit:"writer-and-index",qualityAudit:false}});
    expect(gpu.at(-1)?.reducedArchive).toBeUndefined();
  }
  await page.screenshot({path:testInfo.outputPath("direct-compact-default.png")});
  await run().click();await expect.poll(()=>gpu.length).toBe(4);
  expect(gpu.at(-1)).toMatchObject({op:"solve",directFull:false,targetIntent:gpu[2].targetIntent});
  expect(gpu.at(-1)?.reducedArchive).toBeUndefined();
  await page.getByRole("checkbox",{name:"使用旧版 RLP 转存（兼容）"}).check();
  await plan().click();await expect(run()).toBeEnabled();
  expect(gpu.at(-1)).toMatchObject({op:"plan",reducedArchive:"compact"});expect(gpu.at(-1)?.targetIntent).toBeUndefined();
  modern=false;
  await openSetup();
  await expect(plan()).toBeDisabled();
  await page.getByRole("checkbox",{name:"使用旧版 CPU 保存（兼容）"}).check();
  await expect(plan()).toBeEnabled();
  await plan().click();await expect(run()).toBeEnabled();expect(cpu.at(-1)?.targetIntent).toBeUndefined();
  await page.getByRole("button",{name:"GPU",exact:true}).click();
  await expect(mode()).toHaveValue("full");await expect(plan()).toBeDisabled();
  await mode().selectOption("standard");await expect(plan()).toBeDisabled();
  await mode().selectOption("rlp");await plan().click();await expect(run()).toBeEnabled();
  expect(gpu.at(-1)).toMatchObject({op:"plan",directFull:false});expect(gpu.at(-1)?.targetIntent).toBeUndefined();expect(gpu.at(-1)?.reducedArchive).toBeUndefined();
});
