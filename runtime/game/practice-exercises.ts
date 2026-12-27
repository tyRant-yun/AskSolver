import { randomInt, randomUUID } from "node:crypto";
import { practicalHandRank } from "../../engines/policy-core/practical.ts";
import {
  drillQuestionSchema,
  type DrillQuestion,
  type DrillKind,
  type DrillAnswer,
  type DrillResult,
} from "../../src/modules/play/practice-drills.ts";
import { splitCombo } from "./practice-deal.ts";

type Row = NonNullable<DrillQuestion["range"]>[number];
type Draw = (n: number) => number;
const overlap = (a: string, b: string) =>
  splitCombo(a).some((c) => splitCombo(b).includes(c));
function shuffle<T>(list: T[], draw: Draw) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
const check = (ok: unknown) => {
  if (!ok) throw Error("答案和当前题目不匹配，请按题目要求填写");
};
function showdown(q: DrillQuestion, combo: string) {
  const rank = practicalHandRank([...q.board, ...splitCombo(combo)]);
  let win = 0,
    total = 0;
  for (const row of q.range!) {
    if (overlap(row.combo, combo)) continue;
    const units = row.units * (row.bluff ? 1 - (q.reductionPct ?? 0) / 100 : 1);
    const other = practicalHandRank([...q.board, ...splitCombo(row.combo)]);
    total += units;
    win += units * (rank === other ? 0.5 : rank > other ? 1 : 0);
  }
  if (!total) throw Error("没有相容的对方组合");
  const share = win / total;
  return {
    combo,
    share,
    evBb: (share * (q.potCbb + q.callCbb) - q.callCbb) / 100,
  };
}
const tolerance = (level: number) => [5, 3, 1][level - 1];
export function makeExercise(
  kind: DrillKind,
  level: number,
  draw: Draw = randomInt,
): DrillQuestion {
  const choose = <T>(v: T[]) => v[draw(v.length)];
  const suits = shuffle([..."cdhs"], draw);
  const permute = (c: string) =>
    c.replace(/[cdhs]/g, (s) => suits["cdhs".indexOf(s)]);
  const board = ["2c", "8s", choose(["Jh", "Qh", "Th"]), "3c", "4d"].map(
    permute,
  );
  const pre = choose([400, 600, 800, 1200, 1600]);
  const call = level === 1 ? pre : pre * choose([0.25, 0.5, 0.75, 1, 1.5]);
  const base = {
    version: "practice-drill/1" as const,
    id: randomUUID(),
    source: "math" as const,
    kind,
    level,
    board,
    callCbb: call,
    potCbb: pre + call,
  };
  const parse = drillQuestionSchema.parse.bind(drillQuestionSchema);
  if (kind === "sizing") {
    const sizePct = choose(
      level === 1
        ? [100, 50]
        : level === 2
          ? [50, 75, 125]
          : [40, 60, 80, 110, 140],
    );
    const cap = base.callCbb + 2 * (base.potCbb + base.callCbb);
    return parse({
      ...base,
      sizePct,
      stacksCbb: [cap - call, cap],
      betsCbb: [call, 0],
      seat: 1,
    });
  }
  const hero = permute("7d7h");
  const weight = () => (level === 1 ? 1 : 1 + draw(level === 2 ? 3 : 8));
  const rows = (cards: string[]): Row[] =>
    shuffle(
      cards.map((c) => ({ combo: permute(c), units: weight() })),
      draw,
    );
  if (kind === "frequency") {
    const range = rows([
      "AdAs",
      "8h8d",
      "6h6c",
      "AhKd",
      ...(level > 1 ? ["7h7s", "5h6s"] : []),
      ...(level === 3 ? ["7d4s", "QcTc"] : []),
    ]);
    const frequencies = shuffle(
      [
        100,
        0,
        ...range
          .slice(2)
          .map(() =>
            choose(
              level === 1
                ? [0, 100]
                : level === 2
                  ? [0, 25, 50, 75, 100]
                  : [0, 30, 45, 60, 80, 100],
            ),
          ),
      ],
      draw,
    );
    return parse({
      ...base,
      hero,
      potCbb: pre,
      callCbb: 0,
      range: range.map((row, i) => ({ ...row, betPct: frequencies[i] })),
      tolerancePct: tolerance(level),
    });
  }
  if (kind === "blocker") {
    const range = rows([
      "AhAd",
      "AcAs",
      "JdJc",
      "JcJs",
      "8d8h",
      ...(level > 1 ? ["JsJd", "AdAc", "5s6s"] : []),
      ...(level === 3 ? ["8h8c", "AdAs", "5c6c"] : []),
    ]);
    const candidates = shuffle(
      [
        "JdJs",
        "AcKd",
        "8c8h",
        "4h4c",
        ...(level > 1 ? ["AhJc", "8d6s"] : []),
        ...(level === 3 ? ["AdJd", "Ac8h"] : []),
      ].map(permute),
      draw,
    );
    return parse({ ...base, potCbb: pre, callCbb: 0, candidates, range });
  }
  if (kind === "range") {
    // The first two (before shuffling) are unambiguously winning and losing.
    const candidates = shuffle(
      [
        "5h6s",
        "9s5h",
        "7d7h",
        "KhKs",
        ...(level > 1 ? ["Ah8c", "QcQd"] : []),
        ...(level === 3 ? ["8h8c", "AdJd", "Ac9c"] : []),
      ].map(permute),
      draw,
    );
    return parse({
      ...base,
      candidates,
      range: rows([
        "AcAd",
        "9h9d",
        "6h6s",
        "AhKd",
        ...(level > 1 ? ["As8c", "JdJc"] : []),
      ]),
    });
  }
  const value = ["AcAd", "8h8d", ...(level > 1 ? ["9s9h"] : [])];
  const bluffs = [
    "AhKd",
    "6h6s",
    ...(level === 3 ? [board[2][0] === "Q" ? "Kc9c" : "KsQs"] : []),
  ];

  const range = [
    ...rows(value).map((r) => ({ ...r, bluff: false })),
    ...rows(bluffs).map((r) => ({ ...r, bluff: true })),
  ];
  if (level === 1) {
    const favorBluffs = draw(2) === 1;
    for (const r of range) r.units = r.bluff === favorBluffs ? 3 : 1;
  }
  for (const row of range) {
    const weak =
      practicalHandRank([...board, ...splitCombo(row.combo)]) <
      practicalHandRank([...board, ...splitCombo(hero)]);
    if (row.bluff !== weak) throw Error("练习预设与牌型不符");
  }
  const reductionPct =
    kind === "adjust"
      ? choose(level === 1 ? [50, 80] : [10, 25, 40, 60, 70, 90])
      : undefined;
  const q = parse({
    ...base,
    hero,
    menu: shuffle(["call", "fold"], draw),
    range: shuffle(
      range.map((r) =>
        kind === "adjust" ? r : { combo: r.combo, units: r.units },
      ),
      draw,
    ),
    ...(reductionPct ? { reductionPct } : {}),
  });
  if (Math.abs(showdown(q, hero).evBb) <= 0.001) q.potCbb += pre / 2;
  return q;
}

