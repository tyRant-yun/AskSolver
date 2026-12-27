import {
  analyzeBoard,
  type RangePair,
  type BoardReport,
} from "./studio-equity.ts";
import {
  samplePreflop,
  type PreflopReport,
} from "./studio-preflop-analysis.ts";

export type AnalysisReport = PreflopReport | BoardReport;
export type AnalysisTask = {
  pair: RangePair;
  boards: string[][];
  previous?: RangePair;
};
export type AnalysisReply =
  | { type: "done" }
  | { type: "progress"; completed: number; total: number; board: string[] }
  | {
      type: "result";
      board: string[];
      report: AnalysisReport;
      previous?: AnalysisReport;
      priorError?: string;
    }
  | { type: "error"; board: string[]; error: string };
const send = (data: AnalysisReply) => globalThis.postMessage(data);
const reason = (e: unknown) =>
  e instanceof Error ? e.message : "range-analysis-failed";

// Keep one CPU worker per open inspector. A new request terminates the
// old one; no queue, persisted ranges, network or solver task is created.
globalThis.onmessage = ({
  data: { pair, boards, previous },
}: MessageEvent<AnalysisTask>) => {
  for (const board of boards) {
    try {
      const analyze = (input: RangePair, stage: number) => {
        const updates = (n: number, count: number) =>
          send({
            type: "progress",
            board,
            completed: stage * count + n,
            total: previous ? 2 * count : count,
          });
        return board.length
          ? analyzeBoard(input, board, updates)
          : samplePreflop(input);
      };
      const report = analyze(pair, 0);
      let before, priorError;
      if (previous)
        try {
          before = analyze(previous, 1);
        } catch (e) {
          priorError = reason(e);
        }
      send({ type: "result", board, report, previous: before, priorError });
    } catch (error) {
      send({ type: "error", board, error: reason(error) });
    }
  }
  send({ type: "done" });
};
