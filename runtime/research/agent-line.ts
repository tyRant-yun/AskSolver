import { z } from "zod";
import { operations, type ResearchReply } from "../../contracts/research.ts";

const deal = /^[2-9TJQKA][cdhs]$/;
const step = z
  .string()
  .regex(
    /^(?:[2-9TJQKA][cdhs]|(?:OOP|IP):(?:check|call|fold|(?:bet|raise)-to:[1-9][0-9]*))$/,
  );
export const displayInput = operations["view.show"].extend({
  path: z
    .array(step)
    .max(24)
    .describe(
      "用带行动席的动作名和发出的实体牌，不用数字序号。如 OOP:check, IP:bet-to:400, OOP:call, Tc。下注到额单位 cbb。",
    ),
});
const menu = z.object({
  actor: z.union([z.literal(0), z.literal(1)]).nullable(),
  kind: z.string(),
  actions: z.string().array(),
});
type NodeInput = z.infer<(typeof operations)["node.inspect"]>;
type Visit = (q: NodeInput) => Promise<ResearchReply>;

// Only an opening bet has amount-to equal to the pot. The caller still
// matches the exact option on the live actor's menu, never a nearby size.
export function namedPotBet(step: string, potBb: unknown) {
  if (step !== "IP:bet-pot" || typeof potBb !== "number") return step;
  const amount = potBb * 100;
  const cbb = Math.round(amount);
  return cbb > 0 && Number.isSafeInteger(cbb) && Math.abs(cbb - amount) < 1e-7
    ? "IP:bet-to:" + cbb : step;
}

// Named actions are for the model only. Translate against each actual menu,
// never assume that the same index has the same meaning on another line.
export async function resolveLine(
  studyId: string,
  steps: (number | string)[],
  visit: Visit,
  start: NodeInput["path"] = [],
) {
  const path: NodeInput["path"] = [...start],
    line: string[] = [];
  for (const step of steps) {
    const parent = await visit({ studyId, path: [...path] });
    if (!parent.ok) return parent;
    const parsed = menu.safeParse(parent.data);
    if (!parsed.success)
      return {
        ok: false as const,
        code: "EVIDENCE_MISMATCH",
        message: "无法核实行动菜单。",
      };
    const { actor, kind, actions } = parsed.data;
    const options = actions.map((a) => (actor === 0 ? "OOP:" : "IP:") + a);
    if (typeof step === "string" && deal.test(step) && kind === "chance") {
      line.push(step);
      path.push(step);
      continue;
    }
    const index = typeof step === "number" ? step :
      options.indexOf(namedPotBet(step, (parent.data as {potBb?: unknown}).potBb));
    if (
      actor === null ||
      !options[index] ||
      options.indexOf(options[index]) !== options.lastIndexOf(options[index])
    )
      return {
        ok: false as const,
        code: "INVALID_PATH",
        message:
          "已确认 " +
          JSON.stringify(line) +
          "，下一步应为 " +
          (kind === "chance" ? "实体牌" : options.join(", ") || "终局"),
      };
    line.push(options[index]);
    path.push(index);
  }
  return { ok: true as const, path, line };
}

// Replace positional player arrays in model input. A seat EV is not a
// range EV conditional on taking one particular action.
export function labelEvidence(raw: unknown) {
  return JSON.parse(
    JSON.stringify(raw, (_, v: unknown) => {
      if (!v || typeof v !== "object" || Array.isArray(v)) return v;
      const row: Record<string, unknown> = { ...v };
      for (const key of ["ev", "eq", "eqr"]) {
        const value = row[key];
        if (Array.isArray(value) && value.length === 2) {
          row[key + "BySeat"] = { OOP: value[0], IP: value[1] };
          delete row[key];
        }
      }
      if (Array.isArray(row.actions) && Array.isArray(row.frequencies)) {
        const frequencies = row.frequencies;
        row.rangeByAction = row.actions.map((action, index) => ({
          index,
          action,
          frequency: frequencies[index],
        }));
      }
      return row;
    }),
  ) as unknown;
}
