import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  contributions,
  hands,
  position,
  readPosition,
  study,
  targetPath,
} from "../fixtures/archive-readiness";
import { loadedHarnessIdentity } from "../../src/modules/analysis/presentation";
import type { ResearchFocus } from "../../contracts/research";

test.skip(process.env.VITE_COMPACT_TRIAL !== "1", "Requires compact archive workbench");

const peerId = "c".repeat(64);
async function open(page: Page, root = false) {
  const calls: string[] = [],
    errors: string[] = [],
    acks: { focus: ResearchFocus | null; actual: unknown }[] = [],
    questions: ResearchFocus[] = [];
  const profile = randomUUID();
  let delay: Promise<void> | undefined;
  let resume: () => void = () => {};
  let fail = true;
  let reportDelay: Promise<void> | undefined;
  let resumeReport: () => void = () => {};
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const body = request.postDataJSON();
    const json = (data: unknown) => route.fulfill({ json: data });
    const ok = (data: unknown) => json({ ok: true, data });
    if (url.pathname === "/api/analysis/session")
      return json({ token: "", workspaceId: profile, revision: 1 });
    if (url.pathname === "/api/compact") {
      if (body.action === "position") return json({ path: body.path });
      if (body.action === "list")
        return json({
          revision: 1,
          home: "fixture",
          threads: 1,
          entries: [
            {
              title: "Second archive",
              path: targetPath,
              available: true,
              created: "2026-01-01",
              receipt: {
                manifestSha256: peerId,
                source: "fixture",
                board: position(false).publicBoard,
                mode: "full",
                rounds: 1,
                nodes: 3,
                pot: 200,
                archiveBytes: 200,
              },
            },
          ],
        });
      return json([]);
    }
    if (url.pathname === "/api/analysis/offline-turn") {
      if (!url.searchParams.has("board")) return json({ entries: [], skipped: 0 });
      calls.push(url.search);
      if (
        url.searchParams.get("report") === "ev-breakdown" ||
        (root && url.searchParams.has("values") && url.searchParams.get("path"))
      )
        await reportDelay;
      if (url.searchParams.get("board") === "study-" + peerId) {
        const v = position(
          !!url.searchParams.get("path"),
          url.searchParams.get("player") === "1" ? 1 : 0,
          url.searchParams.has("values") ? "values" : url.searchParams.has("equity") ? "equity" : "strategy",
        );
        v.identity = peerId;
        v.key = "study-" + peerId;
        v.study.readerRevision = "peer";
        if (v.study.evaluation) v.study.evaluation.archiveSha256 = peerId;
        return json(v);
      }
      return json(readPosition(url.searchParams));
    }
    if (url.pathname === "/api/research/profiles")
      return ok({
        available: true,
        defaultId: profile,
        items: [
          {
            id: profile,
            name: "Fixture",
            provider: "compatible",
            model: "fixture",
            endpoint: "http://127.0.0.1:1/chat/completions",
            hasKey: false,
          },
        ],
      });
    if (url.pathname === "/api/research/notebook")
      return ok(body.data ?? { revision: 0, memory: "", useMemory: false, chats: [] });
    if (url.pathname === "/api/research/agent") {
      if (body.action === "read-contributions") {
        if (fail) {
          fail = false;
          return json({ ok: false, message: "Unavailable" });
        }
        return ok(contributions());
      }
      if (body.action === "ack") {
        acks.push(body);
        return ok(null);
      }
      if (body.action === "locate")
        return ok({
          id: randomUUID(),
          study,
          initialPath: targetPath,
          panel: body.target.panel,
          seat: 0,
          combo: body.target.combo,
          hand: body.target.hand,
        });
      if (body.action === "start-turn") {
        const { focus, turn, question } = body.request;
        questions.push(focus);
        await delay;
        const panel = question.endsWith("ev") ? "ev" : "composition",
          combo = panel === "ev" ? hands[0] : undefined;
        const identity = loadedHarnessIdentity(position(true, 0, panel === "ev" ? "values" : "strategy"))!;
        const proofTarget = { identity, panel, combo };
        const command = {
          id: randomUUID(),
          study,
          initialPath: targetPath,
          panel,
          seat: 0,
          combo,
          proofTarget,
        };
        const attempt = {
          version: identity.version,
          conversation: body.conversation,
          turn,
          attempt: randomUUID(),
          parentAttempt: null,
          state: "running",
          failure: "none",
          authorizationScopeSha256: "b".repeat(64),
          frozenIdentity: identity,
          viewRevision: null,
          coverage: { state: "partial", verified: [], missing: ["PENDING"] },
          budget: null,
          evidence: [],
          sideEffectIds: [],
          recovery: "none",
        };
        const late = question.startsWith("late");
        const events = [
          { type: "attempt", attempt },
          { type: "display", command },
          { type: "display", command },
          {
            type: "presentation-ack",
            ack: {
              version: identity.version,
              turn,
              requestId: command.id,
              viewRevision: randomUUID(),
              target: proofTarget,
              status: late ? "unavailable" : "rendered",
              actual: late ? null : proofTarget,
            },
          },
          {
            type: "attempt",
            attempt: {
              ...attempt,
              state: "complete",
              coverage: { state: "complete", verified: [], missing: [] },
            },
          },
          {
            type: "done",
            result: { answer: "answer-" + question, context: "提问时 " + JSON.stringify(focus) },
          },
        ];
        const stream = question === "again" ? [events[0], ...events.slice(-2)] : events;
        return route.fulfill({
          contentType: "application/x-ndjson",
          body: stream.map((e) => JSON.stringify(e) + "\n").join(""),
        });
      }
      if (body.action === "cancel-turn") calls.push("cancel");
      return ok([]);
    }
    return json({ ok: false, message: "Fixture" });
  });
  await page.goto(
    "/solver/real?new=1&offlineStudy=" +
      study +
      "&offlineProfile=solutions&offlinePath=" +
      (root ? "" : targetPath),
  );
  await expect(page.locator(".hu-research-workbench")).toHaveAttribute(
    root ? "data-policy-eq" : "data-policy-ev",
    "ready",
  );
  const send = async (text: string) => {
    const composer = page.getByRole("textbox", { name: /研究问题|Study question/i });
    if (!(await composer.isVisible())) await page.locator(".rl-tutor-launch").click();
    await composer.fill(text);
    await expect(page.locator('[data-composer-mode="send"]')).toBeEnabled();
    await composer.press("Enter");
  };
  return {
    calls,
    errors,
    questions,
    acks,
    send,
    holdReport() {
      reportDelay = new Promise<void>((r) => {
        resumeReport = r;
      });
    },
    releaseReport() {
      resumeReport();
    },
    hold() {
      delay = new Promise<void>((r) => {
        resume = r;
      });
    },
    release() {
      resume();
    },
  };
}

