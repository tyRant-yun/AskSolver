import { hash } from "../../store.ts";
import { withoutDisplayClaims } from "../agent-line-read.ts";
import { boundPublicAnswer, hasVisibleAnswer } from "../final-answer.ts";
import { position } from "../small-model-position.ts";
import { present } from "./display.ts";
import { auditWorkflow, privateMaterial, workflowModel, WorkflowError } from "./model.ts";
import {
  clarification,
  PlanIssue,
  planningContext,
  validateChoice,
  type Antecedent,
  type Issue,
} from "./planner.ts";
import type { Analysis, Lesson, RunAnalysis, WorkflowPlan } from "./protocol.ts";
import type { composeWithOptions } from "./teaching.ts";
import { active, revalidate, workflowReads, workflowScope, type WorkflowHost } from "./reads.ts";

export type WorkflowServices = {
  runAnalysis: RunAnalysis;
  composeLesson: typeof composeWithOptions;
  notes?: (data: Analysis, plan: WorkflowPlan, combo?: string) => string;
  prepare?: (data: Analysis, plan: WorkflowPlan, ctx: Parameters<RunAnalysis>[1]) => Analysis;
};
export type Outcome = {
  answer: string;
  lesson?: Lesson;
  antecedent?: Antecedent;
  plan?: WorkflowPlan;
  visual: boolean;
  shown?: boolean;
  stale?: boolean;
};
function verify(data: Analysis, key: string, sources: Set<string>, host: WorkflowHost) {
  const ids = new Set<string>();
  if (data.scopeKey !== key || data.status === "stale") throw new WorkflowError("stale");
  for (const f of data.facts) {
    if (
      f.scopeKey !== key ||
      !f.id ||
      ids.has(f.id) ||
      !sources.has(f.source.op) ||
      (host.receipt && !host.receipt(f.source.op, f.source.ref)) ||
      (typeof f.value === "number" && !Number.isFinite(f.value))
    )
      throw new WorkflowError("stale");
    ids.add(f.id);
  }
  if (data.displays.some((d) => d.factIds.some((id) => !ids.has(id)))) throw new WorkflowError("read");
}
function validateLesson(lesson: Lesson, data: Analysis) {
  const ids = new Set(data.facts.map((f) => f.id));
  if (
    lesson.factIds.some((id) => !ids.has(id)) ||
    lesson.displays.some(
      (d) =>
        !data.displays.some((a) => a.kind === d.kind && d.factIds.every((id) => a.factIds.includes(id))),
    ) ||
    privateMaterial(lesson.text) ||
    /asksolver-ui|<\/?(?:tool_call|think)\b/iu.test(lesson.text)
  )
    throw new WorkflowError("lesson");
  const text = withoutDisplayClaims(lesson.text);
  if (!hasVisibleAnswer(text)) throw new WorkflowError("lesson");
  // The teaching service binds the original frozen object to the registry.
  return lesson;
}
// Preserve both evidence sets. Local fact IDs may be numbered independently
// in each analysis. Rebind duplicate facts and disambiguate collisions here,
// before asking the teaching service to select the final evidence.
function merge(base: Analysis, next: Analysis): Analysis {
  const facts = [...base.facts],
    ids = new Set(facts.map((f) => f.id));
  const key = ({ id: _, ...f }: Analysis["facts"][number]) => hash(f);
  const byContent = new Map(facts.map((f) => [key(f), f.id]));
  const refs = new Map<string, string>();
  for (const f of next.facts) {
    let id = byContent.get(key(f));
    if (!id) {
      id = f.id;
      while (ids.has(id)) id = "s_" + id;
      facts.push({ ...f, id });
      ids.add(id);
      byContent.set(key(f), id);
    }
    refs.set(f.id, id);
  }
  const displays = [
    ...base.displays,
    ...next.displays.map((d) => ({ ...d, factIds: d.factIds.map((id) => refs.get(id)!) })),
  ];
  const unresolved = base.gaps.filter(
    (g) =>
      g.reason !== "deferred" ||
      !next.facts.some(
        (f) => f.metric === g.metric || f.metric === g.metric + "Bb" || f.metric === g.metric + "Pct",
      ),
  );
  const gaps = [...unresolved, ...next.gaps];
  return { scopeKey: base.scopeKey, facts, displays, gaps, status: gaps.length ? "partial" : "ok" };
}
export async function runWorkflow(
  host: WorkflowHost,
  services: WorkflowServices,
  last?: Antecedent,
): Promise<Outcome> {
  const { q, budget, policy } = host;
  const en = q.uiLocale === "en";
  const audit: Parameters<typeof auditWorkflow>[0] = { bytes: 0, supplement: "none" };
  const model = workflowModel(host, audit);
  const failed = (answer: string, code: string, stale = false): Outcome => {
    budget.markIncomplete();
    budget.noteMissing(code);
    return { answer, stale, visual: false };
  };
  try {
    active(host);
    const p = position(host.view, policy, q.focus ?? undefined);
    if (!p?.focus || !q.focus || !researchable(host)) throw new PlanIssue("scope");
    const scope = workflowScope(host, host.view, p);
    const ctx = planningContext(q, p, scope, host.session ? last : undefined);
    const plan = await model.select(ctx);
    active(host);
    audit.intent = plan.intent;
    if (plan.intent === "clarify") {
      audit.fallback = "clarify";
      return { answer: clarification(plan.clarification as Issue, en), visual: false };
    }
    if (!budget.countToolRound()) throw new WorkflowError("budget");
    const reads = workflowReads(host, ctx, scope);
    let observed = "";
    async function analyze(target: WorkflowPlan, extra = false) {
      const pass = reads.open(target, extra);
      try {
        const data = await services.runAnalysis(target, pass);
        reads.check();
        verify(data, scope, reads.sources, host);
        if (!extra) observed = services.notes?.(data, target, q.focus?.combo) ?? "";
        const checked = services.prepare?.(data, target, pass) ?? data;
        if (host.incompleteRange?.() && checked.status === "ok") {
          return {
            ...checked,
            status: "partial" as const,
            gaps: [...checked.gaps, { metric: "coverage", reason: "RANGE_EVIDENCE_INCOMPLETE" }],
          };
        }
        return checked;
      } finally {
        reads.close();
      }
    }
    async function teach(data: Analysis, extra = false) {
      let used = false,
        finished = false;
      try {
        const lesson = await services.composeLesson(
          plan,
          data,
          reads.context,
          async (instructions, material) => {
            reads.check();
            if (used || finished) throw new WorkflowError("budget");
            used = true;
            const result = await model.generate(instructions, material);
            reads.check();
            return result;
          },
          {
            previous: ctx.prior ? { scopeKey: scope, question: q.history.at(-1)!.question } : undefined,
            allowSupplement: !extra && !budget.reason(),
            completeReadings: true,
            onInvalid: () => {
              audit.fallback ??= "lesson";
              budget.noteMissing("WORKFLOW_LESSON_UNVERIFIED");
              if (budget.stop === "answer") budget.markIncomplete("provider-incomplete");
            },
          },
        );
        reads.check();
        return validateLesson(lesson, data);
      } finally {
        finished = true;
      }
    }
    let data = await analyze(plan);
    let lesson = await teach(data);
    let limitation = "";
    if (lesson.supplement) {
      // There is no loop: a model may request one new observation, never
      // another agent turn, a navigation, a wider grant or a new study.
      try {
        const next = validateChoice(lesson.supplement, ctx);
        if (
          next.show?.length ||
          ["clarify", "open", "counterfactual.preview"].includes(next.intent) ||
          plan.intent === "counterfactual.preview" ||
          audit.fallback
        )
          audit.supplement = "invalid";
        else if (!budget.canSynthesize() || !budget.countToolRound()) audit.supplement = "budget";
        else {
          const start = reads.count,
            attempts = reads.attempts;
          const more = await analyze(next, true);
          if (reads.count === start || more.status !== "ok")
            audit.supplement = reads.attempts === attempts ? "duplicate" : "unavailable";
          else {
            const combined = merge(data, more);
            if (combined.facts.length === data.facts.length) audit.supplement = "duplicate";
            else {
              audit.supplement = "read";
              lesson = await teach(combined, true);
              data = combined;
            }
          }
        }
      } catch (e) {
        reads.check();
        if (e instanceof WorkflowError && e.reason === "stale") throw e;
        audit.supplement = e instanceof PlanIssue ? "invalid" : "unavailable";
      }
      if (audit.supplement !== "read" || lesson.supplement) {
        budget.markIncomplete();
        budget.noteMissing("WORKFLOW_SUPPLEMENT_UNVERIFIED");
        limitation = en ? "\nAdditional evidence remains unverified." : "\n补充依据未能核实。";
      }
    }
    audit.facts = data.facts.length;
    audit.gaps = data.gaps.length;
    if (data.status !== "ok" || data.gaps.length) {
      budget.noteMissing("WORKFLOW_EVIDENCE_INCOMPLETE");
      for (const gap of data.gaps) if (/^[A-Z_]{1,48}$/.test(gap.reason)) budget.noteMissing(gap.reason);
      budget.markIncomplete();
    }
    await revalidate(host, scope);
    audit.display = await present(host, p, plan, lesson);
    host.guard();
    const shown = audit.display === "shown";
    const missing = audit.display === "unconfirmed";
    if (missing) {
      budget.noteMissing("WORKFLOW_DISPLAY_UNCONFIRMED");
      budget.markIncomplete();
    }
    const suffix = shown
      ? en
        ? "\nThe requested panel was verified after rendering."
        : "\n已核对目标面板的显示回执与实际位置。"
      : missing
        ? en
          ? "\nThe requested display was not verified."
          : "\n未确认目标面板已正确显示，以上依据对应提问时的位置。"
        : "";
    const answer = boundPublicAnswer(
      [withoutDisplayClaims(lesson.text), observed].filter(Boolean).join("\n\n"),
      en,
      limitation + suffix,
    );
    if (answer.truncated) budget.markIncomplete("public-text-limit");
    return {
      answer: answer.text,
      lesson,
      plan,
      shown,
      visual: !!lesson.displays.length && !missing,
      ...(host.session && data.status === "ok" && !missing && !audit.fallback
        ? { antecedent: { scope, question: hash(q.question), plan } }
        : {}),
    };
  } catch (e) {
    if (host.signal.aborted) audit.fallback = "cancelled";
    host.guard();
    if (e instanceof PlanIssue) {
      audit.fallback = e.reason === "protocol" ? "protocol" : "clarify";
      if (e.reason !== "protocol") return { answer: clarification(e.reason, en), visual: false };
      budget.rejectedAttempt();
      budget.markIncomplete("provider-incomplete");
      return failed(clarification("protocol", en), "WORKFLOW_PLAN_INVALID");
    }
    const why = e instanceof WorkflowError ? e.reason : (audit.fallback ?? "read");
    audit.fallback = why;
    if (why === "stale")
      return failed(
        en
          ? "The selection or its source changed. Please ask again at the current position."
          : "位置、选牌或来源已变化。请在当前位置重新提问，原答复仍对应原位置。",
        "EVIDENCE_MISMATCH",
        true,
      );
    if (why === "scope") return failed(clarification("scope", en), "WORKFLOW_SCOPE_UNVERIFIED");
    if (why === "budget")
      budget.markIncomplete(
        budget.reason() ?? (budget.stop !== "answer" ? budget.stop : "tool-round-limit"),
      );
    return failed(
      en
        ? "This analysis could not be verified. No result was inferred for the missing evidence."
        : "本次分析未能核实。缺少依据的部分没有推断结论。",
      why === "provider" ? "WORKFLOW_PROVIDER_FAILED" : "WORKFLOW_UNVERIFIED",
    );
  } finally {
    auditWorkflow(audit, budget);
  }
}

function researchable(host: WorkflowHost) {
  const { q } = host;
  return (
    !q.resultJobId &&
    !!q.focus &&
    q.config.grant?.read !== "dialogue" &&
    (!q.selection || q.selection.seat === q.focus.seat)
  );
}
