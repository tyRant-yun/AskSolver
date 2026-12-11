import type {
  HandView,
  LegalAction,
  ResearchSource,
} from "../../src/modules/play/domain";
import { referenceSkip } from "../helpers/reference-requirements";
import { test, expect, type APIRequestContext, type Page } from "./test";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ResearchSession } from "../../src/modules/analysis/research-context";

async function call<T>(
  request: APIRequestContext,
  tool: string,
  input: Record<string, unknown> = {},
  attempt = 0,
): Promise<T> {
  const session = await (await request.get("/api/analysis/session")).json();
  const reply = await (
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
  if (!reply.ok && reply.code === "REVISION_CONFLICT" && attempt < 8)
    return call(request, tool, input, attempt + 1);
  expect(reply.ok, JSON.stringify(reply)).toBe(true);
  return reply.data;
}
const sessionId = (page: Page) =>
  new URL(page.url()).searchParams.get("session")!;
const saved = (page: Page) =>
  expect(page.getByLabel("研究位置保存状态", { exact: true })).toContainText(
    "已保存",
    { timeout: 30000 },
  );

for (const width of [1440, 390]) {
  test(`R01–R05 historical report, branch, draft and isolated tabs at ${width}px`, async ({
    page,
    request,
    context,
  }) => {
    const fixtureRoot = process.env.RIVERLINE_H05_DIRECTORY;
    const missingReference = referenceSkip("RIVERLINE_H05_DIRECTORY");
    test.skip(!!missingReference, missingReference || undefined);
    test.setTimeout(240000);
    const fixture = JSON.parse(
      readFileSync(join(fixtureRoot!, "auto-review-acceptance.json"), "utf8"),
    );
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(
      `/hands?hand=${fixture.handId}&decision=6&report=${fixture.reportId}&position=BB&street=3`,
    );
    await expect(page.getByLabel("报告版本", { exact: true })).toHaveValue(
      fixture.reportId,
    );
    await page.getByText("自动范围与计算条件", { exact: true }).click();
    await page.getByRole("button", { name: "进入研究", exact: true }).click();
    const banner = page.getByLabel("原决策与当前研究", { exact: true });
    await expect(banner.getByLabel("当前研究位置")).toContainText(
      "原决策节点",
      { timeout: 60000 },
    );
    await expect(banner.getByLabel("当前研究位置")).toContainText(
      "求解起点：翻牌",
    );
    await expect(page.getByLabel("Hero行动EV图", { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await saved(page);
    const original = await call<ResearchSession>(request, "real_research_get", {
      sessionId: sessionId(page),
    });
    expect(original.origin.reportId).toBe(fixture.reportId);
    expect(original.origin.original!.solution.id).toBe(
      fixture.measurements[0].solutionId,
    );
    expect(original.origin.facts.board).toHaveLength(5);
    expect(original.origin.facts.rootBoard).toHaveLength(3);
    expect(original.view!.turnPath).toEqual(
      fixture.measurements.find((m: any) => m.sequence === 6).turnPath,
    );
    const path = page.getByRole("navigation", { name: "研究行动路径" });
    await path.getByRole("button", { name: /转牌 3s/ }).click();
    await expect(banner.getByLabel("当前研究位置")).toContainText("回看原线路");
    const actions = page.getByRole("group", { name: "当前节点行动" });
    await actions.getByRole("button", { name: "过牌", exact: true }).click();
    await expect(page.getByText(/IP 行动.*底池/)).toBeVisible({
      timeout: 60000,
    });
    await actions.getByRole("button", { name: "过牌", exact: true }).click();
    await page
      .getByRole("button", { name: "河牌 5s", exact: true })
      .click({ timeout: 60000 });
    await expect(banner.getByLabel("当前研究位置")).toContainText(
      "正在探索另一条线路",
    );
    await expect(page.getByLabel("Hero行动EV图", { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await saved(page);
    const branch = await call<ResearchSession>(request, "real_research_get", {
      sessionId: sessionId(page),
    });
    expect(branch.view!.turnPath.at(-1)).toEqual({ kind: "deal", card: "5s" });
    await page.reload();
    await expect(banner.getByLabel("当前研究位置")).toContainText(
      "正在探索另一条线路",
      {
        timeout: 60000,
      },
    );
    await saved(page);
    expect(
      (
        await call<ResearchSession>(request, "real_research_get", {
          sessionId: sessionId(page),
        })
      ).view!.turnPath,
    ).toEqual(branch.view!.turnPath);
    await banner
      .getByRole("button", { name: "回到原决策节点", exact: true })
      .click();
    await expect(banner.getByLabel("当前研究位置")).toContainText(
      "原决策节点",
      { timeout: 60000 },
    );
    await saved(page);
    const restored = await call<ResearchSession>(request, "real_research_get", {
      sessionId: sessionId(page),
    });
    expect(restored.view).toEqual(original.origin.original);
    await expect(page.getByLabel("Hero行动EV图", { exact: true })).toBeVisible({
      timeout: 60000,
    });
    mkdirSync(".artifacts/research-navigation-browser", { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `.artifacts/research-navigation-browser/${width}-origin.png`,
    });

    await page.route("**/api/analysis/call", async (route) => {
      const command = route.request().postDataJSON();
      if (
        command?.tool === "real_turn_solution_query" &&
        command.input.path?.length === 3
      ) {
        await route.fulfill({
          json: {
            ok: false,
            code: "ARTIFACT_INCOMPLETE",
            message: "导航验收：目标制品暂不可读",
            retryable: false,
          },
        });
      } else await route.continue();
    });
    await path.getByRole("button", { name: /转牌 3s/ }).click();
    await expect(page.getByText(/目标路径暂不可读取/)).toBeVisible();
    await expect(path.getByRole("button", { name: /转牌 3s/ })).toHaveAttribute(
      "aria-current",
      "step",
    );
    await expect(page.getByLabel("Hero行动EV图", { exact: true })).toHaveCount(
      0,
    );
    await saved(page);
    const failedTarget = await call<ResearchSession>(
      request,
      "real_research_get",
      { sessionId: sessionId(page) },
    );
    expect(failedTarget.view!.turnPath).toHaveLength(3);
    expect(failedTarget.origin).toEqual(original.origin);
    await page.unroute("**/api/analysis/call");
    await page
      .getByRole("button", { name: "重新读取节点", exact: true })
      .click();
    await expect(page.getByLabel("Hero行动EV图", { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await banner
      .getByRole("button", { name: "回到原决策节点", exact: true })
      .click();
    await expect(banner.getByLabel("当前研究位置")).toContainText("原决策节点");
    await saved(page);

    await page
      .getByRole("button", { name: "调整局面与范围", exact: true })
      .click();
    await page.getByText("范围文本输入", { exact: true }).click();
    const range = page.getByLabel("OOP 输入范围", { exact: true });
    const beforeRange = await range.inputValue();
    let changedRange = beforeRange.replace(/:[\d.]+/, ":0.01");
    expect(changedRange).not.toBe(beforeRange);
    await range.fill(changedRange);
    await expect(banner.getByLabel("当前研究位置")).toContainText("假设研究");
    await saved(page);
    await page.reload();
    await expect(banner.getByLabel("当前研究位置")).toContainText("假设研究", {
      timeout: 30000,
    });
    await expect(range).toHaveValue(changedRange);
    await saved(page);
    // An explicitly shared branch can also be edited by MCP: do not overwrite it.
    const shared = await call<ResearchSession>(request, "real_research_get", {
      sessionId: sessionId(page),
    });
    await call(request, "real_research_save", {
      sessionId: shared.id,
      sessionVersion: shared.version,
      mode: shared.mode,
      view: shared.view,
      hypothesis: {
        ...shared.hypothesis!,
        draft: { ...shared.hypothesis!.draft, name: "外部更新" },
      },
    });
    await page
      .getByRole("button", { name: "调整局面与范围", exact: true })
      .click();
    await page.getByText("范围文本输入", { exact: true }).click();
    changedRange = changedRange.replace(":0.01", ":0.02");
    await range.fill(changedRange);
    await expect(page.getByRole("alert")).toContainText("研究分支发生并发更新");
    await expect(range).toHaveValue(changedRange);
    const sharedId = sessionId(page);
    await page
      .getByRole("button", { name: "复制为新分支", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(sessionId(page)).not.toBe(sharedId);
    await saved(page);
    const draftId = sessionId(page);
    const second = await context.newPage();
    await second.goto(page.url());
    await expect(
      second.getByLabel("原决策与当前研究", { exact: true }),
    ).toContainText("假设研究", { timeout: 30000 });
    expect(sessionId(second)).not.toBe(draftId);
    await second
      .getByRole("button", { name: "回到原决策节点", exact: true })
      .click();
    await saved(second);
    expect(
      (
        await call<ResearchSession>(request, "real_research_get", {
          sessionId: draftId,
        })
      ).hypothesis!.draft.oop,
    ).toBe(changedRange);
    await second.close();
    const otherDecision = await context.newPage();
    await otherDecision.goto(
      `/hands?hand=${fixture.handId}&decision=2&report=${fixture.updatedReportId}`,
    );
    await otherDecision
      .getByRole("button", { name: "研究此决策", exact: true })
      .click();
    await expect(otherDecision.getByLabel("当前研究位置")).toContainText(
      "原决策节点",
      { timeout: 60000 },
    );
    await saved(otherDecision);
    const otherOrigin = await call<ResearchSession>(
      request,
      "real_research_get",
      { sessionId: sessionId(otherDecision) },
    );
    expect(otherOrigin.origin.decision).toBe(2);
    expect(otherOrigin.origin.reportId).toBe(fixture.updatedReportId);
    expect(otherOrigin.origin.referenceHash).toBe(fixture.replacementHash);
    expect(otherOrigin.origin.original!.solution.id).toBe(
      original.origin.original!.solution.id,
    );
    expect(
      (
        await call<ResearchSession>(request, "real_research_get", {
          sessionId: draftId,
        })
      ).hypothesis!.draft.oop,
    ).toBe(changedRange);
    await otherDecision.close();
    await banner
      .getByRole("button", { name: "回到原决策节点", exact: true })
      .click();
    await saved(page);
    await banner.getByRole("link", { name: "返回复盘", exact: true }).click();
    await expect(page.getByLabel("报告版本", { exact: true })).toHaveValue(
      fixture.reportId,
    );
    expect(new URL(page.url()).searchParams.get("decision")).toBe("6");
    await expect(page.getByLabel("筛选位置", { exact: true })).toHaveValue(
      "BB",
    );
    await expect(page.getByLabel("筛选街道", { exact: true })).toHaveValue("3");
    await expect(
      page.getByText("自动范围与计算条件", { exact: true }).locator(".."),
    ).toHaveJSProperty("open", true);
    // The second entry must consume the same selected historical report.
    await page.getByRole("button", { name: "研究此决策", exact: true }).click();
    await expect(banner.getByLabel("当前研究位置")).toContainText(
      "原决策节点",
      { timeout: 60000 },
    );
    await saved(page);
    const secondEntry = await call<ResearchSession>(
      request,
      "real_research_get",
      { sessionId: sessionId(page) },
    );
    expect(secondEntry.origin.reportId).toBe(fixture.reportId);
    expect(secondEntry.origin.original).toEqual(original.origin.original);
    await banner
      .getByRole("button", { name: "继续已保存假设", exact: true })
      .click();
    await expect(banner.getByLabel("当前研究位置")).toContainText("假设研究");
    await expect(range).toHaveValue(changedRange);
    await saved(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    mkdirSync(".artifacts/research-navigation-browser", { recursive: true });
    await page.screenshot({
      path: `.artifacts/research-navigation-browser/${width}.png`,
      fullPage: true,
    });
    await page.goBack();
    await expect(page.getByLabel("报告版本", { exact: true })).toHaveValue(
      fixture.reportId,
    );
    await page.goForward();
    await expect(banner.getByLabel("当前研究位置")).toContainText("假设研究", {
      timeout: 30000,
    });
    await expect(range).toHaveValue(changedRange);
  });
}

test("HU 练习来源不需要旧报告：原事实、预检、保存重开与返回", async ({
  page,
  request,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  let hand: HandView | undefined;
  for (let attempt = 0; attempt < 12; attempt++) {
    hand = await call<HandView>(request, "game_create", {
      players: 2,
      mode: "practice",
      botId: "baseline-heuristic/1",
      stackBb: 100,
    });
    for (let n = 0; !hand.complete && n < 30; n++) {
      const legal: LegalAction =
        hand.legal.find((a) => a.kind === "check") ??
        hand.legal.find((a) => a.kind === "call") ??
        hand.legal.find((a) => a.kind === "fold")!;
      hand = await call<HandView>(request, "game_act", {
        handId: hand.id,
        handRevision: hand.revision,
        kind: legal.kind,
      });
    }
    expect(hand.complete).toBe(true);
    if (hand.events.some((e) => e.street === 3)) break;
  }
  const decision = hand!.events.reduce(
    (last, e, i) => (e.street > 0 && e.street <= 3 ? i : last),
    -1,
  );
  expect(decision).toBeGreaterThanOrEqual(0);
  const source = await call<ResearchSource>(request, "game_research", {
    handId: hand!.id,
    decision,
  });
  expect(source.root).toBeTruthy();
  await page.goto(
    "/solver/real?from=hu-practice&source=" + encodeURIComponent(source.id),
  );
  const origin = page.getByRole("region", { name: "HU 练习来源" });
  await expect(origin).toContainText("第 " + (decision + 1) + " 步");
  const editor = page.getByLabel("研究配置面板", { exact: true });
  await expect(editor.getByLabel("公共牌", { exact: true })).toHaveValue(
    source.root!.board.join(" "),
  );
  await expect(editor.getByLabel("根底池 bb", { exact: true })).toHaveValue(
    String(source.root!.pot / 100),
  );
  await expect(editor.getByLabel("有效后手 bb", { exact: true })).toHaveValue(
    String(source.root!.stack / 100),
  );
  await expect(
    editor.getByRole("button", { name: /OOP 先行动范围/ }),
  ).toContainText("输入 0");
  await expect(
    editor.getByRole("button", { name: /IP 后行动范围/ }),
  ).toContainText("输入 0");
  const ranks = [..."AKQJT98765432"].filter(
    (r) => !source.root!.board.some((c) => c.startsWith(r)),
  );
  for (const [side, rank] of [
    ["OOP", ranks[0]],
    ["IP", ranks[1]],
  ]) {
    await editor
      .getByRole("button", { name: new RegExp("^" + side + " .*范围") })
      .click();
    const text = editor.getByLabel(side + " 输入范围", { exact: true });
    const raw = editor.locator(".study-range-raw:visible > summary");
    await raw.click();
    await text.fill(rank + rank + ":100");
    await raw.click();
  }
  await editor
    .getByRole("button", { name: "保存输入并预检", exact: true })
    .click();
  await expect(editor.getByLabel("建树与内存预检")).toBeVisible();
  await editor
    .getByRole("button", { name: "保存研究草稿", exact: true })
    .click();
  await expect(page).toHaveURL(/study=/);
  await page.reload();
  await expect(origin).toBeVisible();
  await expect(
    editor.getByRole("button", { name: /OOP 先行动范围/ }),
  ).toContainText("输入 6");
  await expect(
    origin.getByRole("link", { name: "返回原手牌" }),
  ).toHaveAttribute("href", "/play?hand=" + hand!.id + "&decision=" + decision);
  await page.screenshot({ path: testInfo.outputPath("practice-origin.png") });
  await editor
    .getByRole("button", { name: "保存输入并预检", exact: true })
    .click();
  await expect(editor.getByLabel("建树与内存预检")).toBeVisible();
  await editor.getByRole("button", { name: "开始分析", exact: true }).click();
  await expect(page.getByLabel("HU 行动线", { exact: true })).toBeVisible({
    timeout: 45000,
  });
  await expect(origin.getByRole("link", { name: "返回原手牌" })).toBeVisible();
});

test("HU 迁移：未完旧桌可归档，不删除牌局且可以新开 HU", async ({
  request,
}) => {
  const legacy = await call<HandView>(request, "game_create", {
    players: 6,
    mode: "practice",
    botId: "baseline-heuristic/1",
    stackBb: 100,
  });
  expect(legacy.complete).toBe(false);
  const after = await call<HandView>(request, "game_archive_legacy", {
    handId: legacy.id,
    handRevision: legacy.revision,
  });
  expect(after.stopped).toBe(true);
  expect(after.complete).toBe(false);
  expect(after.events).toEqual(legacy.events);
  const backup = await call<{
    payload: { hands: { id: string; legacyArchived?: boolean }[] };
  }>(request, "game_export");
  expect(
    backup.payload.hands.find((h) => h.id === legacy.id)?.legacyArchived,
  ).toBe(true);
  await call(request, "game_import", { backup });
  const next = await call<HandView>(request, "game_create", {
    players: 2,
    mode: "practice",
    botId: "baseline-heuristic/1",
    stackBb: 100,
  });
  expect(next.players).toBe(2);
});
