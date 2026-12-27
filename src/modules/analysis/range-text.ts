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
  return readWeights(text, unit, false);
}

// Early study favorites recorded exact binary products plus sparse
// corrections. Only their identity check should use that earlier codec.
export function readProductWeights(text: string) {
  return readWeights(text, "percent", true);
}

function readWeights(
  text: string,
  unit: "percent" | "fraction",
  prior: boolean,
) {
  const maximum = unit === "fraction" ? 1 : 100;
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
    const value = prior
      ? Number(raw) * 100
      : Number(raw + (maximum === 1 ? "e4" : "e2"));
    const concrete = canonical.get(token);
    const combos = concrete
      ? [concrete]
      : handClasses.find((v) => v.label === token)?.combos;
    if (
      !combos ||
      !Number.isFinite(value) ||
      value > 10000 ||
      (value === 0 && /[1-9]/.test(raw)) ||
      (value === 10000 && /[1-9]/.test(raw.split(".")[1] ?? ""))
    ) {
      const examples =
        unit === "fraction"
          ? "AA、AKs:0.1、AcAd:1"
          : "AA、AKs:37.125、AcAd:100";
      throw Error(`范围格式不正确：${entry}；支持 ${examples}`);
    }
    for (const combo of combos) {
      if (Object.hasOwn(result, combo)) throw Error(`范围组合重复：${combo}`);
      result[combo] = value;
    }
  }
  return result;
}
// Shift the decimal point before converting to binary. A second FP multiply
// can change even 37.125%, which would invalidate exact fixed-input matches.
export function fractionWeight(fraction: number) {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1)
    throw Error("非法范围权重");
  const [mantissa, exponent = "0"] = String(fraction).split("e");
  return Number(mantissa + "e" + (Number(exponent) + 4));
}

export function percentageWeight(percent: number) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100)
    throw Error("非法范围权重");
  const [mantissa, exponent = "0"] = String(percent).split("e");
  return Number(mantissa + "e" + (Number(exponent) + 2));
}

export function weightText(
  weight: number,
  unit: "fraction" | "percent" = "percent",
) {
  if (!Number.isFinite(weight) || weight < 0 || weight > 10000)
    throw Error("非法范围权重");
  if (weight === 0) return "0";
  const [mantissa, exponent = "0"] = String(weight).split("e");
  const [whole, fractional = ""] = mantissa.split(".");
  const digits = whole + fractional;
  const point = whole.length + Number(exponent) - (unit === "fraction" ? 4 : 2);
  const before = point <= 0 ? "0" : digits.slice(0, point);
  const after = (
    "0".repeat(Math.max(0, -point)) + digits.slice(Math.max(0, point))
  ).replace(/0+$/, "");
  return before.replace(/^0+(?=\d)/, "") + (after ? "." + after : "");
}
export function rangeText(
  weights: Record<string, number>,
  unit: "fraction" | "percent" = "percent",
): string {
  return Object.entries(weights)
    .filter(([, w]) => w > 0)
    .map(([c, w]) => `${c}:${weightText(w, unit)}`)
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
