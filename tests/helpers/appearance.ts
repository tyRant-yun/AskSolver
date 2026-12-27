import type { Page } from "@playwright/test";

/** Keep live references in the page. Take the baseline only after data, fonts
 * and the last pointer hover have settled. This measures every layout box,
 * including clipped and scrolled content outside the current viewport. */
export async function appearanceBaseline(page: Page, scope = "body") {
  return page.evaluateHandle((selector) => {
    const root = document.querySelector(selector);
    if (!root) throw Error("Missing comparison scope " + selector);
    const scan = {
      read() {
        const elements = [root!, ...root!.querySelectorAll("*")].filter(
          (element): element is HTMLElement =>
            element instanceof HTMLElement &&
            !element.closest(
              ".appearance-menu, .appearance-status, .product-appearance-toggle *",
            ) &&
            element.getClientRects().length > 0,
        );
        return elements.map((element) => {
          const rect = element.getBoundingClientRect();
          const control = element as HTMLInputElement;
          return {
            element,
            id: [
              element.tagName,
              element.getAttribute("data-hand") ||
                element.getAttribute("data-range-cell") ||
                element.className?.slice(0, 64),
            ].join("."),
            box: [
              rect.x,
              rect.y,
              rect.width,
              rect.height,
              element.clientWidth,
              element.clientHeight,
              element.scrollWidth,
              element.scrollHeight,
              element.scrollLeft,
              element.scrollTop,
            ],
            state: [
              control.value,
              control.checked,
              control.disabled,
              control.selectionStart,
              control.selectionEnd,
              control.selectionDirection,
              element.getAttribute("aria-pressed"),
              element.getAttribute("aria-selected"),
              element.getAttribute("aria-expanded"),
              element.getAttribute("open"),
            ].join("|"),
          };
        });
      },
    };
    const original = scan.read();
    const url = location.href;
    return () => {
      const after = scan.read();
      let replaced = 0;
      let changed = 0;
      let moved = 0;
      let maxPx = 0;
      const examples: string[] = [];
      for (let i = 0; i < original.length; i++) {
        const a = original[i],
          b = after[i];
        if (!b || a.element !== b.element) {
          replaced++;
          if (examples.length < 5)
            examples.push(a.id + " replaced by " + b?.id);
          continue;
        }
        if (a.state !== b.state) {
          changed++;
          if (examples.length < 5) examples.push(a.id + " state changed");
        }
        const delta = Math.max(...a.box.map((v, j) => Math.abs(v - b.box[j])));
        if (delta > 0) {
          moved++;
          maxPx = Math.max(maxPx, delta);
          if (examples.length < 5)
            examples.push(
              a.id + " " + a.box.join(",") + " → " + b.box.join(","),
            );
        }
      }
      return {
        count: original.length,
        after: after.length,
        moved,
        maxPx,
        replaced,
        changed,
        navigated: url !== location.href,
        examples,
      };
    };
  }, scope);
}

export async function compareAppearance(
  handle: Awaited<ReturnType<typeof appearanceBaseline>>,
) {
  const result = await handle.evaluate((compare) => compare());
  if (
    !result.count ||
    result.count !== result.after ||
    result.navigated ||
    result.moved ||
    result.replaced ||
    result.changed
  )
    throw Error(
      "Appearance affected layout or state " + JSON.stringify(result),
    );
  return result;
}
