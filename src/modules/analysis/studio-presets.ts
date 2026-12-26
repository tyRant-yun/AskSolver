import { type RangeWeights } from "../study/domain.ts";
import {
  tableSeats,
  type TableFormat,
  type TableSeat,
} from "./preflop-table-context.ts";
import { weightedCombos } from "./range-builder-model.ts";
import {
  automaticDecision,
  defaultActionRates,
  emptyLine,
  profileAllocation,
  type ProfileContext,
  type ReactionShape,
} from "./range-studio-profile.ts";
import { centibb } from "./river-tree-draft.ts";
import {
  capacity,
  validateRanges,
  type Ranges,
  type Slot,
} from "./studio-line.ts";
import { buildScenario, type Scenario, type Spot } from "./studio-scenario.ts";
import { tableFor, type End, type StudioData } from "./studio-session.ts";
import { parseRangeSnapshot, type RangeSnapshot } from "./studio-snapshot.ts";

export type GeneratedLine = Scenario["line"];
type Positions = Pick<Scenario, "first" | "second" | "coldCaller">;
export type Preset = Positions & {
  table: TableFormat;
  line: GeneratedLine;
  sizes: StudioData["sizes"];
  /** Empty entries inherit the explicitly heuristic starting points.
   * An entered empty string remains invalid until replaced or reset. */
  targets: Partial<Record<Slot, string>>;
  shape: ReactionShape;
  slowplay: string;
};
export type PresetResult = {
  snapshot: RangeSnapshot;
  branches: Ranges;
  targets: Record<Slot, number>;
  decisions: Partial<
    Record<"call" | "defend", ReturnType<typeof automaticDecision>["method"]>
  >;
};

/** Unique combinations in public preflop order. Squeezes require a flat in
 * between, and only the big blind may check after a limp. */
export function seatOptions(
  table: TableFormat,
  line: GeneratedLine,
): Positions[] {
  const order: readonly TableSeat[] = tableSeats[table];
  const options: Positions[] = [];
  order.forEach((first, i) =>
    order.slice(i + 1).forEach((second, j) => {
      if (line === "squeeze") {
        for (const coldCaller of order.slice(i + 1, i + 1 + j))
          options.push({ first, second, coldCaller });
      } else if (line !== "limp" || second === "BB")
        options.push({ first, second });
    }),
  );
  return options;
}

export function defaultPreset(
  table: TableFormat = "6max",
  line: GeneratedLine = "srp",
  positions?: Positions,
): Preset {
  const first =
    table === "hu"
      ? "BTN/SB"
      : line === "squeeze"
        ? "CO"
        : line === "limp" || line === "iso"
          ? "SB"
          : "BTN";
  const preferred = positions ?? {
    first,
    second: "BB",
    coldCaller: line === "squeeze" ? "BTN" : undefined,
  };
  const seats = seatOptions(table, line).find(
    (p) =>
      p.first === preferred.first &&
      p.second === preferred.second &&
      p.coldCaller === preferred.coldCaller,
  );
  if (!seats)
    throw Error(
      line === "squeeze" ? "range-scenario-squeeze" : "range-scenario-seats",
    );
  const sb = seats.first === "SB";
  const ip = sb || !["SB", "BB"].includes(seats.second);
  const sizes = {
    stack: "100",
    open: line === "iso" ? "4" : sb ? "3" : "2.5",
    three: line === "squeeze" ? "12.5" : sb ? "9" : ip ? "7.5" : "10",
    four: line === "squeeze" ? "28" : sb ? "20.7" : ip ? "17.25" : "24",
  };
  return {
    table,
    line,
    ...seats,
    sizes,
    targets: {},
    shape: "polar",
    slowplay: "20",
  };
}

function context(f: Preset): Omit<ProfileContext, "slot"> {
  const { table, first, second, sizes, coldCaller } = f;
  if (table === "hu") return { table, sizes };
  if (first === "BTN/SB" || second === "BTN/SB")
    throw Error("range-scenario-seats");
  return { table, sizes, coldCaller, pair: [first, second] };
}

export const presetSlots: Record<GeneratedLine, Slot[]> = {
  srp: ["open", "call", "three"],
  "3bp": ["open", "call", "three", "defend", "four"],
  "4bp": ["open", "call", "three", "defend", "four", "last"],
  limp: ["open", "three"],
  iso: ["open", "three", "defend"],
  squeeze: ["open", "call", "three", "defend", "four"],
};

export function readPercent(value: string) {
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim()) || Number(value) > 100)
    throw Error("profile-target-invalid");
  return Number(value);
}

export function presetTargets(f: Preset, defaultsOnly = false) {
  const t = defaultActionRates(context(f));
  // These are editable hypotheses, not observations. Keep stack and price
  // boundaries distinct from a claim about play at unobserved depths.
  if (f.line === "limp" || f.line === "iso") {
    t.open =
      f.table === "hu"
        ? 42
        : f.first === "SB"
          ? 35
          : Math.max(6, t.open * 0.45);
    t.three = f.second === "BB" ? 23 : 14;
    t.defend = 45;
  }
  if (f.line === "squeeze") {
    t.call *= 0.65;
    t.three *= 0.78;
    t.defend *= 0.9;
  }
  for (const slot of presetSlots[f.line]) {
    const user = defaultsOnly ? undefined : f.targets[slot];
    t[slot] =
      user === undefined ? Math.round(t[slot] * 1e4) / 1e4 : readPercent(user);
  }
  if (f.line === "limp") t.call = 100 - t.three;
  if (f.line === "iso") t.call = 0;
  return t;
}

