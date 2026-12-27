/** Display only: never thresholds the stored weights or the counted combinations. */
export function rangeWeightStyle(weight: number) {
  if (!Number.isFinite(weight) || weight < 0.001)
    return { background: "#ffffff", color: "#173428" };
  const strength = Math.sqrt(Math.min(1, Math.max(0, weight)));
  const rgb = [16, 105, 66].map((v) => Math.round(255 + (v - 255) * strength));
  const luminance = (values: number[]) =>
    values
      .map((v) => {
        const n = v / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const light = luminance(rgb),
    dark = 0;
  return {
    background: `rgb(${rgb.join(", ")})`,
    color:
      1.05 / (light + 0.05) > (light + 0.05) / (dark + 0.05)
        ? "#ffffff"
        : "#000000",
  };
}

/** Use the same threshold and square-root scale on dark paper. Lightness
 * increases on the dark ramp, with a single ink calibrated for its full span. */
export function rangeWeightPaint(weight: number) {
  const light = rangeWeightStyle(weight);
  const fraction =
    Number.isFinite(weight) && weight >= 0.001
      ? Math.sqrt(Math.min(1, weight))
      : 0;
  return {
    background: `light-dark(${light.background}, color-mix(in srgb, var(--matrix-weight) ${fraction * 100}%, var(--matrix-blank)))`,
    color: `light-dark(${light.color}, var(--hu-ink))`,
  };
}
