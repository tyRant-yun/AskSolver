import { test, expect } from "./test";
import type { HandView } from "../../src/modules/play/domain.ts";
import { expectStableControls, measureControls } from "../helpers/ui-layout";

test("指定局面从转牌开始，保留精确筹码、双席权重和重开后的操作区", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("riverline-play-speed", "instant"),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/play");
  const configure = page.getByRole("button", { name: "指定局面", exact: true });
  await expect(configure).toBeEnabled();
  await configure.click();
  const setup = page.getByRole("dialog", { name: "指定局面练习" });
  const controls = {
    back: setup.getByRole("button", { name: "取消", exact: true }),
    deal: setup.getByRole("button", { name: "开始对局", exact: true }),
    seat: setup.getByLabel("我的位置", { exact: true }),
  };
  const before = await measureControls(controls);
  const board = setup.getByLabel("起始公共牌", { exact: true });
  await board.fill("Jh 9d 2d Jh");
  await expect(controls.deal).toBeDisabled();
  await expectStableControls(controls, before, "公共牌冲突");
  await board.fill("Jh 9d 2d 3c");
  await setup.getByLabel("起始底池 bb").fill("5.01");
  await setup.getByLabel("OOP 后手 bb").fill("30");
  await setup.getByLabel("IP 后手 bb").fill("8.5");
  await setup
    .getByLabel("OOP 范围", { exact: true })
    .fill("7h7d:70 AdKc:12.5 JhJs:25");
  await setup
    .getByLabel("IP 范围", { exact: true })
    .fill("AcQc:90 AsQs:90 9hTd");
  await expect(setup).toContainText("阻断 1");
  await controls.seat.selectOption("0");
  await setup.getByLabel("固定底牌", { exact: true }).fill("7d7h");
  await setup.getByLabel("复现种子", { exact: true }).fill("repeat-27");
  await expect(controls.deal).toBeEnabled();
  await expectStableControls(controls, before, "改为转牌并固定组合");
  await controls.deal.click();
  await expect(setup).toHaveCount(0);
  await expect(page.getByLabel("当前牌桌", { exact: true })).toContainText(
    "5.01 bb",
  );
  const url = page.url();
  await page.reload();
  await expect(page.getByLabel("当前牌桌", { exact: true })).toContainText(
    "5.01 bb",
  );
  expect(page.url()).toBe(url);
  const area = page.getByRole("region", { name: "行动区", exact: true });
  await area.getByLabel("下注或加注至 bb").fill("12.25");
  await area.getByRole("button", { name: "下注/加注", exact: true }).click();
  await expect(area.getByRole("button", { name: "回看决定" })).toBeVisible();
  const review = page.getByRole("dialog", { name: "逐步复盘" });
  const inspect = area.getByRole("button", { name: "整手复盘", exact: true });
  await expect(inspect).toBeVisible({ timeout: 2000 });
  await inspect.click();
  await expect(review).toContainText("7d7h");
  await expect(review).toContainText("12.25 bb");
  await expect(review).toContainText("近似对手");
  await expect(review).toContainText("无同档 EV");
  const drill = review.getByRole("button", { name: "从这一步重练" });
  const close = review.getByRole("button", { name: "关闭", exact: true });
  const positions = await measureControls({ drill, close });
  await review.getByRole("button", { name: /第 2 步/ }).click();
  await expect(drill).toBeDisabled();
  await expect(
    review.getByRole("button", { name: "请教练讲解" }),
  ).toBeDisabled();
  await expect(
    review.getByRole("button", { name: "打开原研究" }),
  ).toBeDisabled();
  await expect(review).toContainText("8.50 bb");
  await expectStableControls({ drill, close }, positions, "查看对手待跟价格");
  await review.getByRole("button", { name: "练习重点", exact: true }).click();
  await expect(review).toContainText("暂无可评分的决定");
  await close.click();
  await expect(review).toHaveCount(0);
  await area.getByRole("button", { name: "回看决定" }).click();
  await expect(page.getByLabel("当前牌桌", { exact: true })).toContainText(
    "5.01 bb",
  );
  await expect(page.getByRole("button", { name: /下注.+12.25/ })).toBeVisible();
  await page.getByRole("button", { name: "复盘所选步骤", exact: true }).click();
  await expect(review).toContainText("无同档 EV");
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  let pending = false;
  await page.route("**/api/analysis/call", async (route) => {
    if (route.request().postDataJSON().tool === "game_get" && !pending) {
      pending = true;
      await hold;
    }
    await route.continue();
  });
  const amount = area.getByLabel("下注或加注至 bb");
  try {
    await drill.click();
    await expect(review).toHaveCount(0);
    await expect.poll(() => page.url()).not.toBe(url);
    await expect.poll(() => pending).toBe(true);
    await expect(amount).toBeDisabled();
    await expect(area.getByRole("button", { name: "下注/加注", exact: true })).toBeDisabled();
  } finally {
    release();
  }
  await expect(amount).toBeEnabled();
  await amount.fill("0.66");
  await expect(amount).toHaveValue("0.66");
  await expect(page.getByText(/提示重练/).first()).toBeVisible();
  await expect(page.getByLabel("当前牌桌", { exact: true })).toContainText(
    "5.01 bb",
  );
  await page.getByRole("button", { name: "停止本手", exact: true }).click();
  await page.getByRole("button", { name: "确认停止", exact: true }).click();
  await expect(area).toContainText("本手已停止");
  await page.goto(url);
  await expect(inspect).toBeEnabled();
  await inspect.click();
  await review.getByRole("button", { name: "预检重建", exact: true }).click();
  await expect(page).toHaveURL(/solver\/real\?source=study-/);
  const strip = page.getByLabel("HU 练习来源");
  await expect(strip).toBeVisible();
  await strip.locator("summary").click();
  await expect(strip).toContainText("已带入开局双席权重");
  await expect(strip).toContainText("12.25 bb");
  await expect(strip).toContainText("8.5 bb");
  await strip.getByRole("link", { name: "返回原手牌" }).click();
  await expect(page).toHaveURL(/play\?hand=.+decision=0/);
});

