import { operations, type ResearchOperation, type ResearchReply } from "../../../contracts/research.ts";
import { researchOpAllowed } from "../../../contracts/research-grant.ts";
import { handClass } from "../../../contracts/research-harness.ts";
import { studyCombo } from "../../../contracts/solver/offline-study.ts";
import { comboHand, comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { hash } from "../../store.ts";
import { valueLane, type ValuePolicy } from "../coach-value-policy.ts";
import { position, type Position } from "../small-model-position.ts";
import { evidenceIdentity, sameImmutable } from "../turn-recovery.ts";
import { WorkflowError, type HostModel } from "./model.ts";
import type { PlanningContext, Question } from "./planner.ts";
import type { WorkflowContext, WorkflowPlan } from "./protocol.ts";

type ReadContext = Pick<PlanningContext, "p" | "q">;
export type WorkflowHost = HostModel & {
  interpretation?: WorkflowContext["interpretation"];
  bindInterpretation?: (policy: ValuePolicy, combos: readonly string[], inline: boolean) => void;
  q: Question;
  view: unknown;
  policy: ValuePolicy;
  session?: string;
  receipt?: (op: string, ref: string | undefined) => boolean;
  incompleteRange?: () => boolean;
  issued?: () =>
    | {
        id: string;
        issuedRevision: string;
        proof: import("../../../contracts/research-harness.ts").PresentationAck["target"];
        ack: unknown;
      }
    | undefined;
  sameTarget: () => boolean;
  recheck: () => Promise<ResearchReply>;
  execute: (name: ResearchOperation, input: unknown, scenario: "workflow", column?: "displayed-ev") => Promise<ResearchReply>;
};

type Dict = Record<string, unknown>;
const obj = (v: unknown): Dict => (v && typeof v === "object" && !Array.isArray(v) ? (v as Dict) : {});

// The per-call revision is a liveness check, not an archive identity. Hash the
// actual selection and strategy basis, including physical deals, raw weights,
// quality, lock and implementation versions, before computing any fact.
export function workflowScope(host: WorkflowHost, view: unknown, p: Position) {
  const data = obj(view),
    n = obj(data.node),
    f = obj(data.facts);
  return hash([
    "workflow/2",
    host.session,
    p.id,
    p.focus,
    host.q.selection ?? null,
    n.source,
    n.assessment,
    n.quality,
    n.harnessSourceQuality,
    n.lockReference,
    n.potBb,
    n.ledgerFacts,
    n.frequencies,
    n.absoluteReach,
    n.ranges,
    n.rangeSha256,
    f.line,
    f.combo,
    f.observedRangeMass,
    f.selectedShare,
    f.hand,
    f.cardFacts,
  ]);
}
export function active(host: WorkflowHost) {
  host.guard();
  if (!host.sameTarget()) throw new WorkflowError("stale");
}
export async function revalidate(host: WorkflowHost, scope: string) {
  active(host);
  const reread = await host.recheck();
  active(host);
  if (!reread.ok) throw new WorkflowError(reread.code === "RESEARCH_BUDGET_EXHAUSTED" ? "budget" : "stale");
  const p = position(reread.data, host.policy, host.q.focus ?? undefined);
  if (!p?.focus || workflowScope(host, reread.data, p) !== scope) throw new WorkflowError("stale");
}

const readable = new Set<ResearchOperation>([
  "view.current",
  "capabilities.get",
  "node.inspect",
  "range.report",
  "combo.inspect",
  "combo.contributions",
  "range.equity",
  "range.lineage",
  "range.analyze",
  "range.contrast",
  "action.response",
  "chance.report",
]);
function problem(code: string): never {
  throw Object.assign(Error("Unavailable workflow evidence"), { code });
}
function allowedSubject(ctx: ReadContext, plan: WorkflowPlan, arg: Dict) {
  const { p, q } = ctx;
  const targets = plan.subjects ?? [];
  const hands = targets.filter((s) => handClass.safeParse(s).success);
  const combos = [p.focus?.combo, ...targets].filter((s): s is string => studyCombo.safeParse(s).success);
  const allowedHands = [p.focus?.hand, ...hands, ...combos.map(comboHand)];
  const allowedCombo = (s: unknown) =>
    typeof s === "string" &&
    studyCombo.safeParse(s).success &&
    !s.match(/../g)?.some((c) => p.id.board.includes(c)) &&
    combos.some((c) => comboKey(c) === comboKey(s)) &&
    (!q.selection?.combo || comboKey(q.selection.combo) === comboKey(s));
  const target = obj(arg.target);
  for (const t of [arg, target]) {
    if (t.combo !== undefined && !allowedCombo(t.combo)) return false;
    if (t.hand !== undefined && !allowedHands.includes(String(t.hand))) return false;
  }
  if (arg.action !== undefined && !p.id.actions.includes(String(arg.action))) return false;
  if (arg.seat !== undefined && arg.seat !== p.id.seat) {
    if (
      q.selection ||
      !targets.some((s) => ["both", "opponent", arg.seat === 0 ? "oop" : "ip"].includes(s))
    )
      return false;
    if (arg.combo || target.combo) return false;
  }
  for (const group of [...(Array.isArray(arg.groups) ? arg.groups : []), arg.left, arg.right]) {
    const filters = obj(obj(group).filter).allOf;
    if (!Array.isArray(filters)) continue;
    for (const f of filters) {
      if (Array.isArray(f.combos) && !f.combos.every(allowedCombo)) return false;
      if (Array.isArray(f.hands) && !f.hands.every((s: string) => allowedHands.includes(s))) return false;
    }
  }
  return true;
}

function canonicalRead(op: ResearchOperation, arg: Dict) {
  const copy = { ...arg };
  for (const name of ["includeValues", "includeContributions", "includeLedger", "includeDistribution"])
    if (copy[name] === false) delete copy[name];
  if (typeof copy.combo === "string") copy.combo = comboKey(copy.combo);
  const target = obj(copy.target);
  if (typeof target.combo === "string") copy.target = { ...target, combo: comboKey(target.combo) };
  return hash([op, copy]);
}

// A capability is handed only to the current analysis pass. The lesson,
// previous passes and the model cannot invoke it. Failed requests also stay
// in the cache, so a failed evaluation cannot be retried by the supplement.
export function workflowReads(host: WorkflowHost, ctx: ReadContext, scopeKey: string) {
  const { p, q } = ctx;
  const { budget, policy } = host;
  const seen = new Map<string, Promise<unknown>>();
  const sources = new Set<string>(["view.current"]);
  let successes = 0,
    live: WorkflowPlan | undefined,
    remaining = 0,
    stale = false;
  const context: WorkflowContext = {
    question: q.question,
    interpretation: host.interpretation,
    locale: q.uiLocale ?? "zh",
    scopeKey,
    view: host.view,
    ask: q,
    policy,
    signal: host.signal,
    isCurrent: async () => {
      host.guard();
      return !stale && !host.signal.aborted && host.sameTarget();
    },
    read: async () => problem("INFORMATION_RESTRICTED"),
  };
  const check = () => {
    active(host);
    if (stale) throw new WorkflowError("stale");
  };
  function open(plan: WorkflowPlan, supplement = false): WorkflowContext {
    check();
    live = plan;
    remaining = supplement ? 1 : 10;
    return {
      ...context,
      async read(name, input) {
        check();
        const op = name as ResearchOperation;
        const denied = () => {
          budget.rejectedAttempt();
          return problem("INFORMATION_RESTRICTED");
        };
        if (plan !== live || !readable.has(op)) return denied();
        const parsed = operations[op].safeParse(input);
        if (!parsed.success) return problem("INVALID_INPUT");
        const arg = obj(parsed.data);
        if (
          !researchOpAllowed(q, op, arg) ||
          (arg.studyId !== undefined && arg.studyId !== p.id.studyId) ||
          (arg.path !== undefined && hash(arg.path) !== hash(p.id.path)) ||
          !allowedSubject(ctx, plan, arg)
        )
          return denied();
        if (op === "view.current") {
          budget.reused();
          return host.view;
        }
        const lane = valueLane(op, arg, p.id.archiveKind === "policy-lossless-1");
        if (
          lane &&
          (policy.frequencyOnly ||
            (lane !== "eq" && policy.ev.access === "none") ||
            policy.eq.access === "none" ||
            plan.intent === "counterfactual.preview")
        )
          return denied();
        const selectedColumn = host.interpretation && op === "combo.inspect" &&
          plan.intent === "values.compare" && arg.includeValues === false &&
          policy.eq.access === "none" && policy.ev.show && policy.ev.access === "on-demand" &&
          p.focus?.combo && typeof arg.combo === "string" && comboKey(arg.combo) === comboKey(p.focus.combo)
            ? "displayed-ev" : undefined;
        const key = canonicalRead(op, { ...arg, selectedColumn });
        const prior = seen.get(key);
        if (prior) {
          budget.reused();
          return prior;
        }
        if (remaining <= 0 || !budget.countSemantic()) {
          budget.rejectedAttempt();
          return problem("RESEARCH_BUDGET_EXHAUSTED");
        }
        remaining--;
        const task = (async () => {
          const end = host.latency.begin("tool", op);
          try {
            const r = await host.execute(op, parsed.data, "workflow", selectedColumn);
            check();
            if (!r.ok) {
              if (r.code === "EVIDENCE_MISMATCH" || r.code === "STALE_CONTEXT") stale = true;
              budget.noteMissing(r.code);
              return problem(r.code);
            }
            const identity = evidenceIdentity(r.data);
            if (
              identity &&
              (!sameImmutable({ ...p.id, seat: identity.seat }, identity) ||
                (arg.seat !== undefined && arg.seat !== identity.seat) ||
                (identity.evaluatorSha256 &&
                  p.id.evaluatorSha256 &&
                  identity.evaluatorSha256 !== p.id.evaluatorSha256))
            ) {
              stale = true;
              return problem("EVIDENCE_MISMATCH");
            }
            budget.verified(op);
            successes++;
            sources.add(op);
            end("ok");
            return r.data;
          } catch (error) {
            end(host.signal.aborted ? "cancelled" : "error");
            throw error;
          }
        })();
        seen.set(key, task);
        return task;
      },
    };
  }
  return {
    context,
    open,
    close() {
      live = undefined;
    },
    check,
    sources,
    get count() {
      return successes;
    },
    get attempts() {
      return seen.size;
    },
  };
}
