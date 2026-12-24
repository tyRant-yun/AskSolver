import type { ResidentPrecision } from "../../../contracts/solver/resident-precision";

export const precisionLabel: Record<ResidentPrecision["mode"], string> = {
  "turn-river-e6m9": "转河 E6M9 · 翻牌 FP32",
  fp32: "全街 FP32",
  "legacy-river-fp16": "仅河牌平均策略 FP16",
};
