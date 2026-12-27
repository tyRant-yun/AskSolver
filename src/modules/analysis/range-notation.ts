// Explicit imports only. Stored study drafts always use range-text's
// original percentage grammar, independent of a user's last import unit.
import { allCombos, handClasses, type RangeWeights } from "../study/domain.ts";
import { parseRange, weightText } from "./range-text.ts";
import { validateWeights } from "./range-studio-calibration.ts";

export type ImportUnit = "percent" | "fraction";
export type RangeOperation = "replace" | "union" | "intersection" | "subtract";
const ranks = "23456789TJQKA";
const suits: Record<string, string> = {
  "♠": "s",
  "♥": "h",
  "♦": "d",
  "♣": "c",
};
const decimal = /^(?:\d+(?:\.\d+)?|\.\d+)%?$/;
const fail = (token: string): never => {
  throw Error("range-import-token/" + token.slice(0, 36));
};
function descriptor(token: string) {
  const match = /^([2-9TJQKA])([2-9TJQKA])([SO]?)$/.exec(token);
  if (!match) return fail(token);
  const high = ranks.indexOf(match[1]),
    low = ranks.indexOf(match[2]),
    suffix = match[3].toLowerCase();
  if (high < low || (high === low && suffix)) return fail(token);
  return { high, low, suffix };
}
function expand(raw: string) {
  const token = raw
    .replaceAll("10", "T")
    .toUpperCase()
    .replace(/[♠♥♦♣]/g, (c) => suits[c].toUpperCase());
  if (/^(?:[2-9TJQKA][SHDC]){2}$/.test(token))
    return [
      token[0] + token[1].toLowerCase() + token[2] + token[3].toLowerCase(),
    ];
  const wild = /^([2-9TJQKA])X([SO]?)$/.exec(token);
  // A plus keeps the first non-pair rank fixed. Diagonals are explicit.
  const span = wild
    ? [wild[1] + "2" + wild[2]]
    : token.replace(/\+$/, "").split("-");
  if (span.length > 2 || (span.length > 1 && token.endsWith("+")))
    return fail(raw);
  const a = descriptor(span[0]),
    pair = a.low === a.high;
  let b = a;
  if (wild || token.endsWith("+")) {
    if (wild && a.high === 0) return fail(raw);
    b = pair ? { ...a, high: 12, low: 12 } : { ...a, low: a.high - 1 };
  } else if (span[1] !== undefined) b = descriptor(span[1]);
  if (b.suffix !== a.suffix || pair !== (b.low === b.high)) return fail(raw);
  const dh = b.high - a.high,
    dl = b.low - a.low;
  if (dh !== 0 && dh !== dl) return fail(raw);
  const result: string[] = [];
  for (let i = 0; i <= Math.abs(dl); i++) {
    const label =
      ranks[a.high + i * Math.sign(dh)] + ranks[a.low + i * Math.sign(dl)];
    if (pair || a.suffix) result.push(label + a.suffix);
    else result.push(label + "s", label + "o");
  }
  return result;
}

