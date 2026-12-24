import { z } from "zod";

export const tableSeats = {
  hu: ["BTN/SB", "BB"],
  "6max": ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
} as const;
export type TableFormat = keyof typeof tableSeats;
export type TableSeat = (typeof tableSeats)[TableFormat][number];

const allSeats = z.enum(["BTN/SB", "UTG", "HJ", "CO", "BTN", "SB", "BB"]);
const contextSchema = z
  .strictObject({
    version: z.literal(1),
    table: z.enum(["hu", "6max"]),
    seats: z.tuple([allSeats, allSeats]),
    line: z.enum([
      "manual",
      "open-call",
      "open-3bet-call",
      "open-3bet-4bet-call",
    ]),
  })
  .refine(({ table, seats: [a, b] }) => {
    const list: readonly TableSeat[] = tableSeats[table];
    return a !== b && list.includes(a) && list.includes(b);
  });

export type PreflopTableContext = z.infer<typeof contextSchema>;

export function makePreflopContext(table: TableFormat): PreflopTableContext {
  return {
    version: 1,
    table,
    seats: table === "hu" ? ["BTN/SB", "BB"] : ["BTN", "BB"],
    line: "manual",
  };
}

export function readPreflopTableContext(text: string | undefined) {
  if (!text) return undefined;
  try {
    const parsed = contextSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function preflopSeatRoles(context: PreflopTableContext) {
  // Lists are independent: the button's preflop order does not determine
  // who acts first postflop, and betting initiative does not move either seat.
  const preflop: readonly TableSeat[] = tableSeats[context.table];
  const postflop: readonly TableSeat[] =
    context.table === "hu"
      ? ["BB", "BTN/SB"]
      : ["SB", "BB", "UTG", "HJ", "CO", "BTN"];
  const [a, b] = context.seats;
  const [oop, ip] = postflop.indexOf(a) < postflop.indexOf(b) ? [a, b] : [b, a];
  const [first, second] =
    preflop.indexOf(a) < preflop.indexOf(b) ? [a, b] : [b, a];
  const opener = context.line === "manual" ? null : first;
  const aggressor = context.line === "open-3bet-call" ? second : opener;
  return {
    oop,
    ip,
    opener,
    aggressor,
    caller:
      context.line === "manual"
        ? null
        : context.line === "open-3bet-call"
          ? first
          : second,
  };
}

export function scenarioLabel(context: PreflopTableContext, locale: "en" | "zh-CN" = "zh-CN") {
  const { opener, aggressor, caller } = preflopSeatRoles(context);
  if (!opener) return locale === "en" ? "Custom" : "自定义";
  if (locale === "en") {
    if (context.line === "open-call") return `${opener} opens → ${caller} calls`;
    if (context.line === "open-3bet-4bet-call") return `${opener} opens → ${caller} 3-bets → ${opener} 4-bets → ${caller} calls`;
    return `${opener} opens → ${aggressor} 3-bets → ${caller} calls`;
  }
  if (context.line === "open-call") return `${opener} 开池 → ${caller} 跟注`;
  if (context.line === "open-3bet-4bet-call")
    return `${opener} 开池 → ${caller} 3-bet → ${opener} 4-bet → ${caller} 跟注`;
  return `${opener} 开池 → ${aggressor} 3-bet → ${caller} 跟注`;
}

export function foldedBlinds({ table, seats }: PreflopTableContext) {
  if (table === "hu") return 0;
  return (seats.includes("SB") ? 0 : 0.5) + (seats.includes("BB") ? 0 : 1);
}
