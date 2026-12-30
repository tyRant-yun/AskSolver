import { presentationPanel } from "../../../../contracts/research-harness.ts";
import { position, type Position } from "../../small-model-position.ts";
import { cloudJSON, WorkflowError, type Audit } from "../model.ts";
import { active, type WorkflowHost } from "../reads.ts";
import { bindPrevious, planPacket, priorFor, priorRequest, withReachHint, type Anchor } from "./context.ts";
import {
  access,
  compile,
  methods,
  metric,
  Need,
  planInstructions,
  proposal,
  researchPolicy,
  type Planned,
} from "./plan.ts";
import { quoted, resolveTargets, targetProblem } from "./targets.ts";

// Advertise only pages for which the lesson projector can produce a
// destination. The catalog is not a permission grant. The exact source,
// selected entity, user quote and renderer receipt are checked separately.
export function panelSources(p: Position) {
  const sources: Partial<Record<(typeof presentationPanel.options)[number], string>> = {};
  if (p.id.kind === "decision") {
    sources.strategy = "strategy.compare";
    if (p.id.board.length >= 4) sources.ev = "ev.contributions";
    if (p.id.actor === p.id.seat) sources.ranges = "equity.distribution";
  }
  if (p.id.kind === "chance") sources.report = "chance.compare";
  sources.lineage = "line.explain";
  return sources;
}
const tools = {
  name: methods,
  metrics: metric.options,
  access: access.options,
  layout: ["inline", "text"],
  subjects: ["current", "class", "range", "references[].value"],
};
const fields = new Set([
  "call",
  "access",
  "layout",
  "references",
  "value",
  "quote",
  "openQuote",
  "tasks",
  "name",
  "subjects",
  "action",
  "metrics",
  "outcomes",
  "panel",
  "previous",
  "includeRange",
  "reason",
  "purpose",
]);
const help = {
  format: "字段未通过工具格式校验。按工具清单填写指定字段，移除多余字段。",
  reference:
    "新对象须由本轮原文连续片段绑定。lastRequest.reusableHands 中的手牌可直接填入 subjects，无须重引。已在 current.board 的牌不能作为手牌或下一张发牌。检查引用、花色及实体牌是否重复。",
  subject:
    '对象无法绑定。核对 repair.fields 和 current。当前选牌用 current。对照上轮已选手牌的读数且 previous 可用时，只传 subjects:["current"] 和顶层 previous:true，不把旧手再列入 subjects。重新查询另一手时需有本轮 references 或 lastRequest.reusableHands 依据。保留玩家要比较的对象，缺少绑定就澄清。',
  previous: "当前没有可直接使用的上轮对象，或缺少本轮查询项。上轮只能用于比对，不可代替本轮取数。",
  position: "查看席与目标行动席不一致，不能将两者的策略当成同一席。",
  scope: "此操作不可执行。仅使用所列研究工具，不能更改授权。没有本轮原文依据时不能请求切换面板。",
  street: "发牌点与行动点支持不同工具，检查 current.kind、board 和点名牌码。",
  action:
    "行动标识不在当前菜单。只使用真实 action，不得拿其他尺度替代。没有这个行动时可用 clarify 并指定 reason 为 action。",
} as const;
type Issue = keyof typeof help;
type Failure = { kind: "repair"; issue: Issue; fields?: string[]; detail?: string; blocked?: string[] };
const object = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
function ceiling(raw: unknown, question: string) {
  // A format repair cannot authorize panel changes, delegate to a different
  // agent, or expand a declared data boundary. Keep only known enum values.
  const first = object(raw);
  const mode = access.safeParse(first.access).data;
  const panel = presentationPanel.safeParse(first.panel).data;
  const quote = typeof first.openQuote === "string" ? first.openQuote : undefined;
  return {
    access: mode,
    layout: first.layout === "text" ? "text" : undefined,
    panel:
      first.layout === "inline" && mode === "standard" && panel && quoted(question, quote) ? panel : null,
  };
}
function within(boundary: ReturnType<typeof ceiling>, choice: Planned) {
  if (choice.call === "clarify") return true;
  if (choice.call !== "workflow.run" || (choice.panel && choice.panel !== boundary.panel)) return false;
  if (boundary.layout === "text" && choice.layout !== "text") return false;
  return (
    !boundary.access ||
    boundary.access === "standard" ||
    choice.access === boundary.access ||
    choice.access === "frequency"
  );
}

