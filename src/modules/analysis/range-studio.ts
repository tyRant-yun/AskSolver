import { z } from "zod";
import { handClasses } from "../study/domain.ts";

// A Studio export describes one action's absolute reach, not a conditional
// strategy or a complete job. Never consume the editor's settings as input.
const snapshot = z.strictObject({
  format: z.literal("preflop-range-demo-v1"),
  synthetic: z.literal(true),
  unit: z.literal("probability_0_to_1"),
  kind: z.enum(["linear", "polar", "call", "raise", "trim", "fold"]),
  weights: z.record(z.string(), z.number().min(0).max(1)),
  settings: z.unknown().optional(),
  combos: z.number(),
  coveragePercent: z.number(),
});
const labels = {
  linear: "线性",
  polar: "极化",
  call: "跟注",
  raise: "再加注",
  trim: "裁剪",
};

export function readRangeStudio(text: string) {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw Error("文件不是有效的 JSON");
  }
  const parsed = snapshot.safeParse(input);
  if (!parsed.success)
    throw Error(
      "请选择 Range Studio 导出的范围 JSON（v1，权重 0–1），不是参数预设或求解任务",
    );
  const data = parsed.data;
  if (data.kind === "fold") throw Error("弃牌范围不能进入翻后求解");
  if (Object.keys(data.weights).length !== handClasses.length)
    throw Error("范围必须完整包含 169 种牌类");
  const weights: Record<string, number> = {};
  let combos = 0;
  for (const { label, combos: cards } of handClasses) {
    if (!Object.hasOwn(data.weights, label))
      throw Error("范围缺少牌类：" + label);
    const probability = data.weights[label];
    if (probability === 0) continue;
    combos += probability * cards.length;
    // Move the decimal point once on the exported decimal, so e.g.
    // 0.37125 becomes the same draft value as typing 37.125%.
    const [mantissa, exponent = "0"] = String(probability).split("e");
    const weight = Number(mantissa + "e" + (Number(exponent) + 4));
    for (const hand of cards) weights[hand] = weight;
  }
  if (!combos) throw Error("导入范围为空");
  const coverage = (combos / 1326) * 100;
  if (
    Math.abs(combos - data.combos) > 1e-8 ||
    Math.abs(coverage - data.coveragePercent) > 1e-8
  )
    throw Error("组合数或覆盖率与范围权重不一致");
  return { kind: labels[data.kind], coverage, weights };
}