test("真实练习：立即确认、延迟响应、重复点击隔离与丢失回包后同步", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  async function call<T>(
    tool: string,
    input: Record<string, unknown> = {},
  ): Promise<T> {
    for (let n = 0; n < 8; n++) {
      const session = await (await request.get("/api/analysis/session")).json();
      const r = await (
        await request.post("/api/analysis/call", {
          headers: { "X-Riverline-Session": session.token },
          data: {
            tool,
            input: {
              workspaceId: session.workspaceId,
              requestId: crypto.randomUUID(),
              expectedRevision: session.revision,
              ...input,
            },
          },
        })
      ).json();
      if (!r.ok && r.code === "REVISION_CONFLICT") continue;
      expect(r.ok, JSON.stringify(r)).toBe(true);
      return r.data;
    }
    throw Error("workspace stayed busy");
  }
  const h = await call<HandView>("game_create", {
    players: 2,
    botId: "hu-practical/1",
    positionMode: "fixed",
    fixedPosition: 0,
  });
  expect(h.complete).toBe(false);
  await page.addInitScript(() =>
    localStorage.setItem("riverline-play-speed", "instant"),
  );
  await page.goto(`/play?hand=${h.id}`);
  const area = page.getByRole("region", { name: "行动区", exact: true });
  const action =
    h.legal.find((a) => a.kind === "check") ??
    h.legal.find((a) => a.kind === "call")!;
  const label = action.kind === "check" ? /^过牌$/ : /^跟注 /;
  const button = area.getByRole("button", { name: label });
  await expect(button).toBeEnabled();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let writes = 0;
  await page.route("**/api/analysis/call", async (route) => {
    if (route.request().postDataJSON()?.tool !== "game_act")
      return route.continue();
    writes++;
    const response = await route.fetch(); // Real rules and policy; only delivery is delayed.
    await gate;
    await route.fulfill({ response });
  });
  const start = Date.now();
  await button.click();
  await expect(page.getByLabel("行动确认中", { exact: true })).toBeVisible();
  const feedbackMs = Date.now() - start;
  expect(feedbackMs).toBeLessThan(1000);
  const table = page.getByLabel("当前牌桌", { exact: true });
  const paid =
    action.kind === "call" ? Math.min(action.amount!, h.stacks[h.hero]) : 0;
  const pot = h.pot + paid;
  await expect(
    table.getByLabel(`总底池 ${(pot / 100).toFixed(pot % 100 ? 2 : 0)} bb`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    table.getByLabel("公共牌", { exact: true }).locator("[data-suit]"),
  ).toHaveCount(h.board.length);
  await expect(button).toBeDisabled();
  await page.waitForTimeout(1100);
  expect(writes).toBe(1);
  await page.screenshot({
    path: process.env.RIVERLINE_E2E_OUTPUT + "/optimistic-pending.png",
  });
  release();
  await expect(page.getByLabel("行动确认中", { exact: true })).toHaveCount(0, {
    timeout: 30000,
  });
  const saved = await call<HandView>("game_get", { handId: h.id });
  expect(saved.events.filter((e) => e.actor === h.hero)).toHaveLength(
    h.events.filter((e) => e.actor === h.hero).length + 1,
  );
  await page.unroute("**/api/analysis/call");

  // The server commits, but the transport loses its response. Do not send another action.
  expect(saved.complete).toBe(false);
  const second =
    saved.legal.find((a) => a.kind === "check") ??
    saved.legal.find((a) => a.kind === "call")!;
  await page.route("**/api/analysis/call", async (route) => {
    if (route.request().postDataJSON()?.tool !== "game_act")
      return route.continue();
    writes++;
    const real = await route.fetch();
    expect((await real.json()).ok).toBe(true);
    await route.abort("failed");
  });
  await area
    .getByRole("button", {
      name: second.kind === "check" ? /^过牌$/ : /^跟注 /,
    })
    .click();
  await expect(page.getByText(/请核对当前手牌后继续/)).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByLabel("行动确认中", { exact: true })).toHaveCount(0);
  const recovered = await call<HandView>("game_get", { handId: h.id });
  expect(recovered.events.filter((e) => e.actor === h.hero)).toHaveLength(
    saved.events.filter((e) => e.actor === h.hero).length + 1,
  );
  expect(writes).toBe(2);
  await page.unroute("**/api/analysis/call");
  console.log(
    JSON.stringify({
      immediateFeedbackMs: feedbackMs,
      heldResponseMs: 1100,
      writes,
      realPolicy: "hu-practical/1",
      recoveredRevision: recovered.revision,
    }),
  );
});

