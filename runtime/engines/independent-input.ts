import { createHash } from "node:crypto";
import { hash } from "../store.ts";
import { independentTurnInputSchema } from "../../contracts/solver/independent-turn-review.ts";

const unavailable = (reason: string): never => {
  throw Error("INDEPENDENT_INPUT_UNSUPPORTED: " + reason);
};
const digits = (value: number): string => String(value);
const digest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const rankIndex = (card: string): number =>
  "23456789TJQKA".indexOf(card[0]) * 4 + "cdhs".indexOf(card[1]);

function fractions(input: string, pot: number, kind: "opening" | "raise"): string {
  if (input === "") return "-";
  const bps = input.split(",").map((item) => {
    const match = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?%$/.exec(item.trim());
    if (match === null)
      return unavailable(
        "only exact pot-fraction " + kind + " sizes are represented",
      );
    return 100 * Number(match[1]) + Number((match[2] ?? "").padEnd(2, "0"));
  });
  if (
    bps.length > 8 ||
    bps.some(
      (n, i) =>
        !Number.isSafeInteger(n) ||
        n < 1 ||
        n > 100_000 ||
        (kind === "opening" && pot * n < 5_000) ||
        (i > 0 && n <= bps[i - 1]),
    )
  )
    return unavailable(
      kind + " sizes are duplicate, unsorted, out of range, or below one chip",
    );
  return bps.join(",");
}

/** Exact size grammar, preserving the pre-existing percent-only argument bytes. */
function raiseMenu(input:string, pot:number, cap:number):string {
  if(!/[@xaij]/i.test(input)) return fractions(input,pot,"raise");
  const tokens=input.split(",").map(raw=>{
    const token=raw.trim().toLowerCase();
    const match=/^(?:@([1-4]):)?(.+)$/.exec(token);
    if(!match) return unavailable("invalid raise size");
    const [,depth,sizing]=match;
    if(depth!==undefined && Number(depth)>cap) return unavailable("raise depth exceeds configured cap");
    const prefix=depth?"@"+depth+":":"";
    if(sizing==="jam" || sizing==="all-in") return prefix+"jam";
    const multiple=/^(0|[1-9]\d*)(?:\.(\d{1,4}))?x$/.exec(sizing);
    if(multiple){
      const scaled=10_000*Number(multiple[1])+Number((multiple[2]??"").padEnd(4,"0"));
      if(!Number.isSafeInteger(scaled) || scaled<=10_000 || scaled>100_000)
        return unavailable("raise-to multiple must be over 1x and at most 10x");
      return prefix+scaled+"x";
    }
    return prefix+fractions(sizing,pot,"raise");
  });
  if(tokens.length>8 || new Set(tokens).size!==tokens.length)
    return unavailable("too many or duplicate raise sizes");
  return tokens.join(",");
}

/** Plan only. The schema-8 attempt adapter enforces native memory; there is no automatic fallback. */
export function planIndependentProductJob(
  raw: unknown,
  identity: { jobId: string; attempt: number },
) {
  const parsed = independentTurnInputSchema.safeParse(raw);
  if (!parsed.success)
    return unavailable("only strict no-lock schema-8 input is supported");
  const input = parsed.data;
  const { board, pot, stack, limits, streetMenus, ranges, independentRaiseCaps } = input;
  const { jobId, attempt } = identity;
  if (
    !/^[A-Za-z0-9_-]{1,80}$/.test(jobId) ||
    !Number.isSafeInteger(attempt) ||
    attempt < 1 ||
    attempt > 10_000
  )
    return unavailable("invalid job identity");
  if (new Set(board).size !== board.length)
    return unavailable("requires distinct public cards");
  const street = board.length === 3 ? "flop" : board.length === 4 ? "turn" : "river";
  if (
    limits.maxSeconds > 120 ||
    limits.maxIterations > (street === "flop" ? 4_000 : 20_000)
  )
    return unavailable("requested limits exceed bounded engine limits");
  const names =
    street === "flop"
      ? (["flop", "turn", "river"] as const)
      : street === "turn" ? (["turn", "river"] as const) : (["river"] as const);
  if (
    street === "turn" &&
    streetMenus.flop.some((x) => x.bet !== "" || x.raise !== "")
  )
    return unavailable("a turn-start request may not carry unused flop menus");
  if (street==="river" && [streetMenus.flop,streetMenus.turn].flat().some(x=>x.bet!=="" || x.raise!==""))
    return unavailable("a river-start request may not carry unused flop or turn menus");
  if (independentRaiseCaps && (Object.keys(independentRaiseCaps).length===0 ||
      Object.keys(independentRaiseCaps).some(cap=>!names.some(active=>active===cap))))
    return unavailable("independent raise caps must belong to supported, active streets");
  const menus = names.map((name) => {
    const [oop, ip] = streetMenus[name];
    const hasRaises = oop.raise !== "" || ip.raise !== "";
    const cap = independentRaiseCaps?.[name];
    if (hasRaises !== (cap !== undefined))
      return unavailable(name + " raise menus need both a raise cap and at least one raise size, or neither");
    return [
      String(cap ?? 0),
      fractions(oop.bet, pot, "opening"),
      fractions(ip.bet, pot, "opening"),
      raiseMenu(oop.raise, pot, cap??0),
      raiseMenu(ip.raise, pot, cap??0),
    ].join("/");
  });
  const serialized = ranges.map((row) => {
    const map = new Map<string, number>();
    for (const [hand, weight] of Object.entries(row)) {
      const c = [hand.slice(0, 2), hand.slice(2, 4)].sort(
        (a, b) => rankIndex(a) - rankIndex(b),
      );
      const key = c.join("");
      if (c[0] === c[1] || c.some((x) => board.includes(x)) || map.has(key))
        return unavailable("invalid, duplicate or board-blocked private cards");
      map.set(key, weight);
    }
    const live = [...map]
      .filter(([, weight]) => weight > 0)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    if (live.length === 0)
      return unavailable("each seat needs a positive range");
    const text = live.map(([hand, w]) => hand + ":" + digits(w)).join(",");
    if (text.length > 24 * 1024)
      return unavailable("range exceeds framed native input");
    return text;
  });
  const args = [
    board.join(","),
    digits(pot),
    digits(stack),
    "1",
    ...serialized,
    ...menus,
    digits(limits.maxIterations),
    digits(limits.targetExploitability),
  ];
  return {
    sourceInputHash: hash(input),
    legacySourceInputHash: digest(input),
    caseId: input.caseId,
    requiredMemoryBytes: limits.maxMemoryBytes,
    timeoutMs: limits.maxSeconds * 1_000,
    job: { jobId, attempt, street, args, specHash: digest([street, args]) },
  };
}