test("remember only the confirmed combo and seat, retry saving without rereading the node", async ({ page }) => {
  const session = await open(page);
  const saved = page.locator("[data-position-status]");
  await expect(saved).toHaveAttribute("data-position-status", "saved");
  await page.locator(".hu-main-matrix [data-matrix-role=strategy] button").filter({ hasText: "T8s" }).click();
  const combo = page.locator('article[data-available] button[aria-label*="Ts8s"]');
  await combo.press("Enter");
  await expect(combo).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(combo).toHaveAttribute("aria-pressed", "true");
  await expect(saved).toHaveAttribute("data-position-status", "saved");
  await page.locator(".hu-players button").nth(1).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("offlineSeat")).toBe("1");
  await page.reload();
  await expect(page.locator(".hu-players button").nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(combo).toHaveCount(0);
  await page.locator(".hu-players button").first().click();
  await page.locator(".hu-main-matrix [data-matrix-role=strategy] button").filter({ hasText: "T8s" }).click();
  await combo.click();
  const writes: string[] = [];
  await page.route("**/api/compact", route => {
    const body = route.request().postDataJSON();
    if (body.action !== "position") return route.fallback();
    writes.push(body.path);
    return writes.length === 1 ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { path: body.path } });
  });
  await page.locator(".spot-tools button").first().click();
  await expect(saved).toHaveAttribute("data-position-status", "failed");
  await expect(page.locator(".hu-research-workbench")).toHaveAttribute("data-policy-eq", "ready");
  const reads = () => session.calls.filter(q => !/equity=|values=/.test(q)).length;
  const count = reads();
  await saved.press("Enter");
  await page.locator("[data-retry-position]").click();
  await expect(saved).toHaveAttribute("data-position-status", "saved");
  expect(writes).toEqual(["", ""]);
  expect(reads()).toBe(count);
  await page.locator(".rl-visits li button:enabled").filter({ hasText: "T8s" }).click();
  await expect(combo).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => new URL(page.url()).searchParams.get("offlinePath")).toBe(targetPath);
  expect(session.errors).toEqual([]);
});

