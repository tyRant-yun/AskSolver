import { explanationScope } from "./claims.ts";
import { hash } from "../../../store.ts";
import { hiddenValues } from "../../coach-value-policy.ts";
import { boundPublicAnswer } from "../../final-answer.ts";
import { position } from "../../small-model-position.ts";
import { clarification } from "../planner.ts";
import { auditWorkflow, cloudJSON, WorkflowError, type Audit } from "../model.ts";
import { active, workflowReads, workflowScope, revalidate, type WorkflowHost } from "../reads.ts";
import { merge, verify, type Outcome } from "../orchestrator.ts";
import { productWorkflows } from "../bindings.ts";
import { position as displayPosition, readings } from "../lesson-evidence.ts";
import { cardOptions, saveLesson } from "../presentation.ts";
import { present } from "../display.ts";
import type { Analysis, Lesson, WorkflowContext, WorkflowPlan } from "../protocol.ts";
import { captureAnchor, planPacket, priorFor, bindPrevious, withReachHint, type Anchor } from "./context.ts";
import { resolveTargets, targetProblem } from "./targets.ts";
import { compile, proposal, supplement, Need, planInstructions, researchPolicy, type Batch } from "./plan.ts";
import { projections } from "./projections.ts";
import { observations, reconciled } from "./report.ts";
import { instruction, extraInstruction, compose, earlyReadings } from "./teach.ts";

function makeLesson(
  ctx: WorkflowContext,
  data: Analysis,
  plan: WorkflowPlan,
  text: string,
  turn: string,
  chart?: string,
) {
  if (!data.facts.length || ctx.interpretation?.layout === "text") return;
  const p = displayPosition(ctx);
  if (!p) throw new WorkflowError("stale");
  // All rows have already been checked against the host receipt registry.
  // Re-validate the narrower visual projection and bind each row to its source.
  const prepared = productWorkflows().prepare!(data, plan, ctx);
  const rows = readings(prepared, p);
  // prepare() verifies every proposed target first. The legacy single-intent
  // layout hides companion cards when the first task is an EV breakdown.
  // Re-project all eligible rows after that check, deriving UI targets locally.
  const options = cardOptions(
    { ...prepared, displays: [] },
    rows,
    p,
    ctx.question,
    ctx.interpretation?.layout,
  );
  if (p.identity) {
    const additional = projections(data, { id: p.identity, focus: p.focus });
    options.push(...additional);
    rows.push(...additional.flatMap((c) => c.rows));
  }
  if (!options.length) return;
  const rank = (c: (typeof options)[number]) =>
    (plan.show?.includes(c.target?.panel ?? "") ? 8 : 0) +
    (chart === c.kind ? 4 : 0) +
    (plan.intent === "ev.contributions" && c.kind === "contributions" ? 3 : 0) +
    (plan.intent === "equity.distribution" && c.kind === "equity" ? 3 : 0) +
    (plan.intent === "chance.compare" && c.kind === "chance" ? 3 : 0) +
    (c.kind === "response" ? 4 : c.kind === "line" ? 5 : 0);
  const cards = options.filter((c) => c.rows.length).sort((a, b) => rank(b) - rank(a));
  cards.splice(8);
  const ids = [...new Set(cards.flatMap((c) => c.rows.map((r) => r.id)))];
  if (!ids.length || ids.length > 160) return;
  const lesson: Lesson = {
    text,
    factIds: ids,
    displays: cards.map((c) => ({
      kind: c.kind,
      factIds: c.rows.map((r) => r.id),
      ...(c.target ? { target: c.target } : {}),
    })),
  };
  return saveLesson(lesson, p, turn, rows, cards);
}

