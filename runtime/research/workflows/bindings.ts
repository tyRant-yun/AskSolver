import { operations } from "../../../contracts/research.ts";
import { requestedNumeric } from "../numeric-coach.ts";
import type { ValuePolicy } from "../coach-value-policy.ts";
import { runAnalysis } from "./analysis.ts";
import { evidenceNotes } from "./observations.ts";
import { composeWithOptions } from "./teaching.ts";
import { readings, position, comboKey } from "./lesson-evidence.ts";
import { cardOptions } from "./presentation.ts";
import type { WorkflowServices } from "./orchestrator.ts";
import type { Analysis, Fact, WorkflowPlan, WorkflowContext } from "./protocol.ts";
import { WorkflowError } from "./model.ts";

// These are alternate labels for the same verified scalar. In particular,
// an equity percentile's x-coordinate is not a poker action and the value
// already uses percentage units. Do not touch the value, source or scope.
function scalar(f: Fact, depth: number): Fact {
  if (
    f.source.op === "range.equity" &&
    f.metric === "equityPercentilePct" &&
    f.action &&
    /^p(?:10|25|50|75|90)$/.test(f.action) &&
    f.source.path === "distribution.equityAtRangePercentile." + f.action
  )
    return { ...f, metric: "equity." + f.action, action: undefined };
  if (
    (f.source.op === "combo.contributions" ||
      (f.source.op === "range.report" && /^contributions\.parts\[\d+\]\.ev$/.test(f.source.path))) &&
    /^contribution\.(?:opponentFold|showdown|fold)Bb$/.test(f.metric)
  )
    return { ...f, metric: f.metric.slice(0, -2) };
  if (
    f.source.op === "range.lineage" &&
    f.subject.endsWith("@" + depth) &&
    f.source.path.startsWith("steps[" + depth + "].")
  ) {
    if (f.metric === "sharePct") return { ...f, subject: f.subject.split("@")[0] };
    if (f.metric === "absoluteReachPct") return { ...f, subject: "range" };
  }
  return f;
}

function prepare(data: Analysis, plan: WorkflowPlan, ctx: WorkflowContext): Analysis {
  const p = position(ctx);
  if (!p) throw new WorkflowError("stale");
  const mapped = { ...data, facts: data.facts.map((f) => scalar(f, p.focus.path.length)) };
  const rows = readings(mapped, p),
    usable = new Set(rows.map((r) => r.id));
  const facts = mapped.facts.filter((f) => usable.has(f.id));
  // Analysis display candidates cover an entire source, including metadata.
  // Validate candidate scope before projecting typed subsets for the lesson.
  for (const d of data.displays) {
    const t = operations["view.show"].safeParse(d.target).data;
    if (
      !t ||
      t.panel !== d.kind ||
      t.studyId !== p.focus.studyId ||
      JSON.stringify(t.path) !== JSON.stringify(p.focus.path) ||
      (t.seat !== undefined && t.seat !== p.focus.seat) ||
      (t.combo && ![p.focus.combo, ...(plan.subjects ?? [])].some((c) => comboKey(c) === comboKey(t.combo)))
    )
      throw new WorkflowError("stale");
  }
  const options = cardOptions({ ...mapped, displays: [] }, rows, p, ctx.question, ctx.interpretation?.layout).filter(
    (c) => plan.intent !== "ev.contributions" || c.kind === "contributions",
  );
  const displays = options.map((c) => ({
    kind: c.kind,
    factIds: c.rows.map((r) => r.id),
    ...(c.target ? { target: c.target } : {}),
  }));
  let gaps = data.gaps;
  // A strategy answer alone does not authorize an evaluation. The question,
  // its server-side policy and the selected metric must all independently
  // allow this exact supplementary observation. Never offer a failed read.
  if (!ctx.interpretation && plan.intent === "strategy.compare" && data.status === "ok" && !gaps.length && p.focus.combo) {
    const requested = requestedNumeric(ctx.question);
    const rules = ctx.policy as ValuePolicy;
    if (
      requested?.metric === "ev" &&
      plan.metrics?.some((x) => x === "ev" || x === "actionEv") &&
      rules.ev.access === "on-demand" &&
      rules.eq.access === "on-demand" &&
      rules.ev.eager &&
      rules.ev.show &&
      !rows.some((r) => r.measure === "actionEv")
    )
      gaps = [{ metric: "actionEv", reason: "deferred" }];
  }
  if (!facts.length && !gaps.length && data.status === "ok")
    gaps = [{ metric: "evidence", reason: "NO_SUPPORTED_READING" }];
  return {
    ...data,
    facts,
    displays,
    gaps,
    status: gaps.length && data.status === "ok" ? "partial" : data.status,
  };
}

export function productWorkflows(): WorkflowServices {
  return {
    async runAnalysis(plan, ctx) {
      // Open explanations and hypothetical changes use the *original*
      // strategy for context. Neither route may edit a tree, lock or solve.
      if (plan.intent === "open" || plan.intent === "counterfactual.preview") {
        const current = position(ctx);
        if (!current) throw new WorkflowError("stale");
        const subjects = plan.subjects?.length
          ? plan.subjects
          : current.focus.combo
            ? ["combo", "range"]
            : current.focus.hand
              ? ["class", "range"]
              : ["range"];
        const data = await runAnalysis(
          { intent: "strategy.compare", subjects, action: plan.action, metrics: ["frequency"] },
          ctx,
        );
        if (plan.intent === "counterfactual.preview" && data.status !== "stale")
          return {
            ...data,
            status: "partial",
            gaps: [...data.gaps, { metric: "counterfactual", reason: "PAIRED_SOLUTION_REQUIRED" }],
          };
        return data;
      }
      if (plan.intent === "strategy.compare") {
        const metrics = plan.metrics?.filter((m) => !["ev", "actionEv", "eq"].includes(m));
        return runAnalysis({ ...plan, metrics }, ctx);
      }
      return runAnalysis(plan, ctx);
    },
    prepare,
    notes: evidenceNotes,
    composeLesson: composeWithOptions,
  };
}
