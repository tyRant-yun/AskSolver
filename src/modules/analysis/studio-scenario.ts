import { z } from "zod";
import {
  preflopSeatRoles,
  seatSchema,
  tableSeats,
  type PreflopTableContext,
  type TableFormat,
  type TableSeat,
} from "./preflop-table-context.ts";

export const lineSchema = z.enum([
  "srp",
  "3bp",
  "4bp",
  "limp",
  "iso",
  "squeeze",
  "custom",
]);
export type LineKind = z.infer<typeof lineSchema>;
export const actionSchema = z.strictObject({
  seat: seatSchema,
  action: z.enum(["fold", "check", "call", "raise"]),
  // Total committed by this seat after the action, including posted blinds.
  toCbb: z.int().nonnegative().max(1_000_000),
});
export type StudioAction = z.infer<typeof actionSchema>;

export type Scenario = {
  table: TableFormat;
  line: Exclude<LineKind, "custom">;
  first: TableSeat;
  second: TableSeat;
  coldCaller?: TableSeat;
  startStackCbb: number;
  openToCbb: number;
  threeToCbb: number;
  fourToCbb: number;
};
export type Spot = {
  table: TableFormat;
  line: LineKind;
  seats: { oop: TableSeat; ip: TableSeat };
  history: StudioAction[];
  startStackCbb: number | null;
  potCbb: number;
  stackCbb: number;
};

const contextLine: Record<LineKind, PreflopTableContext["line"]> = {
  srp: "open-call",
  "3bp": "open-3bet-call",
  "4bp": "open-3bet-4bet-call",
  limp: "limp-check",
  iso: "limp-raise-call",
  squeeze: "squeeze-call",
  custom: "manual",
};

export function spotTableContext(
  spot: Pick<Spot, "table" | "line" | "seats">,
): PreflopTableContext {
  const {
    table,
    line,
    seats: { oop, ip },
  } = spot;
  const order: readonly TableSeat[] = tableSeats[table];
  if (!order || !order.includes(oop) || !order.includes(ip) || oop === ip)
    throw Error("range-scenario-seats");
  return {
    version: 1,
    table,
    seats: order.indexOf(oop) < order.indexOf(ip) ? [oop, ip] : [ip, oop],
    line: contextLine[line],
  };
}

export function blindCbb(seat: TableSeat) {
  return seat === "BB" ? 100 : seat === "SB" || seat === "BTN/SB" ? 50 : 0;
}

// Only supported, fully closed heads-up paths. A cold caller in a squeeze
// contributes the initial flat and folds after the opener calls. No ante,
// unmatched chips, multiway flop or all-in is representable in this contract.
export function buildScenario(s: Scenario): Spot {
  const {
    table,
    line,
    first,
    second,
    coldCaller,
    startStackCbb,
    openToCbb,
    threeToCbb,
    fourToCbb,
  } = s;
  const order: readonly TableSeat[] = tableSeats[table];
  if (
    !order ||
    !order.includes(first) ||
    order.indexOf(first) >= order.indexOf(second)
  )
    throw Error("range-scenario-seats");
  if (line === "limp" && second !== "BB") throw Error("range-scenario-limp");
  if (
    line === "squeeze"
      ? !coldCaller ||
        order.indexOf(coldCaller) <= order.indexOf(first) ||
        order.indexOf(coldCaller) >= order.indexOf(second)
      : coldCaller !== undefined
  )
    throw Error("range-scenario-squeeze");
  if (
    !Number.isInteger(startStackCbb) ||
    startStackCbb <= 100 ||
    startStackCbb > 1_000_000
  )
    throw Error("range-scenario-stack");
  const history: StudioAction[] = [];
  const paid = new Map(order.map((seat) => [seat, blindCbb(seat)]));
  let price = 100,
    increment = 100;
  function act(seat: TableSeat, action: StudioAction["action"], toCbb: number) {
    if (action === "raise") {
      if (!Number.isInteger(toCbb) || toCbb < price + increment)
        throw Error("range-scenario-min-raise");
      if (toCbb >= startStackCbb) throw Error("range-scenario-all-in");
      increment = toCbb - price;
      price = toCbb;
    }
    paid.set(seat, toCbb);
    history.push({ seat, action, toCbb });
  }
  for (const seat of order) {
    if (seat === first) {
      if (line === "limp" || line === "iso") act(seat, "call", 100);
      else act(seat, "raise", openToCbb);
    } else if (seat === coldCaller) act(seat, "call", price);
    else if (seat === second) {
      if (line === "limp") act(seat, "check", price);
      else if (line === "srp") act(seat, "call", price);
      else act(seat, "raise", line === "iso" ? openToCbb : threeToCbb);
    } else act(seat, "fold", blindCbb(seat));
  }
  if (line === "4bp") {
    act(first, "raise", fourToCbb);
    act(second, "call", price);
  } else if (line !== "srp" && line !== "limp") {
    act(first, "call", price);
    if (coldCaller) act(coldCaller, "fold", openToCbb);
  }
  const potCbb = Array.from(paid.values()).reduce((sum, x) => sum + x, 0);
  if (potCbb > 1_000_000) throw Error("range-scenario-pot");
  const { oop, ip } = preflopSeatRoles({
    version: 1,
    table,
    seats: [first, second],
    line: contextLine[line],
  });
  return {
    table,
    line,
    history,
    seats: { oop, ip },
    startStackCbb,
    potCbb,
    stackCbb: startStackCbb - price,
  };
}

/** Reconstruct from positions and declared raise-to amounts. Matching just
 * the final pot cannot catch out-of-turn play, missing folds or an extra flat. */
export function verifySpot(spot: Spot) {
  const { table, line, history, startStackCbb, seats } = spot;
  const context = spotTableContext(spot);
  const { oop, ip } = preflopSeatRoles(context);
  if (oop !== seats.oop || ip !== seats.ip) throw Error("range-scenario-seats");
  if (line === "custom") {
    if (startStackCbb !== null || history.length)
      throw Error("range-scenario-history");
    return;
  }
  if (startStackCbb === null) throw Error("range-scenario-stack");
  const [first, second] = context.seats;
  const raises = history
    .filter((a) => a.action === "raise")
    .map((a) => a.toCbb);
  const coldCaller =
    line === "squeeze"
      ? history.find((a) => a.action === "call")?.seat
      : undefined;
  const expected = buildScenario({
    table,
    line,
    first,
    second,
    coldCaller,
    startStackCbb,
    openToCbb: raises[0],
    threeToCbb: raises[1],
    fourToCbb: raises[2],
  });
  if (
    expected.potCbb !== spot.potCbb ||
    expected.stackCbb !== spot.stackCbb ||
    expected.history.length !== history.length ||
    expected.history.some((a, i) => {
      const b = history[i];
      return a.seat !== b.seat || a.action !== b.action || a.toCbb !== b.toCbb;
    })
  )
    throw Error("range-scenario-history");
}