type CloudOutcome = Outcome & { anchor?: Anchor };
// undefined explicitly hands an out-of-scope task to the full agent. Never
// retry a failed model request, stale turn, or rejected read via this route.
export async function runCloud(host: WorkflowHost, prior?: Anchor): Promise<CloudOutcome | undefined> {
  const { q, budget } = host;
  const audit: Audit = { bytes: 0, supplement: "none" };
  const failed = (answer: string, reason: string, stale = false): CloudOutcome => {
    budget.noteMissing(reason);
    budget.markIncomplete();
    return { answer, visual: false, stale };
  };
  try {
    active(host);
    const start = position(host.view, host.policy, q.focus ?? undefined);
    if (
      !start?.focus ||
      !q.focus ||
      q.resultJobId ||
      q.config.grant?.read === "dialogue" ||
      q.config.researchMode !== "verified" ||
      !host.receipt
    )
      throw new WorkflowError("scope");
    // Planning sees typed position metadata, never prior assistant prose or
    // numerical receipts. Subject binding happens only after interpretation.
    const packet = planPacket(q, start, resolveTargets("", start), priorFor(start, host, prior));
    let choice = proposal.safeParse(await cloudJSON(host, audit, planInstructions, packet, false));
    active(host);
    if (!choice.success && !budget.reason() && budget.requests + 1 < budget.receipt().limitRequests) {
      // Invalid envelopes have no side effects. A single repair is allowed
      // before any analysis begins. Never reflect untrusted output or retry
      // refusals, provider errors, clarification, or failed study reads.
      const fields = [
        "call",
        "access",
        "layout",
        "references",
        "quote",
        "openQuote",
        "tasks",
        "name",
        "subjects",
        "action",
        "metrics",
        "panel",
        "previous",
        "reason",
      ];
      const repair = choice.error.issues.slice(0, 3).map((i) => ({
        field: i.path.filter((x) => fields.includes(String(x))).slice(-1)[0] ?? "contract",
        code: i.code,
      }));
      audit.repaired = true;
      choice = proposal.safeParse(
        await cloudJSON(
          host,
          audit,
          planInstructions + "\n上次调用的字段无效。只传指定的枚举，没有必要的参数全部省略。",
          { ...packet, repair },
          false,
        ),
      );
      active(host);
    }
    if (!choice.success) throw new WorkflowError("protocol");
    if (choice.data.call === "agent") return;
    if (choice.data.call === "clarify") throw new Need(choice.data.reason ?? "subject");
    if (!choice.data.access || !choice.data.layout) throw new WorkflowError("protocol");
    const policy = researchPolicy(choice.data.access);
    const p = position(host.view, policy, q.focus);
    if (!p?.focus) throw new WorkflowError("scope");
    const targets = resolveTargets(q.question, p, choice.data.references);
    if (targets.invalid) {
      audit.fallback = "clarify";
      return failed(targetProblem(targets) ?? clarification("subject", false), "WORKFLOW_TARGET_UNRESOLVED");
    }
    host = { ...host, policy };
    const scope = workflowScope(host, host.view, p);
    const old = priorFor(p, host, prior);
    const selected = bindPrevious(choice.data, old, p, targets);
    const batch = compile(selected, withReachHint(p, old), q, targets, !!old);
    host.interpretation = { layout: choice.data.layout, panel: batch.panel };
    host.bindInterpretation?.(policy, targets.combos, choice.data.layout === "inline");
    const reads = workflowReads(host, { q, p }, scope);
    const services = productWorkflows();
    const done = new Set<string>();
    const plan: WorkflowPlan = {
      intent: batch.passes[0].plan.intent,
      subjects: [...new Set(batch.passes.flatMap((x) => x.plan.subjects ?? []))],
      show: batch.panel ? [batch.panel] : [],
    };
    audit.intent = plan.intent;
    let data: Analysis = { scopeKey: scope, facts: [], gaps: [], displays: [], status: "ok" };
    async function run(target: Batch, more = false) {
      if (!budget.countToolRound()) throw new WorkflowError("budget");
      const count = done.size;
      for (const { plan: task, values } of target.passes) {
        const signature = hash([
          task.intent,
          task.subjects,
          task.action,
          values,
          !!task.metrics?.includes("share"),
          task.intent === "chance.compare" && !!task.metrics?.includes("frequency"),
        ]);
        if (done.has(signature)) continue;
        done.add(signature);
        const pass = { ...reads.open(task, more), requestedValues: values };
        try {
          const result = await services.runAnalysis(task, pass);
          reads.check();
          verify(result, scope, reads.sources, host);
          data = merge(data, result);
        } finally {
          reads.close();
        }
      }
      if (!more && !done.size) throw new Need("subject");
      return done.size > count;
    }
    await run(batch);
    // A method question is answered by describing the necessary control.
    // It does not ask for a payoff estimate. A measured effect still needs
    // an authenticated paired solution and is marked missing without one.
    if (batch.methodOnly) data.gaps = data.gaps.filter((g) => g.reason !== "PAIRED_SOLUTION_REQUIRED");
    const priorEvidence = batch.previous ? old : undefined;
    const allFacts = () => reconciled(data);
    const project = () => observations(allFacts(), p, batch, priorEvidence);
    let rows = project();
    let raw: unknown;
    const teach = async (allowMore: boolean, repair = false) => {
      const facts = rows.map(({ id, text, kind, required }) => ({ id, text, kind, required }));
      // Separate checked quantities from pedagogy. Model-facing source
      // aliases are per request and never leak receipt keys or study IDs.
      const sources = new Map<string, number>();
      const quantities = allFacts().facts.flatMap((f) => {
        if (
          typeof f.value !== "number" ||
          !["bb", "pct"].includes(f.unit) ||
          !/^(?:frequencyPct|eqPct|evBb|sharePct|actionEvBb|dealProbabilityPct|absoluteReachPct|actionLineReachPct|childResponsePct|responsePct|equityPercentilePct|outcome\..+Pct|contribution\..+Bb)$/.test(
            f.metric,
          )
        )
          return [];
        const source = f.source.ref ?? f.source.op;
        if (!sources.has(source)) sources.set(source, sources.size + 1);
        return [[f.subject, f.metric, f.action ?? null, f.value, f.unit, f.source.op, sources.get(source)]];
      });
      const { labels, notes } = explanationScope(rows, allFacts().facts, priorEvidence?.combo);
      const payload = {
        ...(labels.length ? { verifiedHands: labels } : {}),
        ...(notes.length ? { limits: notes } : {}),
        ...packet,
        evidence: facts,
        gaps: data.gaps.slice(0, 8),
        columns: ["subject", "metric", "action", "value", "unit", "operation", "source"],
        quantities: quantities.slice(0, 48),
        checked: batch.passes.map((x) => x.plan),
        coverage: p.view.quality,
      };
      const final = !allowMore;
      if (final && !budget.synthesis) budget.startSynthesis("answer");
      const prompt =
        instruction +
        (allowMore ? extraInstruction : "") +
        (repair
          ? "\n只返回合法的 teach 对象，使用已有的 evidence 编号，简短讲清理由。确保每个指代符合 verifiedHands 和 limits。改用原手和另一手，不写花色、牌码、数字或声称操作。"
          : "") +
        (hiddenValues(policy)
          ? "\n只讲允许的行动频率、范围权重、到达率与对手回应。不要提到胜率、权益、价值、EV、收益、盈亏等排除指标，连不确定的表述也不要。"
          : "");
      // Wait until the rows have been validated and reconciled, and the
      // outgoing packet has passed cloudJSON's private-material checks.
      // Attach a bounded preview to provider progress, never to its draft.
      const preview =
        data.gaps.length || hiddenValues(policy) || host.incompleteRange?.()
          ? []
          : earlyReadings(rows, policy);
      const progress: WorkflowHost = preview.length
        ? {
            ...host,
            activity(value) {
              active(host);
              if (value.phase !== "model" && value.phase !== "synthesis") return host.activity(value);
              host.activity({ ...value, readings: preview });
            },
          }
        : host;
      return cloudJSON(progress, audit, prompt, payload, final);
    };
    try {
      if (rows.length && budget.canSynthesize()) {
        const more = !budget.reason() && budget.receipt().limitRequests > budget.requests + 1;
        raw = await teach(more);
        reads.check();
        const ask = supplement.safeParse(raw);
        if (ask.success && more) {
          try {
            const next = compile({ call: "workflow.run", tasks: ask.data.tasks }, p, q, targets, !!old, true);
            const before = data.facts.length;
            if ((await run(next, true)) && data.facts.length > before) {
              audit.supplement = "read";
              batch.passes.push(...next.passes);
              rows = project();
            } else audit.supplement = "duplicate";
          } catch (error) {
            if (!(error instanceof Need)) throw error;
            audit.supplement = "invalid";
          }
          raw = await teach(false);
          reads.check();
        } else if (more && !compose(raw, rows, data, policy).taught && budget.canSynthesize()) {
          // The failed explanation is discarded. Use only verified facts
          // in the repair; no side effect or solver read is repeated.
          audit.repaired = true;
          raw = await teach(false, true);
          reads.check();
        }
      }
    } catch (error) {
      host.guard();
      if (!(error instanceof WorkflowError) || error.reason === "stale" || error.reason === "scope")
        throw error;
      // Already verified observations survive a synthesis timeout. A failure
      // to explain the data is still a partial outcome, not a complete lesson.
      budget.markIncomplete();
      audit.fallback = error.reason;
    }
    reads.check();
    if (host.incompleteRange?.() && !data.gaps.some((g) => g.reason === "RANGE_EVIDENCE_INCOMPLETE"))
      data.gaps.push({ metric: "coverage", reason: "RANGE_EVIDENCE_INCOMPLETE" });
    if (batch.previous && !old) data.gaps.push({ metric: "previous", reason: "PREVIOUS_EVIDENCE_MISSING" });
    const composed = compose(raw, rows, data, policy);
    if (!composed.taught) {
      audit.fallback ??= "lesson";
      budget.noteMissing("WORKFLOW_LESSON_UNVERIFIED");
      budget.markIncomplete();
    }
    if (data.gaps.length || !rows.length) {
      budget.markIncomplete();
      for (const g of data.gaps) budget.noteMissing(g.reason);
      if (!rows.length) budget.noteMissing("WORKFLOW_EVIDENCE_INCOMPLETE");
    }
    audit.facts = data.facts.length;
    audit.gaps = data.gaps.length;
    await revalidate(host, scope);
    const visualData = allFacts();
    if (hiddenValues(policy)) {
      visualData.facts = visualData.facts.filter((f) =>
        [
          "frequencyPct",
          "sharePct",
          "dealProbabilityPct",
          "responseBet",
          "responsePct",
          "childResponsePct",
          "responseCoveragePct",
          "actionLineReachPct",
          "absoluteReachPct",
          "actionSizePct",
          "actionToBb",
        ].includes(f.metric),
      );
      visualData.displays = [];
      plan.show = [];
    }
    const lesson = makeLesson(reads.context, visualData, plan, composed.text, q.turn, composed.chart);
    const display = lesson ? await present(host, p, plan, lesson) : batch.panel ? "unconfirmed" : "skipped";
    host.guard();
    audit.display = display;
    if (display === "unconfirmed") {
      budget.noteMissing("WORKFLOW_DISPLAY_UNCONFIRMED");
      budget.markIncomplete();
    }
    const suffix =
      display === "unconfirmed" ? "\n\n未能确认工作台已打开所需页面，读数对应提问时的位置。" : "";
    const answer = boundPublicAnswer(composed.text, false, suffix);
    if (answer.truncated) budget.markIncomplete("public-text-limit");
    const anchor = captureAnchor(p, host, allFacts().facts);
    if (
      anchor &&
      (audit.fallback === "provider" || audit.fallback === "protocol" || audit.fallback === "lesson") &&
      !data.gaps.length &&
      rows.length &&
      !answer.truncated &&
      display !== "unconfirmed"
    ) {
      anchor.interruptedLesson = true;
    }
    return {
      answer: answer.text,
      plan,
      lesson,
      visual: !!lesson,
      shown: display === "shown",
      anchor,
    };
  } catch (error) {
    host.guard();
    if (error instanceof Need) {
      audit.fallback = "clarify";
      return failed(clarification(error.reason, false), "WORKFLOW_TARGET_UNRESOLVED");
    }
    const why = error instanceof WorkflowError ? error.reason : "read";
    audit.fallback = why;
    if (why === "stale")
      return failed("提问时的位置或来源已变化，已停止这次分析。", "EVIDENCE_MISMATCH", true);
    if (why === "scope")
      return failed("无法核实当前牌局或读取权限，未执行分析。", "WORKFLOW_SCOPE_UNVERIFIED");
    if (why === "provider")
      return failed(
        "模型请求未完成，未把未核实的结果作为答案。请检查模型配置及本轮用量。",
        "WORKFLOW_PROVIDER_FAILED",
      );
    if (why === "budget")
      return failed("本轮研究预算已用完，尚未取得足够证据。", "RESEARCH_BUDGET_EXHAUSTED");
    return failed("未能核实本次研究请求或读数。请核对所选手牌和节点后再试。", "WORKFLOW_PLAN_INVALID");
  } finally {
    auditWorkflow(audit, budget, 4);
  }
}
