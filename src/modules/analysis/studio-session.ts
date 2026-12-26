import {
  tableSeats,
  foldedBlinds,
  type PreflopTableContext,
} from "./preflop-table-context.ts";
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
import { studioProfilesSchema, type StudioProfiles } from "./studio-profile-settings.ts";
export type End = "call" | "defend" | "last";
export const lines = { call: "单加注", defend: "3-bet", last: "4-bet" };
export const slots: Record<Slot, [string, End]> = {
  open: ["开池", "call"],
  call: ["跟注", "call"],
  three: ["3-bet", "defend"],
  defend: ["跟注", "defend"],
  four: ["4-bet", "last"],
  last: ["跟注", "last"],
};
export const lineKeys = Object.keys(slots) as Slot[];
export const storageKey = "riverline.rangeStudio.hu.v1";
export const sixSeats = tableSeats["6max"];
export type SixSeat = (typeof sixSeats)[number];
export type Pair = [SixSeat, SixSeat];
const seat = z.enum(sixSeats);
const pairSchema = z
  .tuple([seat, seat])
  .refine(([a, b]) => sixSeats.indexOf(a) < sixSeats.indexOf(b));
export const lastPairKey = "riverline.rangeStudio.lastPair.v1";
export function pairKey(pair?: Pair) {
  return pair ? "riverline.rangeStudio.6max.v1." + pair.join(".") : storageKey;
}
export function readPair(text: string | null): Pair | undefined {
  if (!text) return;
  try {
    return pairSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return;
  }
}
export function positionNames(pair?: Pair) {
  const [first, second] = pair ?? ["SB", "BB"];
  return {
    open: first,
    call: second,
    three: second,
    defend: first,
    four: first,
    last: second,
  };
}
export function tableFor(
  pair: Pair | undefined,
  end: End,
): PreflopTableContext {
  return {
    version: 1,
    table: pair ? "6max" : "hu",
    seats: pair ?? ["BTN/SB", "BB"],
    line:
      end === "call"
        ? "open-call"
        : end === "defend"
          ? "open-3bet-call"
          : "open-3bet-4bet-call",
  };
}
export const path: Record<Slot, Slot[]> = {
  open: ["open"],
  call: ["open", "call"],
  three: ["open", "three"],
  defend: ["open", "three", "defend"],
  four: ["open", "three", "four"],
  last: ["open", "three", "four", "last"],
};
export function describeLine(data: StudioData, end: End, includeFolds = false, display: (label: string) => string = label => label) {
  const { pair, sizes } = data,
    seats = positionNames(pair);
  const actions = path[end].map(
    (k) =>
      seats[k] +
      " " +
      display(slots[k][0]) +
      (k === "open" || k === "three" || k === "four" ? " " + sizes[k] : ""),
  );
  if (!includeFolds || !pair) return actions.join(" → ");
  const a = sixSeats.indexOf(pair[0]),
    b = sixSeats.indexOf(pair[1]);
  const fold = (start: number, stop?: number) =>
    sixSeats.slice(start, stop).map((p) => p + display(" 弃牌"));
  return [
    ...fold(0, a),
    actions[0],
    ...fold(a + 1, b),
    actions[1],
    ...fold(b + 1),
    ...actions.slice(2),
  ].join(" → ");
}
export type StudioData = {
  pair?: Pair;
  reference?: string;
  ranges: Ranges;
  sizes: Record<keyof Sizing, string>;
  anchors: Partial<Record<Slot, RangeWeights[]>>;
  slot: Slot;
  profiles?: StudioProfiles;
};
export function blankStudio(pair?: Pair): StudioData {
  if (pair)
    return {
      pair,
      ranges: { open: {}, call: {}, three: {}, defend: {}, four: {}, last: {} },
      sizes: {
        stack: "100",
        open: pair[0] === "SB" ? "3" : "2.5",
        three: "12",
        four: "26",
      },
      anchors: {},
      slot: "open",
    };
  return {
    ranges: initialRanges(),
    sizes: { stack: "100", open: "2.5", three: "10", four: "24" },
    anchors: {},
    slot: "open",
  };
}
const field = z.string().max(24);
const snapshot = z.strictObject({
  pair: pairSchema.optional(),
  reference: z.string().trim().min(1).max(64).optional(),
  sizes: z.strictObject({
    stack: field,
    open: field,
    three: field,
    four: field,
  }),
  slot: z.enum(lineKeys),
  profiles: studioProfilesSchema.optional(),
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

// v0.3.8 validates each line with a strict schema. Keep preferences separate
// from the shared v1 payload, so an old editor can change weights and anchors
// without deleting the scenario-specific settings it does not understand.
export const studioProfilesKey = (pair?: Pair) => pairKey(pair) + ".profiles.v1";
type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readStudioDraft(storage: Pick<Storage, "getItem">, pair?: Pair) {
  const raw = storage.getItem(pairKey(pair));
  if (raw === null) return;
  const data = parseStudio(raw);
  if (pairKey(data.pair) !== pairKey(pair)) throw Error("行动线位置不符");
  // Early candidates wrote preferences inline. Migrate only on successful save.
  if (data.profiles !== undefined) return data;
  const prefs = storage.getItem(studioProfilesKey(pair));
  if (prefs !== null) data.profiles = studioProfilesSchema.parse(JSON.parse(prefs));
  return data;
}

export function saveStudioDraft(storage: DraftStorage, data: StudioData) {
  const { profiles, ...line } = data;
  const key = studioProfilesKey(data.pair);
  const previous = storage.getItem(key);
  const next = profiles === undefined ? null : JSON.stringify(profiles);
  const raw = JSON.stringify(line);
  // Never strip the only inline copy before its replacement is durable.
  if (next !== null && next !== previous) storage.setItem(key, next);
  try {
    storage.setItem(pairKey(data.pair), raw);
  } catch (error) {
    if (next !== null && next !== previous) {
      if (previous === null) storage.removeItem(key);
      else storage.setItem(key, previous);
    }
    throw error;
  }
  // A legacy import carries no preference update. An explicit reset writes {}.
  if (data.pair) storage.setItem(lastPairKey, JSON.stringify(data.pair));
  else storage.removeItem(lastPairKey);
}

function lineKey({ pair, sizes, reference }: StudioData) {
  return JSON.stringify([pairKey(pair), sizes.stack, sizes.open, sizes.three, sizes.four, reference]);
}

// Legacy file readers ignore envelope metadata but reject unknown line fields.
// Bind each extension to the line identity, never to its order in a pack.
export function studioFileText(data: StudioData | StudioData[]) {
  const settings: Record<string, StudioProfiles> = {};
  function base(line: StudioData) {
    const { profiles, ...rest } = line;
    if (profiles !== undefined) settings[lineKey(line)] = profiles;
    return rest;
  }
  const payload = Array.isArray(data)
    ? { format: "riverline-lines/1", lines: data.map(base) }
    : { format: data.pair ? "riverline-6max-line/1" : "riverline-hu-line/1", data: base(data) };
  return JSON.stringify({ ...payload, ...(Object.keys(settings).length && { lineProfiles: settings }) });
}

export function readStudioFile(text: string): StudioData[] {
  const file = JSON.parse(text);
  const pack = file?.format === "riverline-lines/1";
  const entries = pack ? z.array(z.unknown()).min(1).max(64).parse(file.lines) : [file.data];
  const settings = new Map<string, StudioProfiles>(Object.entries(file.lineProfiles === undefined
    ? {} : z.record(z.string(), studioProfilesSchema).parse(file.lineProfiles)));
  const seen = new Set<string>();
  const lines = entries.map((entry) => {
    const line = parseStudio(JSON.stringify(entry));
    if (!pack && file.format !== (line.pair ? "riverline-6max-line/1" : "riverline-hu-line/1"))
      throw Error("行动线格式错误");
    const key = lineKey(line);
    if (seen.has(key)) throw Error("重复行动线");
    seen.add(key);
    if (settings.has(key)) {
      if (line.profiles !== undefined) throw Error("重复行动线参数");
      line.profiles = settings.get(key);
      settings.delete(key);
    }
    return line;
  });
  if (settings.size) throw Error("行动线参数不匹配");
  return lines;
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
  const context = tableFor(data.pair, end);
  const { stack, pot, ip, oop } = handoff(
    ranges,
    end,
    {
      stack: Number(sizes.stack),
      open: Number(sizes.open),
      three: Number(sizes.three),
      four: Number(sizes.four),
    },
    context,
  );
  const title = data.pair ? "6-max " + data.pair.join(" vs ") : "HU";
  const dead = foldedBlinds(context);
  return {
    ...newStudyDraft,
    name: title + " " + lines[end] + " · " + sizes.stack + " bb",
    board: "",
    stack: String(stack),
    pot: String(pot),
    oop: rangeText(oop),
    ip: rangeText(ip),
    preflopSource:
      "Range Studio · " +
      title +
      " · " +
      sizes.stack +
      " bb · " +
      describeLine(data, end, true) +
      (dead ? " · 含弃牌盲注 " + dead + " bb" : "") +
      (data.reference ? " · 参考 " + data.reference : "") +
      " · 无前注，无抽水",
    preflopTableContext: JSON.stringify(context),
  };
}
