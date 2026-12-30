import { readingCombo } from "../../../../contracts/research-lesson.ts";
import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import { physical } from "./targets.ts";
import type { Batch, Planned } from "./plan.ts";
import { hash } from "../../../store.ts";
import type { Question } from "../planner.ts";
import type { Position } from "../../small-model-position.ts";
import { hiddenValues } from "../../coach-value-policy.ts";
import type { WorkflowHost } from "../reads.ts";
import type { Fact } from "../protocol.ts";
import type { Targets } from "./targets.ts";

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
  checkedHands?: string[];
  // A verified request can remain intelligible even when its numeric rows
  // must not be retained. No answer text, read ticket or navigation grant.
  request?: {
    access: NonNullable<Planned["access"]>;
    layout: NonNullable<Planned["layout"]>;
    outcomes?: Batch["outcomes"];
    tasks: { name: string; subjects?: string[]; metrics?: string[]; action?: string }[];
  };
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

function mayRemember(host: WorkflowHost) {
  return !!host.session && host.q.config.grant?.read !== "dialogue" && !host.q.resultJobId;
}
function allowed(host: WorkflowHost) {
  return (
    mayRemember(host) &&
    !hiddenValues(host.policy) &&
    !host.policy.frequencyOnly &&
    host.policy.ev.access === "on-demand" &&
    host.policy.eq.access === "on-demand"
  );
}
function linked(p: Position, host: WorkflowHost, old?: Anchor) {
  const previous = host.q.history.at(-1);
  if (
    !old ||
    !previous ||
    !mayRemember(host) ||
    old.basis !== basis(p, host) ||
    old.question !== hash(previous.question) ||
    old.turn === host.q.turn
  )
    return;
  return old;
}

export function priorFor(p: Position, host: WorkflowHost, old?: Anchor) {
  return allowed(host) && old?.facts.length ? linked(p, host, old) : undefined;
}

// Keep the question in the user's own words. Only the immediately adjacent
// question whose hash agrees with the completed server turn is eligible.
// A follow-up may retain, change, or revoke any prior language restriction.
// The model resolves this; new effects still need fresh authorization.
export function priorRequest(p: Position, host: WorkflowHost, old?: Anchor) {
  const last = linked(p, host, old);
  if (!last?.request || last.interruptedLesson) return;
  // These are fresh-read targets, not transferable observations. Only the
  // signed, immediately preceding request at this same decision can name
  // an alternative hand without quoting a second time.
  const sameDecision =
    p.id.kind === "decision" &&
    !host.q.selection &&
    last.seat === p.id.seat &&
    last.actor === p.id.actor &&
    JSON.stringify(last.board) === JSON.stringify(p.id.board) &&
    JSON.stringify(last.path) === JSON.stringify(p.id.path) &&
    JSON.stringify(last.actions) === JSON.stringify(p.id.actions) &&
    (last.combo ? !!p.focus?.combo && comboKey(last.combo) === comboKey(p.focus.combo) : !p.focus?.combo) &&
    last.hand === p.focus?.hand;
  return {
    ...(sameDecision && last.checkedHands?.length ? { reusableHands: last.checkedHands } : {}),
    question: host.q.history.at(-1)!.question,
    combo: last.combo,
    seat: side(last.seat),
    board: last.board,
    ...last.request,
  };
}

export function captureAnchor(
  p: Position,
  host: WorkflowHost,
  facts: Fact[],
  batch: Batch,
  access: NonNullable<Planned["access"]>,
  layout: NonNullable<Planned["layout"]>,
): Anchor | undefined {
  if (
    !mayRemember(host) ||
    !facts.length ||
    !host.receipt ||
    !facts.some((f) => f.source.ref && host.receipt!(f.source.op, f.source.ref))
  )
    return;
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

  const verified = new Set(
    facts
      .filter(
        (f) =>
          physical(f.subject) &&
          f.source.ref &&
          host.receipt!(f.source.op, f.source.ref) &&
          typeof f.value === "number" &&
          ["frequencyPct", "responsePct", "actionEvBb", "evBb", "eqPct", "sharePct"].includes(f.metric),
      )
      .map((f) => comboKey(f.subject)),
  );
  const checkedHands = [
    ...new Set(
      batch.passes
        .flatMap((pass) => pass.plan.subjects ?? [])
        .filter(physical)
        .map(comboKey)
        .filter((k) => verified.has(k)),
    ),
  ].map(readingCombo);
  return structuredClone({
    basis: basis(p, host),
    checkedHands,
    question: hash(host.q.question),
    turn: host.q.turn,
    seat: p.id.seat,
    board: p.id.board,
    path: p.id.path,
    combo: p.focus?.combo,
    hand: p.focus?.hand,
    actor: p.id.actor,
    actions: p.id.actions,
    request: {
      access,
      layout,
      outcomes: batch.outcomes,
      tasks: batch.passes.map(({ plan }) => ({
        name: plan.intent,
        subjects: plan.subjects,
        metrics: plan.metrics,
        action: plan.action,
      })),
    },
    facts: allowed(host) && subset.length <= 100 ? subset : [],
  });
}

const side = (s: number | null) => (s === 0 ? "OOP" : s === 1 ? "IP" : null);
export function planPacket(q: Question, p: Position, t: Targets, old?: Anchor) {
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
      valuation: p.selectedValuesDisplayed
        ? "所选组合已向工作台提供估值"
        : ["archived-ready", "fixed-policy-ready"].includes(p.id.valueAvailability)
          ? "当前读数已包含估值"
          : "当前快照为策略，不能由此判定工作台是否还需计算",
    },
    ...(p.id.kind === "chance" ? { nextStreet: p.id.board.length === 3 ? "turn" : "river" } : {}),
    previous: old
      ? {
          board: old.board,
          seat: side(old.seat),
          actions: old.actions,
          actor: side(old.actor),
          combo: old.combo,
          hand: old.hand,
          available: [
            ...new Set(
              old.facts
                .filter(
                  (f) => !old.combo || (physical(f.subject) && comboKey(f.subject) === comboKey(old.combo)),
                )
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
// A previous read is an explicit model choice. Even when a hand happens to
// coincide with the last selected combo, a fresh query must stay fresh.
export function bindPrevious(choice: Planned, old?: Anchor, current?: string) {
  if (!choice.tasks?.length || choice.call !== "workflow.run") return choice;
  let previous = choice.previous;
  const tasks = choice.tasks.flatMap((task) => {
    if (!task.subjects?.length || !["strategy.compare", "values.compare"].includes(task.name)) return [task];
    const subjects = task.subjects.filter((x) => {
      if (x === "previous" || x === "prior") return false;
      if (!choice.previous || !old?.combo || !current || !physical(x)) return true;
      return comboKey(x) !== comboKey(old.combo) || comboKey(x) === comboKey(current);
    });
    if (subjects.length === task.subjects.length) return [task];
    previous = true;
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
