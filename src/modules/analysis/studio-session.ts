import { z } from "zod";
import { allCombos, handByCombo, type RangeWeights } from "../study/domain.ts";
import { newStudyDraft } from "./study-draft.ts";
import { rangeText } from "./range-text.ts";
import {
  handoff,
  initialRanges,
  validateRanges,
  type Ranges,
  type Sizing,
  type Slot,
} from "./studio-line.ts";
import { weightedCombos } from "./range-builder-model.ts";
export type End = "call" | "defend" | "last";
export const lines = { call: "单加注", defend: "3-bet", last: "4-bet" };
export const slots: Record<Slot, [string, string, End]> = {
  open: ["BTN", "开池", "call"],
  call: ["BB", "跟注", "call"],
  three: ["BB", "3-bet", "defend"],
  defend: ["BTN", "跟注", "defend"],
  four: ["BTN", "4-bet", "last"],
  last: ["BB", "跟注", "last"],
};
export const lineKeys = Object.keys(slots) as Slot[];
export const storageKey = "riverline.rangeStudio.hu.v1";
export type StudioData = {
  ranges: Ranges;
  sizes: Record<keyof Sizing, string>;
  anchors: Partial<Record<Slot, RangeWeights[]>>;
  slot: Slot;
};
export function blankStudio(): StudioData {
  return {
    ranges: initialRanges(),
    sizes: { stack: "100", open: "2.5", three: "10", four: "24" },
    anchors: {},
    slot: "open",
  };
}
const field = z.string().max(24);
const snapshot = z.strictObject({
  sizes: z.strictObject({
    stack: field,
    open: field,
    three: field,
    four: field,
  }),
  slot: z.enum(lineKeys),
  ranges: z.unknown(),
  anchors: z.partialRecord(
    z.enum(lineKeys),
    z
      .array(
        z.record(
          z.string().refine((c) => Object.hasOwn(handByCombo, c)),
          z.number().min(0).max(10000),
        ),
      )
      .max(12),
  ),
});
export function parseStudio(text: string): StudioData {
  const parsed = snapshot.parse(
    JSON.parse(text, (key, v) => {
      if (key === "__proto__") throw Error("无效键");
      return v;
    }),
  );
  return { ...parsed, ranges: validateRanges(parsed.ranges) };
}
export function coverage(weights: RangeWeights) {
  return (weightedCombos(weights) / allCombos.length) * 100;
}
export function transfer(data: StudioData, end: End) {
  const { sizes, ranges } = data;
  const fields: (keyof Sizing)[] = ["stack", "open"];
  if (end !== "call") fields.push("three");
  if (end === "last") fields.push("four");
  if (fields.some((k) => !/^\d+(?:\.\d{1,2})?$/.test(sizes[k])))
    throw Error("请输入筹码与下注额，最多两位小数");
  const { stack, pot, ip, oop } = handoff(ranges, end, {
    stack: Number(sizes.stack),
    open: Number(sizes.open),
    three: Number(sizes.three),
    four: Number(sizes.four),
  });
  const path = [
    "BTN 开池 " + sizes.open,
    ...(end === "call" ? [] : ["BB 3-bet " + sizes.three]),
    ...(end === "last" ? ["BTN 4-bet " + sizes.four] : []),
    slots[end][0] + " 跟注",
  ].join(" → ");
  return {
    ...newStudyDraft,
    name: "HU " + lines[end] + " · " + sizes.stack + " bb",
    board: "",
    stack: String(stack),
    pot: String(pot),
    oop: rangeText(oop),
    ip: rangeText(ip),
    preflopSource:
      "Range Studio v1 · 自定义模拟范围 · " +
      sizes.stack +
      " bb · " +
      path +
      " · 无前注，无抽水",
    preflopTableContext: JSON.stringify({
      version: 1,
      table: "hu",
      seats: ["BTN/SB", "BB"],
      line:
        end === "call"
          ? "open-call"
          : end === "defend"
            ? "open-3bet-call"
            : "manual",
    }),
  };
}
