import { formatProbability } from "./probability-display";
import { HuFlopCatalog } from "./HuFlopCatalog";
import { HuFlopBatchRunner } from "./HuFlopBatchRunner";
import { inspectFlopBatchInput } from "./flop-report-batch-input";
import { useRef, useEffect, useState } from "react";
import type { RealSolution } from "./real-domain";
import type { FlopReportCall } from "./flop-report-prepare";
import { Board } from "../../shared/ui";

export type PlannableFlop = {
  board: string[];
  coverage: number;
  hasSaved: boolean;
};
type Snapshot = {
  anchor: { contentHash: string };
  checkedBoards?: PlannableFlop[];
};

const boardKey = (cards: string[]) => [...cards].sort().join("");
const pct = (value: number) => formatProbability(value,{digits:4});

export function HuFlopBatchPreview({
  solution,
  disabled,
  call,
  onOpenSingle,
  onBatchBusy,
  onBatchResults,
}: {
  solution: RealSolution;
  disabled: boolean;
  call: FlopReportCall;
  onOpenSingle: (board: string[]) => void;
  onBatchBusy: (busy: boolean) => void;
  onBatchResults: (ids: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<PlannableFlop[]>();
  const nonce = useRef(0);
  useEffect(
    () => () => {
      ++nonce.current;
    },
    [],
  );
  async function inspect() {
    const key = ++nonce.current;
    setError("");
    setReport(undefined);
    try {
      const candidateBoards = inspectFlopBatchInput(input);
      setWaiting(true);
      const value = await call<Snapshot>("real_flop_report_sources", {
        solutionId: solution.ref.id,
        candidateBoards,
      });
      if (key !== nonce.current) return;
      const rows = value.checkedBoards;
      if (
        value.anchor.contentHash !== solution.ref.contentHash ||
        rows?.length !== candidateBoards.length ||
        rows.some(
          (row, index) =>
            boardKey(row.board) !== boardKey(candidateBoards[index]) ||
            !Number.isFinite(row.coverage) ||
            row.coverage < 0 ||
            row.coverage > 1,
        )
      )
        throw Error("检查结果与所选固定解或牌面不一致");
      setReport(rows);
    } catch (cause) {
      if (key === nonce.current)
        setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (key === nonce.current) setWaiting(false);
    }
  }
  const total = report?.reduce((sum, row) => sum + row.coverage, 0) ?? 0;
  return (
    <details className="hu-flop-batch-preview">
      <summary>批量检查与串行补算</summary>
      <p>
        每行输入一张翻牌，例如 2c 3d
        7h，最多四面。检查候选是只读操作；逐面预检不会启动求解，只有开始或继续串行补算才会提交作业。
      </p>
      <div className="hu-report-options">
        <textarea
          aria-label="批量翻牌牌码"
          rows={2}
          value={input}
          disabled={waiting || disabled}
          onChange={(event) => {
            setInput(event.target.value);
            setReport(undefined);
            setError("");
          }}
        />
        <button
          type="button"
          disabled={waiting || disabled}
          onClick={() => void inspect()}
        >
          检查候选翻牌
        </button>
      </div>
      <HuFlopCatalog
        disabled={disabled || waiting}
        onUse={(boards) => {
          setInput(boards.map((cards) => cards.join(" ")).join("\n"));
          setReport(undefined);
          setError("");
        }}
      />
      {waiting && <p role="status">正在读取真实翻牌先验…</p>}
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <p role="status">
            已检查 {report.length} 面；合计翻牌先验覆盖 {pct(total)}。
          </p>
          <table aria-label="批量翻牌预检结果">
            <thead>
              <tr>
                <th scope="col">翻牌</th>
                <th scope="col">先验覆盖</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {report.map((row) => (
                <tr key={boardKey(row.board)}>
                  <td>
                    <Board cards={row.board} small />
                  </td>
                  <td>{pct(row.coverage)}</td>
                  <td>
                    {row.hasSaved
                      ? "已有固定解"
                      : row.coverage === 0
                        ? "零覆盖，不可算"
                        : "尚未求解"}
                  </td>
                  <td>
                    {!row.hasSaved && row.coverage > 0 && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onOpenSingle(row.board)}
                      >
                        填入单面补算
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <HuFlopBatchRunner
        solution={solution}
        disabled={disabled || waiting}
        candidates={report}
        call={call}
        onBusy={onBatchBusy}
        onResults={onBatchResults}
      />
    </details>
  );
}
