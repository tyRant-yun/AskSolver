import { type RangeWeights } from "../study/domain.ts";
import {
  tableSeats,
  foldedBlinds,
  preflopSeatRoles,
  type TableFormat,
  type TableSeat,
} from "./preflop-table-context.ts";
import {
  addCosts,
  charges,
  checkdownFee,
  projectionLabel,
  type CostForm,
  type CostReport,
} from "./studio-costs.ts";
import { priceResponse } from "./studio-response-price.ts";
import { generatorVersion, type NodeStyle } from "./studio-generator.ts";
import type { DecisionLocks } from "./studio-decision-locks.ts";
import { validateWeights } from "./range-studio-calibration.ts";
import { decimalValue, displayMass } from "./range-selection.ts";
import { weightedCombos } from "./range-builder-model.ts";
import {
  automaticDecision,
  defaultActionRates,
  emptyLine,
  profileAllocation,
  slowplayFor,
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
import {
  buildScenario,
  blindCbb,
  type ExpandedScenario as Scenario,
  type Spot,
} from "./studio-scenario.ts";
import { tableFor, type End, type StudioData } from "./studio-session.ts";
import { parseRangeSnapshot, type RangeSnapshot } from "./studio-snapshot.ts";

export type GeneratedLine = Scenario["line"];
export type PresetSlot = Slot | "five" | "finish";
export type DecisionNode = "call" | "defend" | "last";
type LateRanges = { five: RangeWeights; finish: RangeWeights };
export const limpLine = (line: string) =>
  line === "limp" || line === "iso" || line === "limp-reraise";
type Positions = Pick<Scenario, "first" | "second" | "coldCaller">;
export type Preset = Positions & {
  table: TableFormat;
  line: GeneratedLine;
  sizes: StudioData["sizes"] & { five?: string };
  /** Empty entries inherit the explicitly heuristic starting points.
   * An entered empty string remains invalid until replaced or reset. */
  targets: Partial<Record<PresetSlot, string>>;
  shape: ReactionShape;
  slowplay: string;
  stagedSlowplay?: true;
  costs?: CostForm;
  /** Unmarked recipes retain the original price curves on replay. */
  feeResponse?: "ranked/1";
  /** Unmarked recipes from existing studies replay the original native functions. */
  curveMath?: "binary64/1";
  locks?: Partial<Record<DecisionNode, DecisionLocks>>;
  styles?: Partial<Record<DecisionNode, NodeStyle>>;
};
export type PresetResult = {
  /** Full preflop record. A /1 snapshot can only carry an unraked projection. */
  spot: Spot;
  costs?: CostReport;
  snapshot: RangeSnapshot;
  branches: Ranges;
  targets: Record<PresetSlot, number>;
  late: LateRanges;
  decisions: Partial<
    Record<DecisionNode, ReturnType<typeof automaticDecision>["method"]>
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
        : limpLine(line)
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
    open: line === "iso" || line === "limp-reraise" ? "4" : sb ? "3" : "2.5",
    three:
      line === "squeeze" || line === "limp-reraise"
        ? "12.5"
        : sb
          ? "9"
          : ip
            ? "7.5"
            : "10",
    ...(line === "5bp" && { five: ip ? "46" : "50" }),
    four: line === "squeeze" ? "28" : sb ? "20.7" : ip ? "17.25" : "24",
  };
  return {
    table,
    line,
    ...seats,
    sizes,
    targets: {},
    shape: "polar",
    slowplay: "5",
    stagedSlowplay: true,
    feeResponse: "ranked/1",
    curveMath: "binary64/1",
  };
}

export function presetContext(f: Preset): Omit<ProfileContext, "slot"> {
  const { table, first, second, sizes, coldCaller } = f;
  const numeric = f.curveMath ? {} : { legacyCurves: true };
  if (table === "hu") return { table, sizes, ...numeric };
  if (first === "BTN/SB" || second === "BTN/SB")
    throw Error("range-scenario-seats");
  return { table, sizes, coldCaller, pair: [first, second], ...numeric };
}

function deadMoney(f: Preset) {
  const context = {
    version: 1 as const,
    table: f.table,
    seats: [f.first, f.second] as [TableSeat, TableSeat],
    line: "manual" as const,
  };
  const flat = f.coldCaller
    ? centibb(f.sizes.open) - blindCbb(f.coldCaller)
    : 0;
  return { context, dead: foldedBlinds(context) * 100 + flat };
}

