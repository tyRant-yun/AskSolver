import { allCombos, handClasses } from "../study/domain.ts";

const canonical = new Map(
  allCombos.flatMap((c) => [
    [c, c],
    [c.slice(2) + c.slice(0, 2), c],
  ]),
);
/** Drafts and exports use percentages. Only explicit imports use fractional weights. */
export function parseRange(
  text: string,
  unit: "percent" | "fraction" = "percent",
): Record<string, number> {
  const maximum = unit === "fraction" ? 1 : 100;
  const scale = 10000 / maximum;
  const result: Record<string, number> = {};
  for (const entry of text
    .trim()
    .replace(/[ \t]*:[ \t]*/g, ":")
    .split(/[\s,;]+/)
    .filter(Boolean)) {
    const parts = entry.split(":");
    const [token, raw = String(maximum)] = parts;
    if (parts.length > 2 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw))
      throw Error(`范围格式不正确：${entry}`);
    const value = Number(raw);
    const concrete = canonical.get(token);
    const combos = concrete
      ? [concrete]
      : handClasses.find((v) => v.label === token)?.combos;
    if (!combos || value < 0 || value > maximum || !Number.isFinite(value)) {
      const examples =
        unit === "fraction"
          ? "AA、AKs:0.1、AcAd:1"
          : "AA、AKs:37.125、AcAd:100";
      throw Error(`范围格式不正确：${entry}；支持 ${examples}`);
    }
    for (const combo of combos) {
      if (Object.hasOwn(result, combo)) throw Error(`范围组合重复：${combo}`);
      result[combo] = value * scale;
    }
  }
  return result;
}
// The manual range grammar intentionally accepts decimal percentages only.
// Serialize tiny mixed weights in that grammar, not JS exponent notation.
function percentText(weight: number) {
  const [mantissa, exponent] = String(weight / 100).split("e-");
  return exponent
    ? "0." + "0".repeat(Number(exponent) - 1) + mantissa.replace(".", "")
    : mantissa;
}
export function rangeText(weights: Record<string, number>): string {
  return Object.entries(weights)
    .filter(([, w]) => w > 0)
    .map(([c, w]) => `${c}:${percentText(w)}`)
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

export function studyBoard(text: string) {
  const board = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((token) =>
      /^(?:[2-9TJQKA][cdhs]){2,5}$/.test(token) ? token.match(/../g)! : [token],
    );
  if (
    board.length > 5 ||
    new Set(board).size !== board.length ||
    board.some((c) => !/^[2-9TJQKA][cdhs]$/.test(c))
  )
    throw Error("公共牌牌码无效或重复，请使用如 Ac 9h 7d 的牌码");
  return board;
}
/** Public cards remove support only. Original factors and surviving floating weights are unchanged. */
export function effectiveRange(
  input: Record<string, number>,
  board: readonly string[],
) {
  validateRangeWeights(input);
  studyBoard(board.join(" "));
  const excluded: string[] = [],
    weights: Record<string, number> = {};
  let inputCount = 0;
  for (const [combo, value] of Object.entries(input))
    if (value > 0) {
      inputCount++;
      if (board.includes(combo.slice(0, 2)) || board.includes(combo.slice(2)))
        excluded.push(combo);
      else weights[combo] = value;
    }
  return {
    weights,
    excluded,
    inputCount,
    effectiveCount: Object.keys(weights).length,
  };
}
export function effectiveStudyRanges(
  oop: string,
  ip: string,
  boardText: string,
) {
  const board = studyBoard(boardText);
  const ranges = [
    effectiveRange(parseRange(oop), board),
    effectiveRange(parseRange(ip), board),
  ] as const;
  requireCompatibleRanges(ranges);
  return { board, ranges };
}

export function requireCompatibleRanges(
  ranges: readonly [
    ReturnType<typeof effectiveRange>,
    ReturnType<typeof effectiveRange>,
  ],
) {
  ranges.forEach((r, i) => {
    if (!r.effectiveCount)
      throw Error(
        `${i === 0 ? "OOP" : "IP"}有效范围为空：输入${r.inputCount}、公共牌排除${r.excluded.length}。请增加未占用公共牌的组合或更换牌面。`,
      );
  });
  const [left, right] = ranges.map((r) => Object.keys(r.weights));
  if (
    !left.some((a) =>
      right.some(
        (b) =>
          a.slice(0, 2) !== b.slice(0, 2) &&
          a.slice(0, 2) !== b.slice(2) &&
          a.slice(2) !== b.slice(0, 2) &&
          a.slice(2) !== b.slice(2),
      ),
    )
  )
    throw Error(
      "双方有效范围没有合法联合私牌；请调整双方范围，避免占用同一张牌。",
    );
}