type Score = Omit<DrillResult, "id" | "nextDue">;
export function markFrequency(
  answer: DrillAnswer,
  percent: number,
  tolerancePct: number,
  reference = false,
): Score {
  if (!("percent" in answer)) throw Error("请填写 0 至 100 的百分数");
  return {
    correct: Math.abs(percent - answer.percent) <= tolerancePct + 1e-9,
    reason: reference ? "reference" : "weighted",
    expected: { percent },
  };
}
export function markExercise(q: DrillQuestion, answer: DrillAnswer): Score {
  check(q.source === "math");
  if (q.kind === "sizing") {
    const amountCbb = q.callCbb + ((q.potCbb + q.callCbb) * q.sizePct!) / 100;
    check("amountCbb" in answer);
    return {
      correct: "amountCbb" in answer && answer.amountCbb === amountCbb,
      reason: "raise-to",
      expected: { amountCbb },
    };
  }
  if (q.kind === "frequency") {
    const live = q.range!.filter((row) => !overlap(q.hero!, row.combo));
    const weight = live.reduce((s, r) => s + r.units, 0);
    const percent = live.reduce((s, r) => s + r.betPct! * r.units, 0) / weight;
    return markFrequency(answer, percent, q.tolerancePct!);
  }
  if (q.kind === "range" || q.kind === "blocker") {
    if (
      !("combos" in answer) ||
      !answer.combos.every((v) => q.candidates!.includes(v))
    )
      throw Error("请从候选底牌中选择");
    const correct = (combos: string[]) =>
      answer.combos.length === combos.length &&
      combos.every((c) => answer.combos.includes(c));
    if (q.kind === "range") {
      const breakdown = q.candidates!.map((c) => showdown(q, c));
      const combos = breakdown.filter((v) => v.evBb > 1e-9).map((v) => v.combo);
      return {
        correct: correct(combos),
        reason: "profitable",
        expected: { combos },
        breakdown,
      };
    }
    const total = q.range!.reduce((s, r) => s + r.units, 0);
    const breakdown = q.candidates!.map((combo) => ({
      combo,
      share:
        q.range!.reduce(
          (s, r) => s + (overlap(combo, r.combo) ? r.units : 0),
          0,
        ) / total,
    }));
    const max = Math.max(...breakdown.map((r) => r.share));
    const combos = breakdown.filter((r) => r.share === max).map((r) => r.combo);
    return {
      correct: correct(combos),
      reason: "removed",
      expected: { combos },
      breakdown,
    };
  }
  if (!("choice" in answer) || !q.menu!.includes(answer.choice))
    throw Error("请选择当前行动");
  const row = showdown(q, q.hero!);
  const choice = row.evBb > 0 ? "call" : "fold";
  return {
    correct: Math.abs(row.evBb) <= 0.001 ? null : answer.choice === choice,
    reason: q.kind === "adjust" ? "reduced" : "price",
    expected: { choice },
    breakdown: [row],
  };
}
