import { z } from "zod";
import { researchFocus } from "../../../contracts/research.ts";
import { researchLesson, validLesson } from "../../../contracts/research-lesson.ts";
import type { ResearchTrace } from "../../../contracts/research-agent.ts";
import { hash } from "../../store.ts";
import { runAnalysis } from "./analysis.ts";
import type { WorkflowContext } from "./protocol.ts";

const viewHeader = z.object({
  revision: z.uuid(),
  focus: researchFocus,
  node: z.object({ board: z.string().array() }),
});

// Presentation is a pure replay of the same turn's receipts. A missing or
// different request cannot be served by a live reader or a different turn.
export async function equitySnapshot(
  context: Omit<WorkflowContext, "read">,
  receipt: unknown,
  trace: ResearchTrace,
) {
  const view = viewHeader.safeParse(context.view).data;
  if (!view || context.scopeKey !== trace.turn || context.locale === "en") return;
  const initial = hash(context.view);
  if (!trace.events.some(e => e.status === "ok" && e.operation === "view.current" &&
      e.receiptSha256 === initial && e.revision === view.revision)) return;
  const digest = hash(receipt);
  if (!trace.events.some(e => e.status === "ok" && e.operation === "range.equity" &&
      e.receiptSha256 === digest && (!e.revision || e.revision === view.revision))) return;
  const result = await runAnalysis({ intent: "equity.distribution", subjects: ["range"] }, {
    ...context,
    read: async op => {
      if (op !== "range.equity") throw new Error("Unrecorded operation");
      // reachedEquity verifies the exact query, source, weights and coverage.
      return receipt;
    },
  });
  if (result.status !== "ok") return;
  const rows = result.facts.flatMap(f => {
    if (f.source.op !== "range.equity" || f.source.ref !== digest ||
        f.subject !== "range" || f.unit !== "pct" || typeof f.value !== "number") return [];
    const percentile = f.metric === "equityPercentilePct" && /^p(10|25|50|75|90)$/.test(f.action ?? "")
      ? Number(f.action!.slice(1)) : undefined;
    if (percentile === undefined && f.metric !== "eqPct") return [];
    return [{
      operation: f.source.op, receipt: digest, raw: f.value, unit: f.unit, percentile,
      label: percentile === undefined ? "当前范围平均权益" : "当前范围权益的第 " + percentile + " 百分位",
    }];
  }).map((row, i) => ({ ...row, reference: i + 1 }));
  if (rows.length !== 6 || new Set(rows.map(r => r.percentile)).size !== 6) return;
  const snapshot = researchLesson.safeParse({
    turn: trace.turn, revision: view.revision, focus: view.focus, board: view.node.board,
    rows, cards: [{ kind: "equity", references: rows.map(r => r.reference) }],
  }).data;
  return snapshot && validLesson(snapshot, trace) ? snapshot : undefined;
}
