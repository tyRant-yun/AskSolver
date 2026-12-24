import type { Locator } from "@playwright/test";
import { expect } from "@playwright/test";

/** Assert the intended screen/state first. Only exact fixture strings may be
 * excluded; do not exempt a form, popup, model answer card or entire region. */
export async function assertEnglishSurface(root: Locator, options: { userText?: string[] } = {}) {
  await expect(root).toBeVisible();
  const observation = await root.evaluate((host, userText) => {
    const allowed = new Set(userText.map(x => x.trim()));
    const found = new Set<string>();
    let visibleTexts = 0, accessibleLabels = 0;
    for (const el of [host, ...Array.from(host.querySelectorAll("*"))]) {
      if (el.closest("[hidden],script,style,template") || !el.getClientRects().length ||
          getComputedStyle(el).visibility !== "visible") continue;
      const values: [string,string|null][] = [];
      for (const n of Array.from(el.childNodes)) if (n.nodeType===Node.TEXT_NODE)
        values.push(["text",n.textContent]);
      if (el.matches("button,a,[role=button],[role=link]") && el.textContent?.trim()) accessibleLabels++;
      for (const attr of ["aria-label","aria-valuetext","aria-description","title","placeholder","alt"])
        values.push([attr,el.getAttribute(attr)]);
      for (const name of ["aria-labelledby","aria-describedby"]) {
        for (const id of (el.getAttribute(name) || "").trim().split(/\s+/))
          if (id) values.push([name,el.ownerDocument.getElementById(id)?.textContent || ""]);
      }
      for (const [kind,text] of values) {
        const s=text?.trim();
        if (!s) continue;
        if (kind==="text") visibleTexts++; else accessibleLabels++;
        if (/\p{Script=Han}/u.test(s) && !allowed.has(s)) found.add(kind+": "+s);
      }
    }
    return {rendered:true, locale:document.documentElement.lang, route:location.pathname,
      visibleTexts, accessibleLabels, untranslated:[...found].sort()};
  }, options.userText || []);
  expect(observation.untranslated, "Untranslated product copy on the selected real surface").toEqual([]);
  return observation;
}
