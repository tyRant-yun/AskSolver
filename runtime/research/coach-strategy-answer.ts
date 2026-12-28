import { z } from "zod";
import type { askAgent } from "../../contracts/research-agent.ts";
import { specifiedTarget } from "./action-coach-coverage.ts";
import type { ValuePolicy } from "./coach-value-policy.ts";
import { evidenceIdentity, sameImmutable } from "./turn-recovery.ts";

type Question = z.infer<typeof askAgent>;
const comboKey = (c?: string) => c?.match(/../g)?.sort().join("");
const row = z.object({
  combo: z.string(),
  blocked: z.boolean().optional(),
  jointMass: z.number(),
  strategy: z.number().min(0).max(1).array().nullish(),
  ev: z.number().nullish(),
  eq: z.number().nullish(),
});
const node = z.object({
  absoluteReach: z.number(),
  frequencies: z.number().min(0).max(1).array().nullish(),
});
const view = z.object({
  node,
  facts: z.object({ combo: row.optional() }).optional(),
});
const label = (a: string, en: boolean) => {
  const [action, to] = a.split("-to:");
  const name = en
    ? action
    : ((
        {
          check: "过牌",
          call: "跟注",
          fold: "弃牌",
          bet: "下注",
          raise: "加注",
        } as Record<string, string>
      )[action] ?? action);
  return to === undefined
    ? name
    : name + (en ? " to " : "到 ") + Number(to) / 100 + " bb";
};
// For an explicit output constraint the host formats only fields it has
// checked. This also gives a useful answer if optional evidence was missing.
export function visibleStrategy(
  q: Question,
  current: unknown,
  policy: ValuePolicy,
  extra?: unknown,
  verifiedEquity?: number,
  includeRange = false,
) {
  const id = evidenceIdentity(current),
    v = view.safeParse(current);
  if (
    !id ||
    !v.success ||
    !q.focus ||
    id.seat !== q.focus.seat ||
    id.seat !== id.actor ||
    v.data.node.absoluteReach <= 0 ||
    !id.actions.length
  )
    return;
  const target = specifiedTarget(q);
  if (target?.kind === "hand" || (!target && q.focus.hand && !q.focus.combo))
    return;
  const selected = target?.kind === "combo" ? target.combo : q.focus.combo;
  const en = q.uiLocale === "en";
  const candidate = evidenceIdentity(extra);
  const other =
    candidate && sameImmutable(id, candidate)
      ? row.safeParse(extra).data
      : undefined;
  const hand = selected
    ? other && comboKey(other.combo) === comboKey(selected)
      ? other
      : v.data.facts?.combo
    : undefined;
  if (
    selected &&
    (!hand ||
      comboKey(selected) !== comboKey(hand.combo) ||
      hand.blocked ||
      !(hand.jointMass > 0))
  )
    return;
  const freq = hand ? hand.strategy : v.data.node.frequencies;
  if (
    !freq ||
    freq.length !== id.actions.length ||
    Math.abs(freq.reduce((a, b) => a + b, 0) - 1) > 0.0001
  )
    return;
  const pct = (n: number) => Number((n * 100).toFixed(4)) + "%";
  const fields = id.actions.map((a, j) => label(a, en) + " " + pct(freq[j]));
  if (policy.eq.show && verifiedEquity != null)
    fields.push("EQ " + pct(verifiedEquity));
  if (policy.ev.show && policy.ev.eager && hand?.ev != null)
    fields.push("EV " + Number(hand.ev.toFixed(6)) + " bb");
  const range = v.data.node.frequencies;
  if (includeRange && hand && range?.length === id.actions.length &&
      Math.abs(range.reduce((a,b)=>a+b,0)-1) <= 0.0001)
    fields.push(en ? "Range" : "整体范围", ...id.actions.map((a,j) => label(a,en) + " " + pct(range[j])));
  return [
    id.seat ? "IP" : "OOP",
    hand?.combo ?? (en ? "Range" : "整体范围"),
    id.board.join(" "),
    ...fields,
  ].join(" · ");
}
