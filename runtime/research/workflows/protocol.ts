// Host-owned scope and read capabilities are never taken from an analysis plan.
export const workflows = [
  "strategy.compare", "values.compare", "line.explain", "equity.distribution",
  "chance.compare", "ev.contributions", "counterfactual.preview", "clarify", "open"
] as const;
export type Intent = typeof workflows[number];
export type WorkflowPlan = {
  intent: Intent;
  subjects?: string[];
  action?: string;
  street?: string;
  metrics?: string[];
  show?: string[];
  followUp?: boolean;
  clarification?: string;
};
export type WorkflowContext = {
  question: string;
  locale: string;
  scopeKey: string;
  // Current authorized view, matching askAgent payload, server-side value policy.
  view: unknown;
  ask: unknown;
  policy: unknown;
  // The host maps requests to permission-checked read operations.
  read: (op: string, input: unknown) => Promise<unknown>;
  isCurrent: () => Promise<boolean>;
  signal?: AbortSignal;
};
export type Fact = {
  id: string;
  metric: string;
  subject: string;
  value: number | string | boolean;
  unit: string;
  action?: string;
  denominator?: string;
  scopeKey: string;
  source: { op: string; path: string; ref?: string; quality?: string };
};
export type Analysis = {
  scopeKey: string;
  status: "ok" | "partial" | "unavailable" | "stale";
  facts: Fact[];
  gaps: { metric: string; reason: string }[];
  displays: { kind: string; factIds: string[]; target?: unknown }[];
};
export type RunAnalysis = (plan: WorkflowPlan, ctx: WorkflowContext) => Promise<Analysis>;