test("prepare, retry, show exact EV then full groups without an exemplar or another calculation", async ({
  page,
}) => {
  const { calls, errors, send, acks, questions } = await open(page);
  await page.getByRole("button", { name: /档案详情|Archive details/ }).click();
  const panel = page.locator("[data-archive-preparation]");
  await panel.locator("input").fill(hands.slice(0, 2).join(" "));
  await panel.locator("button").click();
  await expect(panel.locator("[data-check=parts]")).toHaveAttribute("data-check-state", "failed");
  await expect(panel.locator("[data-prepared=true]")).toHaveCount(0);
  await panel.locator("button").click();
  await expect(panel.locator("[data-prepared=true]")).toBeVisible();
  await expect(panel.locator("[data-check-state=verified]")).toHaveCount(9);
  await page.keyboard.press("Escape");
  await page.locator(".spot-tools button").first().click();
  await expect(page.locator(".hu-research-workbench")).toHaveAttribute("data-policy-eq", "ready");
  await expect.poll(() => new URL(page.url()).searchParams.get("offlinePath")).toBe("");
  const reads = () => calls.filter((v) => v.includes(targetPath) && /values=|equity=|ev-breakdown/.test(v));
  const prepared = reads();
  await send("ev");
  await expect(page.locator(".rl-ev-detail:visible")).toHaveCount(1);
  await expect(page.getByText("answer-ev", { exact: true })).toBeVisible();
  await send("groups");
  const groups = page.locator("[data-range-readings]:visible");
  await expect(groups).toBeVisible();
  await expect(page.getByText("answer-groups", { exact: true })).toBeVisible();
  await expect(groups).toContainText("0.000 bb");
  await expect(groups).not.toContainText(/未就绪|Unavailable/);
  await expect(page.locator(".hu-combo-values:visible")).toHaveCount(0);
  expect(questions[0].path).toEqual([]);
  expect(questions[1].path).toEqual([0, 0, "2c"]);
  expect(acks.map((a) => [a.focus?.panel, a.focus?.combo])).toEqual([
    ["ev", hands[0]],
    ["composition", undefined],
  ]);
  expect(acks.every((a) => a.actual)).toBe(true);
  expect(reads()).toEqual(prepared);
  await page.setViewportSize({ width: 1040, height: 800 });
  expect(await groups.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
test("late display cannot reclaim a switched seat; keep the answer and allow explicit return", async ({
  page,
}) => {
  const session = await open(page);
  session.hold();
  await page.locator(".hu-main-matrix [data-matrix-role=strategy] button").filter({ hasText: "T8s" }).click();
  await session.send("late");
  await expect.poll(() => session.questions.length).toBe(1);
  await page.locator(".hu-players button").nth(1).click();
  await expect(page.locator("[data-original-view]")).toBeVisible();
  session.release();
  await expect(page.getByText("answer-late", { exact: true })).toBeVisible();
  expect(session.calls).not.toContain("cancel");
  expect(session.acks).toHaveLength(1);
  expect(session.acks[0].actual).toBe(null);
  expect(session.acks[0].focus).toBe(null);
  await expect(page.locator(".hu-players button").nth(1)).toHaveAttribute("aria-pressed", "true");
  expect(session.questions[0].hand).toBe("T8s");
  await expect(page.locator("[data-original-view] button")).toBeEnabled();
  await page.locator("[data-original-view] button").click();
  await expect(page.locator(".rl-present-controls:visible")).toHaveCount(1);
  await expect(page.locator(".hu-players:visible button").first()).toHaveAttribute("aria-pressed", "true");
  expect(session.errors).toEqual([]);
});

test("opening a different archive from the library keeps the old chat and binds the next turn to the new source", async ({
  page,
}) => {
  const session = await open(page);
  session.hold();
  await session.send("late");
  await expect.poll(() => session.questions.length).toBe(1);
  await page
    .getByRole("button", { name: /打开研究|Open study/i })
    .first()
    .click();
  await page.locator(".study-file-row a[href*='offlinePath']").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("offlineStudy")).toBe("study-" + peerId);
  await expect(page.locator(".hu-research-workbench")).toHaveAttribute("data-policy-ev", "ready");
  session.release();
  await expect(page.getByText("answer-late", { exact: true })).toBeVisible();
  await expect(page.locator("[data-original-view]")).toContainText(study.slice(6, 14));
  expect(session.acks[0].focus).toBe(null);
  await session.send("again");
  await expect.poll(() => session.questions.length).toBe(2);
  await expect(page.getByText("answer-again", { exact: true })).toBeVisible();
  await expect(page.getByText("answer-late", { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("offlineStudy")).toBe("study-" + peerId);
  expect(session.questions[1]).toMatchObject({ studyId: peerId, path: [0, 0, "2c"], seat: 0 });
  expect(session.calls.some((q) => q.includes(peerId) && q.includes("values=1"))).toBe(true);
  expect(session.errors).toEqual([]);
});

test("returning to the same seat does not revive an outstanding display", async ({ page }) => {
  const session = await open(page);
  session.hold();
  await session.send("late");
  await expect.poll(() => session.questions.length).toBe(1);
  const seats = page.locator(".hu-players button");
  for (const i of [1, 0]) {
    await seats.nth(i).click();
    await expect(seats.nth(i)).toHaveAttribute("aria-pressed", "true");
  }
  session.release();
  await expect(page.getByText("answer-late", { exact: true })).toBeVisible();
  expect(session.acks.map((ack) => ack.focus)).toEqual([null]);
  await expect(page.locator(".rl-present-controls:visible")).toHaveCount(0);
  expect(session.errors).toEqual([]);
});

test("a manual stop still discards a delayed answer and display", async ({ page }) => {
  const session = await open(page);
  session.hold();
  await session.send("late");
  await expect.poll(() => session.questions.length).toBe(1);
  await page.locator('[data-composer-mode="stop"]').click();
  await expect(page.getByText(/已停止本地等待|Stopped waiting locally/)).toBeVisible();
  session.release();
  await session.send("again");
  await expect(page.getByText("answer-again", { exact: true })).toBeVisible();
  await expect(page.getByText("answer-late", { exact: true })).toHaveCount(0);
  expect(session.acks).toEqual([]);
  expect(session.errors).toEqual([]);
});

test("cancelling the checklist while reading a report never marks it ready and leaves retry usable", async ({
  page,
}) => {
  const session = await open(page);
  await page.getByRole("button", { name: /档案详情|Archive details/ }).click();
  const panel = page.locator("[data-archive-preparation]");
  await panel.locator("input").fill(hands[0]);
  session.holdReport();
  await panel.locator("button").click();
  await expect(panel.locator("[data-check=breakdown]")).toHaveAttribute("data-check-state", "running");
  await panel.locator("button").click();
  await expect(panel.locator("[data-check-state=idle]")).toHaveCount(8);
  session.releaseReport();
  await panel.locator("button").click();
  await expect(panel.locator("[data-check=parts]")).toHaveAttribute("data-check-state", "failed");
  await panel.locator("button").click();
  await expect(panel.locator("[data-prepared=true]")).toBeVisible();
  expect(session.errors).toEqual([]);
});

for (const cold of [true, false])
  test(
    "manual change while waiting for " +
      (cold ? "cold EV" : "the breakdown") +
      " keeps the new seat without issuing a positive ACK",
    async ({ page }) => {
      const session = await open(page, cold);
      session.holdReport();
      await session.send("late-ev");
      if (cold)
        await expect
          .poll(() => session.calls.some((q) => q.includes("values=1") && q.includes(targetPath)))
          .toBe(true);
      else await expect(page.locator(".rl-ev-breakdown:visible")).toHaveCount(1);
      await page.locator(".hu-players:visible button").nth(1).click();
      await expect(page.locator(".hu-players:visible button").nth(1)).toHaveAttribute("aria-pressed", "true");
      session.releaseReport();
      await expect(page.getByText("answer-late-ev", { exact: true })).toBeVisible();
      await expect(page.locator(".hu-players:visible button").nth(1)).toHaveAttribute("aria-pressed", "true");
      expect(session.acks.map((a) => [a.focus, a.actual])).toEqual([[null, null]]);
      expect(session.errors).toEqual([]);
    },
  );

test("show all clears the confirmed hand, so changing panels cannot bring the EV filter back", async ({
  page,
}) => {
  const session = await open(page);
  await session.send("ev");
  await expect(page.getByText("answer-ev", { exact: true })).toBeVisible();
  await page.locator(".rl-ev-toolbar:visible > button").click();
  await expect(page.locator(".rl-ev-table:visible tr[data-focused=true]")).toHaveCount(0);
  await page.locator("[data-hu-view=composition]:visible").click();
  await expect(page.locator("[data-range-readings]:visible")).toContainText(/合法数|board-legal/);
  await page.locator("[data-hu-view=ev]:visible").click();
  await expect(page.locator(".rl-ev-table:visible tr[data-combo]")).toHaveCount(hands.length);
  await session.send("again");
  await expect(page.getByText("answer-again", { exact: true })).toBeVisible();
  expect(session.questions[1].combo).toBeUndefined();
  expect(session.questions[1].hand).toBeUndefined();
  expect(session.errors).toEqual([]);
});

test("leaving a displayed hand for another seat clears both filters before a follow-up", async ({ page }) => {
  const session = await open(page);
  await session.send("ev");
  await expect(page.getByText("answer-ev", { exact: true })).toBeVisible();
  await page.locator(".hu-players:visible button").nth(1).click();
  await expect(page.locator(".hu-players:visible button").nth(1)).toHaveAttribute("aria-pressed", "true");
  await session.send("again");
  await expect(page.getByText("answer-again", { exact: true })).toBeVisible();
  expect(session.questions[1]).toMatchObject({ panel: "strategy", seat: 1 });
  expect(session.questions[1].combo).toBeUndefined();
  expect(session.questions[1].hand).toBeUndefined();
  expect(session.errors).toEqual([]);
});
