import assert from "node:assert/strict";
import type { Page } from "@playwright/test";

/** Resolve light-dark() in the renderer. This checks opaque text/fill pairs,
 * including the endpoints of the matrix scale, not composited screenshots. */
export async function checkAppearanceContrast(page: Page) {
  const pair = (ink: string, background: string) => ({ ink, background });
  const pairs = [
    ...[
      "workspace-text",
      "workspace-muted",
      "workspace-accent",
      "ok",
      "caution",
      "critical",
      "info",
      "oop",
      "ip",
    ].map((ink) => pair(ink, "workspace-panel")),
    pair("workspace-accent-text", "workspace-accent"),
    pair("workspace-accent", "workspace-selected"),
    pair("disabled", "workspace-wash"),
    ...["spade-ink", "heart-ink", "diamond-ink", "club-ink"].map((ink) =>
      pair(ink, "card-stock"),
    ),
    ...[
      "matrix-blank",
      "matrix-pair",
      "matrix-suited",
      "matrix-weight",
      "range-fill",
      "mix-raise",
      "mix-raise-three",
      "mix-raise-four",
      "mix-call",
      "mix-fold",
      "cell-check",
      "cell-fold",
      "cell-small",
      "cell-large",
      "cell-allin",
      "cell-unknown",
    ].map((fill) => pair("matrix-ink", fill)),
  ];
  const measurements = await page.evaluate((pairs) => {
    const el = document.createElement("span");
    el.hidden = true;
    document.body.appendChild(el);
    try {
      return pairs.map(({ ink, background }) => {
        const [a, b] = [ink, background].map((name) => {
          const value = getComputedStyle(
            document.documentElement,
          ).getPropertyValue("--" + name);
          if (!value.trim()) throw Error("missing palette property " + name);
          el.style.color = "var(--" + name + ")";
          const css = getComputedStyle(el).color;
          if (!css.startsWith("rgb("))
            throw Error("expected solid sRGB " + name + " " + css);
          const channels = css.match(/[0-9.]+/g)!.map((n) => Number(n) / 255);
          return channels.reduce(
            (sum, v, i) =>
              sum +
              [0.2126, 0.7152, 0.0722][i] *
                (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
            0,
          );
        });
        return {
          ink,
          background,
          ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        };
      });
    } finally {
      el.remove();
    }
  }, pairs);
  const minimum = measurements.sort((a, b) => a.ratio - b.ratio)[0];
  console.log(
    "opaque pairs",
    measurements.length,
    "minimum",
    minimum.ink,
    minimum.background,
    minimum.ratio.toFixed(3),
  );
  assert.deepEqual(
    measurements.filter((pair) => pair.ratio < 4.5),
    [],
  );
}
