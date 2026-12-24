import { test, expect } from "@playwright/test";
import { writeFile, readFile } from "node:fs/promises";
import { researchLatency } from "../../contracts/research-latency";

test("compact assistant reports model and DOM latency from a controlled streamed reply", async ({
  page,
}, testInfo) => {
  test.skip(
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
  const provider = createServer(async (req, res) => {
    requests++;
    req.resume();
    await new Promise((r) => setTimeout(r, 35));
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    res.flushHeaders();
    await new Promise((r) => setTimeout(r, 40));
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
    await new Promise((r) => setTimeout(r, 70));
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
        usage: {
          prompt_tokens: 100,
          completion_tokens: 15,
          completion_tokens_details: { reasoning_tokens: 7 },
          prompt_cache_hit_tokens: 50,
          prompt_cache_miss_tokens: 50,
        },
      });
      res.end("data: [DONE]\n\n");
    };
  });
  await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
  try {
    const port = (provider.address() as { port: number }).port;
    await page.setViewportSize({ width: 900, height: 800 });
    await page.addInitScript(() => {
      const original = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (
          response.url.endsWith("/api/research/agent") &&
          response.headers.get("content-type")?.includes("ndjson")
        )
          void response
            .clone()
            .text()
            .then((text) => {
              const done = text
                .trim()
                .split("\n")
                .map((line) => JSON.parse(line))
                .find((e) => e.type === "done");
              if (done)
                (
                  window as unknown as { latencyFixture?: unknown }
                ).latencyFixture = {
                  latency: done.result.trace.latency,
                  serializationMs: done.serializationMs,
                };
            });
        return response;
      };
    });
    await page.goto("/solver/real?new=1");
    await page
      .getByRole("button", { name: "AI 研究助手", exact: true })
      .click();
    await page.getByRole("button", { name: "模型设置", exact: true }).click();
    await page.getByLabel("服务商", { exact: true }).selectOption("compatible");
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
    await expect(page.getByText(first + suffix, { exact: true })).toBeVisible();
    await expect(draft).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            !!(window as unknown as { latencyFixture?: unknown })
              .latencyFixture,
        ),
      )
      .toBe(true);
    const done = await page.evaluate(
      () =>
        (
          window as unknown as {
            latencyFixture: { latency: unknown; serializationMs: number };
          }
        ).latencyFixture,
    );
    const perf = researchLatency.parse(done.latency);
    expect(perf.requests).toHaveLength(1);
    const r = perf.requests[0];
    expect(r.headersMs! - r.startMs).toBeGreaterThanOrEqual(25);
    expect(r.firstPublicTextMs! - r.firstFrameMs!).toBeGreaterThanOrEqual(50);
    expect(r.firstDraftMs).toBeGreaterThanOrEqual(r.firstPublicTextMs!);
    expect(r.endMs).toBeGreaterThan(r.firstDraftMs!);
    expect(r.usage.reasoning).toBe(7);
    expect(r.usage.cacheHit).toBe(50);
    expect(Number.isInteger(done.serializationMs)).toBe(true);
    await page.locator("details.rl-trace > summary").last().click();
    await page.locator("[data-agent-latency] > summary").click();
    const ui = page.locator("[data-agent-client-latency]");
    await expect(ui).toBeVisible();
    await expect(ui).toHaveAttribute("data-first-draft-committed-ms", /^\d+$/);
    await expect(ui).toHaveAttribute("data-final-committed-ms", /^\d+$/);
    const read = async (name: string) => Number(await ui.getAttribute(name));
    const firstDraft = await read("data-first-draft-committed-ms"),
      firstReceived = await read("data-first-draft-received-ms"),
      final = await read("data-final-committed-ms"),
      doneReceived = await read("data-done-received-ms");
    expect(firstDraft).toBeGreaterThanOrEqual(firstReceived);
    expect(final).toBeGreaterThanOrEqual(doneReceived);
    expect(final).toBeGreaterThan(firstDraft);
    const downloading = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "导出耗时 JSON", exact: true })
      .click();
    const exported = JSON.parse(
      await readFile((await (await downloading).path())!, "utf8"),
    );
    expect(exported.turn).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      researchLatency.parse(exported.latency).client?.finalCommittedMs,
    ).toBe(final);
    expect(JSON.stringify(exported)).not.toContain(first);
    await writeFile(
      testInfo.outputPath("latency-export.json"),
      JSON.stringify(exported, null, 2),
    );
    await page.screenshot({ path: testInfo.outputPath("latency-receipt.png") });
    await writeFile(
      testInfo.outputPath("latency-receipt.json"),
      JSON.stringify(
        {
          server: perf,
          serializationMs: done.serializationMs,
          client: { firstReceived, firstDraft, doneReceived, final },
        },
        null,
        2,
      ),
    );
    expect(requests).toBe(1);
  } finally {
    provider.closeAllConnections();
    await new Promise<void>((done) => provider.close(() => done()));
  }
});