function publicSpot(
  s: Pick<
    Preset,
    "table" | "line" | "first" | "second" | "coldCaller" | "sizes"
  >,
) {
  const { sizes, line } = s;
  return buildScenario({
    ...s,
    startStackCbb: centibb(sizes.stack),
    openToCbb: line === "limp" ? 0 : centibb(sizes.open),
    threeToCbb: ["3bp", "4bp", "squeeze"].includes(line)
      ? centibb(sizes.three)
      : 0,
    fourToCbb: line === "4bp" ? centibb(sizes.four) : 0,
  });
}

// Alternatives used to select a range must also be legal even when the
// actual hand was a call. A zero-frequency alternative requires no price.
function alternative(raw: string, minimum: number, stack: number) {
  const price = centibb(raw);
  if (price < minimum) throw Error("range-scenario-min-raise");
  if (price >= stack) throw Error("range-scenario-all-in");
}

export function selectedBranches(line: GeneratedLine): [Slot, Slot] {
  switch (line) {
    case "srp":
    case "limp":
      return ["open", "call"];
    case "4bp":
      return ["four", "last"];
    default:
      return ["defend", "three"];
  }
}
function materialize(
  spot: Spot,
  first: TableSeat,
  line: GeneratedLine,
  ranges: Ranges,
  source: RangeSnapshot["source"],
) {
  const r = validateRanges(ranges);
  const [a, b] = selectedBranches(line);
  const [oop, ip] = spot.seats.oop === first ? [r[a], r[b]] : [r[b], r[a]];
  if (!weightedCombos(oop) || !weightedCombos(ip))
    throw Error("range-preset-empty");
  const snapshot = parseRangeSnapshot({
    ...spot,
    format: "asksolver.range-snapshot/1",
    anteCbb: 0,
    rake: "none",
    source,
    oop,
    ip,
    overrides: { oop: [], ip: [] },
  });
  return { snapshot, branches: r };
}

/** Both final ranges are cumulative and independent by seat. Neither the
 * opponent's action nor a folded cold caller is multiplied into own reach. */
export function generatePreset(f: Preset): PresetResult {
  const spot = publicSpot(f),
    t = presetTargets(f);
  const { line, first, sizes } = f;
  const base = context(f);
  const decisions: PresetResult["decisions"] = {};
  const r = emptyLine();
  const deck = capacity(r, "open");
  function single(
    slot: Slot,
    parent: RangeWeights,
    shape: "condensed" | "linear" | "polar",
  ) {
    return profileAllocation({
      shape,
      context: { ...base, slot },
      capacity: parent,
      parentMass: weightedCombos(parent),
      basis: "parent",
      percent: t[slot],
    }).weights;
  }
  function pair(
    slot: "call" | "defend",
    raise: "three" | "four",
    parent: RangeWeights,
  ) {
    const split = automaticDecision(
      parent,
      { ...base, slot },
      {
        call: { shape: "condensed", basis: "parent", percent: t[slot] },
        raise: { shape: f.shape, basis: "parent", percent: t[raise] },
      },
      { premiumSlowplay: readPercent(f.slowplay) },
    );
    r[slot] = split.call;
    r[raise] = split.raise;
    decisions[slot] = split.method;
  }
  if (line === "iso" || line === "limp") {
    if (t.three > 0) alternative(sizes.open, 200, centibb(sizes.stack));
    r.open = single("open", deck, "condensed");
    r.three = single("three", deck, f.shape);
    if (line === "limp") {
      // The big blind can check for free. There is no fold share.
      r.call = capacity(r, "call");
    } else r.defend = single("defend", r.open, "condensed");
  } else {
    const stack = centibb(sizes.stack),
      open = centibb(sizes.open);
    if (t.three > 0) alternative(sizes.three, 2 * open - 100, stack);
    r.open = single("open", deck, "linear");
    pair("call", "three", deck);
    if (line !== "srp") {
      if (t.four > 0)
        alternative(sizes.four, 2 * centibb(sizes.three) - open, stack);
      // Match the editor's canonical physical order, including for summation.
      pair("defend", "four", capacity(r, "defend", true));
      if (line === "4bp") r.last = single("last", r.three, "condensed");
    }
  }
  const method =
    Object.values(decisions).find((m) => m !== "direct" && m !== "profile") ??
    "profile";
  const names: Record<Slot, string> = {
    open: line === "limp" || line === "iso" ? "limp" : "open",
    call: "call",
    three: line === "limp" || line === "iso" ? "iso" : "3b",
    defend: "defend",
    four: "4b",
    last: "vs4b",
  };
  const rates = presetSlots[line]
    .map((k) => names[k] + " " + Number(t[k].toFixed(4)))
    .join(" ");
  const label = [
    method,
    f.shape,
    ...(line === "iso" || line === "limp"
      ? []
      : ["min " + Number(readPercent(f.slowplay).toFixed(3))]),
    rates,
  ].join(" · ");
  const result = materialize(spot, first, line, r, {
    kind: "heuristic",
    label,
  });
  return { ...result, decisions, targets: t };
}

export function snapshotFromLine(data: StudioData, end: End): RangeSnapshot {
  const {
    table,
    seats: [first, second],
  } = tableFor(data.pair, end);
  const line = end === "call" ? "srp" : end === "defend" ? "3bp" : "4bp";
  const spot = publicSpot({ table, line, first, second, sizes: data.sizes });
  const source: RangeSnapshot["source"] = data.reference
    ? {
        kind: "imported",
        label: ("Range Studio · " + data.reference).slice(0, 120),
      }
    : { kind: "manual", label: "Range Studio · action line" };
  return materialize(spot, first, line, data.ranges, source).snapshot;
}
