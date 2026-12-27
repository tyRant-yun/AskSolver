import { z } from "zod";

export const tableSeats = {
  hu: ["BTN/SB", "BB"],
  "6max": ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
  "9max": ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
} as const;
export type TableFormat = keyof typeof tableSeats;
export type TableSeat = (typeof tableSeats)[TableFormat][number];

export const seatSchema = z.enum(["BTN/SB", ...tableSeats["9max"]]);
export const tableSchema = z.enum(["hu", "6max", "9max"]);
const contextSchema = z
  .strictObject({
    version: z.literal(1),
    table: tableSchema,
    seats: z.tuple([seatSchema, seatSchema]),
    line: z.enum([
      "manual",
      "open-call",
      "open-3bet-call",
      "open-3bet-4bet-call",
      "open-3bet-4bet-5bet-call",
      "limp-raise-reraise-call",
      "limp-check",
      "limp-raise-call",
      "squeeze-call",
    ]),
  })
  .refine(({ table, seats: [a, b], line }) => {
    const list: readonly TableSeat[] = tableSeats[table];
    return (
      a !== b &&
      list.includes(a) &&
      list.includes(b) &&
      (line !== "limp-check" || a === "BB" || b === "BB") &&
      (line !== "squeeze-call" ||
        Math.abs(list.indexOf(a) - list.indexOf(b)) > 1)
    );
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
      : ["SB", "BB", ...preflop.slice(0, -2)];
  const [a, b] = context.seats;
  const [oop, ip] = postflop.indexOf(a) < postflop.indexOf(b) ? [a, b] : [b, a];
  const [first, second] =
    preflop.indexOf(a) < preflop.indexOf(b) ? [a, b] : [b, a];
  const isLimp =
    context.line === "limp-check" ||
    context.line === "limp-raise-call" ||
    context.line === "limp-raise-reraise-call";
  const opener = context.line === "manual" || isLimp ? null : first;
  const secondRaises =
    context.line === "open-3bet-call" ||
    context.line === "open-3bet-4bet-5bet-call" ||
    context.line === "squeeze-call" ||
    context.line === "limp-raise-call";
  const aggressor = secondRaises
    ? second
    : context.line === "limp-raise-reraise-call"
      ? first
      : opener;
  return {
    oop,
    ip,
    opener,
    aggressor,
    caller: !aggressor ? null : secondRaises ? first : second,
  };
}

export function scenarioLabel(
  context: PreflopTableContext,
  locale: "en" | "zh-CN" = "zh-CN",
) {
  const { opener, aggressor, caller } = preflopSeatRoles(context);
  if (
    context.line === "limp-check" ||
    context.line === "limp-raise-call" ||
    context.line === "limp-raise-reraise-call"
  ) {
    const order: readonly TableSeat[] = tableSeats[context.table];
    const [a, b] = [...context.seats].sort(
      (x, y) => order.indexOf(x) - order.indexOf(y),
    );
    if (context.line === "limp-raise-reraise-call")
      return locale === "en"
        ? `${a} limps → ${b} isolates → ${a} raises → ${b} calls`
        : `${a} 平跟 → ${b} 隔离加注 → ${a} 再加注 → ${b} 跟注`;
    if (context.line === "limp-check")
      return locale === "en" ? a + " limps → BB checks" : a + " 平跟 → BB 过牌";
    return locale === "en"
      ? a + " limps → " + b + " isolates → " + a + " calls"
      : a + " 平跟 → " + b + " 隔离加注 → " + a + " 跟注";
  }
  if (context.line === "squeeze-call")
    return locale === "en"
      ? opener +
          " opens → flat → " +
          aggressor +
          " squeezes → " +
          opener +
          " calls"
      : opener +
          " 开池 → 冷跟 → " +
          aggressor +
          " 挤压加注 → " +
          opener +
          " 跟注";
  if (context.line === "open-3bet-4bet-5bet-call")
    return locale === "en"
      ? `${opener} opens → ${aggressor} 3-bets → ${opener} 4-bets → ${aggressor} 5-bets → ${opener} calls`
      : `${opener} 开池 → ${aggressor} 3-bet → ${opener} 4-bet → ${aggressor} 5-bet → ${opener} 跟注`;
  if (!opener) return locale === "en" ? "Custom" : "自定义";
  if (locale === "en") {
    if (context.line === "open-call")
      return `${opener} opens → ${caller} calls`;
    if (context.line === "open-3bet-4bet-call")
      return `${opener} opens → ${caller} 3-bets → ${opener} 4-bets → ${caller} calls`;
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
