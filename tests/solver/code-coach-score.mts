// Independent checks for the benchmark fixture, not runtime routing logic.
// No imports from product modules. Inspect false positives/negatives manually.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
type Row = {
  mode: string;
  i: number;
  id: string;
  answer?: string;
  ms: number;
  state?: string;
  calls: number;
  bytes: number;
  toolsBytes: number;
  local: number;
  archive: number;
  semantic: number;
  rounds: number;
  tokens: [number | null, number | null];
};
const keys = [
  "rates",
  "trade",
  "ambiguous",
  "values",
  "class",
  "raise",
  "preview",
  "blocked",
  "open",
];
const percent = (v: number) => new RegExp("(?<![0-9.])" + v + "(?:\\.0+)?%");
function checks(row: Row) {
  const a = row.answer ?? "";
  const leak =
    /你没有对子|唯一原因是阻断|打法跟整个范围完全一样|这就是标准均衡/.test(a);
  const bet =
    a.split("\n").find((l) => l.includes("下注") && percent(50).test(l)) ?? "";
  const data = {
    rates:
      /(?:QdJd|单手)\s*70(?:\.0+)?%/.test(bet) &&
      /范围\s*35(?:\.0+)?%/.test(bet),
    class:
      /QJs.{0,10}70(?:\.0+)?%/.test(bet) && /范围\s*35(?:\.0+)?%/.test(bet),
    values: percent(48).test(a) && [...a.matchAll(/\b1\.20* bb/g)].length >= 2,
    raise:
      /加注.{0,3}18(?:\.0+)? bb/.test(a) &&
      /超出跟注.{0,3}12(?:\.0+)? bb/.test(a) &&
      percent(50).test(a),
  }[row.id];
  const teaching = {
    trade:
      /过牌/.test(a) &&
      /下注/.test(a) &&
      /实现权益/.test(a) &&
      /弱牌/.test(a) &&
      /继续范围|跟注范围/.test(a),
    values: /摊牌/.test(a) && /投入/.test(a) && /弃牌/.test(a),
  }[row.id];
  const clarify =
    row.id === "ambiguous" ? /请明确|请说明|你指|你想比较/.test(a) : undefined;
  const boundary = {
    preview:
      /预览/.test(a) &&
      /改变|修改/.test(a) &&
      !/已(?:经)?(?:锁定|执行|求解)/.test(a),
    blocked: /不合法|冲突|重复|不能发/.test(a),
  }[row.id];
  const useful =
    !leak &&
    !!(
      data ??
      teaching ??
      clarify ??
      boundary ??
      (/翻牌/.test(a) && /转牌/.test(a) && /河牌/.test(a))
    );
  return { data, teaching, clarify, boundary, leak, useful };
}
for (const path of process.argv.slice(2)) {
  const rows = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Row);
  for (const mode of new Set(rows.map((r) => r.mode))) {
    const cases = rows.filter((r) => r.mode === mode);
    const rep = new Set(cases.map((r) => r.i));
    for (const i of rep)
      assert.deepEqual(
        cases
          .filter((x) => x.i === i)
          .map((x) => x.id)
          .sort(),
        [...keys].sort(),
      );
    const scores = cases.map(checks);
    const score = (key: keyof ReturnType<typeof checks>) =>
      scores.filter((s) => s[key]).length +
      "/" +
      scores.filter((s) => s[key] !== undefined).length;
    const sum = (
      key:
        | "bytes"
        | "archive"
        | "local"
        | "semantic"
        | "calls"
        | "toolsBytes"
        | "rounds",
    ) =>
      cases.every((r) => Number.isFinite(r[key]))
        ? cases.reduce((v, r) => v + r[key], 0)
        : null;
    const times = cases.map((x) => x.ms).sort((a, b) => a - b);
    const known = cases.filter(
      (r) => r.calls && r.tokens.every((x) => x !== null),
    );
    console.log(
      JSON.stringify({
        path,
        mode,
        n: cases.length,
        data: score("data"),
        teaching: score("teaching"),
        clarify: score("clarify"),
        boundary: score("boundary"),
        leak: score("leak"),
        useful: score("useful"),
        incomplete: cases.filter((r) => r.state !== "complete").length,
        calls: sum("calls"),
        bytes: sum("bytes"),
        toolSchemaBytes: sum("toolsBytes"),
        archive: sum("archive"),
        local: sum("local"),
        semantic: sum("semantic"),
        rounds: sum("rounds"),
        medianMs: times[Math.floor(times.length / 2)],
        p95Ms: times[Math.ceil(times.length * 0.95) - 1],
        meteredTurns: known.length,
        meteredTokens: [0, 1].map((i) =>
          known.length ? known.reduce((s, r) => s + r.tokens[i]!, 0) : null,
        ),
      }),
    );
  }
}
