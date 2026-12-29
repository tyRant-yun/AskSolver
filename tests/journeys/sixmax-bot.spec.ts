import { test, expect, type Page, type APIRequestContext } from "./test";
import type { HandView, ResearchSource } from "../../src/modules/play/domain";
import { sixmaxFixture } from "../game/sixmax-fixture";

async function call<T>(
  request: APIRequestContext,
  tool: string,
  input: Record<string, unknown> = {},
): Promise<T> {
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
  return r.data;
}
async function handAction(
  page: Page,
  tool: string,
  click: () => Promise<unknown>,
): Promise<HandView> {
  const pending = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/analysis/call") &&
      r.request().method() === "POST" &&
      r.request().postDataJSON()?.tool === tool,
  );
  await click();
  const response = await (await pending).json();
  expect(response.ok, response.message).toBe(true);
  const hand: HandView = response.data;
  expect(hand.players).toBe(6);
  expect(hand.session!.botId).toBe("sixmax-reference/0.2");
  if (!hand.complete) {
    expect(hand.actor).toBe(hand.hero);
    expect(hand.revealed).toEqual([]);
    expect(hand.trainingRevealed).toBeUndefined();
    await expect(page.locator('[data-action="fold"]')).toBeEnabled();
    await expect(page.locator('[data-hero="false"] [data-suit]')).toHaveCount(
      0,
    );
  } else {
    await expect(page.getByLabel("本手结果", { exact: true })).toBeVisible();
    expect(hand.payoffs.reduce((a, b) => a + b, 0)).toBe(0);
    expect(hand.botDecisions!.length).toBeGreaterThan(0);
    expect(
      hand.botDecisions!.every((d) => d.executed === "sixmax-reference/0.2"),
    ).toBe(true);
  }
  return hand;
}