export function decisionContext(f: Preset, slot: DecisionNode): ProfileContext {
  const result = { ...presetContext(f), slot };
  const costs = charges(f.table, f.costs);
  const limp = f.line === "limp-reraise";
  if (!costs && slot !== "last" && !limp) return result;
  const { sizes } = f;
  const late = slot === "last";
  const open = slot === "call";
  const invested = open
    ? blindCbb(f.second)
    : late
      ? centibb(sizes.three)
      : limp
        ? 100
        : centibb(sizes.open);
  const callTo = centibb(
    late ? sizes.four : open || limp ? sizes.open : sizes.three,
  );
  const raiseSlot = late ? "five" : open ? "three" : "four";
  const raiseTo =
    Number(f.targets[raiseSlot] ?? 1) === 0
      ? undefined
      : centibb(
          late ? (sizes.five ?? "") : open || limp ? sizes.three : sizes.four,
        );
  const money = deadMoney(f);
  const dead = money.dead + (costs?.totalAnteCbb ?? 0);
  return {
    ...result,
    ...(open && costs && f.feeResponse && { feeResponse: f.feeResponse }),
    price: {
      invested,
      callTo,
      raiseTo,
      minimum: 2 * callTo - (open ? 100 : invested),
      stack: centibb(sizes.stack) - (costs?.anteCbb ?? 0),
      dead,
      feeCbb: checkdownFee(costs, 2 * callTo + dead),
      oop:
        preflopSeatRoles(money.context).oop ===
        (slot === "defend" ? f.first : f.second),
    },
  };
}
export const presetSlots: Record<GeneratedLine, PresetSlot[]> = {
  srp: ["open", "call", "three"],
  "3bp": ["open", "call", "three", "defend", "four"],
  "4bp": ["open", "call", "three", "defend", "four", "last"],
  "5bp": ["open", "call", "three", "defend", "four", "last", "five", "finish"],
  "limp-reraise": ["open", "three", "defend", "four", "last"],
  limp: ["open", "three"],
  iso: ["open", "three", "defend"],
  squeeze: ["open", "call", "three", "defend", "four"],
};

export function readPercent(value: string) {
  const n = decimalValue(value);
  if (n === undefined || n > 100) throw Error("profile-target-invalid");
  return n;
}

export function nodeStyle(f: Preset, slot: DecisionNode): NodeStyle {
  return (
    f.styles?.[slot] ?? { shape: f.shape, slowplay: f.stagedSlowplay && f.slowplay === "5"
      ? slowplayFor({slot}) : readPercent(f.slowplay) }
  );
}

export function presetTargets(f: Preset, defaultsOnly = false) {
  const matrix = defaultActionRates(presetContext(f));
  const fifth = Number(f.sizes.five) || 50;
  const fourth = Number(f.sizes.four) || 24;
  const t = {
    ...matrix,
    five: 18,
    finish: Math.min(65, Math.max(18, 45 - 9 * (fifth / fourth - 2))),
  };
  // These are editable hypotheses, not observations. Keep stack and price
  // boundaries distinct from a claim about play at unobserved depths.
  if (limpLine(f.line)) {
    t.open =
      f.table === "hu"
        ? 42
        : f.first === "SB"
          ? 35
          : Math.max(6, t.open * 0.45);
    t.three = f.second === "BB" ? 23 : 14;
    t.defend = 45;
    t.four = 12;
    t.last = 39;
  }
  if (f.line === "squeeze") {
    t.call *= 0.65;
    t.three *= 0.78;
    t.defend *= 0.9;
  }
  // A small, transparent price adjustment to editable starting points.
  // Only value dead money and rake if a flop is seen at this decision.
  // Do not let the eventual disposition alter the opener's estimate.
  const fees = charges(f.table, f.costs);
  if (fees) {
    const blinds = deadMoney({ ...f, coldCaller: undefined }).dead;
    const adjust = (slot: PresetSlot, price: string, dead = blinds) => {
      if (!presetSlots[f.line].includes(slot)) return;
      if (Number(f.targets[slot] ?? 1) === 0 && !defaultsOnly) return;
      const base = 2 * centibb(price) + dead;
      const gross = base + fees.totalAnteCbb;
      const net = gross - checkdownFee(fees, gross);
      const factor = Math.max(0.75, Math.min(1.25, Math.sqrt(net / base)));
      t[slot] = Math.min(100, t[slot] * factor);
    };
    const { open, three, four, five } = f.sizes;
    const limp = limpLine(f.line);
    adjust("open", limp ? "1" : open);
    adjust("call", open, deadMoney(f).dead);
    adjust("three", limp ? open : three, deadMoney(f).dead);
    adjust("defend", limp ? open : three, deadMoney(f).dead);
    adjust("four", limp ? three : four, deadMoney(f).dead);
    adjust("last", limp ? three : four);
    adjust("five", five ?? "");
    adjust("finish", five ?? "");
  }
  for (const slot of presetSlots[f.line]) {
    const user = defaultsOnly ? undefined : f.targets[slot];
    t[slot] =
      user === undefined ? Math.round(t[slot] * 1e4) / 1e4 : readPercent(user);
  }
  if (f.line === "limp") t.call = 100 - t.three;
  if (f.line === "iso" || f.line === "limp-reraise") t.call = 0;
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
    threeToCbb: ["3bp", "4bp", "5bp", "squeeze", "limp-reraise"].includes(line)
      ? centibb(sizes.three)
      : 0,
    fourToCbb: line === "4bp" || line === "5bp" ? centibb(sizes.four) : 0,
    fiveToCbb: line === "5bp" ? centibb(sizes.five ?? "") : undefined,
  });
}

