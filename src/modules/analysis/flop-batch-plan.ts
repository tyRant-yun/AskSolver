import type { Ref } from "./domain";
import type { RealJob } from "./real-domain";
import type { FlopJobBudget } from "./flop-report-prepare";

export type BatchStatus =
  | "saved"
  | "blocked"
  | "failed-preflight"
  | "ready"
  | "sending"
  | "running"
  | "completed"
  | "cancelled"
  | "failed";
export type BatchBoard = {
  board: string[];
  coverage: number;
  status: BatchStatus;
  spec?: Ref;
  bytes?: number;
  job?: Ref;
  result?: Ref;
  message?: string;
};
export type FlopBatch = {
  version: 1;
  anchor: string;
  budget: FlopJobBudget;
  boards: BatchBoard[];
};
export const flopBoardKey = (cards: string[]) => [...cards].sort().join("");
const hashPattern = /^[\da-f]{64}$/i;
const refSafe = (r: Ref | undefined, prefix: string) =>
  !!r &&
  typeof r.id === "string" &&
  r.id.startsWith(prefix) &&
  hashPattern.test(r.contentHash) &&
  Number.isInteger(r.version);
export function parseFlopBatch(
  raw: string,
  anchor: string,
): FlopBatch | undefined {
  try {
    const p: FlopBatch = JSON.parse(raw);
    if (
      p?.version !== 1 ||
      p.anchor !== anchor ||
      ![20, 60].includes(p.budget) ||
      !Array.isArray(p.boards) ||
      p.boards.length < 1 ||
      p.boards.length > 4 ||
      p.boards.some(
        (e) =>
          !e ||
          !Array.isArray(e.board) ||
          e.board.length !== 3 ||
          new Set(e.board).size !== 3 ||
          e.board.some((card) => !/^[2-9TJQKA][cdhs]$/.test(card)) ||
          !Number.isFinite(e.coverage) ||
          e.coverage < 0 ||
          e.coverage > 1 ||
          ![
            "saved",
            "blocked",
            "failed-preflight",
            "ready",
            "sending",
            "running",
            "completed",
            "cancelled",
            "failed",
          ].includes(e.status) ||
          ([
            "ready",
            "sending",
            "running",
            "completed",
            "cancelled",
            "failed",
          ].includes(e.status) &&
            !refSafe(e.spec, "real-spec-")) ||
          (e.job && !refSafe(e.job, "real-job-")) ||
          (e.status === "completed" && !refSafe(e.result, "real-solution-")) ||
          (e.status === "running" && !e.job),
      ) ||
      new Set(p.boards.map((e) => flopBoardKey(e.board))).size !==
        p.boards.length ||
      p.boards.filter((e) => e.status === "sending" || e.status === "running")
        .length > 1
    )
      return;
    return p;
  } catch {}
}
export function nextFlopBoard(boards: BatchBoard[]) {
  const active = boards.findIndex(
    (row) => row.status === "sending" || row.status === "running",
  );
  return active >= 0
    ? active
    : boards.findIndex((row) => row.status === "ready");
}
export function applyFlopJob(row: BatchBoard, job: RealJob): BatchBoard {
  if (
    !row.spec ||
    job.spec.id !== row.spec.id ||
    job.spec.contentHash !== row.spec.contentHash ||
    (row.job && row.job.id !== job.ref.id)
  )
    throw Error("后台作业和此牌面的固定规格不一致");
  if (job.status === "completed" && !job.result)
    throw Error("后台标为完成，但未返回固定解");
  const status =
    job.status === "completed"
      ? "completed"
      : job.status === "cancelled"
        ? "cancelled"
        : ["interrupted", "failed"].includes(job.status)
          ? "failed"
          : "running";
  return {
    ...row,
    job: job.ref,
    result: status === "completed" ? job.result : undefined,
    status,
    message:
      status === "failed" || status === "cancelled"
        ? job.error && job.error !== "cancelled"
          ? job.error
          : status === "failed"
            ? "求解未完成"
            : undefined
        : undefined,
  };
}
