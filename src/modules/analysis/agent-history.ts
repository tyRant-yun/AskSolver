import type { ResearchGrant } from "../../../contracts/research-grant";
import type { RecheckHint } from "../../../contracts/research-recall";
import { archiveReadings, recheckIndex } from "./coach-archive";
import {
  isSourceReply,
  sourceIntent,
  type SourceIntent,
} from "./coach-source-context";
import { validLesson } from "../../../contracts/research-lesson";
import { taskState } from "../../../contracts/research-agent";
import type { Exchange, Outcome } from "../../../contracts/research-agent";
import type { SavedTurn } from "../../../contracts/research-notebook";
import type { Decision } from "./AgentProposal";
import { historyContext, historyFocus, summarize } from "./notebook-client";

export type Turn = {
  id: number;
  question: string;
  selection?: import("../../../contracts/research-agent").CardSelection;
  source: string;
  snapshot: string;
  localSource?: SourceIntent;
  lineNote?: SavedTurn["lineNote"];
  archive?: SavedTurn["archive"];
  originAccess?: SavedTurn["originAccess"];
  verifiedSteps?: import("./coach-steps").CoachStep[];
  suggestionScope?: string; // Ephemeral; notebooks keep their strict v1 schema.
  location: string;
  steps: string[];
  activity?: import("../../../contracts/research-progress").ResearchActivity;
  startedAt?: number;
  startedFocus?: import("./research-focus").Focus | null;
  displayedFocus?: import("./research-focus").Focus;
  detached?: boolean;
  draft?: string;
  outcome?: Outcome;
  error?: string;
  attempt?: import("../../../contracts/research-harness").TurnAttempt;
  presentationAcks?: import("../../../contracts/research-harness").PresentationAck[];
  coachEvidence?: import("../../../contracts/research-coach").CoachEvidenceEvent[];
  errorLatency?: import("../../../contracts/research-latency").ResearchLatency;
  decision?: Decision;
};

// Deliberately exclude the request config, pending actions and preview IDs.
// After reopening a notebook the only available operation on a job is a read.
export function savedTurns(turns: Turn[]): SavedTurn[] {
  return turns.flatMap((turn) => {
    const {
      question,
      selection,
      source,
      snapshot,
      location,
      lineNote,
      steps,
      outcome,
      decision,
      originAccess,
    } = turn;
    if (!outcome) return [];
    const archive = archiveReadings(turn);
    const task =
      decision?.type === "job" ? taskState.parse(decision.task) : undefined;
    // Keep the evidence and budget receipt. Detailed timings belong to the
    // live session and its optional diagnostic export.
    const trace = outcome.trace ? { ...outcome.trace } : undefined;
    if (trace) delete trace.latency;
    return [
      {
        question,
        ...(lineNote && { lineNote }),
        ...(originAccess && { originAccess }),
        ...(archive && { archive }),
        ...(selection && { selection }),
        source,
        snapshot: snapshot.slice(0, 300),
        location: location.slice(-1200),
        steps: steps.slice(-30).map((s) => s.slice(0, 100)),
        answer: outcome.answer,
        ...(trace && { trace }),
        ...(outcome.lesson && validLesson(outcome.lesson,trace) && {lesson:outcome.lesson}),
        ...(outcome.presentation && { presentation: outcome.presentation }),
        ...(outcome.visuals && { visuals: outcome.visuals }),
        ...(outcome.explanation && { explanation: outcome.explanation }),
        context: outcome.context,
        task,
      },
    ];
  });
}

export function restore(saved: SavedTurn, id: number): Turn {
  const { question, source, snapshot, location, steps, answer, context, task } =
    saved;
  const last=historyFocus(saved,"最后定位");
  return {
    id,
    ...(saved.selection && { selection: saved.selection }),
    question,
    source,
    snapshot,
    localSource: sourceIntent(saved),
    ...(saved.originAccess && { originAccess: saved.originAccess }),
    ...(saved.archive && { archive: saved.archive }),
    ...(saved.lineNote && { lineNote: saved.lineNote }),
    location: location ?? "",
    startedFocus: historyFocus(saved,"提问时"),
    displayedFocus: (last===undefined ? historyFocus(saved,"结束位置") : last) ?? undefined,
    steps,
    outcome: {
      answer,
      context,
      ...(saved.trace && { trace: saved.trace }),
      ...(saved.lesson && validLesson(saved.lesson,saved.trace) && {lesson:saved.lesson}),
      ...(saved.presentation && { presentation: saved.presentation }),
      ...(saved.visuals && { visuals: saved.visuals }),
      ...(saved.explanation && { explanation: saved.explanation }),
    },
    decision: task ? { type: "job", task } : undefined,
  };
}

export function history(turns: Turn[], grant?: ResearchGrant) {
  // A library answer may contain a second study even without a view switch.
  // A narrower grant cannot inherit that answer or treat its predecessor as
  // the immediately preceding turn. Unlabelled old chats remain readable locally.
  let boundary = 0;
  const all: (Exchange & { recheck?: RecheckHint })[] = [];
  for (const t of turns) {
    const { question, selection, outcome, decision, lineNote, originAccess } =
      t;
    // Explicit teaching never follows the user into another model request.
    if (!outcome || lineNote || isSourceReply(outcome)) continue;
    if (grant && grant.read !== "library" && originAccess !== grant.read) {
      boundary = all.length;
      continue;
    }
    let action = "";
    if (decision?.type === "job") {
      const { jobId, status, studyId } = decision.task;
      action = JSON.stringify({ jobId, status, studyId });
    } else if (decision?.type === "closed") action = decision.text;
    else if (outcome.proposal) action = "未确认，方案已放弃";
    const context = historyContext(outcome.context, selection, action);
    all.push({
      question,
      answer: outcome.answer,
      context,
      recheck: recheckIndex(archiveReadings(t)),
    });
  }
  const start = Math.max(boundary, all.length - 8);
  return {
    history: all
      .slice(start)
      .map(({ question, answer, context }) => ({ question, answer, context })),
    digest: summarize(all.slice(0, start)) || undefined,
  };
}