// Alternatives used to select a range must also be legal even when the
// actual hand was a call. A zero-frequency alternative requires no price.
function alternative(raw: string, minimum: number, stack: number) {
  const price = centibb(raw);
  if (price < minimum) throw Error("range-scenario-min-raise");
  if (price >= stack) throw Error("range-scenario-all-in");
}

export function selectedBranches(
  line: GeneratedLine,
): [PresetSlot, PresetSlot] {
  switch (line) {
    case "srp":
    case "limp":
      return ["open", "call"];
    case "limp-reraise":
    case "4bp":
      return ["four", "last"];
    case "5bp":
      return ["finish", "five"];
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
  late: LateRanges = { five: {}, finish: {} },
) {
  const r = validateRanges(ranges);
  const [a, b] = selectedBranches(line);
  validateWeights(late.five);
  validateWeights(late.finish);
  for (const [c, x] of Object.entries(late.five))
    if (x + (r.last[c] ?? 0) > (r.three[c] ?? 0))
      throw Error("profile-mass-invariant");
  for (const [c, x] of Object.entries(late.finish))
    if (x > (r.four[c] ?? 0)) throw Error("profile-mass-invariant");
  const w = { ...r, ...late };
  const [oop, ip] = spot.seats.oop === first ? [w[a], w[b]] : [w[b], w[a]];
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
  return { snapshot, branches: r, late };
}

/** Both final ranges are cumulative and independent by seat. Neither the
 * opponent's action nor a folded cold caller is multiplied into own reach. */
export function generatePreset(f: Preset): PresetResult {
  const { spot, costs } = addCosts(publicSpot(f), charges(f.table, f.costs));
  const t = presetTargets(f);
  const stack = centibb(f.sizes.stack) - (costs?.anteCbb ?? 0);
  const { line, first, sizes } = f;
  const late: LateRanges = { five: {}, finish: {} };
  const base = presetContext(f);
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
      terminalSeed: f.stagedSlowplay,
      context: { ...base, slot },
      capacity: parent,
      parentMass: weightedCombos(parent),
      basis: "parent",
      percent: t[slot],
    }).weights;
  }
  function pair(
    slot: DecisionNode,
    raise: "three" | "four" | "five",
    parent: RangeWeights,
  ) {
    const style = nodeStyle(f, slot);
    const split = automaticDecision(
      parent,
      decisionContext(f, slot),
      {
        call: { shape: "condensed", basis: "parent", percent: t[slot] },
        raise: { shape: style.shape, basis: "parent", percent: t[raise] },
      },
      { premiumSlowplay: style.slowplay, generator: style.generator },
      f.locks?.[slot],
    );
    r[slot] = split.call;
    if (raise === "five") late.five = split.raise;
    else r[raise] = split.raise;
    decisions[slot] = split.method;
  }
  if (limpLine(line)) {
    if (t.three > 0) alternative(sizes.open, 200, stack);
    r.open = single("open", deck, "condensed");
    r.three = single("three", deck, f.shape);
    if (line === "limp") {
      // The big blind can check for free. There is no fold share.
      r.call = capacity(r, "call");
    } else if (line === "limp-reraise") {
      pair("defend", "four", capacity(r, "defend", true));
      r.last = single("last", r.three, "condensed");
    } else r.defend = single("defend", r.open, "condensed");
  } else {
    const open = centibb(sizes.open);
    if (t.three > 0) alternative(sizes.three, 2 * open - 100, stack);
    r.open = single("open", deck, "linear");
    pair("call", "three", deck);
    if (line !== "srp") {
      if (t.four > 0)
        alternative(sizes.four, 2 * centibb(sizes.three) - open, stack);
      // Match the editor's canonical physical order, including for summation.
      pair("defend", "four", capacity(r, "defend", true));
      if (line === "4bp") r.last = single("last", r.three, "condensed");
      if (line === "5bp") {
        pair("last", "five", capacity(r, "last", true));
        late.finish = priceResponse(
          r.four,
          {
            invested: centibb(sizes.four),
            callTo: centibb(sizes.five ?? ""),
            stack,
            dead: deadMoney(f).dead + (costs?.totalAnteCbb ?? 0),
            feeCbb: checkdownFee(
              costs,
              2 * centibb(sizes.five ?? "") +
                deadMoney(f).dead +
                (costs?.totalAnteCbb ?? 0),
            ),
            oop: spot.seats.oop === first,
          },
          {
            call: { shape: "condensed", basis: "parent", percent: t.finish },
            raise: { shape: "linear", basis: "parent", percent: 0 },
          },
          {},
        ).call;
      }
    }
  }
  if (
    [...Object.keys(f.locks ?? {}), ...Object.keys(f.styles ?? {})].some(
      (k) => !Object.hasOwn(decisions, k),
    )
  )
    throw Error("range-lock-node");
  const method = Object.values(decisions).includes(generatorVersion)
    ? generatorVersion
    : line === "5bp" || line === "limp-reraise"
      ? "response-price/1"
      : (Object.values(decisions).find(
          (m) => m !== "direct" && m !== "profile",
        ) ?? "profile");
  const names: Record<PresetSlot, string> = {
    open: limpLine(line) ? "limp" : "open",
    call: "call",
    three: limpLine(line) ? "iso" : "3b",
    defend: "defend",
    four: line === "limp-reraise" ? "lr" : "4b",
    last: line === "limp-reraise" ? "vsLR" : "vs4b",
    five: "5b",
    finish: "vs5b",
  };
  // A positive frequency must not be described as a pure action at
  // either endpoint. Keep the short labels used by existing snapshots.
  function labelRate(n: number, digits: number) {
    const rounded = Number(n.toFixed(digits));
    return rounded !== n && (rounded === 0 || rounded === 100)
      ? displayMass(n, true)
      : String(rounded);
  }
  const rates = presetSlots[line]
    .map((k) => names[k] + " " + labelRate(t[k], 4))
    .join(" ");
  const styleLabel = Object.keys(f.styles ?? {}).length || (f.stagedSlowplay && Object.keys(decisions).length)
    ? Object.keys(decisions)
        .map((key) => {
          const s = nodeStyle(f, key as DecisionNode);
          return (
            key +
            " " +
            (s.generator?.style ?? s.shape) +
            " " +
            displayMass(s.slowplay, true)
          );
        })
        .join(", ")
    : f.shape;
  const label = [
    method,
    styleLabel,
    ...(styleLabel !== f.shape || line === "iso" || line === "limp"
      ? []
      : ["min " + labelRate(readPercent(f.slowplay), 3)]),
    rates,
  ].join(" · ");
  const result = materialize(
    costs
      ? { ...spot, line: "custom", history: [], startStackCbb: null }
      : spot,
    first,
    line,
    r,
    {
      kind: "heuristic",
      label: costs
        ? projectionLabel(spot, costs)
        : label.length <= 120
          ? label
          : [
              method,
              styleLabel === f.shape ? f.shape : "custom mix",
              "heuristic · " +
                line +
                " · " +
                presetSlots[line].length +
                " targets",
            ].join(" · "),
    },
    late,
  );
  return { ...result, spot, costs, decisions, targets: t };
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