function unpack(input: string) {
  if (input.length > 100000) throw Error("range-import-size");
  const lines = input
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  const header =
    /^(?:hand|combo|cards|range)\s*[,;\t]\s*(weight|frequency|freq|percent|%)$/i.exec(
      lines[0].trim(),
    );
  const marked = !!header && ["percent", "%"].includes(header[1].toLowerCase());
  if (header) lines.shift();
  const tokens = lines
    .map((row) => {
      if (!row.trim()) return "";
      const cols = row
        .trim()
        .split(header ? /[,;\t]/ : /\t/)
        .map((v) => v.trim());
      if (cols.length === 2 && decimal.test(cols[1]))
        return (
          cols[0] +
          ":" +
          cols[1] +
          (marked && !cols[1].endsWith("%") ? "%" : "")
        );
      if (header) return fail(row);
      return row;
    })
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .replace(/[\uFE0F]/g, "")
    .replace(/[，、；]/g, ",")
    .replace(/[ \t]*[:@=][ \t]*/g, ":")
    .replace(/[ \t]*[-–—][ \t]*/g, "-")
    .replace(/[ \t]+%/g, "%")
    .replace(/([^\s,;()[\]]{1,16})\(([\d.]+%?)\)/g, "$1:$2")
    .replace(/(\[[^\]\s;,]*\])/g, " $1 ")
    .split(/[\s,;]+/)
    .filter(Boolean);
  const entries: { token: string; raw?: string }[] = [];
  let grouped: string | undefined,
    count = 0;
  for (const part of tokens) {
    if (part.startsWith("[")) {
      if (!part.endsWith("]")) return fail(part);
      if (part[1] === "/") {
        const end = part.slice(2, -1);
        if (!grouped || !count || (end && grouped !== end)) return fail(part);
        grouped = undefined;
      } else {
        if (grouped) return fail(part);
        grouped = part.slice(1, -1);
        if (!decimal.test(grouped)) return fail(part);
        count = 0;
      }
      continue;
    }
    const pieces = part.split(":");
    if (pieces.length > 2 || (grouped !== undefined && pieces.length !== 1))
      return fail(part);
    const raw = pieces[1] ?? grouped;
    if (raw !== undefined && !decimal.test(raw)) return fail(part);
    for (const token of expand(pieces[0])) {
      if (entries.length >= 1326) throw Error("range-import-size");
      entries.push({ token, raw });
    }
    count++;
  }
  if (!entries.length || grouped) return fail(grouped ?? "");
  return entries;
}

function convert(entries: ReturnType<typeof unpack>, unit: ImportUnit) {
  const weights: RangeWeights = {};
  for (const { token, raw } of entries) {
    const pct = raw?.endsWith("%");
    const entry =
      raw === undefined ? token : token + ":" + raw.replace(/%$/, "");
    let partial: RangeWeights;
    try {
      partial = parseRange(entry, pct ? "percent" : unit);
    } catch {
      return fail(entry);
    }
    for (const [c, value] of Object.entries(partial)) {
      if (Object.hasOwn(weights, c)) throw Error("range-import-duplicate/" + c);
      weights[c] = value;
    }
  }
  return weights;
}
export function readNotation(raw: string, unit: ImportUnit) {
  return convert(unpack(raw), unit);
}
export function inspectNotation(raw: string) {
  const entries = unpack(raw);
  const percent = convert(entries, "percent");
  const plain = entries
    .filter((e) => e.raw && !e.raw.endsWith("%"))
    .map((e) => e.raw!);
  const fractional =
    plain.some((x) => Number(x) > 0) && plain.every((x) => Number(x) <= 1);
  let fraction: RangeWeights | undefined;
  if (fractional) {
    try {
      fraction = convert(entries, "fraction");
    } catch {
      /* a decimal above one may round to exactly one */
    }
  }
  const detected: ImportUnit | undefined = fraction ? undefined : "percent";
  return {
    percent,
    fraction,
    detected,
    unweighted: !plain.some((x) => /[1-9]/.test(x)),
    small: plain.some((x) => Number(x) > 0 && Number(x) <= 1),
  };
}

export function compactNotation(
  weights: RangeWeights,
  unit: ImportUnit = "percent",
) {
  validateWeights(weights);
  const result: string[] = [];
  const add = (token: string, w: number) => {
    if (w > 0)
      result.push(
        w === 10000
          ? token
          : token + ":" + weightText(w, unit) + (unit === "percent" ? "%" : ""),
      );
  };
  for (const { combos, label } of handClasses) {
    const w = weights[combos[0]] ?? 0;
    if (combos.every((c) => (weights[c] ?? 0) === w)) add(label, w);
    else for (const c of combos) add(c, weights[c] ?? 0);
  }
  return result.join(", ");
}

export function combineRanges(
  a: RangeWeights,
  b: RangeWeights,
  op: RangeOperation,
) {
  validateWeights(a);
  validateWeights(b);
  const out: RangeWeights = {};
  for (const c of allCombos) {
    const x = a[c] ?? 0,
      y = b[c] ?? 0;
    const value =
      op === "replace"
        ? y
        : op === "union"
          ? Math.max(x, y)
          : op === "intersection"
            ? Math.min(x, y)
            : op === "subtract"
              ? Math.max(0, x - y)
              : NaN;
    if (!Number.isFinite(value)) throw Error("range-import-operation");
    if (value > 0) out[c] = value;
  }
  return out;
}
