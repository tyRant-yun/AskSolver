import { isSourceReply, sourceIntent, type SourceIntent } from "./coach-source-context";
import { taskState } from "../../../contracts/research-agent";
import type { Exchange, Outcome } from "../../../contracts/research-agent";
import type { SavedTurn } from "../../../contracts/research-notebook";
import type { Decision } from "./AgentProposal";
import { historyContext, summarize } from "./notebook-client";

export type Turn = {
  id: number;
  question: string;
  selection?: import("../../../contracts/research-agent").CardSelection;
  source: string;
  snapshot: string;
  localSource?: SourceIntent;
  verifiedSteps?: import("./coach-steps").CoachStep[];
  suggestionScope?: string; // Ephemeral; notebooks keep their strict v1 schema.
  location: string;
  steps: string[];
  activity?: import("../../../contracts/research-progress").ResearchActivity;
  startedAt?: number;
  startedFocus?: import("./research-focus").Focus | null;
  draft?: string;
  outcome?: Outcome;
  error?: string;
  attempt?: import("../../../contracts/research-harness").TurnAttempt;
  presentationAcks?:import("../../../contracts/research-harness").PresentationAck[];
  coachEvidence?: import("../../../contracts/research-coach").CoachEvidenceEvent[];
  errorLatency?: import("../../../contracts/research-latency").ResearchLatency;
  decision?: Decision;
};

// Deliberately exclude the request config, pending actions and preview IDs.
// After reopening a notebook the only available operation on a job is a read.
export function savedTurns(turns: Turn[]): SavedTurn[] {
  return turns.flatMap(
    ({
      question,
      selection,
      source,
      snapshot,
      location,
      steps,
      outcome,
      decision,
    }) => {
      if (!outcome) return [];
      const task = decision?.type === "job" ? taskState.parse(decision.task) : undefined;
      // Keep the evidence and budget receipt. Detailed timings belong to the
      // live session and its optional diagnostic export.
      const trace = outcome.trace ? { ...outcome.trace } : undefined;
      if (trace) delete trace.latency;
      return [
        {
          question,
          ...(selection && { selection }),
          source,
          snapshot: snapshot.slice(0, 300),
          location: location.slice(-1200),
          steps: steps.slice(-30).map((s) => s.slice(0, 100)),
          answer: outcome.answer,
          ...(trace && { trace }),
          ...(outcome.presentation && { presentation: outcome.presentation }),
          ...(outcome.visuals && { visuals: outcome.visuals }),
          ...(outcome.explanation && { explanation: outcome.explanation }),
          context: outcome.context,
          task,
        },
      ];
    },
  );
}

export function restore(saved: SavedTurn, id: number): Turn {
  const { question, source, snapshot, location, steps, answer, context, task } =
    saved;
  return {
    id,
    ...(saved.selection && { selection: saved.selection }),
    question,
    source,
    snapshot,
    localSource:sourceIntent(saved),
    location: location ?? "",
    steps,
    outcome: {
      answer,
      context,
      ...(saved.trace && { trace: saved.trace }),
      ...(saved.presentation && { presentation: saved.presentation }),
      ...(saved.visuals && { visuals: saved.visuals }),
      ...(saved.explanation && { explanation: saved.explanation }),
    },
    decision: task ? { type: "job", task } : undefined,
  };
}

export function history(turns: Turn[]) {
  const all: Exchange[] = turns.flatMap(
    ({ question, selection, outcome, decision }) => {
      // Explicit teaching never follows the user into another model request.
      if (!outcome || isSourceReply(outcome)) return [];
      let action = "";
      if (decision?.type === "job") {
        const { jobId, status, studyId } = decision.task;
        action = JSON.stringify({ jobId, status, studyId });
      } else if (decision?.type === "closed") action = decision.text;
      else if (outcome.proposal) action = "未确认，方案已放弃";
      const context = historyContext(outcome.context, selection, action);
      return [{ question, answer: outcome.answer, context }];
    },
  );
  return {
    history: all.slice(-8),
    digest: summarize(all.slice(0, -8)) || undefined,
  };
}
