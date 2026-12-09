import { z } from "zod";
import type { ResultRow } from "./ResultViews";

export const preflopStudySource = z.enum(["existing", "hu-v1", "hu-open-fold"]);
export const preflopScenario = z
  .object({
    potBb: z
      .number()
      .min(0.01)
      .max(100000)
      .refine(
        (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-7,
        "最多两位小数",
      ),
    stackBb: z
      .number()
      .min(0.01)
      .max(100000)
      .refine(
        (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-7,
        "最多两位小数",
      ),
  })
  .strict();
export type PreflopStudySource = z.infer<typeof preflopStudySource>;
export const preflopSourceNames: Record<PreflopStudySource, string> = {
  "hu-v1": "HU 翻前参考 V1",
  "hu-open-fold": "HU Open/Fold（无 Limp）",
  existing: "HU 100BB · 多尺寸翻前参考",
};
export const preflopStudyInput = z
  .object({
    dataset: preflopStudySource.optional(),
    scenario: preflopScenario.optional(),
    path: z.array(z.number().int().min(0).max(12)).max(16).default([]),
    player: z.union([z.literal(0), z.literal(1)]).optional(),
    offset: z.number().int().min(0).max(1326).default(0),
    limit: z.number().int().min(1).max(200).default(200),
    board: z
      .array(z.string().regex(/^[2-9TJQKA][cdhs]$/))
      .length(3)
      .optional(),
  })
  .strict();
export type PreflopStudyQuery = z.infer<typeof preflopStudyInput>;
export type PreflopStudyNode = {
  source: {
    id: string;
    name: string;
    sourceHash: string;
    blueprintHash: string;
    quality: "candidate";
  };
  path: number[];
  labels: string[];
  actor: 0 | 1 | null;
  player: 0 | 1;
  status: "decision" | "flop" | "fold" | "all-in";
  potBb: number | null;
  stackBb: number | null;
  investedBb: number[];
  actions: string[];
  frequencies: { action: string; frequency: number | null }[];
  classes: { hand: string; probability: number | null }[];
  items: ResultRow[];
  total: number;
  nextOffset: number | null;
  rangeMass: [number, number];
};
export type PreflopStudyHandoff = {
  name: string;
  board: string[];
  pot: number;
  stack: number;
  ranges: [Record<string, number>, Record<string, number>];
  source: PreflopStudyNode["source"];
  path: number[];
  note: string;
};
