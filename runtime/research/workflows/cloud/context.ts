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
      ["frequencyPct", "evBb", "eqPct", "actionEvBb", "sharePct", "made", "potBb", "actionSizePct"].includes(
        f.metric,
      ),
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
