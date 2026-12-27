import { useEffect, useState } from "react";
import type { AnalysisReply, AnalysisTask } from "./studio-analysis.worker";
import { tr } from "./studio-scene";

export type AnalysisRow = Extract<AnalysisReply, { type: "result" | "error" }>;
type State = {
  task?: AnalysisTask;
  rows: AnalysisRow[];
  progress?: string;
  failure?: string;
  done: boolean;
};
const fresh: State = { rows: [], done: false };

export function useRangeAnalysis(task?: AnalysisTask) {
  const [state, update] = useState<State>(fresh);
  useEffect(() => {
    update({ ...fresh, task });
    if (!task) return;
    let active = true,
      worker: Worker | undefined;
    const stop = () => {
      active = false;
      worker?.terminate();
    };
    const fail = () => {
      if (!active) return;
      update((s) => ({
        ...s,
        done: true,
        progress: undefined,
        failure: tr(
          "分析线程不可用。请重新计算。",
          "Analysis worker unavailable. Try again.",
        ),
      }));
      stop();
    };
    try {
      worker = new Worker(
        new URL("./studio-analysis.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker.onmessage = ({ data }: MessageEvent<AnalysisReply>) => {
        if (!active) return;
        if (data.type === "done") {
          update((s) => ({ ...s, done: true, progress: undefined }));
          stop();
        } else if (data.type === "progress") {
          update((s) => ({
            ...s,
            progress:
              data.board.join(" ") +
              " · " +
              Math.floor((100 * data.completed) / data.total) +
              "%",
          }));
        } else update((s) => ({ ...s, rows: [...s.rows, data] }));
      };
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.postMessage(task);
    } catch {
      fail();
    }
    return stop;
  }, [task]);
  return state.task === task ? state : fresh;
}
export function analysisError(error: string) {
  switch (error) {
    case "range-analysis-board":
      return tr(
        "牌面需为 3–5 张不同的牌，或留空估计翻前权益。",
        "Use 3–5 distinct cards, or leave blank for a preflop estimate.",
      );
    case "range-analysis-empty-oop":
      return tr(
        "公牌已排除 OOP 全部组合。",
        "All OOP holdings conflict with this board.",
      );
    case "range-analysis-empty-ip":
      return tr(
        "公牌已排除 IP 全部组合。",
        "All IP holdings conflict with this board.",
      );
    case "range-analysis-incompatible":
      return tr(
        "此牌面下双方没有相容的私牌组合。",
        "No compatible pair of hands on this board.",
      );
    case "range-analysis-precision":
    case "range-analysis-mass":
      return tr(
        "权重过小或实体计数未能核对，无法报告权益。",
        "The compatible mass could not be verified. No equity reported.",
      );
    default:
      return tr(
        "分析未完成，请检查双方范围后重试。",
        "Analysis failed. Check both ranges and retry.",
      );
  }
}
