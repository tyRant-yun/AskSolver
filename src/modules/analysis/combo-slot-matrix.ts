import type { ResultRow } from "./ResultViews";
import { comboKey } from "./workbench-data";

export const comboSuitSymbols: Record<string, string> = {
  s: "♠",
  h: "♥",
  d: "♦",
  c: "♣",
};

type Status =
  | "blocked"
  | "outside"
  | "zero"
  | "unreachable"
  | "filtered"
  | "unknown"
  | "no-strategy"
  | "strategy";

export const comboSlotStatus: Record<Status, string> = {
  blocked: "与公共牌冲突",
  outside: "不在输入范围",
  zero: "自身到达率为零",
  unreachable: "与对手当前范围无相容组合",
  filtered: "被当前筛选隐藏",
  unknown: "数据未知",
  "no-strategy": "当前无行动策略",
  strategy: "有策略",
};

export type ComboMatrixSlot = {
  combo: string;
  status: Status;
  reach: number | null;
  allocation: number[] | null;
};

/**
 * Merge paint, never the source data or slots. Total variation measures the
 * share of action probability that would need to move between actions.
 */
export function sharedComboPaint(slots: ComboMatrixSlot[], threshold: number) {
  if (!(threshold > 0)) return undefined;
  const legal = slots.filter((slot) => slot.status !== "blocked");
  if (
    legal.length < 2 ||
    legal.some(
      (slot) =>
        slot.status !== "strategy" || !slot.allocation || slot.reach === null,
    )
  )
    return undefined;
  for (const [i, a] of legal.entries())
    for (const b of legal.slice(i + 1)) {
      const strategyDistance =
        a.allocation!.reduce(
          (sum, p, index) => sum + Math.abs(p - b.allocation![index]),
          0,
        ) / 2;
      if (
        Math.max(Math.abs(a.reach! - b.reach!), strategyDistance) >
        threshold + 1e-9
      )
        return undefined;
    }
  const mass = legal.reduce((sum, slot) => sum + slot.reach!, 0);
  if (!(mass > 0)) return undefined;
  // Weighted blend preserves action area within the legal slots.
  return {
    reach: mass / legal.length,
    allocation: legal[0].allocation!.map(
      (_, i) =>
        legal.reduce(
          (sum, slot) => sum + slot.reach! * slot.allocation![i],
          0,
        ) / mass,
    ),
  };
}

export const comboMap = (rows: ResultRow[]) =>
  new Map(rows.map((row) => [comboKey(row.combo), row]));

export function comboMatrixSlots(
  combos: string[],
  board: ReadonlySet<string>,
  rows: ReadonlyMap<string, ResultRow>,
  visible: ReadonlySet<string>,
  actionCount: number,
  ready: boolean,
): ComboMatrixSlot[] {
  return combos.map((combo) => {
    const key = comboKey(combo);
    const row = rows.get(key);
    const slot = (
      status: Status,
      reach: number | null = null,
      allocation: number[] | null = null,
    ) => ({ combo, status, reach, allocation });
    if (
      board.has(combo.slice(0, 2)) ||
      board.has(combo.slice(2)) ||
      row?.availability === "dead"
    )
      return slot("blocked");
    if (!ready) return slot("unknown");
    if (!row || row.availability === "outside-input-range")
      return slot("outside", 0);
    // A hidden zero or unreachable row must not keep a class reading visible.
    if (!visible.has(key)) return slot("filtered");
    const raw = row.ownReachWeight;
    if (raw === undefined || !Number.isFinite(raw) || raw < 0 || raw > 1 + 1e-6)
      return slot("unknown");
    const reach = Math.min(1, raw);
    if (!reach) return slot("zero", 0);
    if (row.availability === "unreachable") return slot("unreachable", reach);
    if (
      row.availability !== "available" &&
      row.availability !== "not-actor" &&
      row.availability !== "not_actor"
    )
      return slot("unknown", reach);
    const allocation = row.allocation;
    const total = allocation?.reduce((a, b) => a + b, 0);
    if (
      !actionCount ||
      !allocation ||
      allocation.length !== actionCount ||
      allocation.some((p) => !Number.isFinite(p) || p < 0 || p > 1 + 1e-6) ||
      total === undefined ||
      Math.abs(total - 1) > 1e-3
    )
      return slot("no-strategy", reach);
    return slot(
      "strategy",
      reach,
      allocation.map((p) => p / total),
    );
  });
}

/** Fixed unordered suit pairs. The two non-pair assignments remain distinct:
 * K♠Q♥ and K♥Q♠ are different hands, but card order within a hand is irrelevant. */
export const physicalSuitPairs = [
  ["s", "h"], ["s", "d"], ["s", "c"], ["h", "d"], ["h", "c"], ["d", "c"],
] as const;
export const physicalSuitOrder = ["s", "h", "d", "c"] as const;

export function groupPhysicalComboSlots<T extends { combo: string }>(
  hand: string,
  slots: readonly T[],
): { id: string; slots: T[] }[] {
  const keyed = new Map(slots.map(slot => [comboKey(slot.combo), slot]));
  const item = (combo: string) => {
    const slot = keyed.get(comboKey(combo));
    if (!slot) throw Error("Missing physical combo slot: " + combo);
    return slot;
  };
  const [high, low] = hand;
  if (hand.endsWith("s")) return physicalSuitOrder.map(suit => ({
    id: "s-" + suit,
    slots: [item(high + suit + low + suit)],
  }));
  return physicalSuitPairs.map(([a, b]) => ({
    id: "p-" + a + b,
    slots: high === low
      ? [item(high + a + low + b)]
      : [item(high + a + low + b), item(high + b + low + a)],
  }));
}