// Resolve protocol fields against immutable position metadata. This stage
// cannot read a study, change a view, run a job, or infer natural language.
function check(raw: unknown, host: WorkflowHost, previous?: Anchor, boundary?: ReturnType<typeof ceiling>) {
  const { q } = host;
  const result = proposal.safeParse(raw);
  const repair = (issue: Issue, more: Omit<Failure, "kind" | "issue"> = {}): Failure => ({
    kind: "repair",
    issue,
    ...more,
  });
  if (!result.success) {
    const paths = result.error.issues
      .slice(0, 4)
      .map(
        (i) => i.path.filter((k) => fields.has(String(k)) || typeof k === "number").join(".") || "contract",
      );
    return repair("format", { fields: paths });
  }
  const choice = result.data;
  if (boundary && !within(boundary, choice)) return repair("scope");
  if (choice.call === "agent") return { kind: "agent" } as const;
  if (choice.call === "clarify") return { kind: "clarify", reason: choice.reason ?? "subject" } as const;
  if (!choice.access || !choice.layout) return repair("format");
  const policy = researchPolicy(choice.access);
  const p = position(host.view, policy, q.focus ?? undefined);
  if (!p?.focus) throw new WorkflowError("scope");
  const old = priorFor(p, { ...host, policy }, previous);
  const targets = resolveTargets(
    q.question,
    p,
    choice.references,
    choice.previous ? old?.combo : undefined,
    priorRequest(p, host, previous)?.reusableHands,
  );
  if (targets.invalid)
    return repair("reference", { blocked: targets.blocked, detail: targetProblem(targets) });
  const bound = bindPrevious(choice, old, targets.current);
  try {
    const batch = compile(bound, withReachHint(p, old), q, targets, !!old);
    return {
      kind: "ready",
      batch,
      policy,
      p,
      old,
      targets,
      layout: choice.layout,
      mode: choice.access,
    } as const;
  } catch (error) {
    if (error instanceof Need) {
      // Only forward host-generated paths. If folding a prior read changed
      // task indices, do not point at a different entry in the model's plan.
      const unchanged =
        bound.tasks?.length === choice.tasks?.length && bound.tasks?.every((t, i) => t === choice.tasks?.[i]);
      return repair(error.reason, { fields: error.field ? [unchanged ? error.field : "tasks"] : undefined });
    }
    throw error;
  }
}

export async function interpret(host: WorkflowHost, start: Position, audit: Audit, prior?: Anchor) {
  const { q, budget } = host;
  audit.stage = "planning";
  const packet = {
    ...planPacket(q, start, resolveTargets("", start), priorFor(start, host, prior)),
    lastRequest: priorRequest(start, host, prior),
  };
  const panelFrom = host.session ? panelSources(start) : {};
  const catalog = {
    ...tools,
    ...(packet.previous?.combo && packet.current.combo && packet.previous.available.length
      ? { compareSelectedReadings: { topLevel: { previous: true }, task: { subjects: ["current"] } } }
      : {}),
    panel: [null, ...Object.keys(panelFrom)],
    panelFrom,
  };
  const args = { ...packet, catalog, ...(q.selection?.combo ? { fixedCombo: q.selection.combo } : {}) };
  const raw = await cloudJSON(host, audit, planInstructions, args, false);
  active(host);
  let plan = check(raw, host, prior);
  if (plan.kind === "repair") {
    const first = plan;
    audit.planIssue = first.issue;
    audit.planFields = first.fields;
    if (!budget.reason() && budget.requests + 1 < budget.receipt().limitRequests) {
      audit.repaired = true;
      const boundary = ceiling(raw, q.question);
      const repair = {
        issue: first.issue,
        fields: first.fields,
        blocked: first.blocked,
        help: help[first.issue],
        ...(first.issue === "subject" && packet.previous?.combo && boundary.access === "standard"
          ? { priorRead: catalog.compareSelectedReadings }
          : {}),
        boundary,
      };
      const fixed = await cloudJSON(
        host,
        audit,
        planInstructions +
          "\n上次工具参数未生效，还没有取数。请结合原问题与 repair 修正参数。不能转交其他代理、放宽查询限制、新增页面操作或擅换目标。若目标客观不存在或信息不足请用 clarify。",
        { ...args, repair },
        false,
      );
      active(host);
      plan = check(fixed, host, prior, boundary);
      if (first.detail && (plan.kind === "repair" || plan.kind === "clarify"))
        return { kind: "unavailable", detail: first.detail } as const;
    }
  }
  if (plan.kind === "repair") {
    if (plan.detail) return { kind: "unavailable", detail: plan.detail } as const;
    throw new WorkflowError("protocol");
  }
  if (plan.kind === "agent") {
    audit.stage = "handoff";
    return;
  }
  if (plan.kind === "clarify") {
    audit.stage = "clarified";
    throw new Need(plan.reason);
  }
  return { ...plan, packet };
}