test("未提交即断网时回滚预览，同步失败则阻止继续行动", async ({
  page,
  request,
}) => {
  const call = async (tool: string, input: Record<string, unknown> = {}) => {
    const session = await (await request.get("/api/analysis/session")).json();
    const r = await (
      await request.post("/api/analysis/call", {
        headers: { "X-Riverline-Session": session.token },
        data: {
          tool,
          input: {
            workspaceId: session.workspaceId,
            requestId: crypto.randomUUID(),
            expectedRevision: session.revision,
            ...input,
          },
        },
      })
    ).json();
    expect(r.ok, JSON.stringify(r)).toBe(true);
    return r.data as HandView;
  };
  const h = await call("game_create", {
    players: 2,
    botId: "baseline-heuristic/1",
    positionMode: "fixed",
    fixedPosition: 0,
  });
  await page.goto(`/play?hand=${h.id}`);
  const area = page.getByRole("region", { name: "行动区", exact: true });
  const action =
    h.legal.find((a) => a.kind === "check") ??
    h.legal.find((a) => a.kind === "call")!;
  const button = area.getByRole("button", {
    name: action.kind === "check" ? /^过牌$/ : /^跟注 /,
  });
  await expect(button).toBeEnabled();
  let offline = true,
    writes = 0;
  await page.route("**/api/analysis/call", async (route) => {
    const tool = route.request().postDataJSON()?.tool;
    if (tool === "game_act") {
      writes++;
      return route.abort("failed");
    }
    if (offline && tool === "game_get") return route.abort("failed");
    return route.continue();
  });
  await button.click();
  const sync = area.getByRole("button", { name: "同步当前手牌", exact: true });
  await expect(sync).toBeEnabled();
  await expect(area).toContainText("尚未确认服务器状态");
  await expect(page.getByLabel("行动确认中", { exact: true })).toHaveCount(0);
  expect(await button.evaluate((el) => !!el.closest("[inert]"))).toBe(true);
  const inertActions = area.locator("[inert] button");
  await expect(inertActions.first()).toBeDisabled();
  for (const action of await inertActions.all())
    await expect(action).toBeDisabled();
  const unchanged = await call("game_get", { handId: h.id });
  expect(unchanged.events).toEqual(h.events);
  expect(unchanged.pot).toBe(h.pot);
  offline = false;
  await sync.click();
  await expect(sync).toHaveCount(0);
  await expect(button).toBeEnabled();
  expect(await button.evaluate((el) => !!el.closest("[inert]"))).toBe(false);
  expect(writes).toBe(1);
});
