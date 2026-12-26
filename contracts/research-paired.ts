import { z } from "zod";

export const pairedVersion = "node-lock/2";
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const seat = z.union([z.literal(0), z.literal(1)]);
export const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
export const hand = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
export const path = z.array(z.union([z.number().int().min(0).max(255), card])).max(24);
export const action = z.string().max(32).regex(/^(?:check|call|fold|(?:bet|raise)-to:[1-9]\d*)$/);
const menu = z.array(action).min(2).max(256);
const rows = z.record(hand, z.record(action, z.number().min(0).max(1)));
const target = z.strictObject({ path, actor: seat, actions: menu, rows });
export const pairedRequest = z.strictObject({
  version: z.literal(pairedVersion),
  policySha256: digest,
  actor: seat,
  actions: menu,
  extra: z.array(target).max(7),
  observe: z.array(path).max(8),
  targetPctPot: z.number().positive().max(100),
});

export type PairedRequest = z.infer<typeof pairedRequest>;
export type LockPoint = z.infer<typeof target>;

type Boundary = {
  path: LockPoint["path"];
  root: LockPoint["path"];
  rule: { kind: string; rows?: LockPoint["rows"] };
  referencePolicy?: string;
  paired?: PairedRequest;
  mode: string;
  rounds: number;
};

export function validatePaired(plan: Boundary, ctx: z.RefinementCtx) {
  const fail = (path: (number | string)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const p = plan.paired;
  if (!p) {
    if (plan.rounds > 1000) fail(["rounds"], "河牌存档窗口最多 1000 轮");
    return;
  }
  if (plan.referencePolicy !== undefined || plan.rule.kind !== "manual" || !plan.rule.rows)
    return fail(["rule"], "配对实验需要原始完整策略和逐组合约束");
  if (plan.mode === "response" && plan.rounds !== 1)
    fail(["rounds"], "固定对手时只计算一次最佳回应");
  if (plan.root.length > 24 || plan.path.length > 24)
    fail(["path"], "公开路径最多 24 步");
  const seen = new Set<string>();
  const primary = { path: plan.path, actor: p.actor, actions: p.actions, rows: plan.rule.rows };
  for (const [i, point] of [primary, ...p.extra].entries()) {
    const key = JSON.stringify(point.path);
    const field = i ? ["paired", "extra", i - 1] : ["rule"];
    if (seen.has(key) || point.actor !== p.actor)
      return fail(field, "锁定点不能重复，所有约束应属于同一席位");
    seen.add(key);
    const labels = new Set(point.actions);
    if (labels.size !== point.actions.length || !Object.keys(point.rows).length)
      return fail(field, "动作不可重复，至少选择一手牌");
    for (const [combo, row] of Object.entries(point.rows)) {
      const names = Object.keys(row);
      const sum = Object.values(row).reduce((s, x) => s + x, 0);
      if (combo.slice(0, 2) === combo.slice(2) || !names.length || names.some(n => !labels.has(n)) ||
          sum > 1 + 1e-12 || (names.length === labels.size && Math.abs(1 - sum) > 1e-12))
        return fail([...field, "rows", combo], "组合、动作或频率总和无效");
    }
  }
}
