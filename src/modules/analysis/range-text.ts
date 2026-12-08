import { allCombos, handClasses } from "../study/domain.ts";

const canonical = new Map(
  allCombos.flatMap((c) => [
    [c, c],
    [c.slice(2) + c.slice(0, 2), c],
  ]),
);
/** Supported syntax is explicit: AA, AKs:37.125, AcAd:50 (percent). No silent expansion of '+' or '-'. */
export function parseRange(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const entry of text
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)) {
    const parts = entry.split(":");
    const [token, raw = "100"] = parts;
    if (parts.length > 2 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw))
      throw Error(`范围格式不正确：${entry}`);
    const value = Number(raw);
    const concrete = canonical.get(token);
    const combos = concrete
      ? [concrete]
      : handClasses.find((v) => v.label === token)?.combos;
    if (!combos || value < 0 || value > 100 || !Number.isFinite(value))
      throw Error(`范围格式不正确：${entry}；支持 AA、AKs:37.125、AcAd:100`);
    for (const combo of combos) {
      if (Object.hasOwn(result, combo)) throw Error(`范围组合重复：${combo}`);
      result[combo] = value * 100;
    }
  }
  return result;
}
export function rangeText(weights: Record<string, number>): string {
  return Object.entries(weights)
    .filter(([, w]) => w > 0)
    .map(([c, w]) => `${c}:${w / 100}`)
    .join("\n");
}
export function validateRangeWeights(weights: Record<string, number>) {
  const seen = new Set<string>();
  for (const [combo, value] of Object.entries(weights)) {
    const key = canonical.get(combo);
    if (
      !key ||
      seen.has(key) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 10000
    )
      throw Error(`非法范围组合或权重：${combo}`);
    seen.add(key);
  }
}
