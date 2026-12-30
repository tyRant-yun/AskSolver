// R6 internal seam. Trusted context and read capabilities never come from the model.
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
  // Only B may map to allowlisted existing permissioned read operations.
  read: (op: string, input: unknown) => Promise<unknown>;
  isCurrent: () => Promise<boolean>;
  signal?: AbortSignal;
  // Host-only. A validated cloud task can name the metric in the user's own
  // words. This can never override the read grant or a restrictive ValuePolicy.
  // Attached only by the server after validating a cloud planning envelope.
  // Shared, legacy workflows still derive their own restrictions.
  interpretation?: Readonly<{ layout: "inline" | "text"; panel?: string }>;
  requestedValues?: Readonly<{ ev: boolean; eq: boolean }>;
};
export type Fact = {
  /** Local-only, bound to the same action.response receipt as the denominator. */
  removal?: import("../../../contracts/research-action-response.ts").RemovalProof;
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
export type Lesson = {
  text: string;
  factIds: string[];
  displays: Analysis["displays"];
  supplement?: WorkflowPlan;
};
export type RunAnalysis = (plan: WorkflowPlan, ctx: WorkflowContext) => Promise<Analysis>;
export type ComposeLesson = (plan: WorkflowPlan, data: Analysis, ctx: WorkflowContext,
  generate: (instructions: string, material: string) => Promise<string>) => Promise<Lesson>;
