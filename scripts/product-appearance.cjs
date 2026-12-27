const { expect } = require("@playwright/test");

async function chooseAppearance(page, id) {
  const trigger = page.locator(".product-appearance-toggle");
  const menu = page.locator(".appearance-menu");
  const option = menu.locator(
    '[role="menuitemradio"][data-theme="' + id + '"]',
  );
  await trigger.click();
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  await option.click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute(
    "data-product-appearance",
    id,
  );
}

module.exports = { chooseAppearance };
