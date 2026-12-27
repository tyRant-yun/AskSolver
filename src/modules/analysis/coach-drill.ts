import { teachingTarget, type TeachingTarget } from "./coach-source.ts";

// Consumer view only. Practice owns the complete player-profile/1 schema,
// support thresholds and topic order. Groups overlap and must not be summed.
type Focus = TeachingTarget & { lossBb: number };
type Opportunity = {
  support: "none" | "few" | "limited" | "broader";
  focus: Focus | null;
};
type Summary = Opportunity & {
  observed: number;
  rated: number;
  errors: number;
  mixed: number;
  close: number;
  spots: number;
  frequencies: {
    action: string;
    opportunities: number;
    actual: number;
    reference: number;
  }[];
  trend: { size: number; previous: number; recent: number } | null;
};
export type PracticeProfile = {
  version: "player-profile/1";
  overall: Summary;
  groups: (Summary & { topic: string })[];
  legacyRated: number;
};
export function suggestedTopic(rows: (Opportunity & { topic: string })[]) {
  return rows.find(
    (r) => r.focus && (r.support === "limited" || r.support === "broader"),
  )?.topic;
}
export function drillTarget(focus: Focus | null) {
  if (!focus) return;
  const { handId, decision } = focus;
  return teachingTarget.safeParse({ handId, decision }).data;
}
export type ReviewUrl = (handId: string, decision: number) => string;
export function reviewRoute(target: TeachingTarget, launch?: ReviewUrl) {
  if (!launch) return;
  const { handId, decision } = target;
  if (!teachingTarget.safeParse({ handId, decision }).success) return;
  try {
    const url = launch(handId, decision);
    if (url === "/play?hand=" + handId + "&decision=" + decision + "&review=1")
      return url;
  } catch {
    // Older builds may not support this route.
  }
}

export function addGoal(notes: string, goal: string) {
  const draft = !notes
    ? goal
    : notes.split("\n").includes(goal)
      ? notes
      : notes + "\n" + goal;
  if (draft.length <= 3000) return draft;
}
