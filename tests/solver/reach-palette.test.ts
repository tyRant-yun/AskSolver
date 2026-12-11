import assert from "node:assert/strict";
import { test } from "node:test";
import {
  reachBandIndex,
  reachBands,
  reachInk,
} from "../../src/modules/analysis/reach-palette.ts";
const luminance = (hex: string) => {
  const a = hex
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
};
test("reach buckets have fixed boundaries independently of node extremes", () => {
  assert.deepEqual(
    [null, 0, 0.001, 0.01, 0.05, 0.15, 0.3, 0.5, 0.75, 1].map(reachBandIndex),
    [-1, 0, 1, 2, 3, 4, 5, 6, 7, 7],
  );
});
test("palettes are monotone and each ink pairing exceeds 4.5:1", () => {
  for (const tone of ["day", "night"] as const) {
    const l = reachBands.map((b) => luminance(b[tone]));
    assert.ok(
      l.every(
        (v, i) => i === 0 || (tone === "day" ? v < l[i - 1] : v > l[i - 1]),
      ),
    );
    for (const [i, band] of reachBands.entries()) {
      const fg = luminance(
        reachInk[band[`${tone}LightInk` as const] ? "light" : "dark"],
      );
      assert.ok(
        (Math.max(fg, l[i]) + 0.05) / (Math.min(fg, l[i]) + 0.05) >= 4.5,
      );
    }
  }
});