for (const width of [1440, 390]) {
  test(
    "six-max " +
      width +
      " · live deal, resume, mark, odd raise, replay, next and return to HU",
    async ({ page }) => {
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/play");
      await button("六人桌").click();
      await page
        .getByLabel("行动节奏", { exact: true })
        .selectOption("instant");
      await page.getByLabel("六人桌位置").selectOption("2");
      await page.getByLabel("六人桌对手").selectOption("sixmax-reference/0.2");
      await expect(page.getByText(/100 bb · 0.5\/1 bb · 无抽水/)).toBeVisible();
      const deal = button("开始练习")
        .or(button("新开一桌"))
        .or(button("下一手"));
      const h = await handAction(
        page,
        (await deal.innerText()) === "下一手" ? "game_next" : "game_create",
        () => deal.click(),
      );
      expect(h.session!.positions[h.hero]).toBe("UTG");
      expect(h.legal.find((a) => a.kind === "call")!.amount).toBe(100);
      await expect(page.locator("[data-seat]")).toHaveCount(6);
      await handAction(page, "game_mark", () => button("标记复盘").click());
      await page.goto("/play");
      await button("继续六人练习").click();
      await expect(button("已标记")).toBeVisible();
      await page.reload();
      await expect(page.getByLabel("六人桌位置")).toHaveValue("2");
      await expect(page.getByLabel("六人桌对手")).toHaveValue(
        "sixmax-reference/0.2",
      );
      const input = page.getByLabel("加注至 (bb)", { exact: true });
      const raise = page.locator('[data-action="raise"]');
      for (const invalid of ["1.99", "2.675", "100.01", "2e1"]) {
        await input.fill(invalid);
        await expect(raise).toBeDisabled();
      }
      await input.fill("2.67");
      await expect(raise).toBeEnabled();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      let requests = 0;
      page.on("request", (r) => {
        if (
          r.url().endsWith("/api/analysis/call") &&
          r.postDataJSON()?.tool === "game_act"
        )
          requests++;
      });
      let hand = await handAction(page, "game_act", () =>
        raise.evaluate((node: HTMLButtonElement) => {
          node.click();
          node.click();
        }),
      );
      expect(requests).toBe(1);
      expect(hand.id).toBe(h.id);
      expect(hand.events[0]).toMatchObject({
        actor: h.hero,
        kind: "raise",
        amount: 267,
      });
      for (let i = 0; !hand.complete && i < 80; i++) {
        const action =
          hand.legal.find((a) => a.kind === "check") ??
          hand.legal.find((a) => a.kind === "call")!;
        hand = await handAction(page, "game_act", () =>
          page.locator('[data-action="' + action.kind + '"]').click(),
        );
      }
      expect(hand.complete).toBe(true);
      await button("复盘本手").click();
      await expect(page.locator('[data-range="unavailable"]')).toBeVisible();
      await page.getByText("查看当时的行动", { exact: true }).click();
      await expect(
        page.getByText("加注至 2.67 bb", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText(/实际再投 2.67 bb/)).toBeVisible();
      await button("下一步").click();
      await expect(page.getByText(/实际再投 2.67 bb/)).toHaveCount(0);
      await button("跳到标记 · 1").click();
      await expect(button("送入局部研究")).toBeDisabled();
      await expect(page.locator('[data-hero="false"] [data-suit]')).toHaveCount(
        0,
      );
      await expect(
        page.getByLabel("公共牌", { exact: true }).locator("[data-suit]"),
      ).toHaveCount(0);
      await button("回到结算").click();
      const next = await handAction(page, "game_next", () =>
        button("下一手").click(),
      );
      expect(next.session!.sessionId).toBe(h.session!.sessionId);
      expect(next.session!.handIndex).toBe(h.session!.handIndex + 1);
      await page.getByText("中止本手", { exact: true }).click();
      await button("确认归档，不计胜负").click();
      await expect(
        page.getByText("已归档 · 不计胜负", { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: /六人记录/ }).click();
      await page.getByLabel("只看标记").check();
      await page.getByLabel("记录位置筛选").selectOption("UTG");
      await expect(
        page.getByRole("button", {
          name: new RegExp("#" + next.number + " · UTG"),
        }),
      ).toHaveCount(0);
      await page
        .getByRole("button", { name: new RegExp("#" + h.number + " · UTG") })
        .click();
      await expect(page.getByLabel("本手结果", { exact: true })).toBeVisible();
      await button("单挑练习").click();
      await expect(
        page.getByRole("heading", { name: "单挑练习", exact: true }),
      ).toBeVisible();
      await expect(page.getByLabel("起始筹码", { exact: true })).toBeEnabled();
      await expect(
        page.locator('option[value="sixmax-reference/0.2"]'),
      ).toHaveCount(0);
    },
  );
}

test("six-max · six consecutive deals rotate the button around the same players, then random opens a new table", async ({
  page,
}) => {
  await page.goto("/play?table=6");
  await page.getByLabel("行动节奏", { exact: true }).selectOption("instant");
  await page.getByLabel("六人桌对手").selectOption("sixmax-reference/0.2");
  await page.getByLabel("六人桌位置").selectOption("rotate");
  const names = new Set<string>();
  let previous: HandView | undefined;
  for (let i = 0; i < 7; i++) {
    if (i === 6) await page.getByLabel("六人桌位置").selectOption("random");
    const deal = page.getByRole("button", {
      name: /^(开始练习|下一手|新开一桌)$/,
    });
    await expect(deal).toBeEnabled();
    const tool =
      (await deal.innerText()) === "下一手" ? "game_next" : "game_create";
    if (i > 0 && i < 6) expect(tool).toBe("game_next");
    if (i === 6) expect(tool).toBe("game_create");
    let hand = await handAction(page, tool, () => deal.click());
    const seat = hand.session!;
    expect(seat.mode).toBe(i === 6 ? "random" : "rotate");
    const label = seat.positions[hand.hero];
    await expect(page.locator('[data-seat][data-place="0"]')).toContainText(
      label,
    );
    await expect(
      page.locator('[data-seat="' + seat.dealerSeat + '"]'),
    ).toContainText("BTN");
    if (i < 6) {
      names.add(label);
      if (previous) {
        expect(seat.sessionId).toBe(previous.session!.sessionId);
        expect(seat.playerIds).toEqual(previous.session!.playerIds);
        expect(seat.dealerSeat).toBe((previous.session!.dealerSeat + 1) % 6);
        expect(hand.hero).toBe(previous.hero);
      }
    } else {
      expect(seat.sessionId).not.toBe(previous!.session!.sessionId);
      expect(seat.handIndex).toBe(1);
    }
    if (!hand.complete)
      hand = await handAction(page, "game_act", () =>
        page.locator('[data-action="fold"]').click(),
      );
    expect(hand.complete).toBe(true);
    previous = hand;
  }
  expect([...names].sort()).toEqual(["BB", "BTN", "CO", "HJ", "SB", "UTG"]);
});

test("six-max · fast fold skips spectator frames and preserves the original actions", async ({
  page,
}) => {
  await page.goto("/play?table=6");
  const speed = page.getByLabel("行动节奏", { exact: true });
  await speed.selectOption("instant");
  await page.getByLabel("六人桌位置").selectOption("2");
  await page.getByLabel("六人桌对手").selectOption("sixmax-reference/0.2");
  await page
    .getByRole("button", { name: /^(开始练习|下一手|新开一桌)$/ })
    .click();
  const fold = page.locator('[data-action="fold"]');
  await expect(fold).toBeEnabled();
  await speed.selectOption("fast");
  let frames = 0;
  page.on("request", (r) => {
    if (
      r.url().endsWith("/api/analysis/call") &&
      r.postDataJSON()?.tool === "game_transition_query"
    )
      frames++;
  });
  const hand = await handAction(page, "game_act", () => fold.click());
  expect(hand.complete).toBe(true);
  expect(hand.events[0].kind).toBe("fold");
  expect(frames).toBe(0);
  await expect(page.getByLabel("公开行动线").getByRole("button")).toHaveCount(
    hand.events.length,
  );
  await page.getByRole("button", { name: "复盘本手" }).click();
  await page.getByText("查看当时的行动", { exact: true }).click();
  await expect(
    page.getByLabel("逐步复盘").getByText("弃牌", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "回到结算" }).click();
});

test("six-max · a three-way flop stays replay-only. Transfer a valid turn and return to the public prefix", async ({
  page,
  request,
}) => {
  const list = await call<{ number: number }[]>(request, "game_list");
  const { handId, backup } = await sixmaxFixture(
    undefined,
    5,
    (list[0]?.number ?? 0) + 1,
  );
  await call(request, "game_import", { backup });
  const study = page.getByRole("button", { name: "送入局部研究", exact: true });
  await page.goto("/play?hand=" + handId + "&decision=8");
  await expect(page.getByText(/本街从多人底池开始/)).toBeVisible();
  await expect(study).toBeDisabled();
  await expect(
    page.getByLabel("公共牌", { exact: true }).locator("[data-suit]"),
  ).toHaveCount(3);
  await page.getByRole("button", { name: "到我的下一步" }).click();
  await expect(study).toBeEnabled();
  await expect(
    page.getByText("BB (OOP) · BTN (IP)", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("公共牌", { exact: true }).locator("[data-suit]"),
  ).toHaveCount(4);
  await study.click();
  await page.waitForURL(/\/solver\/real\?source=/);
  await expect(
    page.getByText("原决策与研究笔记", { exact: true }),
  ).toBeVisible();
  const source = await call<ResearchSource>(request, "game_study_get", {
    studyId: new URL(page.url()).searchParams.get("source"),
  });
  expect(source.handId).toBe(handId);
  expect(source.sequence).toBe(10);
  expect(source.root).toMatchObject({
    heroPlayer: 1,
    pot: 1125,
    stack: 9596,
    path: [{ actor: 1, kind: "check" }],
  });
  expect(source.snapshot.events).toHaveLength(10);
  expect(source.snapshot.trainingRevealed).toBeUndefined();
  await expect(page.getByText("6-max · 两人翻后", {exact:true})).toBeVisible();
  await expect(page.getByText(/模型忽略其手牌阻断/)).toBeVisible();
  await expect(page.getByText(/旧入口未固定报告版本/)).toHaveCount(0);
  await page.getByRole("link", {name:"返回原手牌", exact:true}).click();
  await page.waitForURL(url => url.pathname === "/play" &&
    url.searchParams.get("table") === "6" && url.searchParams.get("hand") === handId &&
    url.searchParams.get("decision") === "10");
  await expect(study).toBeEnabled();
  await expect(
    page.getByLabel("公共牌", { exact: true }).locator("[data-suit]"),
  ).toHaveCount(4);
});

test("six-max · a synthetic review response shows only exact, board-compatible reach", async ({
  page,
  request,
}) => {
  const list = await call<{ number: number }[]>(request, "game_list");
  const { handId, backup } = await sixmaxFixture(
    undefined,
    5,
    (list[0]?.number ?? 0) + 1,
  );
  await call(request, "game_import", { backup });
  const before = await call<HandView>(request, "game_review", {
    handId,
    decision: 10,
  });
  expect(before.board).toHaveLength(4);
  let amount = 267;
  // Exercise presentation only. No generated or installed policy pack.
  await page.route("**/api/analysis/call", async (route) => {
    const data = route.request().postDataJSON();
    if (data.tool !== "game_review_hero_range") return route.continue();
    expect(data.input).toMatchObject({
      handId,
      decision: 10,
      allowActionTemplate: false,
    });
    const response = await route.fetch();
    const real = await response.json();
    expect(real.ok).toBe(true);
    await route.fulfill({
      response,
      json: {
        ...real,
        data: {
          status: "available",
          approximate: false,
          actualDepthBb: 100,
          adjustments: [],
          heroPosition: "BTN",
          source: {
            name: "test fixture",
            hash: "f".repeat(64),
            depthBb: 100,
            practice: {
              players: 6,
              purpose: "cash-practice",
              weightUnit: "combo-reach",
            },
          },
          path: [
            { position: "UTG", kind: "fold" },
            { position: "HJ", kind: "fold" },
            { position: "CO", kind: "raise", amount },
            { position: "BTN", kind: "call" },
            { position: "SB", kind: "fold" },
            { position: "BB", kind: "call" },
          ],
          weights: { AsKd: 0.37, [before.board[0] + "Kh"]: 1 },
        },
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/play?table=6&hand=" + handId + "&decision=10");
  const reference = page.locator('[data-range="available"]');
  await expect(reference).toContainText("test fixture");
  await reference.getByText(/你的翻前到达范围.*1组合/).click();
  await expect(reference.locator("[data-range-weight]")).toHaveCount(169);
  await expect(
    reference.getByRole("button", { name: /AKo.*保留 1 个/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  amount = 250;
  await page.reload();
  await expect(page.locator('[data-range="unavailable"]')).toBeVisible();
  await expect(reference).toHaveCount(0);
});

test("six-max · a lost acknowledgement cannot submit another bet before sync", async ({
  page,
  request,
}) => {
  const hand = await call<HandView>(request, "game_create", {
    players: 6,
    positionMode: "fixed",
    fixedPosition: 2,
    botId: "baseline-heuristic/1",
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/play?table=6");
  await expect(button("弃牌")).toBeEnabled();
  const writes: string[] = [];
  await page.route("**/api/analysis/call", async (route) => {
    const data = route.request().postDataJSON();
    if (data.tool !== "game_act") return route.continue();
    writes.push(data.input.kind);
    // Let the real service commit. Drop only the acknowledgement.
    const result = await (await route.fetch()).json();
    expect(result.ok).toBe(true);
    await route.abort("failed");
  });
  await button("弃牌").click();
  await expect(button("重新同步")).toBeVisible();
  await expect(button("弃牌")).toBeDisabled();
  await button("重新同步").click();
  await expect(page.getByLabel("本手结果", { exact: true })).toBeVisible();
  expect(writes).toEqual(["fold"]);
  const committed = await call<HandView>(request, "game_get", {
    handId: hand.id,
  });
  expect(committed.complete).toBe(true);
  expect(committed.decisions.map((d) => d.kind)).toEqual(["fold"]);
  await page.goto("/play?table=6&hand=" + hand.id + "&decision=999");
  await expect(page.getByRole("alert")).toContainText("找不到这一步行动");
  await expect(page.getByLabel("本手结果", { exact: true })).toHaveCount(0);
  await button("回到最近一手").click();
  await expect(page.getByLabel("本手结果", { exact: true })).toBeVisible();
});
