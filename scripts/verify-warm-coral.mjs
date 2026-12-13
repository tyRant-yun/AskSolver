import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "playwright/test";

const root = process.env.RIVERLINE_THEME_PREVIEW_URL;
const study = process.env.RIVERLINE_THEME_STUDY_ID;
if (!root || !study) {
  throw new Error(
    "Set RIVERLINE_THEME_PREVIEW_URL and RIVERLINE_THEME_STUDY_ID.",
  );
}
const capture = process.env.RIVERLINE_THEME_CAPTURE_DIR;
if (capture) await mkdir(capture, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
});
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const snap = async (name, locator = page) => {
  if (capture)
    await locator.screenshot({
      path: join(capture, name),
      animations: "disabled",
    });
};
const button = (name, scope = page) =>
  scope.getByRole("button", { name, exact: true });
const theme = () => button("暖白珊瑚主题");
const moniker = "--hu-";
const props = async (scope, keys) =>
  scope.evaluate(
    (el, properties) =>
      properties.map((key) =>
        getComputedStyle(el).getPropertyValue(key).trim(),
      ),
    keys,
  );
const asRGB = (text) => {
  const h = text.trim().replace(/^#/, "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  if (!/^[a-f0-9]{6}$/i.test(full)) throw new Error("Expected hex: " + text);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
};
const luminance = (text) =>
  asRGB(text)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
};
const url = new URL("/solver/real", root);
url.searchParams.set("study", study);
try {
  await page.goto(url.href);
  const wager = button("下注至 6.6 bb · 33%底池");
  await expect(wager).toBeVisible({ timeout: 22000 });
  const research = page.locator("main.riverline-study");
  const semantic = [
    ...["check", "call", "fold", "wager-small", "wager-large", "allin"].map(
      (s) => moniker + "action-" + s,
    ),
    "--hu-positive",
    "--hu-negative",
  ];
  await expect(theme()).toHaveAttribute("aria-pressed", "true");
  await expect(research).toHaveAttribute("data-hu-skin", "coral");
  await theme().click();
  const base = await props(research, semantic);
  await expect(theme()).toHaveAttribute("aria-pressed", "false");
  await theme().focus();
  await page.keyboard.press("Enter");
  await expect(theme()).toHaveAttribute("aria-pressed", "true");
  await expect(research).toHaveAttribute("data-hu-skin", "coral");
  expect(await props(research, semantic)).toEqual(base);

  const pairs = [
    ["--study-text", "--study-panel"],
    ["--study-muted", "--study-panel"],
    ["--hu-primary-fg", "--hu-primary-bg"],
    ["--hu-disabled-fg", "--hu-disabled-bg"],
  ];
  for (const pair of pairs)
    expect(contrast(...(await props(research, pair)))).toBeGreaterThan(4.5);
  console.log("Palette contrast and original strategy/EV roles verified");
  await page.mouse.move(0, 0); // Check selected styling without pointer hover.
  await snap("02-research-coral.png");
  await snap("07-matrix-coral.png", page.locator(".hu-main-matrix").first());
  await expect(theme()).toHaveCSS("background-color", "rgb(245, 219, 206)");
  await expect(research.locator("header").first()).toHaveCSS(
    "background-color",
    "rgb(255, 253, 249)",
  );

  await button("策略矩阵高度").click();
  await page
    .getByRole("menuitemradio", { name: "归一化", exact: true })
    .click();
  await expect(
    page.locator('[data-strategy-height="normalized"]').first(),
  ).toBeVisible();
  await button("策略分组").click();
  await expect(
    page.locator('[data-strategy-height="normalized"]').first(),
  ).toBeVisible();
  await button("策略").click();
  await button("筛选").click();
  await expect(page.locator("[data-filter-bar-width]").first()).toBeVisible();
  await button("筛选").click();
  await wager.click();
  const action = page.getByRole("region", { name: "当前节点行动" });
  await button("跟注", action).click();
  const turn = page.getByRole("dialog", { name: "选转牌" });
  await expect(turn).toBeVisible();
  await expect(turn.locator("[data-picker-suit]")).toHaveCount(4);
  expect(
    new Set(
      await props(research, [
        "--hu-spade",
        "--hu-heart",
        "--hu-diamond",
        "--hu-club",
      ]),
    ).size,
  ).toBe(4);
  await expect(button("选择公共牌 8h", turn)).toBeDisabled();
  await snap("03-turn-picker-coral.png");
  await button("选择公共牌 Qh", turn).click();
  await button("过牌", action).click();
  await button("过牌", action).click();
  const river = page.getByRole("dialog", { name: "选河牌" });
  await button("选择公共牌 Jc", river).click();
  await button("详情").click();
  await expect(
    page.getByRole("img", { name: /权益的条件概率加权分位阶梯图/ }),
  ).toBeVisible();

  await page.getByRole("link", { name: "练习", exact: true }).click();
  await expect(page.getByRole("heading", { name: "单挑练习" })).toBeVisible();
  await expect(page.locator('main[data-skin="coral"]')).toBeVisible();
  await snap("05-play-coral.png");
  await page.reload();
  await expect(theme()).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 412, height: 860 });
  await expect(theme()).toBeInViewport();
  await snap("06-play-narrow-coral.png");
  await theme().click();
  await expect(theme()).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('main[data-skin="coral"]')).toHaveCount(0);
  await expect(page.getByRole("group", { name: "练习配色" })).toBeVisible();
  await page.reload();
  await expect(theme()).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("group", { name: "练习配色" })).toBeVisible();
  expect(errors).toEqual([]);
  console.log(
    "True three-street journey, persisted appearance, keyboard, desktop and narrow play verified",
  );
} finally {
  await browser.close();
}
