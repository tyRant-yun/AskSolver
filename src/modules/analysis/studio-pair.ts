import { archiveEdit } from "./studio-archive-origin.ts";
import { writeSelection } from "./range-selection.ts";
import {
  allCombos,
  handByCombo,
  handClasses,
  type RangeWeights,
} from "../study/domain.ts";
import {
  preflopSeatRoles,
  tableSeats,
  type TableFormat,
  type TableSeat,
} from "./preflop-table-context.ts";
import { validateWeights } from "./range-studio-calibration.ts";
import { centibb } from "./river-tree-draft.ts";
import { selectedBranches, type PresetResult } from "./studio-presets.ts";
import { spotTableContext } from "./studio-scenario.ts";
import type { RangeSnapshot } from "./studio-snapshot.ts";

export type Side = "oop" | "ip";
export type CustomForm = {
  table: TableFormat;
  first: TableSeat;
  second: TableSeat;
  pot: string;
  stack: string;
};

/** The local editor can be partially filled. The snapshot parser is always
 * called before persistence, export or study transfer. */
export function customSnapshot(
  form: CustomForm,
  weights: Pick<RangeSnapshot, Side>,
  pending = false,
): RangeSnapshot {
  const { table, first, second } = form,
    order: readonly TableSeat[] = tableSeats[table];
  if (!order.includes(first) || order.indexOf(first) >= order.indexOf(second))
    throw Error("range-scenario-seats");
  const { oop, ip } = preflopSeatRoles({
    version: 1,
    table,
    seats: [first, second],
    line: "manual",
  });
  const amount = (value: string) => {
    if (!pending) return centibb(value);
    try {
      const n = centibb(value);
      return n <= 1_000_000 ? n : 0;
    } catch {
      return 0;
    }
  };
  const potCbb = amount(form.pot),
    stackCbb = amount(form.stack);
  if (
    !pending &&
    (!potCbb || !stackCbb || potCbb > 1_000_000 || stackCbb > 1_000_000)
  )
    throw Error("range-scenario-amount");
  validateWeights(weights.oop);
  validateWeights(weights.ip);
  return {
    format: "asksolver.range-snapshot/1",
    table,
    line: "custom",
    seats: { oop, ip },
    startStackCbb: null,
    potCbb,
    stackCbb,
    anteCbb: 0,
    rake: "none",
    history: [],
    oop: weights.oop,
    ip: weights.ip,
    source: { kind: "manual", label: "Range Studio · OOP / IP" },
    overrides: { oop: [], ip: [] },
  };
}
export function asCustom(s: RangeSnapshot): CustomForm {
  const {
    seats: [first, second],
  } = spotTableContext(s);
  return {
    table: s.table,
    first,
    second,
    pot: String(s.potCbb / 100),
    stack: String(s.stackCbb / 100),
  };
}

export function adjustRange(
  weights: RangeWeights,
  combos: readonly string[],
  mode: "set" | "shift",
  percent: number,
) {
  return writeSelection(weights, combos, mode, percent);
}

/** A change here is a final, unblocked reach override. It neither mutates
 * source decisions nor attributes the new distribution to a fitted model. */
export function changeSeat(
  s: RangeSnapshot,
  side: Side,
  weights: RangeWeights,
  explicit: readonly string[] = [],
): RangeSnapshot {
  validateWeights(weights);
  const keys = new Set([...s.overrides[side], ...explicit]);
  for (const c of keys)
    if (!Object.hasOwn(handByCombo, c)) throw Error("range-model-hand");
  const next: RangeWeights = {};
  for (const c of allCombos) {
    const v = weights[c] ?? 0;
    if ((s[side][c] ?? 0) !== v) keys.add(c);
    if (v > 0) next[c] = v;
  }
  return {
    ...s,
    [side]: next,
    overrides: { ...s.overrides, [side]: Array.from(keys) },
  };
}

export function swapSeats(s: RangeSnapshot): RangeSnapshot {
  const next = changeSeat(changeSeat(s, "oop", s.ip), "ip", s.oop);
  return {
    ...next,
    source: {
      kind: "manual",
      label: archiveEdit(s.source.label, "OOP ↔ IP") ?? "OOP ↔ IP · " + s.source.label.slice(0, 105),
    },
  };
}

/** Split added and removed physical mass. Two suit edits can cancel in
 * the class mean while changing blockers in the postflop study. */
export function compareRanges(before: RangeWeights, after: RangeWeights) {
  let added = 0,
    removed = 0;
  const hands = handClasses
    .map(({ label, combos }, index) => {
      let plus = 0,
        minus = 0;
      for (const c of combos) {
        const d = ((after[c] ?? 0) - (before[c] ?? 0)) / 10000;
        if (d > 0) plus += d;
        else minus -= d;
      }
      added += plus;
      removed += minus;
      return { label, index, plus, minus, change: plus + minus };
    })
    .filter((h) => h.change > 0)
    .sort((a, b) => b.change - a.change);
  return { added, removed, hands };
}

export function decisionForHand(plan: PresetResult, side: Side, label: string) {
  const { branches: r, spot: s } = plan;
  if (s.line === "custom") throw Error("range-scenario-history");
  const hand = handClasses.find((h) => h.label === label);
  if (!hand) throw Error("range-model-hand");
  const [a, b] = selectedBranches(s.line);
  const slot = s.seats[side] === spotTableContext(s).seats[0] ? a : b;
  const mass = (weights: RangeWeights) =>
    hand.combos.reduce((sum, c) => sum + (weights[c] ?? 0), 0);
  const root = hand.combos.length * 10000;
  const defend = slot === "defend" || slot === "four";
  const fourth = slot === "last" || slot === "five";
  const parent = defend
    ? mass(r.open)
    : fourth
      ? mass(r.three)
      : slot === "finish"
        ? mass(r.four)
        : root;
  const ratio = (w: RangeWeights) =>
    parent > 0 ? (mass(w) * 100) / parent : undefined;
  const call =
    slot === "open"
      ? undefined
      : ratio(
          defend
            ? r.defend
            : fourth
              ? r.last
              : slot === "finish"
                ? plan.late.finish
                : r.call,
        );
  const raise =
    slot === "open" || slot === "finish"
      ? undefined
      : fourth
        ? s.line === "5bp"
          ? ratio(plan.late.five)
          : undefined
        : ratio(defend ? r.four : r.three);
  const selectedWeights =
    slot === "five" || slot === "finish" ? plan.late[slot] : r[slot];
  const selected = ratio(selectedWeights);
  const other =
    parent <= 0
      ? undefined
      : Math.max(
          0,
          100 -
            (slot === "open" ? (selected ?? 0) : (call ?? 0) + (raise ?? 0)),
        );
  return {
    slot,
    parent: (parent * 100) / root,
    call,
    raise,
    selected,
    other,
    reached: (mass(selectedWeights) * 100) / root,
  };
}
