import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import { physical } from "./targets.ts";
import type { Planned } from "./plan.ts";
import { hash } from "../../../store.ts";
import type { Question } from "../planner.ts";
import type { Position } from "../../small-model-position.ts";
import { hiddenValues } from "../../coach-value-policy.ts";
import type { WorkflowHost } from "../reads.ts";
import type { Fact } from "../protocol.ts";
import type { Targets } from "./targets.ts";
import { privateMaterial } from "../model.ts";

// History is neither a tool result nor proof of an earlier number. Only the
// server creates an anchor at the terminal boundary of a verified turn.
export type Anchor = {
  basis: string;
  question: string;
  turn: string;
  seat: 0 | 1;
  board: string[];
  path: Position["id"]["path"];
  combo?: string;
  hand?: string;
  actor: 0 | 1 | null;
  actions: string[];
  facts: Fact[];
  // The disclosure concerns the delivery of a lesson, not the validity
  // of the independently rechecked solver observations.
  interruptedLesson?: true;
};

function basis(p: Position, host: WorkflowHost) {
  const { studyId, gameId, contextId, rootBoard, archiveKind, encoding, scope } = p.id;
  const node = (
    host.view as { node?: { lockReference?: { sourcePolicySha256?: string }; assessment?: unknown } }
  ).node;
  return hash([
    host.session,
    studyId,
    gameId,
    contextId,
    rootBoard,
    archiveKind,
    encoding,
    scope,
    node?.lockReference?.sourcePolicySha256 ?? null,
  ]);
}

function allowed(host: WorkflowHost) {
  return (
    !!host.session &&
    !hiddenValues(host.policy) &&
    !host.policy.frequencyOnly &&
    host.policy.ev.access === "on-demand" &&
    host.policy.eq.access === "on-demand" &&
    host.q.config.grant?.read !== "dialogue" &&
    !host.q.resultJobId
  );
}
export function priorFor(p: Position, host: WorkflowHost, old?: Anchor) {
  const previous = host.q.history.at(-1);
  if (
    !old ||
    !previous ||
    !allowed(host) ||
    old.basis !== basis(p, host) ||
    old.question !== hash(previous.question) ||
    old.turn === host.q.turn
  )
    return;
  return old;
}

export function captureAnchor(p: Position, host: WorkflowHost, facts: Fact[]): Anchor | undefined {
  if (!allowed(host) || !facts.length || !host.receipt) return;
  const subset = facts.filter(
    (f) =>
      f.source.ref &&
      host.receipt!(f.source.op, f.source.ref) &&
      [
        "frequencyPct",
        "evBb",
        "eqPct",
        "actionEvBb",
        "sharePct",
        "jointMass",
        "made",
        "potBb",
        "actionSizePct",
      ].includes(f.metric),
  );
  if (!subset.length || subset.length > 100) return;
  return structuredClone({
    basis: basis(p, host),
    question: hash(host.q.question),
    turn: host.q.turn,
    seat: p.id.seat,
    board: p.id.board,
    path: p.id.path,
    combo: p.focus?.combo,
    hand: p.focus?.hand,
    actor: p.id.actor,
    actions: p.id.actions,
    facts: subset,
  });
}

const side = (s: number | null) => (s === 0 ? "OOP" : s === 1 ? "IP" : null);
export function planPacket(q: Question, p: Position, t: Targets, old?: Anchor) {
  const prior = q.history.at(-1)?.question;
  return {
    question: q.question,
    current: {
      kind: p.id.kind,
      board: p.id.board,
      seat: side(p.id.seat),
      actor: side(p.id.actor),
      combo: t.current,
      hand: t.hand,
      panel: p.focus?.panel,
      potBb: p.view.potBb,
      callBb: p.view.callBb,
      actions: p.view.actions,
      line: p.view.line,
      quality: p.view.quality,
    },
    targets: { combos: t.combos, classes: t.hands, deals: t.deals },
    previous: old
      ? {
          board: old.board,
          seat: side(old.seat),
          actions: old.actions,
          actor: side(old.actor),
          combo: old.combo,
          hand: old.hand,
          question: prior && !privateMaterial(prior) ? prior.slice(0, 360) : undefined,
          available: [
            ...new Set(
              old.facts
                .map(
                  (f) =>
                    (
                      ({
                        eqPct: "eq",
                        evBb: "ev",
                        sharePct: "share",
                        frequencyPct: "frequency",
                        actionEvBb: "actionEv",
                      }) as Record<string, string>
                    )[f.metric],
                )
                .filter(Boolean),
            ),
          ],
        }
      : null,
  };
}
// A model sometimes names the earlier holding explicitly instead of using
// the previous flag. Consume that as a request for authenticated history.
// Never turn it into a new off-focus read. A user who explicitly named the
// alternate combo in the current question does request a fresh inspection.
export function bindPrevious(choice: Planned, old: Anchor | undefined, p: Position, t: Targets) {
  if (!old || !old.combo || !t.current || !choice.tasks?.length || choice.call !== "workflow.run")
    return choice;
  const last = comboKey(old.combo);
  const different = last !== comboKey(t.current);
  let previous = choice.previous;
  const tasks = choice.tasks.flatMap((task) => {
    if (!task.subjects?.length || !["strategy.compare", "values.compare"].includes(task.name)) return [task];
    const subjects = task.subjects.filter((x) => {
      if (
        x === "previous" ||
        x === "prior" ||
        (different &&
          physical(x) &&
          comboKey(x) === last &&
          !t.combos.includes(last) &&
          p.id.seat === old.seat &&
          JSON.stringify(old.path) === JSON.stringify(p.id.path))
      ) {
        previous = true;
        return false;
      }
      return true;
    });
    return subjects.length ? [{ ...task, subjects }] : [];
  });
  return { ...choice, tasks, previous };
}

export function withReachHint(p: Position, old: Anchor | undefined) {
  if (
    p.shareHint != null ||
    !old?.combo ||
    !p.focus?.combo ||
    comboKey(old.combo) !== comboKey(p.focus.combo) ||
    old.seat !== p.id.seat ||
    JSON.stringify(old.path) !== JSON.stringify(p.id.path)
  )
    return p;
  const previous = old.facts.find(
    (f) => f.metric === "sharePct" && physical(f.subject) && comboKey(f.subject) === comboKey(old.combo!),
  );
  // This hint can only schedule a fresh strategy read. No old value becomes
  // evidence in the new turn.
  return typeof previous?.value === "number" ? { ...p, shareHint: previous.value / 100 } : p;
}
