import { z } from "zod";
import type { Outcome } from "../../../contracts/research-agent.ts";
import { physicalBoard, sha } from "../../../contracts/research-harness.ts";
import { teachingTarget, type AttachedSource } from "./coach-source.ts";

const teaching = teachingTarget.extend({ receipt: sha });
const snapshot = z.strictObject({
  snapshotId: sha,
  board: physicalBoard,
  receipt: sha,
});
export type SourceIntent =
  | { kind: "range"; board?: string[]; receipt?: string; snapshotId?: string }
  | (z.infer<typeof teachingTarget> & { kind: "practice"; receipt?: string });

export function isSourceReply(outcome: Outcome) {
  return (
    /^(?:本人练习|范围快照) /.test(outcome.context) ||
    !!outcome.trace?.events.some(
      (e) =>
        e.operation === "practice.teaching" || e.operation === "range.snapshot",
    )
  );
}

// Notebook v1 retains the selection and a receipt. Neither is authority to
// contact a provider. Reopening requires a fresh read in this workspace.
export function sourceIntent(outcome: Outcome): SourceIntent | undefined {
  const record =
    /^(本人练习|范围快照) (\{[^\n]*\})\n提问时 null\n结束位置 null$/.exec(
      outcome.context,
    );
  const events = outcome.trace?.events;
  if (!record || events?.length !== 1 || events[0].status !== "ok") return;
  const event = events[0];
  let raw: unknown;
  try {
    raw = JSON.parse(record[2]);
  } catch {
    return;
  }
  if (record[1] === "本人练习" && event.operation === "practice.teaching") {
    const data = teaching.safeParse(raw).data;
    if (data && data.receipt === event.receiptSha256)
      return { kind: "practice", ...data };
  }
  if (record[1] === "范围快照" && event.operation === "range.snapshot") {
    const data = snapshot.safeParse(raw).data;
    if (data && data.receipt === event.receiptSha256)
      return { kind: "range", ...data };
  }
}
export function verifySourceReply(input: AttachedSource, outcome: Outcome) {
  const tag = sourceIntent(outcome),
    source = input.source;
  if (
    !tag ||
    outcome.proposal ||
    outcome.presentation ||
    outcome.visuals ||
    outcome.explanation ||
    tag.receipt !== input.receipt ||
    (tag.kind === "practice"
      ? source.kind !== "practice" ||
        tag.decision !== source.decision ||
        tag.handId !== source.handId
      : source.kind !== "range" ||
        JSON.stringify(tag.board) !== JSON.stringify(source.board))
  )
    throw Error("AGENT_SOURCE_MISMATCH");
}
