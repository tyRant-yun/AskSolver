import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";

// Requires the actual compact product build, not the legacy route without its assistant.
async function english(surface: Locator) {
  await expect(surface).toBeVisible();
  expect(await surface.ariaSnapshot()).not.toMatch(/[\u3400-\u9fff]/u);
}
test("built-in coach settings, memories and suggested drafts follow the selected language", async ({
  page,
}) => {
  await page.goto("/solver/real?new=1");
  await page.locator(".product-language-select").selectOption("en");
  await page
    .getByRole("button", { name: "AI research assistant", exact: true })
    .click();
  const chat = page.locator(".rl-tutor-thread");
  await expect(
    chat.getByText(/External MCP access is not required/),
  ).toBeVisible();
  await english(chat);
  await chat.getByRole("button", { name: "Why mix actions?" }).click();
  await expect(
    chat.getByRole("textbox", { name: "Study question" }),
  ).toHaveValue(/sometimes bet and sometimes check/);
  await chat.getByRole("button", { name: "Chats & memory" }).click();
  await expect(
    chat.getByRole("checkbox", { name: "Use saved preferences" }),
  ).toBeVisible();
  await english(chat);
  const notes = chat.getByRole("textbox", { name: "Preference notes" });
  await notes.fill("中文笔记: keep 7h7d in bb");
  await page.locator(".product-language-select").selectOption("zh-CN");
  await expect(chat.getByRole("textbox", { name: "偏好笔记" })).toHaveValue(
    "中文笔记: keep 7h7d in bb",
  );
  await page.locator(".product-language-select").selectOption("en");
  await chat.getByRole("button", { name: "Back to chat" }).click();
  await page
    .getByRole("button", { name: "Model settings", exact: true })
    .click();
  const settings = page.locator(".rl-agent-profiles");
  await expect(
    settings.getByRole("combobox", { name: "Reasoning effort" }),
  ).toContainText("Compatibility");
  await settings
    .getByText("Data sent to the model · cost and privacy", { exact: true })
    .click();
  await english(settings);
  await page.locator(".product-language-select").selectOption("zh-CN");
  await expect(
    settings.getByRole("heading", { name: "模型设置" }),
  ).toBeVisible();
});
test("Practice exposes English table, legal actions, history and result controls without changing the hand", async ({
  page,
}) => {
  await page.goto("/play");
  await page.locator(".product-language-select").selectOption("en");
  const main = page.locator("main").last();
  await expect(
    main.getByRole("heading", { name: "Heads-up practice" }),
  ).toBeVisible();
  // This journey uses an isolated practice database. No solver or paid provider.
  const start = main.getByRole("button", {
    name: "Start practice",
    exact: true,
  });
  const next = main.getByRole("button", { name: "Next hand", exact: true });
  const fold = main.getByRole("button", { name: "Fold", exact: true });
  await expect
    .poll(
      async () =>
        ((await start.count()) > 0 && (await start.isEnabled())) ||
        (await fold.isVisible()) ||
        ((await next.count()) > 0 && (await next.isEnabled())),
    )
    .toBe(true);
  const seat = main.getByRole("combobox", { name: "Practice position" });
  if (await seat.isEnabled()) await seat.selectOption("sb");
  if ((await start.count()) && (await start.isEnabled())) await start.click();
  else if (!(await fold.isVisible()) && (await next.isEnabled()))
    await next.click();
  const table = main.getByRole("region", { name: "Current table" });
  await expect(
    main.getByRole("button", { name: "Fold", exact: true }),
  ).toBeVisible();
  const before = page.url();
  const pot = await table.locator("strong").first().textContent();
  await english(main);
  await page.locator(".product-language-select").selectOption("zh-CN");
  await expect(
    main.getByRole("button", { name: "弃牌", exact: true }),
  ).toBeVisible();
  await expect(
    main.getByRole("region", { name: "当前牌桌" }).locator("strong").first(),
  ).toHaveText(pot!);
  expect(page.url()).toBe(before);
  await page.locator(".product-language-select").selectOption("en");
  await main.getByRole("button", { name: "Fold", exact: true }).click();
  await expect(
    main.getByRole("button", { name: "Next hand", exact: true }),
  ).toBeEnabled();
  await english(main);
});

test("local notebook failures have an English recovery message and preserve the original", async ({
  page,
}) => {
  const original = "另一个窗口更新了会话，请重新加载后再保存。";
  await page.route("**/api/research/notebook", (route) =>
    route.fulfill({ json: { ok: false, message: original } }),
  );
  await page.goto("/solver/real?new=1");
  await page.locator(".product-language-select").selectOption("en");
  await page
    .getByRole("button", { name: "AI research assistant", exact: true })
    .click();
  await page.getByRole("button", { name: "Chats & memory" }).click();
  await expect(
    page.getByText("Another window updated this chat. Reload before saving."),
  ).toBeVisible();
  await page
    .getByText("Original service message", { exact: true })
    .first()
    .click();
  await expect(page.getByText(original, { exact: true }).first()).toBeVisible();
});
test("English UI does not override an explicit Chinese request on the real product transport", async ({
  page,
}) => {
  const { createServer } = await import("node:http");
  const question = "请用中文回答：7h7d 和 1.25 bb 应该如何朗读？";
  const reply = "可以。手牌 7h7d 和金额 1.25 bb 保持原样。";
  let contract = false,
    sent = false;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const request = JSON.parse(Buffer.concat(chunks).toString()) as {
      messages: { role: string; content: string }[];
    };
    contract ||= request.messages.some(
      (m) =>
        m.role === "system" &&
        m.content.includes(
          "Use the answer language explicitly requested by the user",
        ) &&
        m.content.includes("English"),
    );
    sent ||= request.messages.some(
      (m) => m.role === "user" && m.content.includes(question),
    );
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: reply },
          },
        ],
      }),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const socket = server.address();
    if (!socket || typeof socket === "string")
      throw new Error("Loopback fixture port unavailable");
    await page.goto("/solver/real?new=1");
    await page.locator(".product-language-select").selectOption("en");
    await page
      .getByRole("button", { name: "AI research assistant", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Model settings", exact: true })
      .click();
    const settings = page.locator(".rl-agent-profiles");
    await settings
      .getByLabel("Provider", { exact: true })
      .selectOption("compatible");
    await settings
      .getByPlaceholder("Enter the model ID")
      .fill("acceptance-local");
    await settings
      .locator("input[type=url]")
      .fill("http://127.0.0.1:" + socket.port + "/v1/chat/completions");
    await page
      .getByRole("button", { name: "Back to chat", exact: true })
      .click();
    await page.getByRole("textbox", { name: "Study question" }).fill(question);
    await page.getByRole("button", { name: "Send ↑", exact: true }).click();
    await expect(
      page
        .locator("[data-copy-prose]")
        .filter({ hasText: /可以。手牌.*1\.25 bb 保持原样。/ })
        .first(),
    ).toBeVisible();
    expect({ contract, sent }).toEqual({ contract: true, sent: true });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});
